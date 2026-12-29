import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Value } from "typebox/value";
import piBetterWebSearch, { createWebSearchToolManager } from "../extensions/index.ts";
import { API_COMMAND_NAME } from "../lib/api-command.ts";
import { fingerprintAvailableModels, getCachePath, readCache } from "../lib/cache.ts";
import { getFetchCandidates, getSearchCandidates, getSelectableProviders, resolveResolutionContext } from "../lib/candidates.ts";
import { dedicatedState } from "../lib/dedicated-config.ts";
import { getPreferencesPath, readProviderPreferences, writeProviderPreferences } from "../lib/preferences.ts";
import { ADAPTERS, exaAdapter } from "../lib/providers/index.ts";
import { HttpError } from "../lib/providers/http.ts";
import { WEB_SEARCH_DESCRIPTION } from "../lib/schema.ts";
import { parseWebSearchInput, runWebSearch } from "../lib/search.ts";
import { createMockCtx, createMockPi, deepseekModel, withEnv, withTempCache } from "./helpers.mjs";

const key = "unit-test-exa-secret";
const objective = " Prefer primary sources and extract the release date. ";
const searchExa = signal => exaAdapter.search(ctx(), null, "query", signal, undefined, { objective });
const page = "https://example.com/page";
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers });
const ctx = () => createMockCtx({ availableModels: [] });
const providers = candidates => candidates.map(candidate => candidate.model.provider);
const withExa = fn => withTempCache(() => withEnv({ EXA_API_KEY: key }, fn));

test("Code Mode accepts provider fields that share names with model search metadata", async (t) => {
  await withExa(async () => {
    const pi = createMockPi();
    const context = ctx();
    createWebSearchToolManager(pi).sync(context);
    const tool = pi.tools.get("web_search");
    const search = {
      results: [], answer: null, searchQueries: [{ text: "example" }],
      error: { code: "empty" }, search_status: "failed", searchStatus: "failed",
    };
    t.mock.method(globalThis, "fetch", async () => json(search));
    const result = await tool.execute("search", { query: "example", objective }, undefined, undefined, context);
    assert.deepEqual(result.structuredContent.search, search);
    const preview = JSON.parse(result.content[0].text);
    assert.equal(Object.hasOwn(preview, "search_status"), false);
    assert.deepEqual(result.structuredContent, { ...preview, search_status: "success" });
    assert.equal(Value.Check(tool.outputSchema, result.structuredContent), true);
    assert.equal(Value.Check(tool.outputSchema, { ...preview, search_status: "unknown" }), false);
  });
});

