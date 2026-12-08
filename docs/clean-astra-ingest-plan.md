# Clean Astra ingestion

## Outcome

Build and serve one new Khabar edition from a fresh poll of the configured publishers and channels. Start with zero reports, posts, decisions, summaries and published stories. A publisher returning a URL from yesterday is a legitimate fresh discovery. Keep the previous edition available during the run. The database to replace in the reader is the run-specific edition under `data/runs/`. Preserve `data/khabar.sqlite`, old runs, model weights and benchmark results. Physical deletion is a separate retention decision.

## Implement in order

1. **Separate source registration from sample content.** In `workers/newsroom.mjs`, give `initialize` an independent `sourcePack` option, defaulting to true. Always register collectors. Call `seedEdition` only when requested and `loadSourcePack` only when requested. Today, `initialize(db,{seed:false})` still imports the bundled wire articles.
2. **Add a clean input mode.** In `workers/khabar.mjs`, add boolean `--clean` to live `ingest`. Require a new run directory, including rejecting an orphan directory with existing files before opening its SQLite databases. Allocate it exclusively so a second invocation cannot reuse it. Reject combinations with `--from` or `--input`. Save the mode and the requested reader-summary setting in the manifest. For clean collection, call `initialize(db,{seed:false,sourcePack:false})`. Keep backwards compatibility for manifests without these fields. Resume from the existing frozen input and saved decisions. If collection was interrupted before freezing, resume under the original clean settings.
3. **Reuse the current editorial pipeline.** Poll the configured accounts, run eligible transcriptions, freeze inputs and use Astra for full-text editing and headline grouping. Use the existing local Qwen pass for reader summaries when requested. Preserve the current source permissions, timeline and perspective thresholds, and original-publication links. Use the edition preview server because the standalone server can bootstrap sample stories.
4. **Make the result easy to inspect.** Extend the run summary with distinct public Read and Watch counts, reports with full text, reports with saved reader summaries, and distinct reports and investigations offering each view. Compute these from the final edition using the existing wire and story-availability functions after the summary pass. Preserve existing collection, completion, latency and token metrics. Record partial collector outcomes separately from editorial failures. On a clean run, count the rows immediately after source registration and before polling so the manifest records that the input began empty.
5. **Test without paid calls.** Add a temporary-database test showing that clean initialization registers accounts with zero wire reports and published stories, while normal initialization still loads its source pack. Exercise new-run collisions, a partial collector result and resume with a fixture collector and mock editor. Verify a repeat resume performs zero extra Astra calls for completed work, a related multi-report fixture exposes its supported views, and a singleton hides both. Run the repository suite with `node --test`.

## Run once after the implementation passes

```powershell
Set-Location C:\Projects\khabar\fresh-start
codex login status
$run = 'astra-clean-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
node --env-file-if-exists=.env workers/khabar.mjs ingest --clean --editor astra --run $run --summaries --view
```

Use the signed-in desktop PowerShell session for the live run. Status and recovery use the same run ID.

```powershell
node workers/khabar.mjs status --run $run
node --env-file-if-exists=.env workers/khabar.mjs resume --run $run --view
```

## Verify and switch feeds

Open the printed preview URL. Verify that its `/health` response names the new run, its manifest names Astra and its post-registration counts are zero. Check that the feed contains fresh poll results. Open a full article or summary if available. For every enabled investigation filter, confirm that a matching card opens the cited content. An edition can legitimately contain zero qualifying investigations. Inspect collector failures, eligible report counts and grouping results before treating an empty filter as a UI defect. A partial collection can produce a usable preview and a nonzero process exit.

Promote the verified preview by using its URL as the current feed. If the previous port is required, stop the old preview only after verification, then start the new run on that port. Reopening either saved edition requires no inference. Keep the previous run ID and preview URL for rollback.

## Paid usage

The usual Astra workload is two turns per eligible full-text report and at most one extra headline-grouping turn per ingestion attempt. Failed turns and retries can add usage. The previous refresh recorded 29 attempted calls, with 376,979 input tokens and 3,756 output tokens reported across 27 calls. Treat that as a reference workload. The new corpus determines the actual total, and token counts alone do not establish personal-plan credits. Do not run the paid benchmark or regenerate the previous feed as part of this reset.
