# Khabar

Khabar is an English-language news reader for young adults aged 18 to 29. Editors look for reporting that explains decisions readers face about education, work, housing and life online, alongside major events in India and around the world.

Khabar opens to a scrollable home feed of articles, Instagram posts, videos and editorial stories. Choose For you or Latest, filter by format and topic, or open Discover to search. Follow journalists and developing stories from the reader. Timelines, perspectives, primary sources and claim assessments use the published edition. Reader profiles, follows, bookmarks and comments stay in the current browser.

The [backend design](docs/backend-plan.md) maps the current implementation to source discovery, Instagram contributions, evidence review and versioned publication.

The [local operator guide](docs/run-local.md#run-and-compare-automated-editors) covers model installation, editorial ingestion, side-by-side feed previews and benchmarks.

Use the [local run and evaluation guide](docs/run-local.md) to open the imported source pack, refresh all configured accounts, connect a creator and review an edition.

## Open the app

Use Node 24.12 or newer. From this checkout, run:

```powershell
npm.cmd ci
npm.cmd run build:ui
npm.cmd start
```

Open [Khabar](http://127.0.0.1:4181/). The Node server serves the UI and API together. Run `npm.cmd run build:ui` after changing reader code, styles, or public assets, then refresh the browser. Run `npm.cmd test` to rebuild the reader and execute the test suite.

| Directory | Contents |
| --- | --- |
| `web/src/app/` | React entry, navigation, reader state and route helpers |
| `web/src/features/` | Feed, account, story investigations, wire, creator and analysis screens |
| `web/src/components/`, `web/src/api/`, `web/src/styles/` | Reusable reader controls, reader HTTP client and authored CSS |
| `web/public/` | HTML entry, media, fonts and icons copied into the reader build. Published images use the review records in `shared/image-credits.js`. |
| `shared/` | Image credits and investigation rules used by the server and reader |
| `design/khabar-ui-v2.pen` | Mobile and desktop design reference with adjacent assets |
| `scripts/`, `preview/` | Build commands and Chocolate preview source |
| `web/dist/`, `preview/dist/` | Generated reader and preview assets. Run `npm.cmd run preview:chocolate` to enable `/chocolate.html` on the reader server. |
| `server/`, `workers/` | HTTP routes, SQLite access, edition publication, collection and editorial commands |
| `bench/`, `test/` | Versioned editorial evaluation inputs and automated software tests |
| `data/` | Local SQLite databases, saved runs and model files excluded from Git |

For a phone on the same home network, start `node server.mjs --lan` and open the printed LAN URL for the PC’s Ethernet or Wi-Fi adapter. Stop the previous server on the same port first, or set `$env:PORT = '4183'` in a second PowerShell window. The Node server supplies both the UI and the published edition. The source-submission and analysis API is accessible from the PC.

## Publish or update a story

A new database starts with the curated stories in `server/seed/edition.json`. Use one object from that array as a template for a story file. Its lowercase slug is the permanent ID used by story links and bookmarks. Run the command from the checkout using the same `KHABAR_DB` setting as the running server.

```powershell
node server/publish.mjs .\story.json
```

A new ID adds a story to the edition and home feed. Reusing an ID updates the story in place. Refresh Home to see the change. The seed initializes an empty edition.

| Request | Response |
| --- | --- |
| `GET /api/feed` | An object containing a `stories` array of cards in editorial order |
| `GET /api/wire` | Imported source cards with publisher links, formats and available preview images |
| `GET /api/feed?q=stubble` | Matching cards, including matches in body text, sources and reporting angles |
| `GET /api/stories/delhi-air` | One full story with its body, timeline, perspectives and original sources |

## Collect sources

See [Khabar’s initial sources](docs/sources.md) for the Watch channels, Read publications and primary sources selected for story discovery.

Run a collector from the checkout. Each command writes to the same SQLite database as the API. Article collection requires Python 3 on PATH (or set `KHABAR_PYTHON` to its executable). YouTube channel collection reads `YOUTUBE_API_KEY` from the environment. Quoting channel handles is necessary in PowerShell.

```powershell
node workers/collect.mjs global-voices 3
node workers/collect.mjs pib 3
node workers/collect.mjs youtube '@Fireship' 10
node workers/collect.mjs list
```

The article limit applies to the English edition of each publisher. Global Voices collection follows publisher feed links to full articles and retains byline and license. The Press Information Bureau collector polls selected ministry listings. A partial article poll saves successful entries and exits with an error so it can be retried. Run the commands again to refresh the latest entries.

For an existing corpus or a submitted Reel, run `node workers/collect.mjs import .\sources.json`. The manifest is a JSON array. Include `url` and optional `title`, `publisher`, `author` or `publishedAt`. Use `kind` values `article`, `youtube` and `reel`. Add `language` (`en`) and either `text` or a UTF-8 `textFile` relative to the manifest for full articles or transcripts. Use `transcriptSource` for the transcript's origin. Link-only entries stay in the catalog until text is supplied. Collection and import run without inference.

Inspect the catalog with `GET /posts/catalog` on the host PC or the `list` command. Open `GET /posts/<postId>` to read a snapshot and `GET /posts/<postId>/versions` to find previous snapshots. Corrections get a new snapshot ID. YouTube watch, Shorts and share links resolve to the same catalog entry. Publication is a separate step.

## Select a model

Set `$env:KHABAR_LLM_PROFILE = 'inkling'` or `'qwen'` before launching the API or analysis worker. A local profile selects both the endpoint and model and takes precedence over individual provider settings. Restart the process to apply the change. For a custom OpenAI-compatible provider, clear the profile and set `KHABAR_LLM_BASE_URL`, `KHABAR_LLM_MODEL` and optionally `KHABAR_LLM_API_KEY`.

## Analyze source material

**Analyze a source** accepts English articles or transcripts. The local API stores the supplied text in SQLite. Each extraction contains a summary and up to five candidate claims quoted from the source. It records the model, prompt version and token usage. Verification against independent evidence comes later.

## Run with the existing local Qwen model

From the repository root, start the Qwen server using its installed weights. The default model cache is `data/models/`. If your Qwen weights and Vulkan runtime live elsewhere, set `KHABAR_LOCAL_AI_DIR` to the full path of the directory containing the GGUF file and `llama-b12441-vulkan/`. The default bundle location is `data/local-ai/`.

```powershell
node workers/khabar.mjs models serve qwen
```

Start the API from the repository root in a second terminal.

```powershell
$env:KHABAR_LLM_PROFILE = 'qwen'
node server.mjs
```

By default the API listens on loopback port 4181. The model server is only needed for new extractions. Start with short articles or transcripts that fit the configured context window, including instructions and output.

## Submit a post

To ingest a corpus, save a UTF-8 JSON array of objects with `url`, `language` (`en`) and `text`. Each entry holds the supplied article or transcript. With the server running locally, submit up to 100 entries per batch (4 MB total, 256 KB per entry).

```powershell
Invoke-RestMethod 'http://127.0.0.1:4181/posts/batch' -Method Post -ContentType 'application/json; charset=utf-8' -InFile .\corpus.json
```

The response lists each post ID in input order. `created` indicates whether that entry inserted a new snapshot. Retrying the same batch reuses the IDs. A failed batch writes zero posts. To extract claims after ingestion, run `node workers/analyze.mjs --pending` against the same database and configured model.

For a single post:

```powershell
$api = 'http://127.0.0.1:4181'
$body = @{
  url = 'https://example.org/sample-announcement'
  language = 'en'
  text = 'The school announced that the library will reopen on Monday.'
} | ConvertTo-Json
$post = Invoke-RestMethod "$api/posts" -Method Post -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
Invoke-RestMethod "$api/posts/$($post.id)/analyze" -Method Post | ConvertTo-Json -Depth 5
Invoke-RestMethod "$api/posts/$($post.id)" | ConvertTo-Json -Depth 5
```

The source URL provides attribution. Supply the article text or transcript in the request. Submitting identical content at the same URL and language returns the existing ID. Edited text creates a separate snapshot. Repeating an extraction reuses the stored result for the configured endpoint, model and prompt version. Invalid outputs and provider failures can be retried.

Interactive requests start an extraction worker on demand. For batch work, start the model endpoint and run the worker independently against the same database. It processes saved posts missing an analysis for its configured endpoint, model and prompt version. You can also supply a single post ID.

```powershell
node workers/analyze.mjs --pending
```

## Try Inkling 2 Mini locally on Windows

Install a current llama.cpp with `winget install llama.cpp` (use `winget upgrade llama.cpp` for an existing installation). Open a fresh PowerShell terminal in the checkout and run `node workers/inkling-local.mjs`. The launcher requires mainline b12611 or later, downloads Unsloth's 11.7 GB UD-IQ3_XXS text model into `data/models`, checks its SHA-256 and starts a loopback server with a 4,096-token context on port 8082. Allow GPU memory for the context and runtime as well as the weights.

In a second terminal, run `node workers/inkling-local.mjs --check`. It prints the elapsed time, summary and verbatim claims for an English example using Khabar's extractor. To use the same local model for ingested posts, set these variables in the terminal that starts the worker or API:

```powershell
$env:KHABAR_LLM_PROFILE = 'inkling'
```

See the [mainline GGUF compatibility notes](https://huggingface.co/unsloth/Inkling-2-Mini-GGUF/blob/main/Mainline_Support/README.md).

## Try hosted Inkling

Set the following in the API terminal before starting Node. On PowerShell 7, `Read-Host -MaskInput` lets you enter the OpenRouter API key without including it in command history.

```powershell
Remove-Item Env:KHABAR_LLM_PROFILE -ErrorAction SilentlyContinue
$env:KHABAR_LLM_BASE_URL = 'https://openrouter.ai/api/v1'
$env:KHABAR_LLM_MODEL = 'thinkingmachines/inkling-2-mini'
$env:KHABAR_LLM_API_KEY = Read-Host -MaskInput 'OpenRouter API key'
node server.mjs
```

A call to the analyze route sends that post's text to the configured provider. Other OpenAI-compatible chat completion endpoints can use the same three settings. Override the API port with `PORT` and the SQLite path with `KHABAR_DB`.
