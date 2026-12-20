import assert from "node:assert/strict";
import test from "node:test";
import { Value } from "typebox/value";
import piBetterWebSearch from "../extensions/index.ts";
import { API_COMMAND_NAME } from "../lib/api-command.ts";
import { getFetchCandidates, getSearchCandidates, resolveResolutionContext } from "../lib/candidates.ts";
import { readProviderPreferences, writeProviderPreferences } from "../lib/preferences.ts";
import { PROVIDER_COMMAND_NAME } from "../lib/provider-command.ts";
import { octenAdapter } from "../lib/providers/index.ts";
import { buildWebSearchSchema, MAX_URL_LENGTH, OCTEN_MAX_QUERY_LENGTH, OCTEN_MAX_URL_LENGTH } from "../lib/schema.ts";
import { parseWebSearchInput, runWebSearch } from "../lib/search.ts";
import { createMockCtx, createMockPi, deepseekModel, withEnv, withTempCache } from "./helpers.mjs";

const key = "unit-test-octen-key";
const page = "https://example.com";
const withOcten = fn => withTempCache(() => withEnv({ OCTEN_API_KEY: key, EXA_API_KEY: "unit-test-exa-key" }, fn));
const envelope = (results, extra = {}) => ({
  code: 0,
  msg: "success",
  request_id: "private-request-id",
  data: { query: "echoed query", provider: "octen", results },
  meta: { usage: { credits: 1 }, latency: 12, warning: "private diagnostic", result_type: "dynamic" },
  ...extra,
});

function assertExclusive(ctx, provider) {
  const resolution = resolveResolutionContext(ctx);
  assert.equal(resolution.lockedProvider, provider);
  for (const candidates of [getSearchCandidates(resolution), getFetchCandidates(resolution)]) {
    assert.deepEqual(candidates.map(candidate => candidate.family), [provider]);
  }
}

test("Octen uses a provider-neutral schema and exclusive routing; Parallel still wins if both are ready", async () => {
  await withOcten(() => withEnv({ PARALLEL_API_KEY: "unit-test-parallel-key" }, async () => {
    const model = deepseekModel();
    const ctx = createMockCtx({ model, availableModels: [model] });
    ctx.hasUI = true;
    const notices = [];
    ctx.ui.notify = message => notices.push(message);
    writeProviderPreferences({ version: 1, search: "exa", fetch: "deepseek" });
    const pi = createMockPi();
    piBetterWebSearch(pi);
    pi.handlers.get("session_start")[0]({}, ctx);
    const activeTool = () => pi.tools.get("web_search");
    assert.deepEqual(pi.getActiveTools(), ["web_search"]);
    assert.deepEqual(Object.keys(activeTool().parameters.properties), ["objective", "search_queries", "urls"]);
    const { outputSchema } = activeTool();
    assert.ok(outputSchema?.properties.search.properties.results, "Code Mode schema includes search results");
    assert.equal(outputSchema.properties.fetched.items.properties.url.type, "string");
    assert.equal(outputSchema.properties.truncated.type, "boolean");
    assertExclusive(ctx, "parallel");

    const api = pi.commands.get(API_COMMAND_NAME);
    ctx.ui.select = async (_title, options) => options.find(option => option.startsWith("Disable"));
    await api.handler("parallel", ctx);
    assertExclusive(ctx, "octen");
    assert.equal(pi.tools.size, 1);
    const { description, parameters } = activeTool();
    assert.deepEqual(Object.keys(parameters.properties), ["query", "urls", "extract_query"]);
    assert.deepEqual(activeTool().outputSchema, outputSchema);
    assert.match(description, /self-contained question/);
    assert.match(description, /fetch it directly/);
    assert.match(description, /cite the source URLs/);
    const extractDescription = parameters.properties.extract_query.description;
    assert.match(extractDescription, /explicitly requested excerpts/);
    assert.match(extractDescription, /requires urls/i);
    assert.match(extractDescription, /omit.*full page/i);
    assert.match(extractDescription, /does not search/i);
    assert.doesNotMatch(JSON.stringify({ description, parameters }), /octen|premier|dynamic|result_type|api key|\bMCP\b/i);

    ctx.ui.select = () => assert.fail("provider priority must be locked");
    await pi.commands.get(PROVIDER_COMMAND_NAME).handler("search", ctx);
    assert.match(notices.at(-1), /locked to Octen.*no fallback.*\/web-search-api octen/);
    ctx.ui.select = async (_title, options) => options.find(option => option.startsWith("Disable"));
    await api.handler("octen", ctx);
    assert.deepEqual(Object.keys(activeTool().parameters.properties), ["query", "urls"]);
    assert.deepEqual(activeTool().outputSchema, outputSchema);
    assert.equal(activeTool().parameters.properties.urls.items.maxLength, MAX_URL_LENGTH);
    assert.equal(resolveResolutionContext(ctx).lockedProvider, undefined);
    assert.deepEqual(getSearchCandidates(resolveResolutionContext(ctx)).map(candidate => candidate.family), ["exa", "deepseek"]);
    assert.equal(readProviderPreferences().search, "exa");
    assert.equal(readProviderPreferences().fetch, "deepseek");
  }));
});

