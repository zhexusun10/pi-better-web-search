import assert from "node:assert/strict";
import test from "node:test";
import { CodemodeSandbox } from "@earendil-works/pi-codemode";
import { Value } from "typebox/value";
import { createWebSearchToolManager } from "../extensions/index.ts";
import { DEDICATED_INFO } from "../lib/dedicated-config.ts";
import { ADAPTERS } from "../lib/providers/index.ts";
import { createMockCtx, createMockPi, openaiResponsesModel, withEnv, withTempCache } from "./helpers.mjs";

const url = "https://example.org/doc";
const query = "example";
const objective = "Find the documentation";
const cases = [
  ["octen", { query }, { highlight: "hit" }, { status: "success", full_content: "body" }],
  ["perplexity", { query: [query, "docs"], extract_query: "topic" }, { snippet: "hit" }, { status: { type: "ok" }, highlights: "body" }],
  ["parallel", { objective, search_queries: [query] }, { excerpts: ["hit"] }, { full_content: "body" }],
  ["keenable", { query, objective }, { snippet: "hit" }, { content: "body" }],
  ["exa", { query, objective }, { highlights: ["hit"] }, { text: "body" }],
  ["deepseek", { query }, { snippet: "hit" }, { content: "body" }],
  ["query-only", { query }, { snippet: "hit" }],
];

// Run the registered tool in Pi's actual QuickJS runtime. Only transport and
// the query-only inference adapter are mocked; the schema and formatter are real.
for (const [provider, input, hit, page] of cases) {
  test(`Code Mode round-trips ${provider} results through tools.web_search`, async t => {
    const env = page ? { [DEDICATED_INFO[provider].env]: "test-key" } : {};
    await withTempCache(() => withEnv(env, async () => {
      const ctx = createMockCtx({ availableModels: page ? [] : [openaiResponsesModel()] });
      const pi = createMockPi();
      createWebSearchToolManager(pi).sync(ctx);
      const tool = pi.tools.get("web_search");
      assert.equal(!!tool.parameters.properties.urls, !!page);
      const search = { results: [{ url, ...hit }] };
      if (!page) t.mock.method(ADAPTERS.openai, "search", async () => search);
      t.mock.method(globalThis, "fetch", async target => {
        const data = new URL(target).pathname.includes("search") ? search
          : provider === "deepseek" ? { url, ...page } : { results: [{ url, ...page }] };
        return Response.json(provider === "octen" ? { code: 0, data } : data);
      });
      const sandbox = new CodemodeSandbox({ tools: [{
        name: tool.name, description: tool.description,
        inputSchema: tool.parameters, outputSchema: tool.outputSchema,
        execute: async (args, { signal }) => {
          assert.ok(Value.Check(tool.parameters, args));
          const result = await tool.execute("nested", args, signal, undefined, ctx);
          if (result.isError) throw new Error(result.content[0].text);
          assert.ok(Value.Check(tool.outputSchema, result.structuredContent));
          return result.structuredContent;
        },
      }] });
      t.after(() => sandbox.close());
      const args = page ? { ...input, urls: [url] } : input;
      const run = await sandbox.execute(`
        const result = await tools.web_search(${JSON.stringify(args)});
        return [result.search_status, result.search.results[0], result.fetched?.[0].data ?? null];
      `);
      assert.ok(run.ok, run.error?.message);
      assert.equal(run.value[0], "success");
      assert.deepEqual(run.value[1], search.results[0]);
      assert.equal(run.value[2] === null, !page);
      if (page) assert.ok(Object.values(run.value[2]).includes("body"));
    }));
  });
}
