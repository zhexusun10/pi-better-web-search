import { Type, type TSchema } from "typebox";
import type { LockedDedicatedProvider } from "./dedicated-config.ts";

export type { TSchema } from "typebox";

export const WEB_SEARCH_TOOL_NAME = "web_search";

// The output guard may omit entire branches, but keeps URLs intact on retained entries.
function outputSchema<Search extends TSchema, Page extends TSchema>(search: Search, page: Page) {
  return Type.Object({
    current_time: Type.Optional(Type.String()),
    search_status: Type.Optional(Type.Union([Type.Literal("success"), Type.Literal("failed")], {
      description: "Search outcome, omitted for URL-only calls",
    })),
    search: Type.Optional(search),
    fetched: Type.Optional(Type.Array(Type.Object({
      url: Type.String(),
      data: Type.Optional(page),
      error: Type.Optional(Type.String()),
    }))),
    truncated: Type.Optional(Type.Boolean({ description: "True if output was shortened to fit the size limit" })),
  }, { additionalProperties: false });
}

// Normal routes can mix flat API results with native search blocks. Leave
// objects open so provider metadata survives without an index signature in Pi.
const optionalText = Type.Optional(Type.Union([Type.String(), Type.Null()]));
const sourceFields = { title: optionalText, url: Type.Optional(Type.String()) };
const source = Type.Object(sourceFields);
const commonResult = Type.Object({
  ...sourceFields,
  snippet: optionalText,
  content: Type.Optional(Type.Union([Type.String(), Type.Array(source), Type.Null()], {
    description: "Page text or a list of sources",
  })),
  action: Type.Optional(Type.Object({ sources: Type.Optional(Type.Array(source)) })),
  web: Type.Optional(Type.Object({ title: optionalText, uri: Type.Optional(Type.String()) })),
});
export const COMMON_SEARCH_SCHEMA = Type.Object({
  answer: optionalText,
  results: Type.Optional(Type.Array(commonResult, { description: "Ranked pages or native search blocks" })),
  citations: Type.Optional(Type.Array(Type.Object({
    ...sourceFields,
    url_citation: Type.Optional(source),
  }))),
  error: Type.Optional(Type.Union([Type.String(), Type.Object({ message: optionalText }), Type.Null()])),
});
export const COMMON_PAGE_SCHEMA = Type.Union([
  Type.Object({ ...sourceFields, answer: optionalText, content: optionalText }),
  Type.Null(),
]);
export const WEB_SEARCH_OUTPUT_SCHEMA = outputSchema(COMMON_SEARCH_SCHEMA, COMMON_PAGE_SCHEMA);

// Without URL fetching, a failed search rejects instead of returning a partial result.
const QUERY_ONLY_OUTPUT_SCHEMA = Type.Object({
  current_time: WEB_SEARCH_OUTPUT_SCHEMA.properties.current_time,
  search: WEB_SEARCH_OUTPUT_SCHEMA.properties.search,
  search_status: Type.Literal("success"),
  truncated: WEB_SEARCH_OUTPUT_SCHEMA.properties.truncated,
}, { additionalProperties: false });

// Context highlights are a single passage string, not an array like Exa's.
export const PERPLEXITY_SEARCH_SCHEMA = Type.Object({
  results: Type.Optional(Type.Array(Type.Object({
    url: Type.String(),
    title: Type.Optional(Type.String()),
    snippet: Type.Optional(Type.String()),
    date: optionalText,
    last_updated: optionalText,
  }))),
  server_time: optionalText,
  error: Type.Optional(Type.String()),
});
export const PERPLEXITY_PAGE_SCHEMA = Type.Object({
  url: Type.String(),
  markdown: Type.Optional(Type.String()),
  highlights: Type.Optional(Type.String()),
  metadata: Type.Optional(Type.Object({
    source_url: Type.Optional(Type.String()),
    title: Type.Optional(Type.String()),
    author: Type.Optional(Type.String()),
    published_date: Type.Optional(Type.String()),
    fetched_at: Type.Optional(Type.String()),
    last_modified: Type.Optional(Type.String()),
    origin: Type.Optional(Type.String()),
  })),
  status: Type.Optional(Type.Object({
    type: Type.Optional(Type.String()),
    status_code: Type.Optional(Type.Integer()),
  })),
});

const exaSource = {
  url: Type.String(),
  id: Type.Optional(Type.String()),
  title: optionalText,
  publishedDate: optionalText,
  author: optionalText,
};
export const EXA_SEARCH_SCHEMA = Type.Object({
  results: Type.Optional(Type.Array(Type.Object({
    ...exaSource,
    score: Type.Optional(Type.Number()),
    highlights: Type.Optional(Type.Array(Type.String())),
  }))),
  notices: Type.Optional(Type.Array(Type.Object({
    tag: Type.Optional(Type.String()),
    code: Type.Optional(Type.String()),
    message: Type.Optional(Type.String()),
  }))),
  error: Type.Optional(Type.Union([Type.String(), Type.Object({ message: optionalText }), Type.Null()])),
});
export const EXA_PAGE_SCHEMA = Type.Object({
  ...exaSource,
  text: Type.Optional(Type.String()),
});
const EXA_OUTPUT_SCHEMA = outputSchema(EXA_SEARCH_SCHEMA, EXA_PAGE_SCHEMA);

