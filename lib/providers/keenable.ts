import { Value } from "typebox/value";
import { dedicatedKey } from "../dedicated-config.ts";
import { readProviderPreferences } from "../preferences.ts";
import { redactSecrets } from "../redact.ts";
import { KEENABLE_PAGE_SCHEMA, KEENABLE_SEARCH_SCHEMA } from "../schema.ts";
import { dedicatedRequest, isKeenableTargetError } from "./dedicated-http.ts";
import { errorMessage, isAbortError } from "./http.ts";
import { omitResponseMetadata } from "./response-metadata.ts";
import type { ProviderAdapter, ProviderFetchEntry } from "./types.ts";

function endpoint(operation: "search" | "fetch", hasKey: boolean): string {
  // Discovery can precede several awaited requests. Recheck current consent so
  // key loss/logout during a call never silently downgrades to public access.
  const settings = readProviderPreferences().apis;
  if (settings?.keenable === false) throw new Error("Keenable is disabled in API settings.");
  if (!hasKey && (settings?.keenable !== true || settings.keenableKeyRequired)) {
    throw new Error("Keenable API key is unavailable and public/keyless access is not authorized. Use /pi-better-web-search login or explicitly enable public access with /web-search-api keenable.");
  }
  return `https://api.keenable.ai/v1/${operation}${hasKey ? "" : "/public"}`;
}

function pageEntry(url: string, item: unknown, key?: string): ProviderFetchEntry {
  if (item && typeof item === "object" && "error" in item && item.error) {
    const error = item.error;
    const code = typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : "fetch_failed";
    const message = typeof error === "object" && "message" in error && typeof error.message === "string" ? `: ${error.message}` : "";
    return { url, error: redactSecrets(`Keenable Fetch failed (${code})${message}`, [key]) };
  }
  if (!Value.Check(KEENABLE_PAGE_SCHEMA, item) || !item.url.trim() || !item.content?.trim()
      || ("status" in item && item.status !== "ok")) {
    return { url, error: "Keenable returned invalid page data for this URL" };
  }
  // Keep the requested URL for assignment and the final (redirected) URL in data.
  return { url, data: omitResponseMetadata(item, ["usage"]) };
}

export const keenableAdapter: ProviderAdapter = {
  family: "keenable",
  label: "Keenable",
  standalone: true,
  supportsSearch: true,
  supportsUrls: true,
  async search(_ctx, _model, query, signal, _onUpdate, { objective } = {}) {
    const data = await dedicatedRequest("keenable", hasKey => endpoint("search", hasKey), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, objective, mode: "pro", max_results: 10 }),
    }, signal);
    if (!Array.isArray(data.results) || !Value.Check(KEENABLE_SEARCH_SCHEMA, data)) {
      throw new Error("Keenable returned invalid search results");
    }
    return omitResponseMetadata(data, ["mode", "usage"]);
  },
  async fetch(_ctx, _model, urls, _query, signal) {
    // POST accepts each URL only once. Restore duplicate occurrences afterwards.
    const unique = [...new Set(urls)];
    const pages = new Map<string, ProviderFetchEntry>();
    let providerError: string | undefined;
    for (let start = 0; start < unique.length;) {
      const key = dedicatedKey("keenable");
      const batch = unique.slice(start, start + (key ? 20 : 10));
      start += batch.length;
      try {
        const data = await dedicatedRequest("keenable", hasKey => endpoint("fetch", hasKey), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ urls: batch, retrieval: { max_age_hours: 0 } }),
        }, signal);
        // Results are positional; an incomplete array could misattribute a redirect.
        if (!Array.isArray(data.results) || data.results.length !== batch.length) {
          throw new Error("Keenable Fetch expected one result per URL");
        }
        for (const [i, url] of batch.entries()) pages.set(url, pageEntry(url, data.results[i], key));
      } catch (error) {
        if (isAbortError(error, signal)) throw error;
        const message = errorMessage(error);
        // A common target error (e.g. all sites blocked) can fail the entire batch.
        if (!isKeenableTargetError(error)) {
          providerError = message;
          break;
        }
        for (const url of batch) pages.set(url, { url, error: message });
      }
    }
    const entries = urls.map(url => pages.get(url) ?? { url, error: providerError });
    return providerError ? { entries, providerError } : { entries };
  },
};
