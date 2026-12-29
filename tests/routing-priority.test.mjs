import assert from "node:assert/strict";
import test from "node:test";
import { getFetchCandidates, getSearchCandidates, resolveResolutionContext } from "../lib/candidates.ts";
import { ADAPTERS } from "../lib/providers/index.ts";
import { allowExplicitAttempt, dedicatedRequest } from "../lib/providers/dedicated-http.ts";
import { isProviderCoolingDown, recordProviderFailure } from "../lib/health.ts";
import { writeProviderPreferences } from "../lib/preferences.ts";
import { runWebSearch } from "../lib/search.ts";
import { createMockCtx, deepseekModel, withEnv, withTempCache } from "./helpers.mjs";

const keys = { KEENABLE_API_KEY: undefined, EXA_API_KEY: "key-e", PERPLEXITY_API_KEY: "key-p", DEEPSEEK_API_KEY: "key-d" };
const page = "https://example.com/page";
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });

test("the first ready API determines the schema and default search and fetch order", async () => {
  const order = ["octen", "perplexity", "parallel", "keenable", "exa", "deepseek"];
  const env = Object.fromEntries(order.map(id => [`${id.toUpperCase()}_API_KEY`, "test-key"]));
  await withTempCache(() => withEnv(env, () => {
    const ctx = createMockCtx({ model: undefined, availableModels: [] });
    const apis = {};
    for (const [index, first] of order.entries()) {
      writeProviderPreferences({ version: 1, apis });
      const resolution = resolveResolutionContext(ctx);
      const exclusive = ["octen", "perplexity", "parallel", "keenable", "exa"].includes(first);
      assert.equal(resolution.lockedProvider, exclusive ? first : undefined);
      const expected = exclusive ? [first] : order.slice(index).filter(provider => provider !== "exa" && provider !== "keenable");
      assert.deepEqual(getSearchCandidates(resolution).map(c => c.family), expected);
      assert.deepEqual(getFetchCandidates(resolution).map(c => c.family), expected);
      apis[first] = false;
    }
  }));
});

test("Perplexity does not hand search or fetch to Parallel after a failure", async t => {
  await withTempCache(() => withEnv({ PERPLEXITY_API_KEY: "key-p", PARALLEL_API_KEY: "test-key" }, async () => {
    const ctx = createMockCtx({ model: undefined, availableModels: [] });
    const calls = [];
    t.mock.method(globalThis, "fetch", async url => {
      calls.push(String(url));
      return json({ message: "unavailable" }, 503);
    });
    const result = await runWebSearch({ query: "question", urls: [page] }, ctx);
    assert.equal(result.isError, true);
    assert.deepEqual(calls, ["https://api.perplexity.ai/search", "https://api.perplexity.ai/v1/context"]);
  }));
});

test("standalone DeepSeek precedes native DeepSeek even after prior failures", async t => {
  await withTempCache(() => withEnv({ DEEPSEEK_API_KEY: keys.DEEPSEEK_API_KEY }, async () => {
    const model = deepseekModel();
    const ctx = createMockCtx({ model, availableModels: [model] });
    const calls = [];
    t.mock.method(globalThis, "fetch", async url => {
      calls.push(new URL(url).hostname);
      return json({ message: "unavailable" }, 503);
    });
    t.mock.method(ADAPTERS.deepseek, "search", async (_ctx, candidate) => {
      calls.push(candidate.api === "dedicated-web-search" ? "dedicated deepseek" : "native deepseek");
      if (candidate.api === "dedicated-web-search") throw new Error("HTTP 503 unavailable");
      return { results: [] };
    });
    t.mock.method(ADAPTERS.deepseek, "fetch", async (_ctx, candidate, urls) => {
      calls.push(candidate.api === "dedicated-web-search" ? "dedicated deepseek fetch" : "native deepseek fetch");
      if (candidate.api === "dedicated-web-search") throw new Error("HTTP 503 unavailable");
      return { entries: urls.map(url => ({ url, data: {} })) };
    });
    for (let i = 0; i < 2; i++) {
      calls.length = 0;
      const result = await runWebSearch({ query: "query", urls: [page] }, ctx);
      assert.equal(result.isError, undefined);
      assert.deepEqual(calls, ["dedicated deepseek", "native deepseek", "dedicated deepseek fetch", "native deepseek fetch"]);
    }
  }));
});