test("Exa search omits API bookkeeping while preserving highlights, notices and unknown content", async (t) => {
  await withExa(async () => {
    const search = {
      results: [{ id: page, title: "Page", url: page, publishedDate: "2026-01-01", author: "Author", score: 0.98, highlights: ["raw excerpt"], extra: { requestId: "source-id", costDollars: "page content" } }],
      notices: [{ tag: "RESULTS_FROM_CACHE", message: "Some results were served from the index." }],
      unknown: { preserved: true },
    };
    const raw = {
      ...search, requestId: "request-1", costDollars: { total: 0.01 }, searchTime: 0.12,
      warnings: [{ tag: "IGNORED_FIELD", message: "A deprecated request field was ignored." }], resolvedSearchType: "",
    };
    t.mock.method(globalThis, "fetch", async (url, init) => {
      assert.equal(String(url), "https://api.exa.ai/search");
      assert.equal(init.method, "POST");
      assert.equal(init.headers.get("x-api-key"), key);
      assert.equal(init.headers.has("Authorization"), false);
      assert.equal(init.headers.get("Content-Type"), "application/json");
      assert.equal(init.headers.get("Accept"), "application/json");
      assert.deepEqual(JSON.parse(init.body), {
        query: "natural language query", objective, numResults: 10, contents: { highlights: true },
      });
      assert.ok(init.signal instanceof AbortSignal);
      return json(raw);
    });
    const context = ctx();
    t.mock.method(context.modelRegistry, "getApiKeyAndHeaders", () => assert.fail("Exa must not need a chat-model credential"));
    const result = await runWebSearch({ query: " natural language query ", objective }, context);
    assert.equal(result.isError, undefined);
    const parsed = JSON.parse(result.content[0].text);
    assert.match(parsed.current_time, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    assert.deepEqual(parsed, { current_time: parsed.current_time, search });
    assert.deepEqual(result.details.routes, [{ phase: "search", provider: "exa", endpoint: "/search" }]);
    assert.equal(result.details.resultCount, 1);
    assert.equal(readCache().search.provider, "exa");
    assert.doesNotMatch(readFileSync(getCachePath(), "utf8"), /unit-test-exa-secret/);
  });
});

test("Exa exposes its own input and output schemas when first", async () => {
  await withExa(async () => {
    const pi = createMockPi();
    const manager = createWebSearchToolManager(pi);
    assert.deepEqual(manager.sync(ctx()), { expose: true, allowUrls: true });
    const tool = pi.tools.get("web_search");
    assert.deepEqual(Object.keys(tool.parameters.properties), ["query", "objective", "urls"]);
    assert.equal(tool.parameters.required, undefined);
    assert.equal(tool.description, WEB_SEARCH_DESCRIPTION);
    assert.equal(tool.parameters.properties.objective.maxLength, 4096);
    assert.match(tool.parameters.properties.objective.description, /which documents should rank first/);
    assert.equal(tool.parameters.properties.urls.items.maxLength, 2048);
    assert.equal(tool.parameters.properties.query.maxLength, undefined);
    assert.equal(tool.outputSchema.properties.search.properties.results.items.properties.snippet, undefined);
    assert.equal(tool.outputSchema.properties.fetched.items.properties.data.properties.text.type, "string");
    assert.equal(tool.promptGuidelines, undefined);
    assert.equal(exaAdapter.supportsUrls, true);
    assert.equal(typeof exaAdapter.fetch, "function");
    assert.deepEqual(providers(getFetchCandidates(resolveResolutionContext(ctx()))), ["exa"]);
    assert.deepEqual(providers(getSelectableProviders(resolveResolutionContext(ctx()), "search")), ["exa"]);
    assert.deepEqual(providers(getSelectableProviders(resolveResolutionContext(ctx()), "fetch")), ["exa"]);
    await withEnv({ KEENABLE_API_KEY: "unit-test-keenable-secret" }, () => {
      assert.deepEqual(manager.sync(ctx()), { expose: true, allowUrls: true });
      assert.deepEqual(Object.keys(pi.tools.get("web_search").parameters.properties), ["query", "objective", "urls"]);
      assert.deepEqual(providers(getSelectableProviders(resolveResolutionContext(ctx()), "fetch")), ["keenable"]);
    });
  });
});

test("exclusive Exa requires a model-written objective for search, not for URL fetch", async t => {
  await withExa(async () => {
    const options = { lockedProvider: "exa" };
    const goal = "🌐".repeat(4096);
    const long = page.padEnd(2049, "a");
    const parsed = parseWebSearchInput({ query: "q".repeat(4097), objective: goal, urls: [page, long] }, options);
    assert.equal(parsed.objective, goal);
    assert.deepEqual(parsed.urls, [page]);
    assert.match(parsed.urlErrors[0].error, /2048/);
    const mock = t.mock.method(globalThis, "fetch", () => assert.fail("unexpected HTTP request"));
    for (const input of [
      {}, { query: "q" }, { query: "q", urls: [page] }, { objective }, { objective, urls: [page] },
      { query: "q", objective: "  " }, { query: "q", objective: 42 }, { query: "q", objective: goal + "x" },
      { query: " ", objective, urls: [page] }, { urls: [long] }, { query: "q", objective, type: "deep" },
    ]) {
      const result = await runWebSearch(input, ctx());
      assert.equal(result.isError, true);
      assert.deepEqual(result.details.attempts, []);
    }
    await assert.rejects(() => exaAdapter.search(ctx(), null, "query"), /requires an objective/);
    assert.equal(mock.mock.callCount(), 0);
  });
});

test("missing Exa credentials block HTTP even after explicit enable; settings can disable an existing key", async (t) => {
  await withTempCache(async () => {
    t.mock.method(globalThis, "fetch", () => assert.fail("must not send an unauthenticated request"));
    writeProviderPreferences({ version: 1, apis: { exa: true } });
    assert.equal(dedicatedState("exa", readProviderPreferences().apis).available, false);
    assert.deepEqual(getSearchCandidates(resolveResolutionContext(ctx())), []);
    await assert.rejects(() => searchExa(), /EXA_API_KEY.*dashboard.exa.ai/);
    await assert.rejects(() => exaAdapter.fetch(ctx(), null, [page]), /EXA_API_KEY.*dashboard.exa.ai/);
    await withEnv({ EXA_API_KEY: key }, () => {
      assert.equal(dedicatedState("exa").available, true);
      writeProviderPreferences({ version: 1, apis: { exa: false } });
      assert.deepEqual(getSearchCandidates(resolveResolutionContext(ctx())), []);
    });
  });
});

test("cached Exa success cannot override Perplexity; explicit selection switches the whole schema", async t => {
  await withExa(async () => {
    t.mock.method(globalThis, "fetch", async url => {
      assert.equal(new URL(url).hostname, "api.exa.ai");
      return json({ results: [{ url: page, text: "body" }] });
    });
    const context = ctx();
    await runWebSearch({ query: "q", objective, urls: [page] }, context);
    assert.equal(readCache().search.provider, "exa");
    assert.equal(readCache().fetch.provider, "exa");
    await withEnv({ PERPLEXITY_API_KEY: "test-perplexity" }, async () => {
      const resolution = resolveResolutionContext(context);
      assert.equal(resolution.lockedProvider, "perplexity");
      assert.deepEqual(providers(getSearchCandidates(resolution)), ["perplexity"]);
      assert.deepEqual(providers(getFetchCandidates(resolution)), ["perplexity"]);
      assert.deepEqual(providers(getSelectableProviders(resolution, "search")), ["perplexity"]);
      const pi = createMockPi();
      piBetterWebSearch(pi);
      context.hasUI = true;
      pi.handlers.get("session_start")[0]({}, context);
      const tool = () => pi.tools.get("web_search");
      const picker = pi.commands.get("web-search-provider");
      for (const phase of ["search", "fetch"]) {
        const shared = tool();
        assert.equal(shared.parameters.properties.objective, undefined);
        context.ui.select = (_, choices) => choices.find(choice => /Exa.*no fallback/.test(choice));
        await picker.handler(phase, context);
        const locked = resolveResolutionContext(context);
        assert.equal(locked.lockedProvider, "exa");
        assert.deepEqual(providers(getSearchCandidates(locked)), ["exa"]);
        assert.deepEqual(providers(getFetchCandidates(locked)), ["exa"]);
        assert.equal(tool().parameters.properties.objective.maxLength, 4096);
        const stale = await shared.execute("fetch", { urls: [page] }, undefined, undefined, context);
        assert.match(stale.details.error, /schema refreshes/);
        context.ui.select = (_, choices) => choices.find(choice => choice.startsWith("Auto"));
        await picker.handler(phase, context);
        assert.equal(tool().parameters.properties.objective, undefined);
      }
    });
  });
});

test("exclusive Exa failures stay on Exa despite preferences, and stale calls never reroute", async t => {
  await withExa(async () => {
    const model = deepseekModel();
    const context = createMockCtx({ model, availableModels: [model] });
    writeProviderPreferences({ version: 1, search: "deepseek", fetch: "deepseek" });
    const pi = createMockPi();
    createWebSearchToolManager(pi).sync(context);
    const tool = pi.tools.get("web_search");
    const calls = [];
    t.mock.method(globalThis, "fetch", async url => {
      calls.push(String(url));
      return json({ message: `rejected ${key}` }, 401);
    });
    const search = t.mock.method(ADAPTERS.deepseek, "search", () => assert.fail("unexpected search"));
    const fetch = t.mock.method(ADAPTERS.deepseek, "fetch", () => assert.fail("unexpected fetch"));
    const args = { query: "query", objective, urls: [page] };
    const result = await tool.execute("search", args, undefined, undefined, context);
    assert.equal(result.isError, true);
    assert.deepEqual(result.details.attempts.map(a => a.provider), ["exa", "exa"]);
    assert.match(result.details.attempts[0].message, /\[REDACTED\]/);
    assert.doesNotMatch(JSON.stringify(result), /unit-test-exa-secret/);
    assert.equal(readProviderPreferences().search, "deepseek");
    delete process.env.EXA_API_KEY;
    const stale = await tool.execute("fetch", { urls: [page] }, undefined, undefined, context);
    assert.match(stale.details.error, /schema refreshes/);
    assert.deepEqual(calls, ["https://api.exa.ai/search", "https://api.exa.ai/contents"]);
    assert.equal(search.mock.callCount() + fetch.mock.callCount(), 0);
  });
});

test("Exa search survives missing page content and an empty search is successful", async (t) => {
  await withExa(async () => {
    t.mock.method(globalThis, "fetch", async () => json({ requestId: "empty", results: [] }));
    const result = await runWebSearch({ query: "query", objective, urls: [page] }, ctx());
    assert.equal(result.isError, undefined);
    const output = JSON.parse(result.content[0].text);
    assert.deepEqual(output.search, { results: [] });
    assert.match(output.fetched[0].error, /no page text/);
  });
});

test("Exa rejects malformed responses and reports auth/billing errors with redaction", async (t) => {
  await withExa(async () => {
    let response;
    t.mock.method(globalThis, "fetch", async () => response);
    for (const raw of [{}, { results: {} }, [], null]) {
      response = json(raw);
      await assert.rejects(() => searchExa(), /no results array|invalid response object/);
    }
    for (const status of [401, 402, 403]) {
      response = json({ error: `invalid ${key}` }, status);
      await assert.rejects(() => searchExa(), error => {
        assert.ok(error instanceof HttpError);
        assert.equal(error.status, status);
        assert.equal(error.body, undefined);
        assert.doesNotMatch(error.message, /unit-test-exa-secret/);
        assert.match(error.message, /\{"error":"invalid \[REDACTED\]"\}/);
        return true;
      });
    }
  });
});

test("Exa Retry-After is credential-specific and does not retry HTTP calls", async (t) => {
  await withExa(async () => {
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => {
      calls++;
      return calls === 1 ? json({ error: "rate limited" }, 429, { "Retry-After": "60" }) : json({ results: [] });
    });
    await assert.rejects(() => searchExa(), { status: 429 });
    await assert.rejects(() => searchExa(), /Retry-After is active/);
    await assert.rejects(() => exaAdapter.fetch(ctx(), null, [page]), /Retry-After is active/);
    assert.equal(calls, 1);
    await withEnv({ EXA_API_KEY: "different-exa-key" }, async () => {
      assert.deepEqual(await searchExa(), { results: [] });
    });
    assert.equal(calls, 2);
  });
});

