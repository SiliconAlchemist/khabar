# Run Khabar locally

Use PowerShell with Node 24.12 or newer. Python 3 on PATH is needed for publisher feeds and documents. Reading the bundled edition and source pack works without a provider account or model server.

From the repository root, run `npm.cmd ci` and `npm.cmd run build:ui` before opening the reader or a saved edition. To run the software tests, use `npm.cmd test`.

## Run and compare automated editors

Open a post marked **Read full article** or **Read summary** to read it in Khabar. Full articles retain the publisher's attribution and license. Summaries use the stored licensed text or a complete publicly readable article body from a configured publisher. A headline alone stays linked to the original.

Add `--summaries` to an ingestion to generate short reader summaries. To backfill a saved edition, run `node workers/khabar.mjs summarize --run <run-id>`. This uses local Qwen and requires its installed weights plus Python's `beautifulsoup4` package for publisher pages. Repeating the command checks source content and reuses summaries of unchanged articles.

Astra is the default editor for new `ingest` and `edit` runs. The Codex CLI uses your ChatGPT login and plan allowance. Each eligible report normally uses two model turns. To try it on the same frozen inputs as your local editors, run:

```powershell
codex login status
node workers/khabar.mjs edit --from demo-qwen --run demo-astra --view
```

Use `node workers/khabar.mjs ingest --run daily-astra --view` for fresh sources. Pick a new run ID for each edition. Use `resume --run demo-astra` to continue an interrupted run with its original editor. Reopening a completed edition with `feed --run demo-astra` uses no model turns. Astra skips grant-restricted local-only sources in both targets and evidence. For imported excerpts, set `hostedAllowed: true` only when hosted processing is authorized. Select `--editor qwen` or `--editor inkling` for local processing.

Astra also reviews up to 240 public headlines in one additional turn when the edition has eligible metadata-only reports from multiple publishers. It can group coverage, select dated reporting and label angles supported by the headlines. These timelines use publisher publication dates. The run saves this review in `headline-coverage.json` for reuse on resume and reports the number of published headline groups separately from full-text decisions.

Run these commands from the repository root. Qwen looks for the bundled Vulkan runtime in `data/local-ai/` or the directory specified by `KHABAR_LOCAL_AI_DIR`. Inkling and Ministral use a compatible `llama serve` on PATH, or set `KHABAR_LLAMA_SERVER` to an installed server executable. Model installation checks the weight checksum and reuses verified copies. Optional `KHABAR_GPU_LAYERS` controls GPU offload.

```powershell
node workers/khabar.mjs doctor
node workers/khabar.mjs models install qwen inkling
node workers/khabar.mjs ingest --editor qwen --run demo-qwen --view
node workers/khabar.mjs edit --from demo-qwen --editor inkling --run demo-inkling --view --port 4182
node workers/khabar.mjs report --runs demo-qwen,demo-inkling
```

The models and feed servers run in separate processes. The launcher uses one GPU model at a time. Feed previews can stay open when the model switches. Use `models serve qwen` to start inference independently or `models stop qwen` to stop a managed server. Use `feed --run demo-qwen` to reopen a saved edition. If the usual port is busy, the launcher prints a free port. Set `--port` if you need a specific port, add `--lan` for a phone, or run `feed stop --run demo-qwen` to close its server.

Each ingestion creates a separate SQLite edition from eligible source snapshots. A collector failure leaves the successful sources available and prints a partial summary. Use `status --run demo-qwen` and `resume --run demo-qwen --view` to inspect and rerun unfinished work. For a repeatable import, add `--input <file.json>` with an array of records containing `url`, `title`, `publisher`, `kind`, `language`, `publishedAt` and `text`. Set `excerptAllowed: true` for text you have permission to display as a quoted excerpt. For a transcript, use the original video URL and video kind. The run directory under `data/runs/` contains the input manifest, decisions, per-call logs and a summary.

To open primary documents for fact-checking, prepare the same fields in an approved source list with `excerptAllowed: true`, then capture them and include them during ingestion.

```powershell
node workers/khabar.mjs evidence capture --input approved-sources.json --output data/evidence.json
node workers/khabar.mjs ingest --editor qwen --evidence data/evidence.json --run evidence-qwen --view
```

With `BRAVE_SEARCH_API_KEY` set, `--live-web` adds live search leads. Evidence that the editor can quote comes from the corpus and captured originals. Replay uses the frozen evidence so it can run without browsing.

### Benchmark

```powershell
node workers/khabar.mjs bench validate --suite v1
node workers/khabar.mjs bench --suite v1 --editors qwen,inkling
node workers/khabar.mjs bench compare --suite v1 --editors qwen,inkling
node workers/khabar.mjs bench export-astra --suite v1 --dry-run
```

