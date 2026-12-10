# Show Timeline and Perspectives when related coverage exists

Historical implementation plan. See the [repository map](../README.md#open-the-app) for current paths.

Implementation handoff for Sol Medium in `C:\Projects\khabar\fresh-start`.

## Reader behavior

A reader scrolling All, Watch or Read should be able to see which posts have a timeline or perspectives, open either in one tap and filter the feed to posts offering that feature. For a standalone post, omit both links and keep the available reading, source and fact-check actions.

The current Qwen demo has seven published story groups. Three have one reporting URL each. The Armenia story has two generated timeline entries and three perspective entries despite having just one member report. Use this saved edition as the regression case. Inferring availability from array length alone would expose both controls.

### Availability contract

Calculate availability for the published story and inherit it on each member post. Include the current report in the member count. Use distinct canonical public report identities, including articles and videos. Resolve duplicate URLs, embeds and snapshot versions of the same post once. Two separate reports from the same publisher can qualify. A primary document, a citation, a collection timestamp and a generated story wrapper do not add a member post.

The proposed content thresholds below let each feature qualify independently. Count distinct sourced, dated developments for Timeline. Count distinct sourced reporting angles for Perspectives using the same angle grouping shown to the reader. Normalize case and whitespace and use IDs where present. Where legacy events lack an event ID, deduplicate on normalized event date, title and status; two distinct developments can occur on one date. Use entries from the effective published view and accept its original URL or resolvable citation as a source. Exclude generated placeholder rows. These are display rules; this task does not involve recomputing clusters or running an LLM.

| Distinct member posts | Usable developments | Usable angles | Links shown |
| --- | --- | --- | --- |
| 0 or 1 | Any | Any | Neither |
| 2 or more | 2 or more | 0 or 1 | Timeline |
| 2 or more | 0 or 1 | 2 or more | Perspectives |
| 2 or more | 2 or more | 2 or more | Timeline and Perspectives |
| 2 or more | 0 or 1 | 0 or 1 | Neither |

Expose one compact object on public card and detail responses, for example `availability: { memberPostCount: 3, timelineEventCount: 4, perspectiveAngleCount: 2, hasTimeline: true, hasPerspectives: true }`. Model-generated counts and unrelated posts that happen to match a search term cannot determine membership.

## Implementation sequence

1. **Resolve membership once on the server.** Start in `workers/editor-run.mjs::materialize`, where every decision carries a member report ID. Existing automated editions already persist member URLs as `sources` of kind `Reporting`. Reuse those immediately for saved runs. For curated stories with mixed media, resolve explicit member links against public reporting records, distinguish original documents from member posts and inspect ambiguous seed links individually. When a curated story needs explicit membership, add a short verified list to its seed record. Support already-saved editions at read time; unknown membership defaults to zero. Reuse the existing visibility, withdrawal and URL normalization rules. Prefer a small pure availability function that can be exercised with fixture objects.
2. **Return the same answer everywhere.** In `server/edition.mjs`, `server/wire.mjs` and `server/app.mjs`, annotate `/api/feed`, `/api/wire`, `/api/stories/:id`, `/api/report` and Investigations collection cards. Build a request-scoped lookup of visible story and member URL to availability; avoid a separate query or HTTP request for every wire card. Resolve competing story matches with the same ordering used in `coverageForSource`. Make sure detail and list projections use the same effective reviewed content. A new revision, withdrawal or loss of the second member must take effect on the next fetch. Avoid relying solely on precomputed card JSON, which is missing the new fields in older SQLite editions.
3. **Make available views obvious on the post.** In `web/pages/wire/index.js`, carry the object through `sourceCard` and `investigatedSource`; remove the synthetic Timeline and Perspectives entries for standalone sources. In `web/app.js`, make `investigationLinks` render a prominent, compact text link for each available feature, such as **Timeline · 4 events** and **Perspectives · 2 angles**. Place these links directly below the headline on feed cards and near the headline in the reader. Use the links themselves as indicators, with the existing clock/branches icons, clear text, keyboard focus, adequate contrast and comfortable touch targets. Reuse the component wherever a post exposes these actions; avoid repeating a link in the action bar. Keep Fact checks, Sources and social actions accessible independently. If a user follows an old hash for an unavailable view, replace that history entry with the same post's overview after fetching its current metadata.
4. **Add feed filters.** Under the existing All / Watch / Read navigation, add two labeled toggle buttons: **Has timeline** and **Has perspectives**. Default both off. Each toggle requires its named feature; selecting both requires both on the same post. Represent the flags in the existing hash route, e.g. `#watch?timeline=1&perspectives=1`. Update hash parsing, tab links and return navigation together. Feed format changes preserve the selected filters; opening a story and going Back restores the previous combination, loaded page and scroll position. In `renderFeed`, apply the predicates to the combined eligible edition/wire candidates before publisher mixing and the first 16-item slice. Key `feedCounts` by format and filter combination; disconnect the old observer when rerendering. A filtered empty state offers **Clear filters** and keeps the selected format. Use visible selected states plus `aria-pressed`. Keep the filter row usable at a 360px viewport.
5. **Verify on fixtures and a saved run.** Extend `test/reader-investigation.test.mjs` and cover the predicate with focused tests. Keep tests for the investigation content renderer separate from tests for when navigation offers that content. Exercise All, Read and Watch on desktop and phone widths. Inspect rendered cards and navigate into each offered feature. Verify that count labels agree with the number of distinct items shown. Run `node --test` from the checkout.

### Required acceptance cases

| Fixture or reader action | Expected result |
| --- | --- |
| One report, several model events and angles, plus two primary documents | Both links hidden. The card appears with filters off only. Primary records and any existing fact check remain reachable. |
| Two distinct report URLs from one outlet; several aliases of just one video | The first case meets the membership threshold. The aliases count as one post. |
| Timeline-only, Perspectives-only, both, and neither across mixed formats | Each card has exactly its available links. The intersection includes only cards with both. Clearing filters restores the unfiltered feed order. |
| Model edition card and a member wire article or video | Matching indicators on the feed, article/video detail, Investigations card and direct story URL. An unlinked wire post has neither. |
| First matching item occurs after item 16; another format has zero matches | The first filtered page shows the late match immediately. The empty format shows Clear filters. |
| Back, reload, stale deep link, or revised story losing a member | Back/reload restores filter state. The stale link opens the post overview without a back-button loop. Refreshed cards reflect the new revision. |
| Saved `demo-qwen` edition | Armenia, Indonesia’s Mama Aleta, and Venezuela lack both links. Inspect each multi-post group against the independent content thresholds. Complete the check without inference or re-ingestion. |

**Handoff evidence.** Include test results, one desktop and one mobile capture using the saved edition, and the observed results for the four filter combinations. Reopen the saved edition with `node workers/khabar.mjs feed --run demo-qwen`. If a preview process predates the backend changes, restart that feed process first.