const keenableSource = {
  url: Type.String(),
  title: Type.Optional(Type.String()),
  published_at: Type.Optional(Type.String()),
};
export const KEENABLE_SEARCH_SCHEMA = Type.Object({
  query: Type.Optional(Type.String()),
  results: Type.Optional(Type.Array(Type.Object({
    ...keenableSource,
    snippet: Type.Optional(Type.String()),
    acquired_at: Type.Optional(Type.String()),
  }))),
  error: Type.Optional(Type.String()),
});
export const KEENABLE_PAGE_SCHEMA = Type.Object({
  ...keenableSource,
  content: Type.Optional(Type.String()),
  stale: Type.Optional(Type.Boolean({
    description: "True if a live read failed and an older indexed copy was returned.",
  })),
  author: Type.Optional(Type.String()),
  truncated: Type.Optional(Type.Boolean()),
  total_chars: Type.Optional(Type.Integer()),
});
const KEENABLE_OUTPUT_SCHEMA = outputSchema(KEENABLE_SEARCH_SCHEMA, KEENABLE_PAGE_SCHEMA);

const octenContent = {
  title: Type.Optional(Type.String()),
  full_content: Type.Optional(Type.String()),
  time_published: Type.Optional(Type.String()),
  time_last_crawled: Type.Optional(Type.String()),
};
const OCTEN_OUTPUT_SCHEMA = outputSchema(Type.Object({
  results: Type.Optional(Type.Array(Type.Object({
    url: Type.String(),
    ...octenContent,
    authors: Type.Optional(Type.String()),
    highlight: Type.Optional(Type.String()),
  }, { additionalProperties: false }))),
  error: Type.Optional(Type.String()),
}, { additionalProperties: false }), Type.Object({
  ...octenContent,
  highlights: Type.Optional(Type.Array(Type.String())),
}, { additionalProperties: false }));

// Parallel preserves additional provider fields. Nullable metadata is distinct
// from a field omitted by the output guard.
const parallelResult = {
  url: Type.String(),
  title: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  publish_date: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  excerpts: Type.Optional(Type.Array(Type.String())),
};
export const PARALLEL_SEARCH_SCHEMA = Type.Object({
  results: Type.Optional(Type.Array(Type.Object(parallelResult))),
  error: Type.Optional(Type.String()),
});
export const PARALLEL_PAGE_SCHEMA = Type.Object({
  ...parallelResult,
  full_content: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  acquired_at: Type.Optional(Type.Union([Type.String(), Type.Null()])),
});
const PARALLEL_OUTPUT_SCHEMA = outputSchema(PARALLEL_SEARCH_SCHEMA, PARALLEL_PAGE_SCHEMA);

const EXCLUSIVE_OUTPUT_SCHEMAS = {
  octen: OCTEN_OUTPUT_SCHEMA,
  perplexity: outputSchema(PERPLEXITY_SEARCH_SCHEMA, PERPLEXITY_PAGE_SCHEMA),
  parallel: PARALLEL_OUTPUT_SCHEMA,
  keenable: KEENABLE_OUTPUT_SCHEMA,
  exa: EXA_OUTPUT_SCHEMA,
} satisfies Record<LockedDedicatedProvider, TSchema>;

export function buildWebSearchOutputSchema({ allowUrls, lockedProvider }: WebSearchSchemaOptions): TSchema {
  if (lockedProvider) return EXCLUSIVE_OUTPUT_SCHEMAS[lockedProvider];
  return allowUrls ? WEB_SEARCH_OUTPUT_SCHEMA : QUERY_ONLY_OUTPUT_SCHEMA;
}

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
export const PERPLEXITY_MAX_QUERIES = 5;
export const PERPLEXITY_MAX_QUERY_BYTES = 8192;
export const PERPLEXITY_MAX_EXTRACT_QUERY_LENGTH = 1024;
export const EXA_MAX_OBJECTIVE_LENGTH = 4096;
export const EXA_MAX_URL_LENGTH = 2048;
export const KEENABLE_MAX_OBJECTIVE_LENGTH = 1000;
export const OCTEN_MAX_QUERY_LENGTH = 1000;
export const OCTEN_MAX_EXTRACT_QUERY_LENGTH = 500;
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
  "Search: standalone goal, required with search_queries.";
export const PARALLEL_EXTRACT_OBJECTIVE_DESCRIPTION =
  "Fetch: optional focus.";
