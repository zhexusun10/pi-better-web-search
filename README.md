# pi-better-web-search

**One tool. Every provider. Source-backed results.**

A [pi](https://pi.dev) extension that adds exactly one model-callable tool:
`web_search`. Search with **Parallel, Octen, Keenable, Exa, Perplexity, or DeepSeek**,
fetch URLs when supported, and fall back across authenticated providers in normal
mode. Keep your conversation model; get source results without an extra synthesis pass.

[![CI](https://github.com/zhexusun10/pi-better-web-search/actions/workflows/ci.yml/badge.svg)](https://github.com/zhexusun10/pi-better-web-search/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/pi-better-web-search)](https://www.npmjs.com/package/pi-better-web-search)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Pi 1.5.2 verified](https://img.shields.io/badge/Pi-1.5.2_verified-blue.svg)](docs/testing.md)
[![Node](https://img.shields.io/badge/node-%3E%3D22.19-339933.svg)](https://nodejs.org)

[简体中文](docs/README.zh-CN.md) · [Search APIs](docs/search-apis.md) · [Architecture](docs/architecture.md) · [Providers](docs/providers.md) · [Testing](docs/testing.md)

## How it works

![Architecture: one web_search tool, six standalone search APIs, exclusive Octen, Perplexity, Parallel, Keenable and Exa modes, and native fallback in normal mode](assets/architecture.svg)

Your agent calls `web_search` with the normal `query` / `urls` schema, or a
dedicated schema in Octen, Perplexity, Parallel, Keenable or Exa mode. Exclusive modes never fall
back to another provider. In normal mode the router honors per-phase preferences
and falls back to other eligible providers. Search and fetch keep their successes
independently, and developer-only bookkeeping stays out of model results.

## Search is an agent superpower

**Octen Search (premier, dynamic) ranks #1 with 86, versus 33 without search.**
The source version now supports that Octen mode and URL extraction. Artificial
Analysis reported a **53-point lift** over the same answer model without search.

| Leaderboard order | Benchmarked configuration | Search Index |
|---|---|---:|
| 1 | **Octen Search (premier, dynamic)** | **86** |
| 2 | Parallel Search (advanced, objective) | 83 |
| 3 | Keenable Search (pro) | 83 |
| — | Model only (no search) | 33 |

![Artificial Analysis Search Index: Octen Premier dynamic leads at 86; Parallel advanced objective and Keenable Pro each display 83; model-only baseline 33](assets/search-index.png)

*Chart: [Artificial Analysis, 4 Dec 2026](https://x.com/ArtificialAnlys/status/2128667649391611940/photo/1).
[Live leaderboard](https://artificialanalysis.ai/agents/search-api) ·
[Methodology](https://artificialanalysis.ai/methodology/search-api). These are
external benchmark scores, not measurements of this extension. AA filters Octen
search results to English in the benchmark; this extension does not force a language.*

For a coding agent, the web is working memory at internet scale: official docs,
existing libraries, battle-tested implementations, migration guides, and fixes
for the exact error in front of it. **An agent should not spend thousands of
tokens rediscovering a solution someone has already published.** One well-placed
`web_search` call can surface the right API, package, or fix—turning repeated
trial and error into a direct path to a successful task, with fewer wasted tokens.

### 1.0: An epic release for the pi open-source community

Built to be the web-search tool you reach for first:

- **Search specialists, not just model-provider search.** Parallel advanced Search,
  **Octen Premier Search is available in source** (fixed to dynamic results),
  alongside Keenable Pro, Exa highlights, Perplexity's standard web Search API,
  and native DeepSeek.
- **Exclusive modes.** Octen, Perplexity, Parallel, Keenable and Exa each switch the tool schema and lock
  routing to the selected API with no fallback.
- **Your model, your search engine.** Standalone APIs work independently of the
  conversation model. Log in once in a masked terminal dialog and start searching.
- **Search → read → build.** Search for solutions, fetch the primary sources,
  and implement with evidence. One tool covers both search and URL fetch.
- **Resilient by design.** Independent search/fetch preferences, automatic
  cross-provider fallback, cooldowns, and per-URL recovery that keeps successes.
- **A thin, open-source integration.** Provider-grounded evidence, no extra synthesis
  pass, no MCP server, no new runtime dependency, no system-prompt modifications.

## Install and search

**Latest source release:** [Release notes and download](https://github.com/zhexusun10/pi-better-web-search/releases/latest).
The npm package is published separately; use the GitHub or local install below to try this release.

```bash
pi install npm:pi-better-web-search
```

Then start a new pi process, or run `/reload` in an existing session. In pi's terminal:

```text
/pi-better-web-search login
```

Choose **Octen, Perplexity, Parallel, Keenable, Exa, or DeepSeek**, paste your key
into the hidden input, and press Enter. The API is available immediately without
chat-model setup or environment variables.

Try: *“Find the official migration guide and an existing library for this before
implementing it from scratch.”*

> **Default order:** Octen → Perplexity → Parallel → Keenable → Exa → DeepSeek.
> If the first ready API has a dedicated schema, it handles both phases
> without fallback. Use `/web-search-provider` to pin Octen, Perplexity, Parallel,
> Keenable or Exa ahead of the default order.

Install the latest source from GitHub, or use a local checkout:

```bash
pi install git:github.com/zhexusun10/pi-better-web-search
pi install ./path/to/pi-better-web-search
```

> Do not load this package together with `pi-web-search`. Both register a tool
> named `web_search`, and the second registration replaces the first.

Requirements: **pi 1.3+** and **Node.js 22.19+**. **Pi 1.5.2 verified** with
type checking and automated tests against pi 1.5.2 host dependencies.

## What makes it better

A focused tool with the reliability features an agent actually needs:

- **One tool, not two.** There is no separate `url_context` tool. URL analysis
  is the optional `urls` field on `web_search`. No skills are installed,
  registered, or shipped; model-facing guidance stays in the tool description
  and parameter schema.
- **Correct exposure.** The tool is hidden when the current model has no
  compatible search interface and no compatible provider is authenticated. A
  configured dedicated search API, pi-authenticated DeepSeek tools, or an
  authenticated lightweight model exposes it.
- **Automatic fallback in normal mode.** If the current model cannot search
  or a request fails, the extension tries other authenticated interfaces.
- **Remembered interfaces.** The successful search and fetch providers are
  cached under pi's agent directory. The next call uses the remembered
  interface when the current model cannot search.
- **Fresh discovery.** Adding or removing a provider, login, API key, or
  available model changes the cache fingerprint, so old preferences are not
  blindly reused.
- **Dynamic URL field.** `urls` is exposed only when at least one usable
  provider supports URL analysis. `urls` can be used alone or with `query`.
- **Raw results.** Provider data is returned in a JSON wrapper without
  deduplication, URL normalization, junk filtering, re-ranking, summarization,
  citation-marker insertion, or appended Sources sections. A final character
  guard applies structured truncation only to oversized output.
- **Capability-aware guidance.** The description covers current information,
  fact-checking, source verification/citation, and refining a search when evidence
  is insufficient. It mentions fetch only when usable. The schema prefers
  natural-language queries and makes clear that `urls` does not require `query`.
- **No system prompt changes.** The extension does not add prompt snippets,
  guidelines, loadout hooks, providers, MCP servers, or other tools.
- **Native DeepSeek Search/Fetch.** DeepSeek uses the documented
  `/v1/tools/search` and `/v1/tools/fetch` endpoints with Bearer auth.

## Tool semantics

The normal runtime schema is logically:

```ts
{
  query?: string;
  urls?: string[];
}
```

When Parallel is active, the schema intentionally switches to its official
shape:

```ts
{
  objective?: string;
  search_queries?: string[]; // 1–3 queries; required for search
  urls?: string[];            // optional; may be used without a search
}
```

Parallel search requires both `objective` and `search_queries`; URL extraction
accepts `urls` with an optional `objective`. `query` is rejected while Parallel
is active. No other provider fallback is attempted.

Octen uses `query` for search and `urls` for extraction. An optional
`extract_query` with `urls` extracts only focused excerpts, without starting a
search. The limits are 1,000 characters for `query`, 500 for `extract_query`,
and 2,048 per URL. See [Octen requests and responses](docs/search-apis.md#octen-premier-search-and-url-extraction).

Perplexity uses standard web search (pplx). Pass one string or an array of
1–5 complementary queries in `query` (up to 8,192 UTF-8 bytes each). Multiple
queries share one ranked list of up to 20 results. Pass `urls` alone for live
Markdown or add `extract_query` (up to 1,024 characters) for matching passages.
Only `query` starts a search. See [Perplexity requests and responses](docs/search-apis.md#perplexity-standard-search-and-context-apis).

Keenable runs only under its own schema. From normal mode, selecting it for
either search or fetch switches **both** phases to Keenable, without fallback.
Choose **Auto** to leave a manual lock. Use `urls` alone for live Markdown.

Include all retrieval terms in `query`. The [official schema](https://docs.keenable.ai/api-reference/openapi.json)
strongly encourages an `objective` on every search, though it is optional
(up to 1,000 Unicode characters). In 2–3 sentences on one line, describe the
evidence sought, context, sources to prefer or exclude, known facts and remaining
gaps. Never guess or include chat history, personal or confidential information.
The objective affects ranking only and requires `query`.
See [Keenable requests and responses](docs/search-apis.md#keenable-pro-search-and-live-fetch).

Exa requires both `query` and `objective` for search. Use `query` for the topic
and `objective` for source priorities, exclusions and facts to extract (up to
4,096 Unicode characters). Pass `urls` alone for full text, up to 2,048 characters
per URL. The objective is never sent to [URL fetch](docs/search-apis.md#exa-search-highlights-and-full-text-fetch).

| Mode | Model-facing fields | Search input | URL extraction | Routing |
|---|---|---|---|---|
| Normal | `query`, optional `urls` | A non-empty `query` | `urls` alone or with `query` | Provider fallback enabled |
| Parallel active | `objective`, `search_queries`, optional `urls` | `objective` + 1–3 `search_queries` | `urls` alone or with optional `objective` | Parallel only; no fallback |
| Octen active | `query`, `urls`, `extract_query` | A non-empty `query` | `urls` alone or with optional `extract_query` | Octen only; no fallback |
| Perplexity active | `query`, `urls`, `extract_query` | A string or 1–5 strings | `urls` alone or with optional `extract_query` | Perplexity only; no fallback |
| Exa active | `query`, `objective`, `urls` | `query` + required `objective` | `urls` alone or alongside search | Exa only; no fallback |
| Keenable active | `query`, `objective`, `urls` | `query` + optional `objective` | `urls` alone or alongside search | Keenable only; no fallback |

The bullets below describe the normal schema unless otherwise noted.

- `query` searches the web in normal mode. Outer whitespace is trimmed; search
  operators are otherwise passed through unchanged. If DeepSeek is selected and
  the query exceeds 128 Unicode characters, the tool returns an error with the
  actual length and limit, asking the model to shorten the query and retry. It
  does not send the query or silently truncate it. Other providers may accept
  longer queries. Parallel search uses `objective` and `search_queries` instead.
- In normal mode, `urls` analyzes the listed pages. URLs can be used **alone** or
  together with `query`. A query plus URLs performs a separate web search and then
  analyzes the URLs. Omit `query` when only fetching the supplied URLs. In Parallel
  mode, use `urls` alone or add the optional `objective`; do not send `query`.
- If supplied, `urls` must contain **1–20** non-empty strings, each at most
  **8192 Unicode characters**.
- All schemas reject extra arguments (`additionalProperties: false`);
  runtime validation also rejects unknown fields such as `model`, `provider`,
  and `mode` before any provider request.
- The normal schema requires at least one non-empty `query` or one valid URL;
  the Parallel schema requires a valid URL or both `objective` and
  `search_queries`. These rules are enforced at runtime rather than with a
  top-level `anyOf`, for compatibility with all model providers.
- The `urls` field is hidden when no usable interface supports URL analysis. In
  that configuration `query` is required, and its description contains no
  URL/fetch guidance.
- Search and URL analysis may use different providers only in normal mode.
- Research can use explicit follow-up calls: search, inspect the evidence, refine
  the query if needed, then fetch relevant sources when available. There is no
  automatic fixed search chain or global query-length cap from the skills; see
  [query length and chained calls](docs/search-skills.md#query-length-and-chained-calls).

Search and URL fetching complete independently: a successful search (including
zero results) or any successful URL fetch is returned even if the other work
fails or lacks an interface. Search failures appear in `search.error`; URL
failures appear in `fetched[].error`. Successful provider data is not replaced
by a whole-call error. Only invalid request structure or no successful requested
operation produces a tool error (`isError: true`). Explicit cancellation still
stops immediately.

### Agent-visible returns

All final content blocks use `type: "text"`; there are no separate success,
partial, or failure content types:

| Outcome | Agent-visible text | `isError` |
|---|---|---|
| Success | JSON containing the raw search and/or fetched data | omitted |
| Partial success | JSON retaining successful data plus `search.error` and/or `fetched[].error` | omitted |
| Complete failure | `Failed: ...` with actionable errors | `true` |

A search-only DeepSeek query-length rejection uses the actionable message
without the `Failed: ` prefix. For combined requests, the same message is in
`search.error` if fetching succeeds. Oversized JSON is guarded as documented
below and may end with `[truncated]`. Progress uses `onUpdate`, not an additional
final return type.

### Pi Code Mode

In Code Mode, `await tools.web_search(...)` returns an object. This example
uses the normal schema with URL fetching enabled.

```js
const result = await tools.web_search({
  query: "Node.js release schedule",
  urls: ["https://nodejs.org/en/about/previous-releases"],
});
if (result.search_status === "failed") {
  return { error: result.search?.error, fetched: result.fetched, truncated: result.truncated };
}
return result;
```

Pi shows the active provider's return types alongside its inputs. For example,
Octen returns `search.results[].highlight` and `fetched[].data.highlights`;
Parallel returns `excerpts` arrays on both search results and fetched pages.
Keenable returns `search.results[].snippet` when available and live Markdown
in `fetched[].data.content`. Exa returns `search.results[].highlights` and
`fetched[].data.text`.
Perplexity returns `search.results[].snippet` and `fetched[].data.markdown` or
`fetched[].data.highlights` (a string, not an array).
Normal mode types common fields such as `url`, `title`, `snippet`, and page
`content`. Some native results nest sources under `web`,
`action.sources`, or `content` instead of providing a top-level `url`.
Additional provider fields are preserved.

Code Mode adds `search_status` (formerly `searchStatus`) to the JSON preview whenever a search was
requested. It is `"success"` even for zero results or a provider response
with its own `search.error`. It is `"failed"` when search failed but a URL
fetch succeeded. Fetch-only calls omit it. Check `fetched[].error` per URL.

If the output guard removes data, `truncated` is true. The status survives
even when `search` is omitted. Complete failures reject the call and can
be handled with `try` and `catch`.

## Dedicated search APIs

**Already logged into official DeepSeek with pi's `/login`, or configured its key
in pi's `models.json`? No second login is needed.** The extension reuses pi's
`deepseek` provider credentials for native Search/Fetch, even if the available chat
catalog is empty or has no `flash` model. Select it with `/web-search-provider fetch`
or `/web-search-provider search`. No inference model is invoked and no key is copied.
Third-party gateways merely hosting DeepSeek models are not treated as the official API.

Run **`/pi-better-web-search login`** in pi's terminal, choose **Octen, Perplexity,
Parallel, Keenable, Exa, or DeepSeek**, then paste/type the API key into the **hidden input**
and press Enter. The key is saved separately from settings/cache, and the API
becomes available immediately without restarting pi or configuring a chat model.
Saved keys override environment keys. Esc cancels without changing anything.

`/pi-better-web-search status` shows presence only; `/pi-better-web-search logout`
removes a saved key and disables its standalone API. Keys are stored in
`<pi agent dir>/better-web-search-auth.json` (restricted file permissions,
**not encrypted**). Never commit/share that file or paste keys into chat or
command arguments. Environment variables remain an optional fallback.
`/web-search-api` manages enable/disable flags; `/web-search-provider` selects
per-phase preferences. Keenable public access still requires explicit consent.
No new dependency or MCP server is installed.

Perplexity uses `POST /search` with **`search_type: "web"` (pplx, not fast)**.
Pass `urls` alone for live Markdown via `POST /v1/context`, or include `query`
for an independent search. Both endpoints use the same key. Keenable uses
`mode: "pro"` search plus live batch POST Fetch. Exa returns search highlights and
fetches full page text via `/contents`; DeepSeek uses native Search/Fetch.

| Standalone API | Search configuration | URL fetch |
|---|---|---|
| **Octen** | Premier, dynamic, up to 10 results | `/extract` full text or focused excerpts |
| **Perplexity** | Standard web, 10 results (20 for multiple queries) | Markdown or focused highlights via `/v1/context` |
| **Parallel** | Advanced (`objective` + 1–3 `search_queries`) | `urls` + optional `objective` |
| **Keenable** | Pro, 10 results, optional ranking objective in exclusive mode | Live POST Fetch: 20 URLs per keyed batch, 10 public |
| **Exa** | Auto, 10 results + highlights; objective required in exclusive mode | Full-text `/contents` |
| **DeepSeek** | 10 results + content | Native `/v1/tools/fetch` |

The first ready API in **Octen → Perplexity → Parallel → Keenable → Exa → DeepSeek**
determines the default schema. Octen, Perplexity, Parallel, Keenable or Exa
locks both phases when first or explicitly selected. See
[API setup, protocol and privacy details](docs/search-apis.md).

## Provider support

Beyond the **six standalone APIs** above, keep access to **10 native provider
classes plus Anthropic Messages**, with credential discovery and protocol-specific
routing:

| # | Provider Class | Web Search | URL Analysis | Native Protocol & Endpoint |
|:---:|---|:---:|:---:|---|
| 1 | **DeepSeek** | Yes | Yes | Native REST `/v1/tools/search` & `/v1/tools/fetch` |
| 2 | **Google Gemini** | Yes | Yes | `google-generative-ai` SSE `google_search` grounding & `url_context` |
| 3 | **Google Antigravity** | Yes | Yes | Antigravity enterprise Vertex endpoint & wrapper body |
| 4 | **Ollama Cloud** | Yes | Yes | Hosted REST `/api/web_search` & `/api/web_fetch` (`ollama.com`) |
| 5 | **OpenAI** | Yes | No | Official Responses API `web_search` tool (`openai-responses`) |
| 6 | **Azure OpenAI** | Yes | No | Azure Responses API (`azure-openai-responses`) |
| 7 | **OpenAI Codex** | Yes | No | Specialized `/codex/responses` with Codex account tokens & headers |
| 8 | **GitHub Copilot** | Yes | No | Responses routing with Copilot auth tokens & proxy endpoints |
| 9 | **OpenCode** | Yes | No | Responses routing with Pi session tracking headers |
| 10 | **xAI (Grok)** | Yes | No | Grok dialect Responses API (`web_search_call.action.sources`) |
| * | **Anthropic Messages** | Yes | No | Messages API `web_search_20260209` tool & Claude Code OAuth |

OpenAI search supports both Pi's **OpenAI (ChatGPT subscription) / Sign in with
ChatGPT** OAuth login and an OpenAI API key, as well as the separate legacy
**OpenAI Codex** OAuth login. Model and web search availability still depend
on the account and service. Pi virtual models (`pi-virtual`) are not directly
supported; automatic fallback can still use an authenticated concrete model.

URL analysis is only exposed when at least one usable interface supports it.
For example, a current OpenAI model with only OpenAI credentials gets a
query-only schema, while the same session with DeepSeek, Ollama Cloud, or Google
credentials also gets `urls`.

Provider detection follows the authenticated model's provider/API:

1. `deepseek` provider (DeepSeek native search/fetch)
2. Antigravity or Google Generative AI (Google Gemini & Google Antigravity)
3. Ollama Cloud (`ollama-cloud` provider or exact `ollama.com` host)
4. xAI with `openai-responses` (xAI Grok)
5. OpenAI-compatible Responses APIs (OpenAI, Azure OpenAI, OpenAI Codex, GitHub Copilot, OpenCode)
6. Anthropic Messages (Claude)

All standalone APIs support masked terminal login or environment-key fallbacks.
Use `/web-search-api [octen|perplexity|parallel|keenable|exa|deepseek]` to manage
them. See [dedicated API setup](docs/search-apis.md) and [search description
notes](docs/search-skills.md).

See [Providers](docs/providers.md) for request shapes, auth quirks, and URL
support per family.

## Choose providers in the terminal

Run `/pi-better-web-search` or `/pi-better-web-search help` to list all terminal
commands, including login, search/fetch preferences, and API enable/disable settings.

Run `/web-search-provider` to choose a preferred provider separately for
**Web Search** and **URL Fetch**. Or open either picker directly:

```text
/web-search-provider search
/web-search-provider fetch
```

The picker lists usable standalone APIs and authenticated native providers with
eligible lightweight models that support the selected operation. Choose **Auto** to restore automatic selection;
Esc leaves the setting unchanged. Selecting a provider does not change the
conversation model. Selecting **Octen, Perplexity, Parallel, Keenable or Exa** for either
phase pins both phases and their input/output schemas, overriding automatic
priority. A disabled API or missing key blocks the call instead of rerouting it.
Select another exclusive API or choose **Auto** in either picker to clear the pin.
Auto can still select an exclusive API according to the default order.

A manual choice is normally a **preference, not a lock**: the standalone API or
newest eligible native model is tried first, even after a previous failure or
Retry-After. **Exclusive modes are the exception:** the selected exclusive
API locks both phases and disables fallback. In normal mode errors, timeouts,
and unavailable providers allow the remaining candidates to be tried.
URL fetching still retries only unresolved URLs. Input validation and
cancellation retain their existing behavior.

Choices persist across sessions in `~/.pi/agent/better-web-search-settings.json`
(respects `PI_CODING_AGENT_DIR`; override with `PI_BETTER_WEB_SEARCH_SETTINGS`):

```json
{ "version": 1, "search": "openai", "fetch": "deepseek" }
```

Only provider ids and API enable/disable toggles are saved, never credentials.
These settings are separate
from the automatic success cache: fallback successes and fingerprint changes
never overwrite them. Only ordinary, non-exclusive preferences are skipped
when unavailable.

## Automatic selection and fallback

Dedicated retrieval APIs have no chat-model tier and can expose the tool on
their own. For model-backed interfaces, only lightweight models are eligible:
**OpenAI = `luna`, Claude = `haiku`,
all other brands (including DeepSeek) = `flash`**. This is a strict allowlist,
not live price detection. It applies to model-backed search, URL analysis,
current models, cache hints, and fallback. Pi-authenticated DeepSeek native tools
are an API-only exception: they use no inference model and need no `flash` id.
Without an eligible model, pi-authenticated DeepSeek tools, or a standalone API,
the tool stays hidden; it never silently upgrades to another inference-model tier.

An exclusive mode uses one API for both phases. In normal mode, manual
preferences come first, then **standalone DeepSeek**, then native providers
in this order:

1. The newest eligible model of the current conversation's provider is tried
   first, subject to provider/model failure cooldowns. The conversation model
   itself is not privileged over a newer lightweight sibling. An unsupported
   conversation API does not discard this provider preference.
2. A remembered successful provider from the preference cache is tried next
   when the cache fingerprint is current, reselecting its newest eligible model.
3. The remaining provider families are tried in this fixed order:
   **DeepSeek → Ollama → Google → OpenAI → xAI → Anthropic**.
4. Within a family, brand order comes first: DeepSeek, OpenAI, Claude,
   Gemini/Gemma, then other gateway brands. Within a brand's lightweight tier,
   numeric versions sort newest first: `6.1 > 6`, `5.10 > 5.5`. Claude supports
   both dotted and dashed versions, ignoring date suffixes. Gateway models are
   classified by brand, not API family. Ties are deterministic.
5. Alternate providers are considered before additional models of an already
   represented provider; siblings are then tried round-robin across families.
   A provider-wide failure skips that provider, while a model-specific failure
   (including a model-specific 403) can fall back to a sibling.

Search and URL fetching each allow one initial attempt plus at most 6 fallback
attempts (7 actual attempts per phase); skipped candidates do not consume the limit.
Model ranking applies only to supported APIs: for example, the built-in
`opencode-go` DeepSeek models use `openai-completions`, which this extension
cannot search through and does not reinterpret as Responses.

Versions are discovered from pi's available authenticated models, not a
hardcoded list or an external catalog lookup. Older lightweight models can be
fallbacks, but `terra`, `sol`, `astra`, `sonnet`, `opus`, `pro`, base models,
and unknown tiers are not substitutes for the required lightweight tier.

If a provider errors, the extension records the attempt and moves to the next
interface. An overlong query rejected by DeepSeek stops search fallback without
trying another search provider or updating its health state; independently
requested URL fetching still runs. Aborts stop immediately. Each search or URL
fetch attempt waits up to 60 seconds for HTTP response headers or provider output.
After headers, a separate 60-second inactivity deadline waits for output. Each
non-empty response body chunk or provider event resets it, so active streams are
not cut off due to their total duration. SSE keepalive comments do not count as
output. User cancellation and provider errors still stop the attempt. Set
`PI_BETTER_WEB_SEARCH_TIMEOUT_MS` to override both deadlines (integer milliseconds
from 1 to 2,147,483,647; invalid values use the default). If every attempt fails, the tool returns an error whose message
contains the provider errors. DeepSeek/Ollama preserve completed URLs if a later
request hits a global HTTP or transport error, retrying only unresolved URLs.
Provider/model routing remains in `details.attempts`. For a URL-only call, the
error also reports the per-URL failures. Provider error bodies and model-facing
error text are bounded to prevent an oversized error from filling the context.
Individual SSE frames (including unfinished lines) are limited to 4,194,304
UTF-16 code units; an oversized frame triggers fallback rather than unbounded
buffering. This is not a total stream-size limit.

Provider-wide failures (auth, balance, network, timeout, malformed request) and
model-specific failures are remembered for the life of the extension process.
On later calls, model-backed automatic routes are moved behind healthy model routes
for search and fetch independently. Explicit preferences and standalone API order
are not displaced by health cooldowns. The cooldown starts at 60 seconds, doubles
when a subsequent attempt after expiry fails, and is capped at 10 minutes.
Concurrent failures during the same cooldown do not extend it; a successful
search or a fetch with at least one successful URL and no provider transport
error clears it. Set
`PI_BETTER_WEB_SEARCH_FAILURE_COOLDOWN_MS=0` to disable this behavior. Calls
already in flight may still try the same candidate at the same time.

### Cache fingerprint invalidation

The preference cache is stamped with a fingerprint of all authenticated chat
models known to pi, derived from sorted `provider/model@baseUrl` values. Adding
or removing a provider, login, API key, or available model changes the
fingerprint. A changed fingerprint means:

- the old cached provider is **not** used as the first choice;
- automatic discovery starts again from the current provider and family priority,
  after any usable explicit preference;
- the cache is rewritten only after the next successful search/fetch;
- stale, unverified preferences are not carried into the new fingerprint.

A cache entry is only a hint. Credentials are resolved again on every call, and
the referenced provider must still be available and support the operation.

## Terminal display

The tool name remains `web_search`, but the terminal title distinguishes
**Web Search**, **Web Fetch** (URLs only), and **Web Search + Fetch**. The result
shows the actual successful operation and interface; expand it to see the raw
provider output. DeepSeek and Ollama use standalone APIs without a `model`
request parameter, so they display e.g. `Fetch: deepseek API /v1/tools/fetch`,
not a chat model name. `details.routes` records these interfaces; native API
routes omit `model`. Older `details.model`/cache fields identify the credential
selection candidate, not an inference model used by those native APIs.

If an older model/search label persists, reload or restart pi and check that
`pi-web-search` is not also loaded; both extensions register `web_search`.

## Cache

Default path:

```text
~/.pi/agent/better-web-search.json
```

The path respects pi's `PI_CODING_AGENT_DIR` setting. Override it directly with:

```bash
export PI_BETTER_WEB_SEARCH_CACHE=/path/to/better-web-search.json
```

Example contents:

```json
{
  "version": 1,
  "fingerprint": "0123456789abcdef0123456789abcdef",
  "search": { "provider": "deepseek", "model": "deepseek-v4-flash" },
  "fetch": { "provider": "ollama-cloud", "model": "qwen-4-flash" }
}
```

Only provider and model identifiers plus the fingerprint are stored. API keys,
OAuth tokens, and other credentials are never written to this file.

To clear the remembered preferences, delete the file:

```bash
rm ~/.pi/agent/better-web-search.json
```

A missing, unreadable, or corrupt cache is treated as empty and never breaks a
tool call.

## Raw provider results

Provider content is returned in a JSON wrapper, with known billing, request
tracking and selected processing time fields omitted from standalone API responses.
Source dates, search results, page text and source
evidence retain their provider values. A search looks like this:

```json
{
  "search": {
    "answer": "provider text when available",
    "results": "the provider's raw results",
    "citations": "the provider's raw citations",
    "searchQueries": ["provider query"],
    "groundingMetadata": "raw provider metadata"
  },
  "fetched": [
    {
      "url": "https://example.com",
      "data": "the provider's raw fetch payload"
    }
  ]
}
```

- Duplicate URLs are not deduplicated.
- Tracking parameters and junk-looking URLs are not normalized or filtered.
- Results are not re-ranked or summarized.
- Citation markers are not inserted, and no "Sources" or "Additional results"
  sections are appended.
- Redirects are not resolved and sources are not derived.
- Known standalone API bookkeeping is omitted: Parallel `search_id`, `usage`,
  `warnings`, `session_id` and root `metadata`; Keenable `mode` and `usage`,
  Perplexity `id`, and Exa `requestId` / `costDollars` / `searchTime` /
  `warnings` / `resolvedSearchType`. Provider `server_time` values and Exa
  `notices` remain available to the model.
  See [response metadata handling](docs/search-apis.md#interfaces).
- Most adapters preserve unknown fields when results fit the size guard. Octen
  keeps only evidence fields and returns neutral errors instead of raw diagnostics.

A final output-size guard limits model-facing results and errors to **96,000
Unicode code points** by default. Normal-sized results retain their original
fields and formatting. If indentation alone exceeds the limit, compact JSON is
returned without dropping data or setting the truncation flag.

When even compact JSON is too large, the guard allocates space across sibling
fields and array entries, redistributing unused space. Recognized link and
identity fields (`url`, `uri`, `href`, `link`, `title`, `name`, `id`, and common
aliases) stay complete; if they cannot fit, the associated entry or branch is
omitted instead. Standalone URLs and entries in link/citation arrays also stay
whole. When a text cut would split a recognizable embedded URL token (such as
`https://`, `mailto:`, or `www.`), the incomplete token is omitted. Relative
links or bare domains in unrecognized fields cannot always be identified. Other long strings may be shortened, and fields or trailing array
entries omitted; results are not re-ranked or summarized.

The JSON portion remains valid, followed by a single `[truncated]` line. No
output-size truncation metadata or per-string markers are added to the JSON.
Because of the trailing line, the complete text is not itself valid JSON.
`details.truncated` is also set to `true` when data is actually removed.

Change the limit **before starting pi**:

```bash
export PI_BETTER_WEB_SEARCH_MAX_CHARS=100000
```

In PowerShell, use `$env:PI_BETTER_WEB_SEARCH_MAX_CHARS = "100000"`. The limit
is in code points, **not tokens**, and does not adapt to the current model's
context window. The marker counts toward the limit. If truncation is needed and
the limit is 11–13 characters, only `[truncated]` is returned; below 11
characters the marker does not fit and only a minimal JSON value is returned.
`details.truncated` remains true in both cases. There is no continuation or
pagination cache: retry individual URLs or raise the limit if more content is
needed.

## Exposure rules

`web_search` is exposed when either:

- the current conversation model is lightweight and supports a provider-native
  search interface; or
- at least one authenticated available lightweight model maps to a supported
  provider family; or
- pi has configured official `deepseek` provider credentials for native
  Search/Fetch (no available chat model or `flash` id needed); or
- a dedicated search API is configured and usable (no chat model needed).

For model-backed interfaces the same lightweight restriction applies to `urls`;
standalone **Octen, Perplexity, Parallel, Keenable, Exa, and DeepSeek**, plus pi-authenticated
DeepSeek native tools, expose it without a chat-model tier.

For an unsupported current model with no compatible login or API key, the tool
stays hidden (removed from the active tool set). The extension never calls an
unauthenticated provider. When the set of available providers or credentials
changes, the extension re-evaluates and re-registers the same `web_search` name
with the appropriate schema variant.

## DeepSeek native Search/Fetch API

This package supports DeepSeek's native search and fetch APIs. The older
project's Anthropic-compatible DeepSeek chat route is **replaced** by this
native API; DeepSeek models are routed to it even when their underlying chat API
is Anthropic Messages compatible.

```text
POST https://api.deepseek.com/v1/tools/search
POST https://api.deepseek.com/v1/tools/fetch
Authorization: Bearer <DeepSeek API Key>
Content-Type: application/json
```

Search uses `query`, `count: 10`, and `need_content: true`. DeepSeek limits
`query` to 128 Unicode characters. Longer queries return an error before any
DeepSeek request is sent; the model should shorten the query and retry. For
example: `Search query is too long (129 Unicode characters). The maximum is
128 Unicode characters. Shorten the query and retry.` The raw `results` array
is returned unchanged,
including `rerank_score`, `title`, `url`,
`snippet`, `summary`, `content`, `site_name`, `site_icon`, `date`, `authority`,
and any unknown fields.

Fetch sends `{ "url": "..." }` and preserves the raw `{ title, content }`
response. URLs must be at most 8192 characters, use HTTP/HTTPS, include a host,
and omit credentials.

DeepSeek errors use the OpenAI-compatible error shape. Search errors and global
fetch errors switch providers; `403` and `404` fetch failures are reported
against the individual URL so the orchestrator can retry only that URL elsewhere.

See [Providers](docs/providers.md#deepseek) for the full request, response, and
error details.

## Security and privacy

- Native model credentials use pi's registry. Standalone API keys can be saved
  through the masked terminal login in a separate restricted-permission,
  unencrypted credential file; saved keys precede environment fallbacks.
  Settings/cache never contain keys. Never commit/share the credential file.
- The cache stores only provider/model identifiers and a fingerprint.
- Search queries and requested URLs are sent to the selected provider's API.
- The extension has no telemetry, analytics, or third-party service of its own.
- A call may use an authenticated provider other than the current conversation
  model, which can incur usage on that provider.
- Provider error text and tool results can contain request identifiers or page
  content. Redact them before sharing logs or session exports.

See [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## Verified

- **Pi 1.5.2 verified**: type checking and automated tests against pi 1.5.2
  host dependencies, with CI passing on Node.js 22 and 24.
- **Unit and integration tests** covering exposure, schema variants,
  provider request shapes, SSE parsing, raw-result preservation, fallback,
  cache invalidation, URL handling, truncation, and abort behavior.
- **Real DeepSeek Search/Fetch run** with a real API key: 10 raw search results,
  summaries and content, valid fetch payloads for normal pages, and documented
  errors for 404 and invalid URLs.
- **Real pi process end-to-end run**: a mock unsupported current model plus
  DeepSeek credentials exposed `web_search`, called it, auto-switched to the
  native DeepSeek API, returned 10 raw results, and answered with the tool
  result attached.
- Other provider families are covered by unit/integration tests with mocked
  requests and streams; live credentials for every provider are not required.

The opt-in live DeepSeek test is reproducible from a repository checkout:

```bash
DEEPSEEK_API_KEY=... npm run test:live:deepseek
```

## Compatibility

- **pi 1.3+**. The extension uses the current extension tool and model registry
  APIs.
- **Node.js 22.19+**. Pi loads the TypeScript extension directly; there is no
  compile step.
- Pi provides `@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai`, and
  `typebox` as host packages. They are declared as peer dependencies and are
  not bundled.
- Upstream provider API changes may require adapter updates. Unknown provider
  fields are preserved rather than rewritten.

## Development

```bash
npm ci --ignore-scripts
npm run check
npm test
npm run verify:package
npm run build
```

`npm run build` runs the checks and tests, verifies the npm file list, and packs
`dist/pi-better-web-search-2.0.0.tgz`. Nothing is published automatically.

The test suite uses plain `.mjs` files that import the `.ts` sources directly.
It mocks `globalThis.fetch`, uses a temporary cache file, and exercises
exposure, fallback, cache invalidation, raw-result preservation, truncation,
URL handling, and provider switching.

See [Testing](docs/testing.md) for live-provider tests and the real pi
end-to-end procedure. See [Publishing](docs/publishing.md) for the release
checklist.

## Contributing

Use English for issues, pull requests, and primary documentation. Chinese
translations are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before
changing provider behavior, exposure rules, or output handling.

The extension keeps one invariant above all others: **trust the provider's
result**. Do not add cleanup that rewrites, filters, re-ranks, summarizes, or
reconstructs provider data.

## License

MIT. An independent community package, not an official Pi product.

The `web_search` extraction is derived from the MIT-licensed
[`pi-web-search`](https://github.com/ttttmr/pi-web-search) project. The
repository structure and documentation conventions are inspired by
[`pi-trim`](https://github.com/zhexusun10/pi-trim).
