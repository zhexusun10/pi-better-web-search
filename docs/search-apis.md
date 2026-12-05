# Dedicated search APIs

The extension exposes exactly one model-facing tool, `web_search`. In normal
mode it uses `query` / `urls`. Parallel and Octen each have a dedicated schema
and, when selected, use exclusive routing without fallback. Standalone services
do not need a pi chat model or a luna/haiku/flash model id. No SDK or MCP dependency
is required: the adapters use Node's native fetch, existing cancellation,
timeout, error and fallback helpers.

In the [4 Dec 2026 Artificial Analysis chart](../assets/search-index.png),
**Octen Search (premier, dynamic)** ranks first at **86**, followed by Parallel
(advanced, objective) and Keenable (pro), both shown at **83**. The model-only
baseline is **33**. See the [live leaderboard](https://artificialanalysis.ai/agents/search-api)
and [benchmark methodology](https://artificialanalysis.ai/methodology/search-api).
These are external benchmark results, not a measurement of this extension.

## Interfaces

| Provider | Search | Fetch | Optional environment fallback |
|---|---|---|---|
| Parallel | `POST https://api.parallel.ai/v1/search` | `POST https://api.parallel.ai/v1/extract` | `PARALLEL_API_KEY` |
| Octen | `POST https://api.octen.ai/search-premier` | `POST https://api.octen.ai/extract` | `OCTEN_API_KEY` |
| DeepSeek | `POST https://api.deepseek.com/v1/tools/search` | `POST https://api.deepseek.com/v1/tools/fetch` | `DEEPSEEK_API_KEY` |
| Perplexity | `POST https://api.perplexity.ai/search` | **No** | `PERPLEXITY_API_KEY` |
| Keenable | `POST https://api.keenable.ai/v1/search` | `GET https://api.keenable.ai/v1/fetch` | `KEENABLE_API_KEY` or explicit public access |
| Exa | `POST https://api.exa.ai/search` | `POST https://api.exa.ai/contents` | `EXA_API_KEY` |

Successful responses omit known API bookkeeping before reaching the model:

| Provider | Omitted fields |
|---|---|
| Parallel search | `search_id`, `usage`, `warnings`, `session_id`, root `metadata` |
| Octen search and fetch | Response envelope (`code`, `msg`, `request_id`, `meta`), plus result fields such as favicon, category, status and resolved mode |
| Keenable search and fetch | `mode` (search request mode) and `usage` (billing, credits and remaining balance) |
| Perplexity search | `id` (request tracking) |
| Exa search | `requestId`, `costDollars`, `searchTime`, `warnings`, `resolvedSearchType` |

Filtering is provider-specific. Most adapters omit known fields at the root
and retain result objects unchanged. Octen instead selects evidence fields
from each item without rewriting page text. Provider timestamps such as
Perplexity `server_time` are retained verbatim; Exa `searchTime` is a processing
duration and remains omitted.
Exa `notices` are retained because they explain how results were
produced; `warnings` are request diagnostics and `resolvedSearchType` is deprecated.
Exa fetch already returns individual documents rather than the response envelope.
Native model adapters select search results, answers and source evidence without
forwarding response-level token usage. Most adapters retain bounded, redacted
HTTP diagnostics for troubleshooting; Octen returns only neutral errors.

### Parallel: official advanced Search and Extract

Parallel uses an exclusive mode. Search sends the
official advanced request:

```json
{
  "mode": "advanced",
  "objective": "Find official TypeScript documentation.",
  "search_queries": ["TypeScript official documentation"]
}
```

Extract sends:

```json
{
  "urls": ["https://example.com/page"],
  "objective": "Summarize the page."
}
```

Search requires an `objective` and 1–3 `search_queries`; Extract accepts `urls`
with an optional objective. The model-facing schema changes to
`objective` / `search_queries` / `urls` while Parallel is active. Since that
schema is incompatible with the normal `query` / `urls` contract, Parallel
becomes the only search/fetch candidate: errors do not fall back to another
provider, and the provider picker is unavailable. Disable it with
`/web-search-api parallel` to select Octen if ready, or otherwise restore the
normal schema and fallback behavior.

Create a key at https://platform.parallel.ai and save it through
`/pi-better-web-search login`, or set `PARALLEL_API_KEY` before starting pi.
Requests use `X-API-Key`; the adapter matches returned results and errors by URL,
keeps successful pages, redacts the sent key, and omits root bookkeeping fields
listed above. No live validation request is made during login.

### Octen: Premier search and URL extraction

Search sends `POST /search-premier` with `{ query, result_type: "dynamic", count: 10 }`.
It never downgrades to regular search or changes the result mode. `query` is a
single focused question (up to 500 characters); search can return fewer than
10 results. Known URLs use `POST /extract` (1–20 URLs, up to 2,048 characters each)
with the default Markdown output. An optional `extract_query` (up to 500
characters) goes only to Extract to request focused snippets instead of the full
page. It requires `urls` and does not start a search; `query` always starts a
separate search.

The tool keeps search URLs, titles, content, and authors when available. Extract
keeps page titles, text or highlights; failed URLs do not discard successful
siblings. Both keep `time_published` and `time_last_crawled` as returned, so the
model can distinguish publication time from when the page was last crawled.
The model receives no raw upstream
error bodies, billing, warnings or request IDs. Route names are available in the
terminal. See the [Premier reference](https://docs.octen.ai/api-reference/search-premier)
and [Extract reference](https://docs.octen.ai/api-reference/extract).

Save a key through `/pi-better-web-search login` or set `OCTEN_API_KEY`. Both
requests use `X-API-Key` sent only to the official HTTPS origin. Octen locks both
phases to its `query` / `urls` / `extract_query` schema with no fallback when
selected. If both Octen and Parallel are ready, disable Parallel with
`/web-search-api parallel` to use Octen. To restore ordinary fallback, disable
both exclusive APIs.

### DeepSeek: native Search/Fetch

Terminal login works without a pi chat model. Both native endpoints use the
resolved saved/environment key as a Bearer credential, and neither sends a
model name. Extension-saved keys are not silently forwarded to arbitrary
custom model gateways. It shares credential-specific `Retry-After` across search and fetch, and rejects
malformed header keys before HTTP.

Pi's official `deepseek` provider is also supported independently: credentials
saved by pi's `/login` or configured through `models.json` are resolved through
pi's registry at request time, not copied into this extension. Provider-level
Search/Fetch discovery works without an available chat model or `flash` id.
These routes retain pi's configured native/proxy base URL and headers; extension
API toggles still apply only to the separate saved/environment standalone path.
Third-party gateways merely listing DeepSeek chat models are not promoted to
native DeepSeek Search/Fetch.

### Perplexity: standard Search API only

The request is exactly:

```json
{ "query": "your query", "search_type": "web", "max_results": 10 }
```

Authorization is `Bearer <PERPLEXITY_API_KEY>`. **Fast search is not used.**
There is no `effort`, `preset`, `model`, `tools`, conversation state or generated
answer. Neither Agent nor Orchestrator APIs are called. `results`, `server_time`
and unknown fields are returned inside `search` without rewriting the results;
only the outer request `id` is omitted.

Perplexity alone exposes a query-only schema. Configure Keenable or an existing
URL-capable provider to add `urls`; a combined call can search with Perplexity
and fetch with another provider. A search success is preserved if fetch fails.

Create a key at https://console.perplexity.ai and save it through
`/pi-better-web-search login`. `PERPLEXITY_API_KEY` is an optional fallback. Never paste a key into chat. If a key is
exposed, rotate it in the console. Missing credentials never trigger an
unauthenticated Perplexity request.

### Keenable: pro search and live fetch

Search sends `{ "query": "...", "mode": "pro", "max_results": 10 }`, not the
fast `realtime` mode. Fetch uses GET with URL-encoded `url` and `live=true`,
without an LLM extraction `prompt`. Response content and source metadata are
preserved; the outer search `mode` and billing `usage` fields are omitted.
Keyed requests use `X-API-Key: <KEENABLE_API_KEY>`.

Without a key, explicit public access uses `/v1/search/public` and
`/v1/fetch/public` with `X-Keenable-Title: pi-better-web-search`. It is **off by
default**. The terminal asks for consent before enabling it: queries, URLs and
results are sent to Keenable under its public data policy and IP rate limits.
Do not send secrets or personal data. Get a production key at
https://docs.keenable.ai/api-keys. An invalid/expired key never silently
switches a request to public access. Each adapter request rechecks public
consent, including later requests in a URL batch. A key disappearing or logout
between search and fetch cannot silently enable public access; completed search
results/pages remain available while unresolved URLs follow normal fallback.

Target errors (404, extraction failure, target-blocked/private-URL 403 codes)
are per-URL failures. Auth, balance, rate limits and provider transport failures
stop that provider's batch while preserving completed pages for fallback.

### Exa: search highlights and full-text fetch

With `X-API-Key: <EXA_API_KEY>`, search sends the user-approved request:

```json
{
  "query": "your query",
  "numResults": 10,
  "contents": { "highlights": true }
}
```

`type` is omitted (server default `auto`). Raw `results`/highlights, `notices`
and unknown fields are preserved. Request tracking, cost, processing duration, request
warnings and the deprecated resolved search type are omitted as listed above.
There is no chat model, SDK, Answer/Agent API or generated objective. The
model-facing contract stays `query` / `urls`; other advanced options remain
off. See the [skill comparison and decision table](search-skills.md).

URL-only calls use `POST /contents` without performing a search:

```json
{ "urls": ["https://example.com/page"], "text": true }
```

Unlike search, extraction options belong at the top level of `/contents`.
Full text is used for known-page fetch, without also requesting highlights or
summary. No forced live crawl, freshness filter or extraction budget is added.
A combined `query` + `urls` call performs both operations independently.

Fetch batches the requested URLs, inspects per-URL `statuses` even on HTTP 200,
and returns each successful raw document unchanged as `fetched[].data`. Error
statuses match either `id` or `url`, including canonical redirect URLs. Error
redaction retains the credential actually sent if login rotates it in flight.
Result identity/URL matching handles reordered responses, omitted pages, redirects with
an original `id`, and repeated input URLs; documents are never paired by array
index. A failed status or missing page text produces a per-URL error. Only
unresolved URLs proceed to another fetch provider, without discarding successful
pages. Global HTTP/transport errors use the shared cooldown/fallback handling.

Create a key at https://dashboard.exa.ai/api-keys and save it with
`/pi-better-web-search login` → Exa. Alternatively set it in the environment of
the process that starts pi; the extension does not automatically load `.env`.
For example, in PowerShell, prompt locally without echoing the key:

```powershell
$key = Read-Host "EXA_API_KEY" -AsSecureString
$env:EXA_API_KEY = [System.Net.NetworkCredential]::new("", $key).Password
Remove-Variable key
pi
```

This sets the key for that terminal and child processes, not permanently. Do
not paste it into chat or commit it. Restart pi if its parent process did not
inherit the variable. Missing credentials never trigger an Exa HTTP request;
explicit enable still requires a key. No real key is bundled with this project.

## Terminal login and configuration

```text
/pi-better-web-search login
```

Choose one of **Parallel, Octen, DeepSeek, Exa, Keenable, or Perplexity**, then
type/paste a key into the masked input and press Enter. Esc/Ctrl+C cancels
without changing files. Saved keys take precedence over environment variables;
login enables that API and resyncs the tool immediately, without restarting pi
or switching the conversation model. No billable validation request is sent.
The actual key never enters chat, command arguments, UI output or ordinary
settings. Secret entry is local TUI only, not RPC or print mode.

`/pi-better-web-search status` reports presence only. Re-running login replaces
one saved key without losing the others. `/pi-better-web-search logout` confirms
removal and disables that standalone API; it does not remove environment or
pi conversation-provider credentials. Keenable does not silently switch to
public mode on logout or if a keyed login's credential file disappears. Public
access must be enabled separately with privacy consent. Manual search/fetch
provider choices are preserved.

Keys are stored in `<pi agent dir>/better-web-search-auth.json`, overridable
with `PI_BETTER_WEB_SEARCH_AUTH`. The store is **local plaintext, not encrypted**;
new files use mode 0600 and new parent directories 0700 where supported, with
Windows relying on the user profile's ACLs. Atomic writes and a cross-process
lock protect replacements; a corrupt file is never overwritten by login.
Do not commit/share this file or its backups. No OS keychain dependency is used.

`/web-search-api [parallel|octen|keenable|exa|perplexity|deepseek]` remains the enable/disable
menu. It shows readiness and **key presence/source only**, never key values:

- **Automatic**: enable if a saved or environment key is present (the default).
- **Enable**: explicitly enable; non-public APIs still need their keys. Keenable
  can use public access after a privacy confirmation.
- **Disable**: exclude this standalone API even if its key exists.
- **Show setup instructions**: login command, console link and environment name.

Cancelling leaves settings unchanged. Saving immediately resyncs tool exposure
and URL support, without switching the conversation model. If the tool was
manually deactivated, that choice is respected.

`/web-search-provider [search|fetch]` continues to select a preferred provider
per phase, including the configured standalone APIs. While Parallel or Octen
locks routing, the picker cannot change priority. Perplexity does not support
fetch. Auto resets only the selected phase's preference.

## Priority and fallback

Search order:

1. Ready Parallel, otherwise ready Octen: the selected provider is the only
   candidate; no fallback is attempted.
2. Explicit `/web-search-provider search` preference, if usable.
3. Configured Keenable, Exa, Perplexity, then standalone DeepSeek.
4. Existing current-provider, success-cache, native-family and sibling routing.

Fetch follows the same policy: Parallel and Octen are exclusive modes; otherwise
Keenable, Exa, then standalone DeepSeek precede automatic native routing.
In normal mode search and fetch each allow one initial attempt and up to six
fallback attempts. A successful empty search is valid.
The existing partial-success policy applies across dedicated and native APIs.

There are no hidden HTTP retries. `Retry-After` seconds and HTTP dates defer
subsequent requests to that service/credential **across search and fetch**;
other providers can run immediately. An explicit preference bypasses a previous
Retry-After for its first request. Automatic model routes remain subject to health
cooldowns, but those cooldowns never displace the explicit or standalone priorities.
If fallback cannot satisfy the requested operation, the agent receives the
provider's bounded, credential-redacted error body and original `Retry-After`
header, except for Octen, which reports a neutral failure without raw diagnostics.
An active standalone backoff can report its remaining time. Native provider
HTTP errors include the header, but the extension does not enforce a
native-provider backoff or sleep on the agent's behalf.
A 401 needs a corrected key; a 402 needs
credits and is not retried in the same attempt; a 429 is rate limiting. A
credential change does not reuse another credential's Retry-After state.

## Persisted settings

`<pi agent dir>/better-web-search-settings.json` (or
`PI_BETTER_WEB_SEARCH_SETTINGS`) stores only choices/toggles:

```json
{
  "version": 1,
  "search": "perplexity",
  "fetch": "keenable",
  "apis": { "parallel": false, "octen": true, "perplexity": true, "keenable": true, "exa": true, "deepseek": true, "keenableKeyRequired": true }
}
```

Keys are stored only in the separate credential file described above, never in
ordinary settings/cache. API availability and credential source join the cache
fingerprint, without credentials or credential hashes. Internal cache/health
identities (`perplexity/search`, `keenable/search-fetch`, `exa/search-fetch`,
`deepseek/search-fetch`) are
**not inference models**, are not registered with pi, and are never sent to the APIs. Terminal
routes show actual endpoints instead.

## Verification

```bash
npm run check
npm test
npm run verify:package
npm run test:live:search-apis -- all
```

The opt-in live test sends only a public example query and URL, prints HTTP
status/response shape, and skips keyed providers without a saved or environment
key when run with `all`. It tests Keenable's public endpoints if no Keenable key is present. It stops a provider
on failure rather than immediately retrying a 429. API calls may consume quota.

Sources: [Perplexity Search](https://docs.perplexity.ai/api-reference/search-post),
[pricing](https://docs.perplexity.ai/docs/getting-started/pricing),
[rate limits](https://docs.perplexity.ai/docs/admin/rate-limits-usage-tiers),
[Keenable Search](https://docs.keenable.ai/api-reference/search),
[Fetch](https://docs.keenable.ai/api-reference/fetch),
[errors](https://docs.keenable.ai/errors),
[Exa search reference](https://exa.ai/docs/reference/search),
[Exa contents reference](https://exa.ai/docs/reference/get-contents),
[Exa integration skill](https://github.com/exa-labs/agent-skills/tree/main/skills/build-with-exa).
