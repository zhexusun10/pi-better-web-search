import { Value } from "typebox/value";
import { PERPLEXITY_PAGE_SCHEMA, PERPLEXITY_SEARCH_SCHEMA } from "../schema.ts";
import { timeoutMs } from "../attempt-timeout.ts";
import { dedicatedKey } from "../dedicated-config.ts";
import { redactSecrets } from "../redact.ts";
import { errorMessage, isAbortError } from "./http.ts";
import { dedicatedRequest } from "./dedicated-http.ts";
import { omitResponseMetadata } from "./response-metadata.ts";
import type { ProviderAdapter, ProviderFetchEntry } from "./types.ts";

// Tier 0 permits ten URLs per request. Larger batches depend on account tier.
const CONTEXT_BATCH_SIZE = 10;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function contextEntry(url: string, item: unknown, field: "markdown" | "highlights", key?: string): ProviderFetchEntry {
  if (!isRecord(item) || !isRecord(item.status) || typeof item.status.type !== "string") {
    return { url, error: "Perplexity Context returned no valid result for this URL" };
  }
  const status = item.status;
  if (status.type !== "ok") {
    const code = Number.isInteger(status.status_code) ? ` HTTP ${status.status_code}` : "";
    const detail = typeof status.message === "string" ? `: ${status.message}` : "";
    return { url, error: redactSecrets(`Perplexity Context failed (${status.type}${code})${detail}`, [key]) };
  }
  if (!Value.Check(PERPLEXITY_PAGE_SCHEMA, item)) {
    return { url, error: "Perplexity Context returned invalid page data for this URL" };
  }
  if (!item[field]?.trim()) {
    return { url, error: `Perplexity Context returned no ${field === "markdown" ? "Markdown" : "matching highlights"} for this URL` };
  }
  return { url, data: item };
}

/** Standard web search (pplx) and independent URL retrieval, without inference. */
export const perplexityAdapter: ProviderAdapter = {
  family: "perplexity",
  label: "Perplexity Search",
  standalone: true,
  supportsSearch: true,
  supportsUrls: true,
  async search(_ctx, _model, query, signal, _onUpdate, { searchQueries } = {}) {
    const data = await dedicatedRequest("perplexity", "https://api.perplexity.ai/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: searchQueries ?? query, search_type: "web",
        max_results: searchQueries && searchQueries.length > 1 ? 20 : 10,
      }),
    }, signal);
    if (!Array.isArray(data.results)) throw new Error("Perplexity Search returned no results array");
    if (!Value.Check(PERPLEXITY_SEARCH_SCHEMA, data)) throw new Error("Perplexity Search returned invalid search results");
    return omitResponseMetadata(data, ["id"]);
  },
  async fetch(_ctx, _model, urls, extractQuery, signal) {
    const field = extractQuery ? "highlights" : "markdown";
    const options = extractQuery
      ? { highlights: { query: extractQuery } }
      : { markdown: { inline_links: true } };
    // Context bills per URL. Fetch each exact URL once and restore occurrences.
    const unique = [...new Set(urls)];
    const pages = new Map<string, ProviderFetchEntry>();
    // Allow the API to return partial results before the local inactivity deadline.
    const timeout = Math.max(1000, Math.min(120000, Math.floor(timeoutMs() * 0.9)));
    for (let start = 0; start < unique.length; start += CONTEXT_BATCH_SIZE) {
      const batch = unique.slice(start, start + CONTEXT_BATCH_SIZE);
      const key = dedicatedKey("perplexity");
      try {
        const data = await dedicatedRequest("perplexity", "https://api.perplexity.ai/v1/context", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            urls: batch, formats: [field], ...options,
            max_age_seconds: 0, timeout_ms: timeout,
          }),
        }, signal);
        if (!Array.isArray(data.results)) throw new Error("Perplexity Context returned no results array");
        // url echoes the input exactly; metadata.source_url may follow a redirect.
        const results = data.results.filter(isRecord);
        for (const url of batch) {
          pages.set(url, contextEntry(url, results.find(item => item.url === url), field, key));
        }
      } catch (error) {
        if (isAbortError(error, signal) || !pages.size) throw error;
        const providerError = errorMessage(error);
        return { entries: urls.map(url => pages.get(url) ?? { url, error: providerError }), providerError };
      }
    }
    return { entries: urls.map(url => pages.get(url)!) };
  },
};