test("a stale Octen tool definition cannot silently route to another provider after key loss", async t => {
  await withOcten(async () => {
    const pi = createMockPi();
    piBetterWebSearch(pi);
    const ctx = createMockCtx();
    pi.handlers.get("session_start")[0]({}, ctx);
    const tool = pi.tools.get("web_search");
    assert.ok(tool.parameters.properties.extract_query);
    delete process.env.OCTEN_API_KEY;
    const network = t.mock.method(globalThis, "fetch", () => assert.fail("must not send an Octen call to a different provider"));
    const result = await tool.execute("test", { query: "search" }, undefined, undefined, ctx);
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /settings changed/);
    assert.equal(network.mock.callCount(), 0);
  });
});

test("Octen schema and parser agree on query/URL limits and reject mode controls before discovery", async t => {
  const options = { lockedProvider: "octen" };
  const schema = buildWebSearchSchema({ allowUrls: true, ...options });
  const query = "😀".repeat(OCTEN_MAX_QUERY_LENGTH);
  const url = `${page}/${"x".repeat(OCTEN_MAX_URL_LENGTH - page.length - 1)}`;
  for (const input of [{ query }, { urls: [url] }, { query, urls: [url], extract_query: query }]) {
    assert.equal(Value.Check(schema, input), true);
    assert.equal(parseWebSearchInput(input, options).ok, true);
  }
  for (const input of [
    { query: `${query}😀` }, { urls: [`${url}x`] }, { urls: [page], extract_query: `${query}😀` },
    { query, mode: "standard" }, { query, result_type: "standard" }, { query, count: 100 },
  ]) {
    assert.equal(Value.Check(schema, input), false);
    assert.equal(parseWebSearchInput(input, options).ok, false);
  }
  for (const input of [{}, { query, extract_query: "no URL" }, { urls: [page], extract_query: " " }, { urls: [page], query: " " }]) {
    assert.equal(parseWebSearchInput(input, options).ok, false);
  }
  await withOcten(async () => {
    const ctx = createMockCtx();
    t.mock.method(ctx.modelRegistry, "getAvailable", () => assert.fail("invalid arguments must not discover models"));
    const network = t.mock.method(globalThis, "fetch", () => assert.fail("must not call the API"));
    const result = await runWebSearch({ query, result_type: "standard" }, ctx);
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /Unknown argument "result_type"/);
    assert.equal(network.mock.callCount(), 0);
  });
});

test("Octen submits Premier/dynamic and independent URL extraction, and only forwards evidence fields", async t => {
  await withOcten(async () => {
    const searchResult = {
      url: `${page}/doc`, title: "Release notes", highlight: "A paragraph mentioning usage and the request ID.",
      authors: "Publisher", time_published: "2026-11-25T00:00:00Z", time_last_crawled: "2026-11-26T03:04:05.678Z",
    };
    const extracted = {
      title: "Known source", full_content: "# Original page text\n\nAuthor's markdown.",
      time_published: "2026-11-20T00:00:00Z", time_last_crawled: "2026-11-27T09:30:25Z",
    };
    const paths = [];
    t.mock.method(globalThis, "fetch", async (target, init) => {
      const url = new URL(target);
      paths.push(url.pathname);
      assert.equal(url.origin, "https://api.octen.ai");
      assert.equal(init.method, "POST");
      assert.equal(init.redirect, "error");
      assert.equal(init.headers.get("X-API-Key"), key);
      if (url.pathname === "/search-premier") {
        assert.deepEqual(JSON.parse(init.body), { query: "versioned release notes", result_type: "dynamic", count: 10 });
        return Response.json(envelope([{ ...searchResult, favicon: "site icon", debug: key }, null]));
      }
      assert.equal(url.pathname, "/extract");
      assert.deepEqual(JSON.parse(init.body), { urls: [page] });
      return Response.json(envelope([{
        ...extracted, url: `${page}/`, status: "success", resolved_mode: "standard", category: { primary: "Docs", secondary: "Reference" },
        page_structure: {}, error_message: key,
      }]));
    });
    const ctx = createMockCtx();
    t.mock.method(ctx.modelRegistry, "getApiKeyAndHeaders", () => assert.fail("must not use chat model credentials"));
    const pi = createMockPi();
    piBetterWebSearch(pi);
    pi.handlers.get("session_start")[0]({}, ctx);
    const tool = pi.tools.get("web_search");
    const result = await tool.execute("test", { query: " versioned release notes ", urls: [page] }, undefined, undefined, ctx);
    assert.equal(result.isError, undefined);
    assert.deepEqual(paths, ["/search-premier", "/extract"]);
    const output = JSON.parse(result.content[0].text);
    assert.deepEqual(result.structuredContent, { ...output, searchStatus: "success" });
    assert.equal(Value.Check(tool.outputSchema, result.structuredContent), true);
    assert.match(output.current_time, /Z$/);
    assert.deepEqual(output, { current_time: output.current_time, search: { results: [searchResult] }, fetched: [{ url: page, data: extracted }] });
    assert.deepEqual(result.details.routes, [
      { phase: "search", provider: "octen", endpoint: "/search-premier" },
      { phase: "fetch", provider: "octen", endpoint: "/extract" },
    ]);
  });
});

