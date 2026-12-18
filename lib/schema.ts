import { Type, type TSchema } from "typebox";
import type { LockedDedicatedProvider } from "./dedicated-config.ts";

export type { TSchema } from "typebox";

export const WEB_SEARCH_TOOL_NAME = "web_search";

// All input modes return the same envelope. Providers keep their own result
// shapes, and the output guard can omit fields to fit the character budget.
export const WEB_SEARCH_OUTPUT_SCHEMA = Type.Object({
  current_time: Type.Optional(Type.String()),
  searchStatus: Type.Optional(Type.Union([Type.Literal("success"), Type.Literal("failed")], {
    description: "Outcome of the search, even if truncated. Omitted for fetch-only calls. A successful provider may include search.error.",
  })),
  search: Type.Optional(Type.Object({
    // Dedicated APIs can return the same keys as model-backed searches with
    // different JSON types. Describe common values without coercing raw data.
    error: Type.Optional(Type.Unknown({ description: "Failure message when searchStatus is failed, otherwise provider data." })),
    answer: Type.Optional(Type.Unknown({ description: "Usually a text answer for model-backed searches." })),
    results: Type.Optional(Type.Unknown()),
    citations: Type.Optional(Type.Unknown()),
    searchQueries: Type.Optional(Type.Unknown({ description: "Queries issued by the provider, usually a list of strings." })),
    groundingMetadata: Type.Optional(Type.Unknown()),
    urlContextMetadata: Type.Optional(Type.Unknown()),
  }, { additionalProperties: true })),
  fetched: Type.Optional(Type.Array(Type.Object({
    url: Type.String(),
    data: Type.Optional(Type.Unknown()),
    error: Type.Optional(Type.String()),
  }))),
  truncated: Type.Optional(Type.Boolean({ description: "True when the output limit removed data." })),
});

const SEARCH_INTRO = "Search the live web and return the most relevant URLs and content.";
const SEARCH_PURPOSE = "Use for current information, fact-checking, and documentation lookup.";
const SEARCH_REFINEMENT = "If the evidence is insufficient or conflicting, refine the query and search again.";
export const WEB_SEARCH_DESCRIPTION = [
  SEARCH_INTRO,
  SEARCH_PURPOSE,
  "Search excerpts may lack context; fetch relevant pages when needed to verify important details and cite the source URLs used.",
  SEARCH_REFINEMENT,
].join(" ");
export const WEB_SEARCH_QUERY_ONLY_DESCRIPTION = [
  SEARCH_INTRO,
  SEARCH_PURPOSE,
  "Search excerpts may lack context; verify important details against original sources when possible and cite the source URLs used.",
  SEARCH_REFINEMENT,
].join(" ");
export const MAX_URLS = 20;
export const MAX_URL_LENGTH = 8192;
export const MAX_PARALLEL_SEARCH_QUERIES = 3;
export const OCTEN_MAX_QUERY_LENGTH = 500;
export const OCTEN_MAX_URL_LENGTH = 2048;

const OCTEN_WEB_SEARCH_DESCRIPTION = [
  "Search the live web for current information and return ranked URLs with relevant excerpts.",
  "Write one focused, self-contained question; replace pronouns and references with the actual names.",
  "If you already have the URL, fetch it directly. Read relevant pages when excerpts lack context, and cite the source URLs used.",
  "If evidence is missing or conflicting, target the specific gap with a refined query.",
].join(" ");

export const PARALLEL_SEARCH_DESCRIPTION =
  "Search the web and return result titles, URLs, and excerpts.";
export const PARALLEL_EXTRACT_DESCRIPTION =
  "Fetches content from the given URL, returning the content of the page, or if objective is provided, returns the content of the page that is most relevant to the objective. Use this to fetch content from any specific page on the web.";
export const PARALLEL_WEB_SEARCH_DESCRIPTION = [
  PARALLEL_SEARCH_DESCRIPTION,
  PARALLEL_EXTRACT_DESCRIPTION,
].join(" ");
export const PARALLEL_SEARCH_OBJECTIVE_DESCRIPTION =
  "Describe the search goal in a concise, standalone sentence. Name the key entity or topic.";
export const PARALLEL_EXTRACT_OBJECTIVE_DESCRIPTION =
  "Natural-language description of what to extract from the page. For example, information about a certain method or a class in a page. If not provided, the entire page is fetched.";
