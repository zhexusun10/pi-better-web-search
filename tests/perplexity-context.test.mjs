import assert from "node:assert/strict";
import test from "node:test";
import { Value } from "typebox/value";
import { perplexityAdapter } from "../lib/providers/perplexity.ts";
import { buildWebSearchOutputSchema, buildWebSearchSchema, buildWebSearchToolDescription, WEB_SEARCH_DESCRIPTION } from "../lib/schema.ts";
import { parseWebSearchInput, runWebSearch } from "../lib/search.ts";
import { createMockCtx, withEnv, withTempCache } from "./helpers.mjs";

const key = "test-perplexity-context-secret";
const endpoint = "https://api.perplexity.ai/v1/context";
const options = { allowUrls: true, lockedProvider: "perplexity" };
const outputSchema = buildWebSearchOutputSchema(options);
const ctx = () => createMockCtx({ model: undefined, availableModels: [] });
const urls = Array.from({ length: 20 }, (_, i) => `https://example.org/page?id=${i}`);
const page = url => ({
  url, status: { type: "ok", status_code: 200 }, markdown: "# Docs\n[Source](https://example.org/)",
  metadata: { source_url: `${url}&redirected=1`, title: "Docs", origin: "live", fetched_at: "2026-12-22T12:00:00Z", "og:tag": ["a", "b"] },
});
const withKey = (fn, env = {}) => withTempCache(() => withEnv({ PERPLEXITY_API_KEY: key, ...env }, fn));

test("Perplexity bounds each search in UTF-8 bytes and extract_query in Unicode characters before HTTP", async t => {
  const schema = buildWebSearchSchema(options);
  assert.equal(buildWebSearchToolDescription(options), WEB_SEARCH_DESCRIPTION);
  const max = "🌐".repeat(2048);
  const topic = "🌐".repeat(1024);
  for (const input of [{ query: max }, { query: [max, "2", "3", "4", "5"] }, { urls, extract_query: topic }]) {
    assert.ok(Value.Check(schema, input));
    assert.ok(parseWebSearchInput(input, options).ok);
  }
  assert.equal(parseWebSearchInput({ query: ["one"] }).ok, false);
  await withKey(async () => {
    const network = t.mock.method(globalThis, "fetch", () => assert.fail("invalid input reached HTTP"));
    for (const input of [
      { query: [] }, { query: Array(6).fill("q") }, { query: [1] }, { query: ["  "] },
      { query: max + "x" }, { query: ["ok", max + "x"] }, { query: "q", extract_query: "topic" },
      { urls, extract_query: topic + "x" }, { urls, extract_query: "  " }, { query: "q", search_type: "fast" },
    ]) {
      assert.equal((await runWebSearch(input, ctx())).isError, true);
    }
    assert.equal(network.mock.callCount(), 0);
  });
});

test("Perplexity sends one multi-query search and a separate focused Context request", async t => {
  await withKey(async () => {
    const calls = [];
    const hits = [{ url: urls[0], title: "Docs", snippet: "source", date: null, last_updated: "2026-12-01" }];
    const passages = { url: urls[0], status: { type: "ok" }, highlights: "relevant passage" };
    t.mock.method(globalThis, "fetch", async (url, init) => {
      calls.push([String(url), JSON.parse(init.body)]);
      return Response.json(String(url) === endpoint ? { results: [passages] } : { results: hits, id: "omit" });
    });
    const result = await runWebSearch({ query: [" first ", "second"], urls: [urls[0]], extract_query: " focus " }, ctx());
    assert.deepEqual(calls, [
      ["https://api.perplexity.ai/search", { query: ["first", "second"], search_type: "web", max_results: 20 }],
      [endpoint, { urls: [urls[0]], formats: ["highlights"], highlights: { query: "focus" }, max_age_seconds: 0, timeout_ms: 54000 }],
    ]);
    assert.ok(Value.Check(outputSchema, result.structuredContent));
    assert.deepEqual(result.structuredContent.search, { results: hits });
    assert.deepEqual(result.structuredContent.fetched[0].data, passages);
    calls.length = 0;
    await runWebSearch({ query: ["one"] }, ctx());
    assert.deepEqual(calls, [["https://api.perplexity.ai/search", { query: ["one"], search_type: "web", max_results: 10 }]]);
  }, { PI_BETTER_WEB_SEARCH_TIMEOUT_MS: "60000" });
});

