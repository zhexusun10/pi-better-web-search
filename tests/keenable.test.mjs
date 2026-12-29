import assert from "node:assert/strict";
import test from "node:test";
import { Value } from "typebox/value";
import piBetterWebSearch from "../extensions/index.ts";
import { getFetchCandidates, getSearchCandidates, getSelectableProviders, resolveResolutionContext } from "../lib/candidates.ts";
import { readProviderPreferences, writeProviderPreferences } from "../lib/preferences.ts";
import { keenableAdapter } from "../lib/providers/keenable.ts";
import { buildWebSearchOutputSchema, buildWebSearchSchema } from "../lib/schema.ts";
import { parseWebSearchInput, runWebSearch } from "../lib/search.ts";
import { createMockCtx, createMockPi, withEnv, withTempCache } from "./helpers.mjs";

const key = "unit-test-keenable-key";
const options = { lockedProvider: "keenable", allowUrls: true };
const urls = Array.from({ length: 20 }, (_, i) => `https://example.com/${i}`);
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const withKey = fn => withTempCache(() => withEnv({ KEENABLE_API_KEY: key, EXA_API_KEY: "test-exa" }, fn));

test("Keenable objective is optional, search-only, and limited by Unicode code points", () => {
  const schema = buildWebSearchSchema(options);
  assert.match(schema.properties.query.description, /ideal page.*not just keywords/i);
  const guidance = schema.properties.objective.description;
  assert.match(guidance, /always provide with query/i);
  assert.match(guidance, /2-3 sentences.*context.*remaining gaps/i);
  assert.match(guidance, /never guess/i);
  assert.match(guidance, /ranking only/i);
  const objective = "🌐".repeat(1000);
  assert.equal(Value.Check(schema, { query: "q", objective }), true);
  assert.equal(Value.Check(schema, { query: "q", objective: objective + "x" }), false);
  assert.equal(parseWebSearchInput({ query: " q ", objective: ` ${objective} ` }, options).objective, objective);
  for (const input of [
    { objective }, { urls, objective }, { query: " ", urls }, { query: "q", objective: " " },
    { query: "q", objective: 42 }, { query: "q", objective: objective + "x" },
    { query: "q", search_queries: ["q"] }, { urls, extract_query: "focus" }, { urls, prompt: "summarize" },
  ]) assert.equal(parseWebSearchInput(input, options).ok, false);
  for (const input of [{ query: "q" }, { urls }, { query: "q", objective, urls }]) {
    assert.equal(parseWebSearchInput(input, options).ok, true);
  }
});

test("exclusive Keenable never retries on other providers and rejects stale schemas before HTTP", async t => {
  await withKey(async () => {
    writeProviderPreferences({ version: 1, search: "deepseek", fetch: "deepseek" });
    const calls = [];
    t.mock.method(globalThis, "fetch", async url => {
      calls.push(String(url));
      return json({ message: "unavailable" }, 503);
    });
    const args = { query: "q", objective: "Use primary sources.", urls };
    const ctx = createMockCtx();
    const result = await runWebSearch(args, ctx, undefined, undefined, options);
    assert.equal(result.isError, true);
    assert.deepEqual(calls, ["https://api.keenable.ai/v1/search", "https://api.keenable.ai/v1/fetch"]);
    delete process.env.KEENABLE_API_KEY;
    const stale = await runWebSearch(args, ctx, undefined, undefined, options);
    assert.match(stale.details.error, /schema refreshes/);
    assert.equal(calls.length, 2);
  });
});

test("Keenable POST preserves redirects, duplicates and page errors without leaking a rotated key", async t => {
  await withKey(async () => {
    const requested = [urls[1], urls[0], urls[1], urls[2]];
    const redirected = { url: "https://example.org/final", status: "ok", content: "markdown", total_chars: 8, stale: true };
    const calls = [];
    t.mock.method(globalThis, "fetch", async (_, init) => {
      calls.push(JSON.parse(init.body));
      process.env.KEENABLE_API_KEY = "replacement-key";
      return json({ status: "partial", results: [
        { ...redirected, usage: { credits: 1 } },
        { url: urls[0], status: "failed", error: { code: "target_timeout", status: 504, message: `echo ${key}` } },
        { url: urls[2], content: 42 },
      ] });
    });
    const result = await runWebSearch({ urls: requested }, createMockCtx());
    assert.deepEqual(calls, [{ urls: [urls[1], urls[0], urls[2]], retrieval: { max_age_hours: 0 } }]);
    assert.deepEqual(result.details.attempts, []);
    assert.equal(Value.Check(buildWebSearchOutputSchema(options), result.structuredContent), true);
    const { fetched } = result.structuredContent;
    assert.deepEqual(fetched.map(page => page.url), requested);
    assert.deepEqual(fetched[0].data, redirected);
    assert.deepEqual(fetched[0], fetched[2]);
    assert.match(fetched[1].error, /target_timeout.*\[REDACTED\]/);
    assert.match(fetched[3].error, /invalid page/);
    assert.equal(JSON.stringify(result).includes(key), false);
  });
});