test("standalone DeepSeek health cannot cool or clear native DeepSeek health", async t => {
  await withTempCache(() => withEnv({ ...keys, KEENABLE_API_KEY: undefined, EXA_API_KEY: undefined, PERPLEXITY_API_KEY: undefined }, async () => {
    const model = deepseekModel();
    const ctx = createMockCtx({ model, availableModels: [model] });
    let standaloneFails = true;
    t.mock.method(ADAPTERS.deepseek, "search", async (_ctx, candidate) => {
      if (candidate.api === "dedicated-web-search" && standaloneFails) throw new Error("HTTP 503 unavailable");
      return { results: [] };
    });
    await runWebSearch({ query: "query" }, ctx);
    assert.equal(isProviderCoolingDown("search", "deepseek"), false);
    recordProviderFailure("search", "deepseek", "HTTP 503");
    standaloneFails = false;
    await runWebSearch({ query: "query" }, ctx);
    assert.equal(isProviderCoolingDown("search", "deepseek"), true);
  }));
});

test("one explicit probe does not remove the server backoff for automatic requests", async t => {
  await withTempCache(() => withEnv({ EXA_API_KEY: keys.EXA_API_KEY }, async () => {
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => {
      calls++;
      return calls === 1 ? json({ message: "limited" }, 429, { "Retry-After": "3600" }) : json({ results: [] });
    });
    const request = signal => dedicatedRequest("exa", "https://api.exa.ai/search", { method: "POST" }, signal);
    await assert.rejects(request(), /429/);
    const signal = AbortSignal.timeout(10_000);
    allowExplicitAttempt(signal);
    await request(signal);
    await assert.rejects(request(), /Retry-After is active/);
    assert.equal(calls, 2);
  }));
});

test("an in-flight explicit probe cannot clear or shorten a concurrent Retry-After", async t => {
  await withTempCache(() => withEnv({ EXA_API_KEY: keys.EXA_API_KEY }, async () => {
    let calls = 0;
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    t.mock.method(globalThis, "fetch", async () => {
      calls++;
      if (calls === 1) return json({ message: "limited" }, 429, { "Retry-After": "3600" });
      await pending;
      return json({ message: "still limited" }, 429, { "Retry-After": "1" });
    });
    const request = signal => dedicatedRequest("exa", "https://api.exa.ai/search", { method: "POST" }, signal);
    await assert.rejects(request(), /429/);
    const signal = AbortSignal.timeout(10_000);
    allowExplicitAttempt(signal);
    const forced = request(signal);
    await assert.rejects(request(), /Retry-After is active/);
    release();
    await assert.rejects(forced, /429/);
    await assert.rejects(request(), /Retry in 3[5-6]\d\d seconds/);
    assert.equal(calls, 2);
  }));
});

test("explicit standalone preference retries first despite health cooldown and Retry-After in both phases", async t => {
  await withTempCache(() => withEnv({ ...keys, PARALLEL_API_KEY: "key-parallel" }, async () => {
    writeProviderPreferences({ version: 1, search: "perplexity", fetch: "perplexity" });
    const calls = [];
    const counts = new Map();
    t.mock.method(globalThis, "fetch", async url => {
      const path = new URL(url).pathname;
      calls.push(path);
      counts.set(path, (counts.get(path) ?? 0) + 1);
      if (counts.get(path) === 1) return json({ message: "limited" }, 429, { "Retry-After": "3600" });
      return json({ results: path === "/search" ? [] : [{ url: page, status: { type: "ok" }, markdown: "ok" }] });
    });
    const ctx = createMockCtx({ model: undefined, availableModels: [] });
    await runWebSearch({ query: "query", urls: [page] }, ctx);
    calls.length = 0;
    const result = await runWebSearch({ query: "query", urls: [page] }, ctx);
    assert.equal(result.isError, undefined);
    assert.deepEqual(calls, ["/search", "/v1/context"]);
  }));
});
