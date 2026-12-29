import { DEDICATED_INFO } from "../dedicated-config.ts";
import { OCTEN_MAX_EXTRACT_QUERY_LENGTH, OCTEN_MAX_QUERY_LENGTH } from "../schema.ts";
import { dedicatedRequest } from "./dedicated-http.ts";
import { HttpError, isAbortError } from "./http.ts";
import { QueryLengthError, type ProviderAdapter } from "./types.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function pickText(item: Record<string, unknown>, fields: readonly string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const field of fields) {
    const value = item[field];
    if (isNonEmptyString(value)) result[field] = value;
  }
  return result;
}

function serviceError(status: number): HttpError {
  const detail = status === 401 ? "Authentication failed. Check the configured API key."
    : status === 402 || status === 403 ? "Access denied. Check account permissions and balance."
    : status === 429 ? "Rate limit reached. Try again later."
    : status >= 500 ? "The service is temporarily unavailable."
    : "The request was rejected.";
  return new HttpError(status, `Web retrieval failed (HTTP ${status}). ${detail}`);
}

/** Drop the provider envelope, including developer-only errors and warnings. */
async function requestResults(path: "/search-premier" | "/extract", body: object, signal?: AbortSignal) {
  let response: Record<string, unknown>;
  try {
    response = await dedicatedRequest("octen", `${DEDICATED_INFO.octen.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "error", // A redirect must not forward the API key to a different origin.
    }, signal);
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? error;
    if (isAbortError(error)) throw new DOMException("Web retrieval was aborted.", "AbortError");
    if (error instanceof HttpError && error.status >= 400) throw serviceError(error.status);
    throw new Error("The web retrieval service could not complete the request.");
  }
  if (response.code !== undefined && response.code !== 0) {
    const code = response.code;
    if (typeof code === "number" && Number.isInteger(code) && code >= 400 && code <= 599) throw serviceError(code);
    throw new Error("The web retrieval service rejected the request.");
  }
  if (!isRecord(response.data) || !Array.isArray(response.data.results)) {
    throw new Error("The web retrieval service returned an invalid results array.");
  }
  return response.data.results.filter(isRecord);
}

function validateQuery(query: string, maxLength: number): string {
  const trimmed = query.trim();
  if (!trimmed) throw new Error("A non-empty query is required.");
  const length = Array.from(trimmed).length;
  if (length > maxLength) throw new QueryLengthError("octen", length, maxLength);
  return trimmed;
}

function urlKey(url: string): string {
  try { return new URL(url).href; }
  catch { return url; }
}

function pageError(message: unknown): string {
  // Only preserve an actionable target status, not arbitrary diagnostic text.
  const match = typeof message === "string"
    ? /^(?:Target returned HTTP ([45]\d\d)|Target server error \(HTTP (5\d\d)\)|Target rate limited \(HTTP (429)\))$/.exec(message)
    : null;
  const status = match?.[1] ?? match?.[2] ?? match?.[3];
  return status ? `Page returned HTTP ${status}.` : "Could not read the requested page.";
}

export const octenAdapter: ProviderAdapter = {
  family: "octen",
  label: "Octen Search",
  standalone: true,
  supportsSearch: true,
  supportsUrls: true,
  async search(_ctx, _model, query, signal) {
    const results = await requestResults("/search-premier", {
      query: validateQuery(query, OCTEN_MAX_QUERY_LENGTH),
      result_type: "dynamic",
      count: 10,
    }, signal);
    return {
      results: results.filter(item => isNonEmptyString(item.url)).map(item =>
        pickText(item, ["url", "title", "highlight", "full_content", "authors", "time_published", "time_last_crawled"]),
      ),
    };
  },
  async fetch(_ctx, _model, urls, query, signal) {
    const results = await requestResults("/extract", {
      urls,
      ...(query === undefined ? {} : { query: validateQuery(query, OCTEN_MAX_EXTRACT_QUERY_LENGTH) }),
    }, signal);
    // Responses identify the requested URL; don't attach reordered/missing
    // entries to other URLs. Normalization handles e.g. a trailing root slash.
    const byUrl = new Map<string, Record<string, unknown>[]>();
    for (const item of results) {
      if (typeof item.url !== "string") continue;
      const key = urlKey(item.url);
      const occurrences = byUrl.get(key);
      if (occurrences) occurrences.push(item);
      else byUrl.set(key, [item]);
    }
    return {
      entries: urls.map(url => {
        const result = byUrl.get(urlKey(url))?.shift();
        if (result?.status !== "success") return { url, error: pageError(result?.error_message) };
        const data = pickText(result, ["title", "full_content", "time_published", "time_last_crawled"]);
        const highlights = Array.isArray(result.highlights) ? result.highlights.filter(isNonEmptyString) : [];
        if (!data.full_content && highlights.length === 0) return { url, error: "No readable content was returned for this URL." };
        return { url, data: { ...data, ...(highlights.length ? { highlights } : {}) } };
      }),
    };
  },
};
