import assert from "node:assert/strict";
import test from "node:test";
import piBetterWebSearch from "../extensions/index.ts";
import { getFetchCandidates, getSearchCandidates, resolveResolutionContext } from "../lib/candidates.ts";
import { DEDICATED_INFO, DEDICATED_PROVIDERS } from "../lib/dedicated-config.ts";
import { readProviderPreferences, writeProviderPreferences } from "../lib/preferences.ts";
import { buildWebSearchOutputSchema, buildWebSearchSchema } from "../lib/schema.ts";
import { runWebSearch } from "../lib/search.ts";
import { createMockCtx, createMockPi, deepseekModel, withEnv, withTempCache } from "./helpers.mjs";

const keys = Object.fromEntries(DEDICATED_PROVIDERS.map(id => [DEDICATED_INFO[id].env, `test-${id}`]));
const urls = ["https://example.com/doc"];
const inputs = {
  octen: { query: "question", urls },
  perplexity: { query: ["first", "second"], urls, extract_query: "topic" },
  parallel: { objective: "question", search_queries: ["example"], urls },
  keenable: { query: "question", objective: "rank official sources", urls },
  exa: { query: "question", objective: "rank official sources", urls },
};

function start() {
  const model = deepseekModel();
  const ctx = createMockCtx({ model, availableModels: [model] });
  ctx.hasUI = true;
  const pi = createMockPi();
  piBetterWebSearch(pi);
  const sync = () => pi.handlers.get("session_start")[0]({}, ctx);
  sync();
  const pick = async (phase, provider) => {
    ctx.ui.select = (_, choices) => {
      const label = provider ? DEDICATED_INFO[provider].name : "Auto";
      const matches = choices.filter(choice => choice.startsWith(`${label} —`));
      assert.equal(matches.length, 1, choices.join(", "));
      return matches[0];
    };
    await pi.commands.get("web-search-provider").handler(phase, ctx);
  };
  return { ctx, pi, sync, pick, tool: () => pi.tools.get("web_search") };
}

for (const [provider, args] of Object.entries(inputs)) {
  for (const phase of ["search", "fetch"]) {
    test(`${provider} pinned via ${phase} owns both schemas and both operations even on failure or key loss`, async t => {
      await withTempCache(() => withEnv(keys, async () => {
        const { ctx, pi, sync, pick, tool } = start();
        await pick(phase, provider);
        assert.equal(readProviderPreferences()[phase], provider);
        const options = { allowUrls: true, lockedProvider: provider };
        const pinned = tool();
        assert.deepEqual(pinned.parameters, buildWebSearchSchema(options));
        assert.deepEqual(pinned.outputSchema, buildWebSearchOutputSchema(options));
        const calls = [];
        t.mock.method(globalThis, "fetch", async url => {
          calls.push(new URL(url).hostname);
          return Response.json({ message: "unavailable" }, { status: 503 });
        });
        const result = await pinned.execute("call", args, undefined, undefined, ctx);
        assert.equal(result.isError, true);
        assert.deepEqual(result.details.attempts.map(a => [a.phase, a.provider]), [["search", provider], ["fetch", provider]]);
        assert.deepEqual(calls, Array(2).fill(new URL(DEDICATED_INFO[provider].baseUrl).hostname));

        delete process.env[DEDICATED_INFO[provider].env];
        sync();
        const unavailable = resolveResolutionContext(ctx);
        assert.equal(unavailable.lockedProvider, provider);
        assert.deepEqual(getSearchCandidates(unavailable), []);
        assert.deepEqual(getFetchCandidates(unavailable), []);
        assert.equal(pi.getActiveTools().includes("web_search"), false);
        const blocked = await pinned.execute("call", args, undefined, undefined, ctx);
        assert.match(blocked.details.error, /locked but unavailable/);
        assert.equal(calls.length, 2);
        await pick(phase === "search" ? "fetch" : "search");
        assert.equal(readProviderPreferences()[phase], undefined);
        assert.ok(pi.getActiveTools().includes("web_search"));
        assert.notEqual(resolveResolutionContext(ctx).lockedProvider, provider);
      }));
    });
  }
}

test("pinning Parallel overrides Perplexity's exclusive schema until Auto, even for just one failed URL", async t => {
  await withTempCache(() => withEnv({ ...keys, OCTEN_API_KEY: undefined }, async () => {
    const { ctx, pick, tool } = start();
    const automatic = tool();
    assert.ok(automatic.parameters.properties.extract_query);
    await pick("fetch", "parallel");
    const pinned = tool();
    assert.ok(pinned.parameters.properties.search_queries);
    assert.equal(pinned.parameters.properties.query, undefined);
    const calls = [];
    t.mock.method(globalThis, "fetch", async url => {
      calls.push(String(url));
      return Response.json({ results: [] });
    });
    const result = await pinned.execute("combined", inputs.parallel, undefined, undefined, ctx);
    assert.equal(result.structuredContent.search_status, "success");
    assert.match(result.structuredContent.fetched[0].error, /no page content/);
    assert.deepEqual(calls, ["https://api.parallel.ai/v1/search", "https://api.parallel.ai/v1/extract"]);
    await pick("search");
    assert.deepEqual(tool().parameters, automatic.parameters);
    assert.deepEqual(tool().outputSchema, automatic.outputSchema);
    assert.deepEqual(getFetchCandidates(resolveResolutionContext(ctx)).map(c => c.family), ["perplexity"]);
  }));
});

test("manual switches replace the old pin; unavailable or conflicting pins never send a request", async t => {
  await withTempCache(() => withEnv(keys, async () => {
    const { ctx, pick, tool } = start();
    const network = t.mock.method(globalThis, "fetch", () => assert.fail("unexpected network request"));
    await pick("search", "exa");
    const old = tool();
    await pick("fetch", "keenable");
    assert.deepEqual(readProviderPreferences(), { version: 1, fetch: "keenable" });
    assert.match((await old.execute("stale", { urls }, undefined, undefined, ctx)).details.error, /schema refreshes/);
    writeProviderPreferences({ version: 1, fetch: "keenable", apis: { keenable: false } });
    assert.match((await runWebSearch({ urls }, ctx)).details.error, /locked but unavailable/);
    writeProviderPreferences({ version: 1, search: "parallel", fetch: "exa" });
    assert.match((await runWebSearch({ urls }, ctx)).details.error, /Conflicting exclusive providers/);
    assert.deepEqual(getSearchCandidates(resolveResolutionContext(ctx)), []);
    assert.deepEqual(getFetchCandidates(resolveResolutionContext(ctx)), []);
    await pick("fetch");
    assert.deepEqual(readProviderPreferences(), { version: 1 });
    assert.equal(network.mock.callCount(), 0);
  }));
});