export const PARALLEL_OBJECTIVE_DESCRIPTION = [
  PARALLEL_SEARCH_OBJECTIVE_DESCRIPTION,
  PARALLEL_EXTRACT_OBJECTIVE_DESCRIPTION,
].join(" ");
export const PARALLEL_SEARCH_QUERIES_DESCRIPTION =
  "Provide 1-3 keyword queries of 3-6 words each. Include the key entity or topic in every query. For multiple queries, vary names, synonyms, or angles. Do not use sentences, instructions, or site: operators.";
export const PARALLEL_URLS_DESCRIPTION =
  "The URLs to fetch content from.";

const QUERY_STYLE = "Web search query. Prefer natural language describing the needed information; include relevant time scope and source preferences.";
const QUERY_DESCRIPTION = `${QUERY_STYLE} Providing query triggers a web search.`;
const QUERY_WITH_URLS_DESCRIPTION =
  `${QUERY_STYLE} Providing query triggers a separate web search, even when urls are supplied. Omit it when only fetching the supplied URLs.`;
const URLS_DESCRIPTION =
  "HTTP/HTTPS URLs to fetch (1-20). Can be used alone without query to read known pages or verify search results. Providing query as well also triggers a separate web search.";

export interface WebSearchSchemaOptions {
  allowUrls: boolean;
  lockedProvider?: LockedDedicatedProvider;
}

/**
 * Build the model-facing schema. Exclusive routes have their own contract;
 * otherwise query is required only when URL fetch is unavailable. Enforce
 * "at least one operation" at runtime instead of using a top-level anyOf.
 */
export function buildWebSearchSchema({ allowUrls, lockedProvider }: WebSearchSchemaOptions): TSchema {
  if (lockedProvider === "parallel") {
    return Type.Object({
      objective: Type.Optional(Type.String({ minLength: 1, description: PARALLEL_OBJECTIVE_DESCRIPTION })),
      search_queries: Type.Optional(
        Type.Array(Type.String({ minLength: 1 }), {
          minItems: 1,
          maxItems: MAX_PARALLEL_SEARCH_QUERIES,
          description: PARALLEL_SEARCH_QUERIES_DESCRIPTION,
        }),
      ),
      urls: Type.Optional(
        Type.Array(Type.String({ minLength: 1, maxLength: MAX_URL_LENGTH }), {
          minItems: 1,
          maxItems: MAX_URLS,
          description: PARALLEL_URLS_DESCRIPTION,
        }),
      ),
    }, { additionalProperties: false });
  }

  if (lockedProvider === "octen") {
    return Type.Object({
      query: Type.Optional(Type.String({
        minLength: 1,
        maxLength: OCTEN_MAX_QUERY_LENGTH,
        description: "One focused web search question. Name the key entities and include relevant dates or versions. Use site:<domain>, before:YYYY-MM-DD, or after:YYYY-MM-DD only when a source or date restriction is needed. Omit query to only fetch the supplied URLs.",
      })),
      urls: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: OCTEN_MAX_URL_LENGTH }), {
        minItems: 1,
        maxItems: MAX_URLS,
        description: "HTTP/HTTPS URLs to read directly. Use urls alone for page content; providing query also runs a separate web search.",
      })),
      extract_query: Type.Optional(Type.String({
        minLength: 1,
        maxLength: OCTEN_MAX_QUERY_LENGTH,
        description: "Omit by default to read the full page. Set with urls only when the user explicitly asks for excerpts on a specific topic. Returns excerpts instead of full page content and does not trigger a web search.",
      })),
    }, { additionalProperties: false });
  }

  if (!allowUrls) {
    return Type.Object({
      query: Type.String({ minLength: 1, description: QUERY_DESCRIPTION }),
    }, { additionalProperties: false });
  }

  return Type.Object({
    query: Type.Optional(Type.String({ minLength: 1, description: QUERY_WITH_URLS_DESCRIPTION })),
    urls: Type.Optional(
      Type.Array(Type.String({ minLength: 1, maxLength: MAX_URL_LENGTH }), {
        minItems: 1,
        maxItems: MAX_URLS,
        description: URLS_DESCRIPTION,
      }),
    ),
  }, { additionalProperties: false });
}

/** Keep usage guidance aligned with the capabilities exposed in the schema. */
export function buildWebSearchToolDescription({ allowUrls, lockedProvider }: WebSearchSchemaOptions): string {
  if (lockedProvider === "parallel") return PARALLEL_WEB_SEARCH_DESCRIPTION;
  if (lockedProvider === "octen") return OCTEN_WEB_SEARCH_DESCRIPTION;
  return allowUrls ? WEB_SEARCH_DESCRIPTION : WEB_SEARCH_QUERY_ONLY_DESCRIPTION;
}