test("Octen focused extract skips web search and safely reports partial, reordered and missing results by URL", async t => {
  await withOcten(async () => {
    const notFound = `${page}/404`;
    const failed = `${page}/failed`;
    const empty = `${page}/empty`;
    const missing = `${page}/missing`;
    const urls = [page, notFound, failed, empty, missing];
    const network = t.mock.method(globalThis, "fetch", async (target, init) => {
      assert.equal(String(target), "https://api.octen.ai/extract");
      assert.deepEqual(JSON.parse(init.body), { urls, query: "license" });
      return Response.json(envelope([
        { url: failed, status: "failed", error_message: `internal auth: ${key}` },
        { url: empty, status: "success", full_content: " ", highlights: null },
        { url: notFound, status: "failed", error_message: "Target returned HTTP 404" },
        { url: `${page}/`, status: "success", title: "Docs", full_content: null, highlights: [null, "License terms.", { debug: key }] },
        { url: `${page}/unrequested`, status: "success", full_content: "Not requested" },
      ]));
    });
    const result = await runWebSearch({ urls, extract_query: " license " }, createMockCtx());
    assert.equal(result.isError, undefined);
    assert.equal(network.mock.callCount(), 1);
    const output = JSON.parse(result.content[0].text);
    assert.equal(output.search, undefined);
    assert.deepEqual(output.fetched, [
      { url: page, data: { title: "Docs", highlights: ["License terms."] } },
      { url: notFound, error: "Page returned HTTP 404." },
      { url: failed, error: "Could not read the requested page." },
      { url: empty, error: "No readable content was returned for this URL." },
      { url: missing, error: "Could not read the requested page." },
    ]);
    assert.equal(result.details.fetchedCount, 1);
    assert.equal(result.details.fetchFailedCount, 4);
  });
});

test("Octen does not downgrade or fall back on HTTP or business errors and never forwards raw diagnostics", async t => {
  await withOcten(async () => {
    writeProviderPreferences({ version: 1, search: "exa", fetch: "deepseek" });
    const model = deepseekModel();
    const paths = [];
    t.mock.method(globalThis, "fetch", async target => {
      const url = new URL(target);
      assert.equal(url.hostname, "api.octen.ai");
      paths.push(url.pathname);
      const code = url.pathname === "/search-premier" ? 503 : 403;
      return Response.json(envelope([], { code, msg: `private diagnostic: ${key}` }), { status: code === 503 ? 503 : 200 });
    });
    const result = await runWebSearch({ query: "search", urls: [page] }, createMockCtx({ model, availableModels: [model] }));
    assert.equal(result.isError, true);
    assert.deepEqual(paths, ["/search-premier", "/extract"]);
    assert.deepEqual(result.details.attempts.map(attempt => attempt.provider), ["octen", "octen"]);
    assert.match(result.content[0].text, /HTTP 503.*HTTP 403/);
    assert.doesNotMatch(result.content[0].text, /octen|private|request_id|usage|meta/i);
  });
});

test("Octen shares Retry-After across endpoints and respects cancellation", async t => {
  await withOcten(async () => {
    const network = t.mock.method(globalThis, "fetch", async () => Response.json({}, {
      status: 429, headers: { "Retry-After": "60" },
    }));
    const ctx = createMockCtx();
    await assert.rejects(octenAdapter.search(ctx, null, "search"), { status: 429 });
    await assert.rejects(octenAdapter.fetch(ctx, null, [page], undefined), { status: 429 });
    const controller = new AbortController();
    controller.abort(new Error("Cancelled before request"));
    await assert.rejects(octenAdapter.search(ctx, null, "search", controller.signal), error => error === controller.signal.reason);
    assert.equal(network.mock.callCount(), 1);
  });
});