Add `--limit 2` to exercise two held-out cases per local track. The included v1 rehearsal contains 25 attributed editorial paraphrases across six families, with provisional reference labels. It uses English fixtures. The larger annotated corpus, bilingual source slices and Watch transcripts described in the benchmark plan are follow-on dataset work. Use the report for debugging and small matched comparisons. Install Ministral with `models install ministral` and append it to `--editors` when its weights and runtime are available.

Run `bench export-astra --suite v1` to write the four packets. Submit each packet's system instruction and prompt in a fresh Astra session at standard speed. Save each reply as one JSON file with the packet's `id`, `digest` and the parsed `answer`. Run `bench import-astra --suite v1 --answers <directory>`, followed by `bench compare`. The reporter prints the results directory. The CLI uses no paid model credentials.

```powershell
node workers/newsroom.mjs init
node server.mjs
```

Open the [home feed](http://127.0.0.1:4181/). Scroll through reports from different publishers, or switch to [Watch](http://127.0.0.1:4181/#watch) or [Read](http://127.0.0.1:4181/#read). The feed loads additional cards as you scroll. Every feed card opens a Khabar story with Timeline, Perspectives, Sources, Like, Comment, Save and Share. Comments are private to the current browser. For a report cited in a published investigation, its tabs show the linked coverage. Other reports show their publication or collection date and the original publisher. Licensed full text is available in the reader. Open original report takes you to the publisher. [Source material](http://127.0.0.1:4181/#wire/material) lists original documents. Publisher-hosted pictures and embeds need internet access.

The public feed shows English sources. A discovery without a language tag stays private until a publisher, editor or contributing creator identifies its language. For a video, confirm the original spoken language. Previously collected sources remain in the private catalog.

The initial pack includes archive items and recent reporting. It is an opening collection across beats. The date on an article is its publication date. The import time is stored independently in SQLite.

To open on a phone, stop the server with Ctrl+C and run `node server.mjs --lan`. Connect both devices to the same network and use the LAN URL printed by Node. If another instance is using port 4181, stop that instance or set `$env:PORT = '4183'` before starting this checkout.

## Refresh the sources

In a second PowerShell window in the checkout:

```powershell
node workers/newsroom.mjs ingest
node workers/newsroom.mjs media
node workers/newsroom.mjs status
```

`media` revisits older feed items missing a preview. It saves image URLs, alt text, credit and image licenses when supplied. Articles use publisher page metadata, article images or listing thumbnails. Videos use platform thumbnails. Instagram can also display the original embed. When an image is missing or fails to load, the card retains its headline and a labeled publisher cover. The backfill prints counts for unreachable pages and pages with no preview. You can rerun it after connectivity returns. Ordinary ingestion picks up new and changed previews.

`ingest` imports missing starter items, polls all enabled accounts once and reports failures by source. Successful items remain committed when another source fails. A nonzero exit indicates an incomplete refresh. The latest successful poll, checkpoint, error and retry time are available in `status`. To keep refreshing while the process is running, use `node workers/newsroom.mjs run`. Stop with Ctrl+C. On restart the worker picks up due work and expired leases. `node workers/newsroom.mjs add instagram handle` adds another professional account to the polling list. You can also submit a single source URL from **Sources**. Submissions go into the private review inbox.

| Source or feature | Configuration |
| --- | --- |
| YouTube | Set `YOUTUBE_API_KEY` for the Data API. Without it Khabar tries the public channel feed, which has a shorter history and supplies links for language review. |
| Publisher sites | The configured listings are in `workers/publishers.json`. A publisher that renders its listing only with JavaScript or denies the collector reports a failure. The Press Information Bureau and Global Voices collectors also retrieve articles and attribution. |
| Instagram discovery | Set `INSTAGRAM_DISCOVERY_USER_ID` to the querying professional Instagram account ID and `INSTAGRAM_DISCOVERY_TOKEN` to an eligible Meta token. A copied public permalink can be submitted independently. |
| Creator desk | Register the exact callback URL ending in `/api/creator/callback` with Meta. Set `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `INSTAGRAM_REDIRECT_URI` and `KHABAR_TOKEN_KEY`. Generate a persistent 32-byte base64 key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Reader menu → Creator desk lets a professional account connect, choose its Reel and submit a transcript or a WAV/MP4. Creator sessions use short-lived tokens and prompt for sign-in again on expiry. |
| Model analysis | Use `KHABAR_LLM_PROFILE` set to `qwen` or `inkling`. Launch the corresponding model server as described in the README. Set `KHABAR_MODEL_BUILD` to the weights fingerprint/version when changing weights under the same model name. |
| Transcription | Point `KHABAR_WHISPER_PYTHON` at a Python environment with faster-whisper and PyAV. Set `KHABAR_WHISPER_MODEL` to the local model directory. The worker decodes up to 30 minutes, emits timed segments and releases the stored media after successful transcription. |
| Evidence retrieval | Local source search works in SQLite. Set `BRAVE_SEARCH_API_KEY` for optional web discovery. Editor-approved HTML, CSV and plain text documents use the standard Python parser. PDF extraction needs PyMuPDF; image OCR needs Pillow, pytesseract and Tesseract with the relevant language files. |
| HTTPS deployment | Set `KHABAR_PUBLIC_ORIGIN` to the exact public HTTPS origin and preserve that Host header in the reverse proxy. Expose the public reader, creator and submission routes. Keep `/posts` and `/api/editor` on the operator host. Serve through Node for grant-aware withdrawal. |

Set secrets in the process environment or put them in the checkout’s ignored `.env` file. For the latter, start the commands with `node --env-file=.env`. Restart affected processes after configuration changes. The default database is `data/khabar.sqlite`. Set `KHABAR_DB` consistently across the server and workers to use a different database.

## What runs when

Open **Investigations** from Home for the curated stories. Their Timeline, Perspectives and Fact checks views read the published edition immediately. A standalone source report shows the publisher and the available publication or collection date until it is linked to an investigation. An empty Fact checks view means there is no published assessment for that story.

Ingestion collects sources. The newsroom worker can extract claims from queued English text with a model running. To prepare new timelines and perspectives, an editor submits related snapshot IDs to `POST /api/editor/investigate`. For a fact check, the editor retrieves evidence through `POST /api/editor/search`, reviews the claim and evidence, then includes the cited assessment in a story draft. Approve the draft and activate the edition to make the results visible to readers.

## Editorial operations

Set distinct `KHABAR_EDITOR_TOKEN` and `KHABAR_PUBLISHER_TOKEN` values before starting the server. Use the editor token to review and draft and the publisher token for activation and withdrawal. Use the same `PORT` setting in each terminal.

```powershell
$api = 'http://127.0.0.1:4181'
$editorHeaders = @{ Authorization = "Bearer $env:KHABAR_EDITOR_TOKEN" }
Invoke-RestMethod "$api/api/editor/inbox" -Headers $editorHeaders
Invoke-RestMethod "$api/api/editor/edition" -Headers $editorHeaders
```

All editorial writes take JSON. From a reader submission, review its URL and mark its receipt accepted or rejected. To publish coverage, create and approve a story revision, then activate an ordered edition. A source link in the inbox by itself does not publish a story.

| POST route under `/api/editor/` | Request body |
| --- | --- |
| `submissions` | `id` (receipt) and `state` (accepted or rejected) |
| `origin` | Existing catalog `url` and an `origin` identifier shared by reprints or cross-posts |
| `search` | A source `postId`, `query` and optional `online: true`. Web results are leads. |
| `artifacts` | Original HTTPS `url`, `language`, `issuer`, `authorization` and boolean `excerpt`. Returns a snapshot ID. |
| `investigate` | `postIds` array. With a configured model this returns draft events, perspectives, exact citations and the input windows used. |
| `drafts` | `story` using the story JSON format, `base` set to the current revision ID or null for a new slug, and optional source snapshot `inputs`. Each new quote citation takes `id`, `postId`, `origin`, `quote` and half-open Unicode code-point offsets `start` and `end`. |
| `approve` | Draft `id` |
| `activate` | `expectedEdition` from the edition read and the full ordered list of approved `revisions`, including stories to keep |
| `withdraw` | Story `slug` and `reason` |

`GET /api/editor/revision?id=…` reads a draft. `GET /posts/catalog` on the host PC lists snapshots and their analysis readiness. For an individual editor-authored story file the existing local `node server/publish.mjs path/to/story.json` command remains available.

## End-to-end evaluation

1. Open Home on a phone. Scroll past the first 16 reports, switch between Watch and Read, open a story, then go back. Check the scroll position, image credit, original link and the fallback when a publisher image fails. Compare an English video, a full-text article and a company filing in Source material.
2. Submit a Reel with sharing parameters. Check the receipt in the editorial inbox and its canonical permalink in the catalog. Submit the same link again and confirm that one source item exists.
3. Run ingestion twice. Compare source counts, last-success times and errors. A repeat run should retain the older snapshot IDs when the text has stayed the same.
4. With a model running, compare a claim about a financial quarter with the filing for that quarter. Check verbatim quote offsets and dates. Assign a shared origin to cross-posts before counting independent reports.
5. With a creator account, contribute a timed or plain transcript, permit excerpts, then approve a revision citing it. Withdraw the grant and reload the public story and feed. Check that dependent content disappears.
6. Publish two revisions from the same base, then try activating the stale one. Check for a conflict. Stop the model and reopen an already published story. The reading experience should still work.