export const PARALLEL_OBJECTIVE_DESCRIPTION = [
  PARALLEL_SEARCH_OBJECTIVE_DESCRIPTION,
  PARALLEL_EXTRACT_OBJECTIVE_DESCRIPTION,
].join(" ");
export const PARALLEL_SEARCH_QUERIES_DESCRIPTION =
  "3-6 keywords per query. Name the topic in each; vary angles. No sentences, instructions or site: operators.";
export const PARALLEL_URLS_DESCRIPTION =
  "HTTP/HTTPS URLs. Omit objective for full pages.";

// SearchRequest.objective: https://docs.keenable.ai/api-reference/openapi.json
const KEENABLE_OBJECTIVE_DESCRIPTION =
  "Always provide with query. In 2-3 sentences, describe the task context, evidence needed, preferred sources and remaining gaps. Never guess or share private data. For ranking only.";

const QUERY_DESCRIPTION =
  "Prefer natural language with relevant time scope and source preferences.";
const URLS_DESCRIPTION =
  "HTTP/HTTPS URLs to fetch. Use alone or add query for a separate web search.";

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

  if (lockedProvider === "perplexity") {
    const query = Type.String({ minLength: 1, maxLength: PERPLEXITY_MAX_QUERY_BYTES });
    return Type.Object({
      query: Type.Optional(Type.Union([
        query, Type.Array(query, { minItems: 1, maxItems: PERPLEXITY_MAX_QUERIES }),
      ], {
        description: "One focused search query or up to five complementary queries about the same topic. Include relevant dates, versions and source preferences. Each query is limited to 8192 UTF-8 bytes.",
      })),
      urls: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: MAX_URL_LENGTH }), {
        minItems: 1, maxItems: MAX_URLS, description: URLS_DESCRIPTION,
      })),
      extract_query: Type.Optional(Type.String({
        minLength: 1, maxLength: PERPLEXITY_MAX_EXTRACT_QUERY_LENGTH,
        description: "Topic for extracting relevant passages from the supplied URLs. Omit for full Markdown pages. Requires urls. Does not trigger a web search.",
      })),
    }, { additionalProperties: false });
  }

  if (lockedProvider === "octen") {
    return Type.Object({
      query: Type.Optional(Type.String({
        minLength: 1,
        maxLength: OCTEN_MAX_QUERY_LENGTH,
        description: "Include relevant dates or versions. Optional filters: site:<domain>, before:YYYY-MM-DD, after:YYYY-MM-DD.",
      })),
      urls: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: OCTEN_MAX_URL_LENGTH }), {
        minItems: 1,
        maxItems: MAX_URLS,
        description: URLS_DESCRIPTION,
      })),
      extract_query: Type.Optional(Type.String({
        minLength: 1,
        maxLength: OCTEN_MAX_EXTRACT_QUERY_LENGTH,
        description: "Topic for explicitly requested excerpts. Requires urls. Omit for full pages. Does not search.",
      })),
    }, { additionalProperties: false });
  }

  if (lockedProvider === "exa") {
    return Type.Object({
      query: Type.Optional(Type.String({
        minLength: 1, description: "What to retrieve, in natural language. Include relevant dates or versions. Requires objective.",
      })),
      objective: Type.Optional(Type.String({
        minLength: 1, maxLength: EXA_MAX_OBJECTIVE_LENGTH,
        description: "Goal for this search turn; say which documents should rank first, which should be excluded, and what specific facts or figures to pull from them.",
      })),
      urls: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: EXA_MAX_URL_LENGTH }), {
        minItems: 1, maxItems: MAX_URLS,
        description: "HTTP/HTTPS URLs for full text. Use alone or add both query and objective for a separate search.",
      })),
    }, { additionalProperties: false });
  }

  if (lockedProvider === "keenable") {
    return Type.Object({
      query: Type.Optional(Type.String({
        minLength: 1, description: "Describe the ideal page in natural language, not just keywords. Include all essential search terms.",
      })),
      objective: Type.Optional(Type.String({
        minLength: 1, maxLength: KEENABLE_MAX_OBJECTIVE_LENGTH,
        description: KEENABLE_OBJECTIVE_DESCRIPTION,
      })),
      urls: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: MAX_URL_LENGTH }), {
        minItems: 1, maxItems: MAX_URLS, description: URLS_DESCRIPTION,
      })),
    }, { additionalProperties: false });
  }

  if (!allowUrls) {
    return Type.Object({
      query: Type.String({ minLength: 1, description: QUERY_DESCRIPTION }),
    }, { additionalProperties: false });
  }

  return Type.Object({
    query: Type.Optional(Type.String({ minLength: 1, description: QUERY_DESCRIPTION })),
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
  if (lockedProvider) return WEB_SEARCH_DESCRIPTION;
  return allowUrls ? WEB_SEARCH_DESCRIPTION : WEB_SEARCH_QUERY_ONLY_DESCRIPTION;
}
