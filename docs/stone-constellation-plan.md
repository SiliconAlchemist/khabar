# Khabar · Stone and stars

Historical implementation plan. See the [repository map](../README.md#open-the-app) for current paths.

## Assignment for Astra Light

Implement the mobile-first story experience in the live app at `C:\Projects\khabar\fresh-start`. Use Astryx Stone and a Didone editorial typeface. Deliver one complete path from Home through Perspectives or Timeline, into a report and back to the same position. Use the existing Noida workers’ protest story for art direction and ordinary published stories for the data contract. Shrikant will run the tests, inspect on devices and start the final server. Implement the build script and include the commands in your handoff.

### 1. Establish Stone and typography on the live route

1. Read `AGENTS.md`, `package.json`, `astryx-themes.js`, `scripts/build-chocolate.mjs`, `web/index.html`, `web/styles/fonts.css` and `web/styles/app.css`. The live entry loads native browser modules. The separately bundled Chocolate preview establishes how this checkout builds Astryx. Use the existing esbuild-wasm dependency for the production theme entry and any motion dependency.
2. At implementation time, install `@astryxdesign/theme-stone` at the release matching the installed 0.7.20 CLI/core. Run the pinned CLI commands `theme add stone` and `theme use stone`. The second step matters because Chocolate is already registered. Let the CLI generate its registry. For the existing Chocolate preview, select its theme explicitly if it currently follows the default. Check the installed theme documentation for token names and the actual dark-mode selector.
3. Extend Stone with named editorial typography roles using Astryx’s theme-authoring workflow. Apply the built theme scope to the live page before first paint. Include the production theme CSS and only the fonts the live UI uses. Map current legacy CSS variables for surfaces, rules, text, focus and selection to Stone tokens. Keep existing sections and layout frames. Use Astryx components for new interface controls, and native Canvas/SVG for the drawing surface. Keep the app’s current routing and feed renderer. Make the root page the normal entry for the redesign.
4. Add a reproducible `npm.cmd run build:ui` script that builds browser-loadable assets under `web/`, with stable paths referenced by the live HTML. Emit artwork separately from JavaScript. Use a small separately loaded investigation bundle for motion if needed. Browser entries must resolve from the Node static server without package-name imports or a second dev server. Commit dependency and lockfile changes together.
5. Self-host **Bodoni Moda**, upright variable WOFF2, with its upstream license and optical sizing enabled. Use a readable fallback stack ending in Georgia and serif, and `font-display: swap`. Add the WOFF2 MIME mapping to `server/static.mjs`, which currently allows TTF. Reserve headline space for the fallback face. Start with a single Latin resource containing the glyphs used in English-language Indian coverage, including the rupee symbol, or provide the required supplemental range. Keep the font URL local and deterministic.

| Type role | Starting treatment |
| --- | --- |
| Khabar masthead and story title | Bodoni Moda, weight 600–700. Start story titles around 34–40 CSS px on phones and 48–60 on wide screens. Allow long headlines to wrap naturally. |
| Headline beside a media circle | Bodoni Moda, weight 600, roughly 20–24 CSS px and two to three lines. Give the caption its own width independent of the circle. |
| Reader body | Start with Bodoni Moda at its text optical size, around 19–20 CSS px, weight 450–500 and line height 1.55. Limit the desktop reading column to about 65 characters. If hairlines break up on a real handset, use the existing STIX serif for body copy and keep Bodoni Moda on headlines. |
| Bylines, dates, controls and angle labels | Stone’s interface sans, sentence case. Use weight or a selection ring as a second signal alongside color. |

Translate visual measurements into the nearest theme tokens or documented design roles. Use Stone’s dark surfaces for the sky, its strongest light foreground for active stars, and a quieter foreground for ambient points. Use a single theme selection accent throughout. The same masthead, headline, byline, divider and focus treatment should be recognizable on Home, in the sky and in the reader.

### 2. Define what the visual marks represent

Use `web/shared/investigation-content.js` as the source for `timelineEvents`, `perspectiveGroups` and `offersView`. Start from the existing data passed into `renderInvestigation(story, view)` in `web/pages/investigation/index.js`. Preserve that function’s synchronous, DOM-independent rendering contract for callers. Mount browser interactions after the markup exists.

| Mark | Meaning | Data rule |
| --- | --- | --- |
| Faint speck | Background sky | Decorative and hidden from assistive technology. |
| Bright fixed star | One published report | Key by stable post ID when available, otherwise by normalized report URL. Use existing URL canonicalization where available. A mention of the same report in multiple angles shares one reader identity. |
| Circular media tag | A preview of that star | Resolve matched report media, then report-specific video poster, then publisher initials. Show byline or publisher. Show a publication date only when known. Preserve attribution and image focal point. |
| Labeled junction | A reporting angle | Use the actual group label. Edges connect a group to its members. Positions and brightness carry no credibility score. |
| Timeline stop | One dated event | Connect posts using the existing event ID. Retain publication-date wording for headline-derived timelines. |
| Document or footage | Source material | Open the existing source-material action with title, origin and credit. For Noida, the wage order is a document and the court photograph is archival. Match images to the subject they actually depict. |

For the Noida reference, the NDTV entry under **Workers’ demands** has a publisher, URL and event association. Its own entry can lack a byline, date or photo. Show the available publisher and use initials when no matching asset exists. A one-line editorial account can open as a labeled Khabar summary with **Read original at NDTV**. Render full article text only when an existing published reader supplies it.

### 3. Build the resting screens before adding motion

- **Home.** Keep All, Watch and Read, the existing feed ordering, and existing investigation availability checks. Carry Stone and the Didone hierarchy through the feed. Give eligible posts the existing Perspectives and Timeline links with consistent labels and a small static constellation motif. Keep Home free to scroll immediately.
- **Perspectives on phones.** Put story title and view switch above a vertically scrolling sky. Use the branching sketch. Give each angle a labeled junction and its own section. Alternate branches across the available width, keep star hit targets at least 44 × 44 CSS px, reserve a separate caption column, and reveal the first report in reading order by default. At narrow widths or large text sizes, stack the caption beneath the image and grow the section. Background points should be distinctly smaller and dimmer than interactive stars.
- **Perspectives on desktop.** Use the extra width for longer branches and a reader panel. Keep a stable map width while selecting posts so the surrounding stars stay in place. For dense angles, use the first few posts in editorial order and a real button such as “Show 6 more reports”. Expanding one group keeps the others in order. Derive positions from stable data and responsive layout rules. Recompute on resize, after fonts settle and when entries expand.
- **Timeline.** Use the first sketch’s vertical rhythm and a visible date rail. Preserve the existing order and thread controls. Reuse the same report preview and reader. When switching from a selected post, reveal its linked event if one exists. Default to the normal chronology otherwise. For “Since your last visit”, capture the previous story visit before `recordOpen` updates history. Use an actual publication/update timestamp to classify new coverage. Suppress that marker where only a historical event date is known.
- **List and sparse states.** Offer Map/List on eligible Perspectives pages. Use the same grouping and report actions in each. Keep existing redirects for stories without timeline or perspective coverage. Preserve Fact Checks, Source Material, comments, bookmarks, share and reader history through their ordinary entry points.

### 4. Wire selection, the reader and browser history

| Reader action | Required result |
| --- | --- |
| Hover or keyboard-focus a fixed star | Preview its photograph or initials plus headline and publisher. Reserve the space so neighboring labels stay steady. |
| Tap a closed star | Pin its preview. One tap on an already-visible lead image or headline opens that report. Enter or Space on a focused report button opens it directly. |
| Open a report | Full-height reader on a phone, side panel on desktop. Provide an accessible title, Close action, publisher, available credit, and original link. Preserve normal browser behaviors for external links. |
| Close, Escape, or browser Back | Restore the selected star, scroll position and keyboard focus. Keep the current angle expanded. Browser Forward reopens the same report. |
| Open a shared reader link | Resolve the story, view and stable report key from the URL. If the post has disappeared, render the parent investigation. Closing a direct link should land on its parent view inside Khabar. |

Use the existing hash route `#story/<id>/<view>` and an optional encoded `report` query value. Push history only when opening the reader. Hover and pin are transient. Handle same-investigation selection changes locally before `navigate()` shows its loading placeholder or `render()` closes the dialog and resets focus. For Back from an in-app open, pop the recorded history entry. On direct entry, replace the URL with its parent. Keep the existing navigation ticket protection for genuine route changes. Use explicit teardown for listeners, observers, frames and pending animations when the route changes.

### 5. Animate one continuous transition

Use Canvas 2D for the sparse star field, SVG for connection lines, and semantic HTML buttons and images for the interactive layer. Keep captions outside the canvas. A single authoritative set of anchor coordinates must drive visible stars, connections and hit targets. Native scrolling moves all layers together.

1. **Entrance, 450–600 ms.** Render the story heading, labels and lead preview immediately. Animate a small subset of particles along short paths ending exactly at post anchors. At arrival, hand the visible point to the stationary HTML control and fade in its connections. Stop the frame loop when the final point settles. Replay only on first entry to the story during the session.
2. **Star to media, 140–180 ms.** Expand a circular thumbnail around the same center. Fade in the caption and byline. Start with a geometric initials fallback so slow image decoding cannot block input.
3. **Media to reader, 220–280 ms.** Measure the selected circle and reader image bounds once. Animate a temporary shared image between them using transform and opacity, preserving object position. Reveal the actual reader at its final layout and remove the temporary element. Use a simple fade if the image or target bounds are unavailable. Keep the text at its final size.
4. **Interruption.** New input cancels stale animations and resolves to the latest selection. Respond to reduced-motion preferences by rendering the settled field and opening the reader directly. Suspend drawing when off-screen or hidden. Cap canvas pixel ratio at 2 initially and render only the visible sky region; avoid allocating a canvas as tall as a long story.

Use the vanilla `motion/mini` entry for element animation and one requestAnimationFrame loop for particles. Keep the orchestration in a small controller. A native Web Animations API implementation is an acceptable fallback if the dependency cannot be resolved. For this scale, there is no planned 3D camera, physics simulation, autoplay sound or permanently running renderer.

### 6. Implementation sequence and handoff

| Order | Primary files | Completion condition for code review |
| --- | --- | --- |
| 1. Theme and build | `package.json`, lockfile, generated theme registry, UI build entry, `web/index.html`, `web/styles/fonts.css`, `web/styles/app.css`, `server/static.mjs` | The normal root loads Stone and local Didone assets through one server. |
| 2. Resting views | `web/pages/investigation/index.js`, `web/pages/investigation/investigation.css`, existing investigation-content helpers | Actual Noida reports produce labeled, nonoverlapping branches or a readable list. Timeline preserves its controls. |
| 3. Reader and navigation | `web/app.js`, existing report rendering and dialog helpers | Feed, direct link, Back/Forward, Close and event-to-report navigation have defined behavior. |
| 4. Motion | A browser-only investigation controller and its lazy-loaded bundle | Particles settle at actual click targets. The reader transition is interruptible and the field stops drawing at rest. |
| 5. Return to Shrikant | Changed-file summary, exact commands, direct URLs and any unverified behavior | Leave execution of the test suite, device review and final server startup to Shrikant. |

### Commands for Shrikant after implementation

Use PowerShell with Node 24.12 or newer. The implementation must supply the new `build:ui` script before this sequence is applicable.

```powershell
Set-Location 'C:\Projects\khabar\fresh-start'
npm.cmd ci
npm.cmd run build:ui
node --test test/reader-investigation.test.mjs
npm.cmd test
npm.cmd start
```

Desktop opens at [Home](http://127.0.0.1:4181/), [Noida Perspectives](http://127.0.0.1:4181/#story/noida-workers-protest/perspectives) or [Noida Timeline](http://127.0.0.1:4181/#story/noida-workers-protest/timeline). To use a phone, stop the local server with Ctrl+C and run the following from the same checkout.

```powershell
node server.mjs --lan
```

Open the printed Wi-Fi or Ethernet LAN URL on the phone, on the same network. Append `/#story/noida-workers-protest/perspectives` to the origin. The app and API use this one server.

### Device review for Shrikant

On a narrow Android handset, iPhone Safari and a desktop keyboard, follow **Home → Noida → Perspectives → Workers’ demands → NDTV → Back → Timeline**. Open the wage order from Source Material. Repeat with large text, reduced motion, missing media, rapid selection, a cold deep link and an unavailable view. Check the fallback font and the rupee glyph. A reader should be able to identify the angle, journalist or publisher, and the document’s origin.

Proposed targets for the reference handset: visible tap feedback within 100 ms, transitions close to 60 fps on a 60 Hz display, and zero scheduled animation frames once the scene settles. In the Performance panel, record the entrance, three selections and five seconds at rest. In the Network panel verify successful local font delivery, deferred full media, and no 3D bundle. Report measured device results separately from these targets.

### Design and technical references

- [Histography](https://histography.io/) and [Celestia’s Kuiper Belt](https://celestia3d.com/#solar/kuiper) for the transition and spatial composition.
- [Astryx theme installation and customization](https://astryx.atmeta.com/docs/theme).
- [Bodoni Moda source and license](https://github.com/google/fonts/tree/main/ofl/bodonimoda).
- [Motion element animation](https://motion.dev/docs/animate) and [animation performance](https://motion.dev/docs/performance).
