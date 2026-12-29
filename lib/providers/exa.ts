import { Value } from "typebox/value";
import { EXA_MAX_URL_LENGTH, EXA_PAGE_SCHEMA, EXA_SEARCH_SCHEMA } from "../schema.ts";
import { dedicatedKey } from "../dedicated-config.ts";
import { redactSecrets } from "../redact.ts";
import { dedicatedRequest } from "./dedicated-http.ts";
import { omitResponseMetadata } from "./response-metadata.ts";
import type { ProviderAdapter } from "./types.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function statusError(status: Record<string, unknown>, key: string | undefined): string {
  const error = isRecord(status.error) ? status.error : undefined;
  const detail = [status.tag, typeof status.error === "string" ? status.error : undefined, error?.tag,
    typeof error?.httpStatusCode === "number" ? `HTTP ${error.httpStatusCode}` : undefined, error?.message]
    .filter((value): value is string => typeof value === "string" && value.length > 0).join(": ");
  const message = `Exa contents failed (${String(status.status)})${detail ? `: ${detail}` : ""}`;
  return redactSecrets(message, [key]);
}

/** Exa is exclusive: only search receives the model-written objective. */
export const exaAdapter: ProviderAdapter = {
  family: "exa",
  label: "Exa Search",
  standalone: true,
  supportsSearch: true,
  supportsUrls: true,
  async search(_ctx, _model, query, signal, _onUpdate, { objective } = {}) {
    if (!objective?.trim()) throw new Error("Exa search requires an objective");
    const data = await dedicatedRequest("exa", "https://api.exa.ai/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, objective, numResults: 10, contents: { highlights: true } }),
    }, signal);
    if (!Array.isArray(data.results)) throw new Error("Exa Search returned no results array");
    if (!Value.Check(EXA_SEARCH_SCHEMA, data)) throw new Error("Exa Search returned invalid search results");
    return omitResponseMetadata(data, ["requestId", "costDollars", "searchTime", "warnings", "resolvedSearchType"]);
  },
  async fetch(_ctx, _model, urls, _query, signal) {
    // Direct callers must not let one oversized URL invalidate the whole batch.
    const batch = urls.filter(url => Array.from(url).length <= EXA_MAX_URL_LENGTH);
    const tooLong = (url: string) => ({ url, error: `Exa URL is longer than ${EXA_MAX_URL_LENGTH} characters` });
    if (!batch.length) return { entries: urls.map(tooLong) };
    // Capture the credential before awaiting HTTP; login may rotate it while
    // the response is in flight, including HTTP-200 per-URL error messages.
    const key = dedicatedKey("exa");
    const data = await dedicatedRequest("exa", "https://api.exa.ai/contents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ urls: batch, text: true }),
    }, signal);
    if (!Array.isArray(data.results)) throw new Error("Exa contents returned no results array");
    if (data.statuses !== undefined && !Array.isArray(data.statuses)) {
      throw new Error("Exa contents returned an invalid statuses array");
    }
    const results = data.results.filter(isRecord);
    const statuses = Array.isArray(data.statuses) ? data.statuses.filter(isRecord) : [];
    return {
      entries: urls.map(url => {
        if (!batch.includes(url)) return tooLong(url);
        // Prefer the requested identity over a canonical/redirected result URL.
        // Do not pair by array index: failed URLs can be omitted or reordered.
        const result = results.find(item => item.id === url) ?? results.find(item => item.url === url);
        const matchesIdentity = (item: Record<string, unknown>, identity: unknown) =>
          typeof identity === "string" && (item.id === identity || item.url === identity);
        const status = statuses.find(item => matchesIdentity(item, url))
          ?? (result && statuses.find(item => matchesIdentity(item, result.id) || matchesIdentity(item, result.url)));
        if (status && status.status !== "success") return { url, error: statusError(status, key) };
        if (!result || typeof result.text !== "string") return { url, error: "Exa returned no page text for this URL" };
        if (!Value.Check(EXA_PAGE_SCHEMA, result)) return { url, error: "Exa returned invalid page data for this URL" };
        return { url, data: result };
      }),
    };
  },
};