test("Exa respects cancellation before HTTP and forwards in-flight cancellation", async (t) => {
  await withExa(async () => {
    const controller = new AbortController();
    const mock = t.mock.method(globalThis, "fetch", async (_url, init) => {
      assert.equal(init.signal, controller.signal);
      controller.abort(new DOMException("cancelled", "AbortError"));
      throw controller.signal.reason;
    });
    await assert.rejects(() => searchExa(controller.signal), { name: "AbortError" });
    await assert.rejects(() => searchExa(controller.signal), { name: "AbortError" });
    assert.equal(mock.mock.callCount(), 1);
  });
});

test("Exa availability invalidates discovery fingerprints while settings persist toggles only", async () => {
  await withTempCache(async () => {
    const initial = fingerprintAvailableModels(ctx());
    await withEnv({ EXA_API_KEY: key }, () => {
      assert.notEqual(fingerprintAvailableModels(ctx()), initial);
      writeProviderPreferences({ version: 1, search: "exa", apis: { exa: false, apiKey: key } });
      assert.equal(fingerprintAvailableModels(ctx()), initial);
      const saved = readFileSync(getPreferencesPath(), "utf8");
      assert.doesNotMatch(saved, /unit-test-exa-secret|apiKey/);
      assert.deepEqual(readProviderPreferences(), { version: 1, search: "exa", apis: { exa: false } });
    });
  });
});

