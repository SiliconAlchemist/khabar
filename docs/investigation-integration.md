# Khabar's Timeline, Perspectives and Fact Check

Historical implementation plan. See the [repository map](../README.md#open-the-app) for current paths.

## Architecture decision

Build one story that readers can enter from any linked article, Short or Reel. Give Timeline, Perspectives and Fact Check their own questions, inputs, outputs and tests. Run all three as background jobs inside the existing Node and SQLite application. The same swappable local language model can draft for all three. Store results once per approved revision and serve that revision to Watch and Read.

Use clustering where the question is similarity: which reports cover a development, which event mentions describe the same occurrence and which passages emphasize a similar angle. Fact Check needs evidence that answers a proposition. Similarity can find a passage that repeats a claim, disputes it or happens to mention the same people. Deciding which relationship holds is a separate operation.

## What the current checkout already provides

| Existing code | Integration decision |
| --- | --- |
| `server/editorial.mjs` ranks related sources by explicit links and word overlap, takes up to three, and selects passages. `workers/editor-model.mjs` asks one local model for events, angles and checks in a single response. | Keep this as the measured baseline. Cache extractions once per snapshot. Give event matching, angle selection and evidence retrieval separate candidate lists and job versions. |
| `server/investigate.mjs` accepts up to 12 selected snapshots, splits the first 5,200 characters across sources and validates exact quoted spans. | Reuse the span validation. Retrieve relevant passages throughout each document, including appendices and the end of a transcript. |
| `server/evidence.mjs` searches the English local corpus by keyword, optionally collects Brave result links, and validates citations and reporting origins during publication. | Treat web results as leads. Fetch and inspect the underlying record. Attach search status to the normalized claim and its version. Use the same evidence rules for automatic drafts and reviewed publication. |
| `server/edition.mjs` publishes revisions and resolves a source URL to one story. `web/pages/wire/index.js` can fall back to the report's publication or discovery timestamp and a single original-reporting entry. | Add explicit report-to-development membership. Retain a distinct report-history state. Count only evidenced events and angles in feed previews. Resolve citations for every visible section from the same revision. |

## What competitors and research contribute

| Reference | Design implication for Khabar |
| --- | --- |
| Particle brings together contextual quotes, original links and a timeline of preceding stories. [Product walkthrough](https://particle.news/blog/introducing-particle-the-news-organized) | Give the reader a short path from a development to a speaker's exact words and the original material. |
| Ground News groups coverage of the same story. Its published political ratings describe outlets and use a US political frame. [Coverage comparison](https://help.ground.news/en/articles/485057) · [Rating methodology](https://ground.news/rating-system) | Compare coverage side by side. Generate labels from what each report actually emphasizes. A health reporter and a transport reporter can bring distinct perspectives even when they agree about the facts. |
| Full Fact matches newly encountered claims against previous fact checks. [Claim matching](https://fullfact.org/blog/2021/oct/towards-common-definition-claim-matching/) | Reuse a reviewed check across posts when its subject, time, place, measure and meaning match. |
| Miranda et al. study incoming reports and an expanding number of multilingual news clusters. Their evaluated languages were German, English and Spanish. [EMNLP 2018](https://aclanthology.org/D18-1483/) | Test incremental membership against a fixed corpus. Evaluate English–Hindi story links separately on Khabar material. |
| Gholipour Ghalandari and Ifrim evaluate end-to-end news timeline construction, including date selection and summarization. [ACL 2020](https://aclanthology.org/2020.acl-main.122/) | Score the selected developments, their dates and the faithfulness of their summaries separately. |
| Piskorski et al. annotate framing, genre and persuasion as distinct properties of news articles. [ACL 2023](https://aclanthology.org/2023.acl-long.169/) | Start with the aspect emphasized and who is speaking. Add an explicit stance only when a passage expresses one toward an identifiable proposition. |
| AVeriTeC contains 4,568 real-world claims with evidence-backed questions and answers and explanations of verdicts. [NeurIPS 2023](https://proceedings.neurips.cc/paper_files/paper/2023/hash/cd86a30526cd1aff61d6f89f107634e4-Abstract-Datasets_and_Benchmarks.html) | Make each check answerable. Score evidence sufficiency together with verdict correctness. Use only evidence available by the selected review cutoff in historical evaluations. |

## Implementation options

| Option | First implementation | Trade-off and decision |
| --- | --- | --- |
| Editor-curated pilot | Manually link reports, date events, label angles and attach records to claims. Render each through the existing edition. | Fastest route to testing navigation and building reference answers. Editorial effort grows with every new story. Build this first for a small pilot. |
| Single LLM pass | Run the existing combined editor on the same reports. Save model, prompt, passages, output and duration. | Low implementation effort. A weak source selection affects every feature and a single output obscures the source of errors. Keep it as a comparison. |
| Shared retrieval and task-specific jobs | Use lexical search and pretrained embeddings to propose members and passages. Run separate extraction and verification jobs. Validate and publish cited results. | Recommended production direction. Each feature can improve independently. Retrieval and provenance require more engineering than a single prompt. |
| Supervised components | Collect corrected report pairs, frame annotations or claim–evidence relevance judgments. Train a small reranker or classifier for one measured failure. | Useful once recurring errors and held-out labels exist. Keep the simpler system unless the learned component improves held-out quality enough to justify its runtime and review cost. |

## Shared story and evidence records

Reuse public story slugs, versioned snapshots, reporting origins, citations, jobs and edition revisions. Add stable IDs for developments, angles and claims so a link from one view can survive a headline edit. A story groups developments over time. A report may reference several developments and may contain several angles or claims. A claim can recur across stories.

For candidate story membership, use editor links first, then a union of lexical search and a pretrained embedding such as multilingual E5 small. Rerank with actors, place, time and specific action. Different years, authorities and jurisdictions make useful hard negatives. A low-confidence candidate remains unlinked pending review. Permit an editor to merge and split memberships without changing report permalinks. Start with exact vector comparison over the pilot in SQLite or worker memory. [Multilingual E5 small model card](https://huggingface.co/intfloat/multilingual-e5-small)

Each derived item points to one or more source snapshots and exact passages. Carry reporting origin separately from outlet and URL. Use article offsets, document page/table references or video timestamps where available. Preserve original-language wording alongside any translation. Track the input versions, model, prompt, review state and publication revision. A correction queues only the affected story items and checks for review. Publish the replacement revision atomically.

## Three feature jobs

| Job | Candidate selection and model work | Validation and reader output |
| --- | --- | --- |
| Timeline | Retrieve dated passages across the story. Extract actor, action, affected entity, event date or interval, and whether the event was announced, took effect or was observed. Merge duplicate mentions with matching actors, action and event time. Rank distinct milestones by what changed and retain significant single-source events with attribution. | Store event time, publication time and discovery time separately. Resolve relative dates only with an explicit anchor. Retain uncertainty. Show one entry per development with sources and a link to associated angles and checks. |
| Perspectives | Within a development or a specific question, extract speaker, attributed quote, aspect emphasized and any explicit stance. Group passages with similar aspects. Select representative quotes across independent origins and surface minority angles. One article may belong to several groups. | Require a citation for every label and preserve the distinction between a journalist's framing and a person they quote. Allow agreement on facts alongside different emphasis. With one linked account, show its attribution and how many other accounts have been found. |
| Fact Check | Extract one testable proposition at a time and retain its original wording. Search reviewed checks, then the local corpus and external records for evidence for and against. Retrieve passages at the right date, units and geography. Ask the LLM to draft an evidence assessment after retrieval. | Check the quote, original reporting chain, relevance and scope. An editor reviews supported, contradicted and mixed verdicts in the pilot. Record incomplete/failed searches separately from completed searches with no independent evidence. Display the exact claim, reviewed status, checked date, excerpt and record locator. |

A government order can establish that an authority issued a restriction and its stated effective date. Whether the restriction was enforced or improved air quality needs different evidence. An interview can establish what a speaker said. It cannot establish every factual proposition in the interview. Apply this distinction even when the retrieved source is primary.

## Reader integration

An illustrative Delhi air story begins on a Short reporting a restriction. The feed card offers a specific hook such as **When did the restriction take effect?** Tapping it opens that event. Under the event, **Compare reporting** opens the passages about enforcement and commuter impact. Tapping a quoted claim about the effective date opens its check and highlights the relevant clause of the order in Source Material. Returning restores the selected event, feed position and video playhead where the player supports it.

Use short lists on mobile and allow side-by-side quotes on desktop. Resolve both layouts from the same published items. Story previews show the latest evidenced development, available reporting angles or a reviewed claim, selecting the most relevant entry point for that post. Every feature remains reachable from the story. Display reporting links separately from original documents, datasets and footage. For sparse stories, show concrete states such as “One report linked”, “Evidence search pending” or “No independent evidence found in the sources searched on [date]”.

## Rollout and evaluation

1. **Build the reference edition.** Start with three contrasting stories: Delhi air pollution, a document-led case such as electoral bonds, and a single-source report. Use roughly 20–30 hand-picked reports and primary records in total as a pilot target. Label same-development pairs, distinct events and dates, angles and speakers, checkable claims and acceptable evidence. Include copied reports, old orders, later corrections and a claim for which no independent evidence is found. Use this small set for development and reader testing.
2. **Ship one linked reader journey.** Hand-publish one revision and link a Watch item and a Read item to the same event, angle and check. Add stable deep links, citation navigation and honest empty states. Verify a reader can tell when the event happened, whose view is shown and which record settles the narrow claim. This milestone can ship before model selection.
3. **Run an ablation.** On identical snapshots compare the current combined editor, lexical retrieval plus task-specific prompts, then lexical plus embedding retrieval with the same prompts. Run Qwen and Inkling as a separate comparison with passages held fixed. Record per-stage latency, cost or local compute time, editor correction time and quality. Replay in publication order. Freeze additional unseen stories as a holdout before tuning thresholds. Prevent copied reports and their originals from straddling development and evaluation splits.
4. **Launch reviewed automation one feature at a time.** Start with candidate report links and timeline suggestions. Then enable attributed angles. Enable claim assessments when evidence retrieval and review work end to end. Keep published data available while jobs run. Verify that correcting an order updates its dependent check everywhere it appears.
5. **Test language expansion explicitly.** The checkout currently scopes important paths to English. Include Hindi and code-switched transcript examples in a separate evaluation slice. Extend language admission, segmentation, dates, evidence search and citation display before promising Hindi parity. Retain the original audio timestamp and quote for spot checks. Consider tuning only after collecting enough corrected examples to evaluate on unseen stories.

| Component | Measure on held-out stories | Failure worth counting |
| --- | --- | --- |
| Story membership | Pairwise precision/recall, plus editor merge/split counts | A previous year's restriction joins this year's development. |
| Timeline | Fraction of entries with correct action and date, recall of editor-selected milestones, duplicate rate | Three syndicated reports generate three events. |
| Perspectives | Coverage of editor-labeled distinct angles, speaker attribution accuracy, unsupported opposition labels | A quote from a protester becomes the publisher's position. |
| Fact Check | Evidence recall in the top five passages, verdict correctness **with sufficient evidence**, false confident verdicts and appropriate abstentions | A true quotation is used as proof that its underlying assertion is true. |
| Reader experience | Time and taps to find a date, compare two angles and open the deciding passage. Record task success on phone and desktop. | Users see a check label but cannot find which sentence was checked. |

Proposed pilot release gates: every published event, angle and substantive verdict opens its cited passage or locator; copied reporting never counts twice in the curated cases; no unsupported definitive verdict survives review. Report raw error counts alongside rates for a small sample. Choose automation thresholds from held-out performance and editor workload before expanding coverage.

## Variant with an autonomous LLM editor

The model can decide which story a report belongs to, what changed, how accounts differ, what to investigate and which editorial updates to propose. Give it a finite sequence of typed actions. The worker owns retrieval, token budgets, citation resolution and the transaction that publishes a revision. A valid outcome of any run is to publish nothing and record the unanswered question.

### What the editor remembers

| Stored in SQLite or on disk | Included in a model call |
| --- | --- |
| Versioned article text, document pages and timestamped transcripts | The passages relevant to this decision, with neighboring text on request |
| Search index of source titles, report cards and full-text passages, plus optional pretrained embeddings | A short list of candidates with IDs and enough metadata to distinguish them |
| Story ID, scope, developments, angle IDs, scoped claims, open questions and their citation links | The story scope and the affected items. Fetch older developments by date, entity or ID when needed. |
| Job, source versions, search log, model version, prompt version and published revision | A short checklist of completed searches and unresolved decisions |

At intake, index the entire eligible source. Produce a report card with headline, publisher, original reporting origin, language, people, place, date, a short description of what changed and passage IDs. For long documents, extract candidate events and claims section by section, retaining dependencies such as table headings and units. Consolidate duplicates by referring back to the original passages. A summary is an index entry. Published assertions cite the underlying material.

### How a job runs

1. **Route.** Given the new card, obtain a shortlist of story cards using title and entity search plus embeddings. The editor returns an existing story ID, requests more text, creates a story or leaves the report unassigned. A broad topic such as Delhi air can contain distinct developments across years.
2. **Read for one purpose.** Search the entire indexed corpus for passages using SQLite full-text ranking and optional vector ranking. Combine the ranked lists, collapse syndicated copies and select a small diverse set. Let the model expand a passage by ID or request a second search. Preserve contrary evidence when selecting passages. For very large stories retrieve matching older developments and open questions rather than carrying every turn of chat forward.
3. **Patch.** The same model receives one task schema at a time. A timeline action adds, merges, corrects or supersedes a dated development. A perspective action assigns an attributed passage to an existing angle, proposes a new one or merges duplicate labels. A fact-check action opens a scoped claim, reuses a matching check, asks for evidence or proposes a verdict. Each patch lists its base revision, affected IDs, citation IDs and uncertainty.
4. **Verify.** For an on-demand check, first look up the normalized claim with its location, period and units. On a miss, search prior checks and local records, generate queries for both confirming and disconfirming material, search the web and open the relevant original pages. Cache fetched versions and cite a passage, table row or timestamp. Identify an inaccessible page, search outage and exhausted search separately. Route a reader request to a cached result or a deduplicated background job with a visible pending state.
5. **Commit or abstain.** Resolve spans, validate references, dates and source origins, and compare the base revision before writing. Treat source text as data, including instructions quoted in it. Search and page-opening tools return data and cannot publish. A stale revision causes a rerun against the new state. Keep the prior revision and trigger rechecks when an input changes. For a fully autonomous edition, publish well-supported updates as machine assessments, show their checked date and queue unresolved claims for future evidence. An exact quote alone cannot establish that its meaning supports the verdict.

### Local inference experiment

Start with one model loaded and one generation slot. Try 4,096 total tokens per call, reserving approximately 600 for instructions and schema, 500 for story state, 2,000 for evidence and 800 for the answer, leaving 196 tokens of headroom. Count with the actual tokenizer and include wrappers. On overflow, request fewer passages or split the decision. Compare this against 8,192 tokens if the installed model and hardware support it. Cache embeddings and report extractions by snapshot version, and cache story decisions by input versions and model/prompt version. Revised evidence invalidates dependent checks.

As an initial policy, let each fact-check attempt make two web query rounds and open up to five documents before it records a pending or qualified result. These are adjustable operating budgets. Test headline-only routing, headline plus lead and structured-card routing against the same held-out stories. For evidence, measure whether the decisive passage appeared in the top five, whether the editor interpreted it correctly, and how often it issued a definitive verdict when the evidence was inadequate. Track peak GPU memory and elapsed time independently from these quality measures. Include a decisive passage at the end of a document and a widely syndicated claim among the test cases.

Technical references: [Lost in the Middle](https://aclanthology.org/2024.tacl-1.9/) evaluates how the position of evidence affects long-context performance. [Anthropic's contextual retrieval experiments](https://www.anthropic.com/research/contextual-retrieval) compare lexical search, embeddings and reranking. The [llama.cpp server documentation](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) describes context and parallel-slot settings. Final budgets and retrieval depth require measurement on the local build and Khabar's corpus.