test("Keenable public target failures do not back off the next batch or a later search", async t => {
  await withTempCache(async () => {
    writeProviderPreferences({ version: 1, apis: { keenable: true } });
    const calls = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push([new URL(url).pathname, body.urls]);
      if (calls.length === 1) return json({ code: "target_rate_limited" }, 429, { "Retry-After": "60" });
      return json({ results: (body.urls ?? []).map(url => ({ url, status: "ok", content: "page", stale: false })) });
    });
    const result = await runWebSearch({ urls }, createMockCtx());
    assert.deepEqual(result.details.attempts, []);
    assert.equal(result.details.fetchedCount, 10);
    assert.equal(result.structuredContent.fetched[10].data.stale, false);
    assert.match(result.structuredContent.fetched[0].error, /target_rate_limited/);
    assert.equal((await runWebSearch({ query: "q" }, createMockCtx())).isError, undefined);
    assert.deepEqual(calls, [
      ["/v1/fetch/public", urls.slice(0, 10)], ["/v1/fetch/public", urls.slice(10)], ["/v1/search/public", undefined],
    ]);
  });
});

test("Perplexity never falls back to Keenable, even with a cached Keenable success", async t => {
  await withKey(async () => {
    const ctx = createMockCtx({ model: undefined, availableModels: [] });
    const calls = [];
    t.mock.method(globalThis, "fetch", async url => {
      calls.push(new URL(url).hostname);
      return calls.length <= 2 ? json({ results: [{ url: urls[0], content: "page" }] }) : json({}, 503);
    });
    const args = { query: "q", urls: [urls[0]] };
    assert.equal((await runWebSearch(args, ctx)).isError, undefined);
    await withEnv({ PERPLEXITY_API_KEY: "test-perplexity" }, async () => {
      const resolution = resolveResolutionContext(ctx);
      assert.equal(resolution.lockedProvider, "perplexity");
      for (const list of [getSearchCandidates(resolution), getFetchCandidates(resolution), getSelectableProviders(resolution, "search")]) {
        assert.deepEqual(list.map(c => c.family), ["perplexity"]);
      }
      assert.equal((await runWebSearch(args, ctx)).isError, true);
      assert.deepEqual(calls, ["api.keenable.ai", "api.keenable.ai", "api.perplexity.ai", "api.perplexity.ai"]);
    });
  });
});

for (const phase of ["search", "fetch"]) {
  test(`selecting Keenable for ${phase} switches both phases, preserves page failures and allows Auto reset`, async t => {
    await withKey(() => withEnv({ PERPLEXITY_API_KEY: "test-perplexity" }, async () => {
      const ctx = createMockCtx();
      ctx.hasUI = true;
      const other = phase === "search" ? "fetch" : "search";
      const initial = { version: 1, [other]: "perplexity" };
      writeProviderPreferences(initial);
      const pi = createMockPi();
      piBetterWebSearch(pi);
      pi.handlers.get("session_start")[0]({}, ctx);
      const tool = () => pi.tools.get("web_search");
      const command = pi.commands.get("web-search-provider");
      assert.equal(tool().parameters.properties.objective, undefined);
      ctx.ui.select = async (_, choices) => choices.find(choice => /Keenable.*no fallback/.test(choice));
      await command.handler(phase, ctx);
      assert.deepEqual(Object.keys(tool().parameters.properties), ["query", "objective", "urls"]);
      const calls = [];
      t.mock.method(globalThis, "fetch", async (url, init) => {
        calls.push(String(url));
        if (String(url).endsWith("/search")) {
          assert.equal(JSON.parse(init.body).objective, "Official sources.");
          return json({ results: [] });
        }
        return json({ status: "partial", results: [
          { url: urls[0], content: "preserved" },
          { url: urls[1], status: "failed", error: { code: "target_unreachable" } },
        ] });
      });
      const args = { query: "q", objective: "Official sources.", urls: urls.slice(0, 2) };
      const result = await tool().execute("call", args, undefined, undefined, ctx);
      assert.equal(result.structuredContent.search_status, "success");
      assert.equal(result.structuredContent.fetched[0].data.content, "preserved");
      assert.match(result.structuredContent.fetched[1].error, /target_unreachable/);
      assert.deepEqual(calls, ["https://api.keenable.ai/v1/search", "https://api.keenable.ai/v1/fetch"]);
      ctx.ui.select = async (_, choices) => choices.find(choice => choice.startsWith("Auto"));
      await command.handler(phase, ctx);
      assert.equal(tool().parameters.properties.objective, undefined);
      assert.deepEqual(readProviderPreferences(), { version: 1 });
      assert.ok(tool().parameters.properties.extract_query);
    }));
  });
}

test("Keenable keyed POST sends 20 URLs once and rejects a misaligned response", async t => {
  await withKey(async () => {
    const batches = [];
    t.mock.method(globalThis, "fetch", async (_, init) => {
      batches.push(JSON.parse(init.body).urls);
      return json({ results: [{ url: urls[1], content: "wrong position" }] });
    });
    const result = await keenableAdapter.fetch(createMockCtx(), null, urls);
    assert.deepEqual(batches, [urls]);
    assert.match(result.providerError, /one result per URL/);
    assert.ok(result.entries.every(entry => entry.error && !entry.data));
  });
});