test("Exa terminal menu has safe setup, key-required enable, disable and automatic reset", async () => {
  await withTempCache(async () => {
    const pi = createMockPi();
    piBetterWebSearch(pi);
    const context = ctx(); context.hasUI = true;
    const notifications = [];
    context.ui.notify = message => notifications.push(message);
    let action = "Show setup";
    context.ui.select = async (_title, options) => options.find(option => option.startsWith(action));
    context.ui.confirm = () => assert.fail("Exa must never offer keyless access");
    const command = pi.commands.get(API_COMMAND_NAME);
    await command.handler("exa", context);
    assert.match(notifications.at(-1), /dashboard.exa.ai.*EXA_API_KEY/);
    action = "Enable";
    await command.handler("exa", context);
    assert.match(notifications.at(-1), /EXA_API_KEY is missing/);
    assert.equal(pi.getActiveTools().includes("web_search"), false);
    await withEnv({ EXA_API_KEY: key }, async () => {
      await command.handler("exa", context);
      assert.equal(pi.getActiveTools().includes("web_search"), true);
      assert.deepEqual(Object.keys(pi.tools.get("web_search").parameters.properties), ["query", "objective", "urls"]);
      action = "Disable";
      await command.handler("exa", context);
      assert.equal(pi.getActiveTools().includes("web_search"), false);
      action = "Automatic";
      await command.handler("exa", context);
      assert.deepEqual(readProviderPreferences(), { version: 1 });
      assert.equal(pi.getActiveTools().includes("web_search"), true);
    });
    assert.doesNotMatch(JSON.stringify(notifications), /unit-test-exa-secret/);
  });
});