test("extract_query alone with URLs never searches or substitutes Markdown for absent highlights", async t => {
  await withKey(async () => {
    const calls = [];
    t.mock.method(globalThis, "fetch", async url => {
      calls.push(String(url));
      return Response.json({ results: [
        { url: urls[0], status: { type: "ok" }, highlights: "passage" },
        page(urls[1]), { url: urls[2], status: { type: "ok" }, highlights: ["invalid"] },
      ] });
    });
    const result = await runWebSearch({ urls: urls.slice(0, 3), extract_query: "topic" }, ctx());
    assert.deepEqual(calls, [endpoint]);
    assert.equal(result.structuredContent.search_status, undefined);
    assert.equal(result.structuredContent.fetched[0].data.highlights, "passage");
    assert.match(result.structuredContent.fetched[1].error, /no matching highlights/);
    assert.match(result.structuredContent.fetched[2].error, /invalid page/);
  });
});

test("Perplexity Context fetches live Markdown without a search, deduplicates across batches and preserves metadata", async t => {
  await withKey(async () => {
    const batches = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
      assert.equal(String(url), endpoint);
      assert.equal(init.method, "POST");
      assert.equal(init.headers.get("Authorization"), `Bearer ${key}`);
      assert.equal(init.headers.get("Content-Type"), "application/json");
      const body = JSON.parse(init.body);
      assert.deepEqual(body, {
        urls: body.urls, formats: ["markdown"], markdown: { inline_links: true }, max_age_seconds: 0, timeout_ms: 27000,
      });
      batches.push(body.urls);
      return Response.json({ request_id: "request", usage: { fetched_urls: body.urls.length }, results: body.urls.map(page) });
    });
    const requested = [...urls.slice(0, 19), urls[0]];
    const result = await runWebSearch({ urls: requested }, ctx());
    assert.deepEqual(batches, [urls.slice(0, 10), urls.slice(10, 19)]);
    assert.deepEqual(result.details.routes, [{ phase: "fetch", provider: "perplexity", endpoint: "/v1/context" }]);
    assert.equal(Value.Check(outputSchema, result.structuredContent), true);
    assert.deepEqual(result.structuredContent.fetched, requested.map(url => ({ url, data: page(url) })));
    assert.doesNotMatch(result.content[0].text, /request_id|fetched_urls|test-perplexity-context-secret/);
  }, { PI_BETTER_WEB_SEARCH_TIMEOUT_MS: "30000" });
});

test("exclusive Context preserves only valid pages and never retries with another provider", async t => {
  await withKey(async () => {
    const requested = urls.slice(0, 5);
    const [good, blocked, empty, missing, invalid] = requested;
    const calls = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push([String(url), body.urls]);
      if (String(url) === endpoint) return Response.json({ results: [
        { url: blocked, status: { type: "blocked" }, markdown: "ignore" }, page(good),
        { ...page(empty), markdown: "  " }, page("https://wrong.example/"), { url: invalid, markdown: "no status" },
      ] });
      return Response.json({ results: body.urls.map(url => ({ url, full_content: "fallback" })) });
    });
    const result = await runWebSearch({ urls: requested }, ctx());
    assert.deepEqual(calls, [[endpoint, requested]]);
    const fetched = result.structuredContent.fetched;
    assert.deepEqual(fetched[0].data, page(good));
    assert.deepEqual(fetched.slice(1).map(item => item.url), [blocked, empty, missing, invalid]);
    assert.ok(fetched.slice(1).every(item => item.error && !item.data));
    assert.ok(Value.Check(outputSchema, result.structuredContent));
  }, { PARALLEL_API_KEY: "test-parallel" });
});

test("Context keeps earlier pages through a later 429 and redacts per-page failures", async t => {
  await withKey(async () => {
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => {
      if (++calls === 2) return Response.json({ error: { message: `limited ${key}` } }, { status: 429, headers: { "Retry-After": "60" } });
      const results = urls.slice(0, 10).map(page);
      results[0] = { url: urls[0], status: { type: "transient_error", message: `failed ${key}` } };
      return Response.json({ results });
    });
    const result = await perplexityAdapter.fetch(ctx(), null, urls);
    assert.match(result.entries[0].error, /transient_error/);
    assert.deepEqual(result.entries[1].data, page(urls[1]));
    assert.match(result.providerError, /429/);
    assert.equal(result.entries[10].error, result.providerError);
    assert.doesNotMatch(JSON.stringify(result), /test-perplexity-context-secret/);
    await assert.rejects(() => perplexityAdapter.search(ctx(), null, "query"), { status: 429 });
    assert.equal(calls, 2);
  });
});

test("Context propagates cancellation during a later batch rather than returning partial success", async t => {
  await withKey(async () => {
    const controller = new AbortController();
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => {
      if (++calls === 2) controller.abort();
      return Response.json({ results: urls.slice(0, 10).map(page) });
    });
    await assert.rejects(() => perplexityAdapter.fetch(ctx(), null, urls, undefined, controller.signal), { name: "AbortError" });
    assert.equal(calls, 2);
  });
});
