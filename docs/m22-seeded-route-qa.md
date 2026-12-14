# M22 Seeded Route QA

Initial pass: 2026-12-12
Runtime interaction follow-up: 2026-12-13

## Scope

This pass verifies the seeded Studio experience on the three data-heavy routes
left open by the M21 closure note.

- `/music` with seeded tracks and the Listen Now stage
- `/build` with the realized project editor and publish action
- `/tasks` with the seeded spatial canvas and compact mobile layout

The app ran from the current worktree with Vite on `127.0.0.1:5178` and an
isolated daemon vault under `/tmp`. The starter workspace was loaded through
the real UI action before route inspection.

## Browser evidence

- Desktop route inspection completed for `/music`, `/build`, and `/tasks`.
- Mobile inspection completed at `390x844` for all three routes.
- Mobile `document.documentElement.scrollWidth` stayed at `390` on every route.
- `/music` showed the seeded Listen Now stage, HI-RES metadata, waveform, and
  three seeded tracks.
- `/build` showed the realized project, one filled `打包变现` action, saved
  editor content, linked assets, and the document status bar.
- `/tasks` showed the seeded canvas, task cards, spatial controls, minimap,
  and mobile bottom navigation without clipping.
- Browser console errors were empty for the inspected session.
- Music playback changed the Listen Now control to `暂停`, mounted the now
  playing region, and exposed the persisted `音量 85%` control.
- Build's `打包变现` link navigated to `/monetize` from the realized project.
- Tasks' `新建任务` action opened the creation dialog with required title,
  status, priority, ownership, tags, and description controls.
- In a fresh authenticated browser session, creating `M23 canvas interaction
  check` added the task to the spatial canvas and the task remained visible
  after reopening `/tasks`.
- The Build revision drawer opened successfully, but this isolated starter
  project did not expose a visible revision item after a title edit, so full
  restore sequencing was initially covered only by focused tests.
- Follow-up API inspection confirmed the cause: snapshots were previously
  created only for markdown changes. The patch now snapshots title, summary,
  and markdown edits, and propagates snapshot-write failures.
- The backend regression now verifies a title-only edit creates a revision and
  restores the complete title, summary, and markdown snapshot.

Screenshots were captured during the pass in `/tmp/weft-m22-shots/` for
manual visual review. They are transient evidence and are not part of the
repository.

## Automated evidence

From `studio/`:

```text
bun run test -- --run src/features/music/MusicWorkspace.test.tsx src/features/build/BuildWorkspace.test.tsx src/features/tasks/TasksWorkspace.test.tsx
3 test files passed, 164 tests passed

bun run typecheck
passed

bun run build
passed
```

The build still reports the existing warning for the `main` chunk exceeding
500 kB. This pass did not increase or otherwise address that warning.

## Follow-up

The next high-value verification target is Build revision recovery with a
project that has a persisted revision item, plus deeper canvas editing at
desktop and mobile sizes. The current seeded pass found no blocking layout
issue or browser console error.

## M23 revision fix validation

```text
GOCACHE=/tmp/weft-m23-gocache go test ./internal/httpapi -run TestM17_UndoRedoTrashRevisionsAndBacklinks -count=1
passed

bun run test -- --run src/features/build/BuildWorkspace.test.tsx
1 test file passed, 57 tests passed

bun run typecheck
passed

GOCACHE=/tmp/weft-m23-gocache go test ./internal/httpapi
passed

bun run test
79 test files passed, 804 tests passed
```

## M25 live canvas interaction

In a fresh isolated Chromium session at `1280px`, the seeded `/tasks` route
accepted a new task (`M25 live canvas task`) and rendered it as a canvas card.
The export menu initially exposed a real hit-testing defect: it opened above
the toolbar under the fixed top header, so Chromium reported the header as the
covering element. The menu now opens below the toolbar; the live session
successfully activated `复制结构化 Markdown` with zero browser console errors.

```text
bun run test -- --run src/features/tasks/SpatialCanvasM14.test.tsx src/features/tasks/SpatialCanvasCraft.test.tsx
2 test files passed, 14 tests passed

bun run test -- --run src/features/tasks/useCanvasBatchActions.test.tsx
1 test file passed, 3 tests passed

bun run typecheck
passed

bun run test
81 test files passed, 810 tests passed

bun run build
passed; no chunk-size warning
```

## M38 Monetize and Build mutation recovery

Monetize pack creation and archive import now keep their dialogs available
after a failed request, disable duplicate submission while a request is active,
and show the returned error. Listing and storefront copy failures now report an
error instead of claiming that content was copied. Build task sync stops when
its prerequisite draft save fails, and stage changes back to Idea surface their
request error.

```text
git diff --check
passed

bun run lint
passed

bun run typecheck
passed

bun run test
81 test files passed, 810 tests passed

bun run build
passed; no chunk-size warning
```

## M39 Clipboard failure feedback

Shell, Monetize, Library, AI, and document copy actions now report clipboard
failures and leave their copied indicators unchanged. Command Palette copying
uses the shared host adapter so browser fallback behavior is consistent with
desktop hosts.

```text
bun run lint
passed

bun run typecheck
passed

bun run test
82 test files passed, 812 tests passed

bun run build
passed; no chunk-size warning
```

## M40 Cross-surface copy recovery

Markdown math, tables, code blocks, rendered documents, asset metadata, share
links, headless auth commands, remote enrollment snippets, and agent replies now
avoid unhandled clipboard rejections. Their copied state and success feedback
only appear after a successful host copy operation.

```text
git diff --check
passed

bun run lint
passed

bun run typecheck
passed

bun run test
82 test files passed, 812 tests passed

bun run build
passed; no chunk-size warning
```

## M41 Browser clipboard contract

The browser host now rejects when the fallback copy command is unavailable or
returns failure. Rich Markdown export retries with plain text and reports a
second failure instead of claiming success. Library hover-copy and agent code
copy now use the same host contract and update their visual state only after the
write resolves.

```text
git diff --check
passed

bun run lint
passed

bun run typecheck
passed

bun run test
82 test files passed, 812 tests passed

bun run build
passed; no chunk-size warning
```

## M42 External-link recovery

Research sources, Library bookmarks, asset source links, and rendered bookmark
blocks now route external navigation through the host adapter and surface a
visible error when opening the URL is rejected. This avoids silent failures in
desktop and browser runtimes.

```text
git diff --check
passed

bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/topics/TopicsWorkspace.test.tsx src/features/vault/LibraryWorkspace.test.tsx src/components/markdown/WeftMarkdown.test.tsx
3 test files passed, 91 tests passed

bun run test
82 test files passed, 812 tests passed

bun run build
passed; no chunk-size warning
```

## M43 Library mutation recovery

Library quick QA changes now fail closed with visible error feedback when the
asset patch is rejected. Desktop asset reveal actions also surface host errors
instead of leaving an unhandled rejected Promise.

```text
git diff --check
passed

bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/vault/LibraryWorkspace.test.tsx src/features/topics/TopicsWorkspace.test.tsx
2 test files passed, 13 tests passed
```

## M44 Inline mutation state

Topic module quick-task creation now returns an explicit success result, so a
failed request leaves the title draft and add-task editor open for correction or
retry. The mobile asset sheet prevents concurrent stage and tag saves while a
request is active and reports failures without changing the visible asset state.

```text
git diff --check
passed

bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/topics/TopicsWorkspace.test.tsx src/features/vault/LibraryWorkspace.test.tsx
2 test files passed, 13 tests passed
```

## M45 Asset inspector draft recovery

Asset inspector tag inputs and AI suggestions now update local draft state only
after the tag patch succeeds. A rejected tag request keeps the entered value or
suggestion visible for retry instead of implying that the change was applied.

```text
git diff --check
passed

bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/vault/LibraryWorkspace.test.tsx src/features/vault/m18Gallery.test.tsx
2 test files passed, 38 tests passed
```

## M46 Topics supporting-data loading

Topics now keeps its initial loading state active until topics, tasks, projects,
assets, and research-watch queries are ready. This prevents cards from showing
zero task counts or incomplete asset context while supporting requests are
still pending.

```text
git diff --check
passed

bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/topics/TopicsWorkspace.test.tsx
1 test file passed, 7 tests passed
```

## M47 Deploy data recovery

Cloud Deploy now distinguishes a failed provider-status request from a known
disconnected account. Cloud deployment is disabled while provider status is
unavailable, with a retry action. Deployment history failures remain visible as
an error state with retry instead of appearing as an empty history.

```text
git diff --check
passed

bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/monetize/CloudDeploy.test.tsx
1 test file passed, 3 tests passed

bun run test
82 test files passed, 812 tests passed

bun run build
passed; no chunk-size warning
```

## M26 mobile canvas interaction

At `390x844`, the export menu opened at `x=34`, `bottom=508` and stayed fully
inside the viewport. Document width remained `390px` with no horizontal
overflow. The Markdown export action was reachable and dismissed the menu;
the browser session reported zero console errors.

## M27 mobile Build visual QA

The seeded `/build` project was inspected at `390x844` in Chromium. The
document editor kept `scrollWidth === 390`, retained the complete mobile
bottom navigation, exposed the project/stage controls without clipping, and
kept the title, summary, body, linked-asset chips, and saved-status strip
readable. The session reported zero browser console errors. A full-page
capture was reviewed from `/tmp/weft-m27/build-mobile.png`; it is transient
evidence and is not part of the repository.

## M28 live revision recovery

A real authenticated API patch created one persisted revision before the
`M28 revision fixture` marker. Chromium then opened `/build`, loaded the
revision card after the async query settled, expanded the two-step restore
confirmation, and accepted the restore. The drawer closed, the fixture marker
disappeared from the editor, and the browser session reported zero console
errors. This closes the previously unverified browser restore path.

## M29 mobile information-surface QA

The seeded `/tags`, `/topics`, and `/insights` routes were inspected at
`390x844` in Chromium after settling their real API data. All three kept
`scrollWidth === 390`, rendered their primary content and mobile navigation,
and reported zero browser console errors. Full-page captures were reviewed
from `/tmp/weft-m29/`; they are transient evidence and are not part of the
repository.

## M30 app-shell performance validation

The always-mounted audio runtime and desktop floating Agent bar now load as
async chunks. The production main chunk decreased from `558.52 kB`
(`170.52 kB` gzip) to `436.67 kB` (`134.96 kB` gzip), eliminating the Vite
500 kB warning. The new chunks are `AudioRuntime` at `56.14 kB` (`17.26 kB`
gzip) and `FloatingAgentBar` at `11.50 kB` (`4.33 kB` gzip). The existing
music shell test now awaits the lazy Agent surface rather than assuming
synchronous module resolution.

```text
bun run test
79 test files passed, 804 tests passed

bun run typecheck
passed

bun run build
passed; no chunk-size warning
```

## M35 batch canvas request feedback

Batch recoloring now waits for every node update before showing success. If
one or more updates fail, the canvas keeps the local rollback behavior from
the node controller and reports the number of failed cards without registering
a misleading successful batch undo step. Arrange and align actions now wait for
batch layout persistence before showing their success feedback or registering
the geometry undo entry.

```text
bun run test -- --run src/features/tasks/SpatialCanvasM14.test.tsx src/features/tasks/SpatialCanvasCraft.test.tsx
2 test files passed, 14 tests passed

bun run lint
passed

bun run typecheck
passed

bun run test
80 test files passed, 809 tests passed

bun run build
passed; no chunk-size warning
```

## M36 Tags mutation failure feedback

Tag group deletion, tag metadata changes, rename, and deletion now catch API
failures at the action boundary. Failed writes show an error toast and skip
cache invalidation, success notifications, and undo registration. A focused
test covers failed group deletion without an unhandled rejection.

```text
bun run test -- --run src/features/tags/useTagActions.test.tsx
1 test file passed, 1 test passed

bun run test -- --run src/features/tags/TagsWorkspace.test.tsx
1 test file passed, 17 tests passed

bun run typecheck
passed
```

## M37 Topics mutation recovery

Topic and module create, update, and delete actions now return explicit
success results. Their modals remain open with the entered values when a
request fails, while the action boundary shows an error toast. Quick task
creation and task status changes also catch API failures.

```text
bun run test -- --run src/features/topics/TopicsWorkspace.test.tsx
1 test file passed, 7 tests passed

bun run typecheck
passed
```

## M31 async audio runtime browser smoke

A fresh Chromium session verified the post-split `/music` route against a real
isolated daemon. The seeded page rendered the `现在收听` region, three audio
tracks, and the async `global-audio-engine`; document width remained stable
and browser console errors were zero. The fixture used generic audio metadata,
so its album title differs from the richer M22 starter fixture.

## M24 route-loading validation

`LibraryPage` now follows the existing lazy route pattern instead of being
eagerly imported by the app shell. The production build moved it into a
`76.61 kB` (`22.97 kB` gzip) route chunk and reduced the main JavaScript chunk
from the previously recorded `664.76 kB` to `558.52 kB` (`170.52 kB` gzip).
The existing `500 kB` warning remains, but the first-load payload is smaller.
The mobile navigation sheet now waits for the route transition before closing,
so lazy navigation cannot leave the user on the previous route.

```text
bun run test -- --run src/app/M13Integration.test.tsx src/app/AtelierShell.test.tsx src/features/vault/m18Gallery.test.tsx
3 test files passed, 42 tests passed

bun run typecheck
passed

bun run build
passed

bun run test
79 test files passed, 804 tests passed
```

## M32 partial insights failure recovery

Insights now keeps the primary metrics visible when its supporting changes,
tasks, or projects requests fail. It shows an explicit incomplete-data notice
with a retry action instead of silently treating failed requests as empty
results. The page-level Refresh action retries the same supporting queries, so
the two recovery paths stay consistent. The behavior is covered by
`CreatorRoutes.test.tsx`.

```text
bun run test -- --run src/features/insights/CreatorRoutes.test.tsx
1 test file passed, 4 tests passed

bun run typecheck
passed

bun run lint
passed

bun run test
79 test files passed, 805 tests passed

bun run build
passed; no chunk-size warning
```

A healthy isolated Chromium session also checked the rendered `/insights` page
at `1280px` and `390px` viewport widths. Both widths matched the viewport exactly, and the
mobile bottom navigation remained mounted. The partial-failure banner was not
expected in this healthy session and remains covered by the failure-path test.

## M33 recovery states for revisions and research

The Build revision drawer now offers a Refresh action when revision history
cannot be loaded, preserving the restore workflow after a transient request
failure. The Topics research panel now separates unavailable watch data from
an empty watch state and unavailable digest data from an empty digest state.
Each failed section has its own Retry action.

```text
bun run test -- --run src/features/build/BuildWorkspace.test.tsx
1 test file passed, 57 tests passed

bun run test -- --run src/features/topics/TopicsWorkspace.test.tsx
1 test file passed, 7 tests passed

bun run typecheck
passed
```

## M34 Library pagination recovery

Library pagination now keeps the already loaded assets visible while a later
page is loading or unavailable. A failed later page shows a local error notice
and a Refresh action for that asset query, instead of replacing the whole
gallery with an error state. Existing gallery behavior remains covered by the
M18 tests.

```text
bun run test -- --run src/features/vault/m18Gallery.test.tsx
1 test file passed, 32 tests passed

bun run lint
passed

bun run typecheck
passed

bun run test
79 test files passed, 806 tests passed

bun run build
passed; no chunk-size warning
```

## M48 deployment and provider failure recovery

Deployment history failures now retain an explicit retry state with localized
generic copy. AI provider settings now distinguish loading, unavailable, and
empty states. Provider create, test, default, key-clear, and delete failures
show localized recovery feedback without exposing upstream error text. Agent
dispatch and music editing, playlist, deletion, and poster failures now use
generic localized feedback as well.

```text
git diff --check
passed

bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/monetize/CloudDeploy.test.tsx
1 test file passed, 3 tests passed

bun run test -- src/features/ai/FloatingAgentBar.test.tsx src/features/music/MusicWorkspace.test.tsx src/features/search/SearchPage.test.tsx
3 test files passed, 117 tests passed

bun run test -- src/features/ai/FloatingAgentBar.test.tsx src/features/music/MusicWorkspace.test.tsx
2 test files passed, 112 tests passed

bun run test
82 test files passed, 812 tests passed

bun run build
passed; no chunk-size warning
```

The jsdom test environment still prints expected canvas and navigation
capability warnings while the commands exit successfully.

## M49 live seeded route review

An isolated Chromium session opened the current worktree through a temporary
`WEFT_DATA` vault and loaded the localized starter workspace. The initial
library page rendered the starter assets and the mobile header controls were
all 44px touch targets. The mobile `/tasks` route rendered the spatial canvas,
toolbar, minimap, zoom controls, and bottom navigation at `390x844` with
`scrollWidth` equal to the viewport width. The `/music` route rendered the
Listen Now stage, two recent tracks, one playlist, and three seeded songs.
The `/insights` route rendered at `1440x900` with `scrollWidth` equal to the
viewport width. Browser error output was empty on the inspected routes. Vite
connection messages were the only console output.

```text
WEFT_DATA=<temporary isolated vault> bin/weft up --no-browser --dev-ui http://127.0.0.1:5178
listening on http://127.0.0.1:61444

mobile tasks 390x844
scrollWidth=390, viewportWidth=390

desktop insights 1440x900
scrollWidth=1440, viewportWidth=1440

browser errors
none
```

## M50 generic recovery copy for global and Monetize actions

Global clipboard, quick-create, and collection-drop actions now use localized
recovery copy. Cloud deployment, provider connection, branding, storefront
preview, and related Monetize actions no longer expose raw upstream error text.
Storefront preview retains its retry state while showing generic localized
failure copy.

```text
bun run test -- src/features/monetize/CloudDeploy.test.tsx src/features/monetize/MonetizeModals.test.tsx src/features/ai/FloatingAgentBar.test.tsx src/features/search/SearchPage.test.tsx
4 test files passed, 17 tests passed

bun run lint
passed

bun run typecheck
passed

bun run test
82 test files passed, 812 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M51 AI, Build, Vault, and Topics recovery copy audit

The user-facing mutation paths audited across AI, Build, Vault, and Topics now
use localized generic failure copy. This includes agent management and quick
runs, MCP and remote-agent actions, project creation and editing, translation
versions, autosave and task sync, asset rating and stage changes, ingestion,
canvas sends, asset inspection, research watches, digest links, and delete or
restore actions. Pro entitlement gates and dedicated retry or validation
states remain contextual.

```text
raw error search
no matches in studio/src/features/{ai,build,vault,topics}

bun run test -- src/features/ai/FloatingAgentBar.test.tsx
1 test file passed, 7 tests passed

bun run test -- src/features/build/BuildWorkspace.test.tsx src/features/topics/TopicsWorkspace.test.tsx
2 test files passed, 64 tests passed

bun run test -- src/features/vault/LibraryWorkspace.test.tsx src/features/vault/m18Gallery.test.tsx src/features/vault/media/MediaStages.test.tsx
3 test files passed, 42 tests passed

bun run lint
passed

bun run typecheck
passed

bun run test
82 test files passed, 812 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M52 Auth and Tags error sanitization

Auth connection, OAuth setup, local-vault claim, license activation, trial,
deactivation, and headless clipboard failures now keep generic localized copy.
Tag group, merge, rename, color, pin, delete, and AI classification failures
also avoid rendering raw upstream error text. The existing tag failure test now
asserts the localized generic contract.

```text
raw error search
no matches in studio/src/features/{auth,tags}

bun run test -- src/features/tags/TagsWorkspace.test.tsx src/features/tags/useTagActions.test.tsx src/features/ai/FloatingAgentBar.test.tsx
3 test files passed, 25 tests passed

bun run lint
passed

bun run typecheck
passed

bun run test
82 test files passed, 812 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M53 Tasks, shell, translation, Markdown, and capsule recovery copy

Canvas creation, layout persistence, hydration, node updates, task status,
project export, SVG and Markdown export, undo and redo, trash, shared shell
actions, translation actions, Markdown copy/save actions, and capsule capture
flows now avoid exposing raw upstream error text. The KaTeX renderer retains a
concise parser diagnostic for invalid formulas because it is a bounded content
rendering diagnostic rather than an upstream API response.

```text
bun run lint
passed

bun run typecheck
passed

bun run test
82 test files passed, 812 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

One existing SVG embed assertion was updated to verify localized title and
error tone after removing the raw `vault is full` description. The jsdom canvas
and navigation messages remain expected environment warnings.

## M54 Shell supporting-query recovery

The left rail and command palette now preserve available cached results when an
independent supporting query fails. They show a compact localized unavailable
state with a retry action instead of silently presenting an empty navigation or
search source. The shell integration test covers a failed projects query while
the folder navigation remains usable and recovers after retry.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/app/M13Integration.test.tsx
5 tests passed

bun run test
82 test files passed, 813 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M55 AI Skills partial failure recovery

The AI Skills hub now distinguishes failures in the skill catalog, recent runs,
and undoable change history. Each affected region keeps its own localized retry
action, while successful regions remain available. A focused test covers a
failed skill catalog with visible run history and recovery after retry.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/ai/M14AiFeatures.test.tsx
6 tests passed

bun run test
82 test files passed, 814 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M56 sync and global exception sanitization

Sync query failures now use localized unavailable copy, and sync mutation toasts
no longer expose backend exception messages. The global error boundary also
keeps exception details out of the rendered recovery surface. Agent health,
live-feed, quick-test, and thread failure payloads use localized status copy.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/app/ErrorBoundary.test.tsx src/features/sync/SyncCenter.test.tsx
2 test files passed, 17 tests passed

bun run test
83 test files passed, 815 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M57 AI hub query recovery

The Agent Manager, remote-node, and automation-rule panels now distinguish
failed list queries from legitimate empty states. Each affected region offers
its own localized retry action while other AI sections remain usable.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/ai/M14AiFeatures.test.tsx
6 tests passed

bun run test
83 test files passed, 815 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M58 editor supporting-query recovery

Glossary loading, similar-asset lookup, research-watch lookup, and lightbox
translation loading now distinguish unavailable data from valid empty states.
Each surface keeps its parent workflow usable and offers localized recovery
copy with retry where the interaction is available.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/components/translation/BilingualBar.test.tsx src/features/vault/LibraryWorkspace.test.tsx
2 test files passed, 9 tests passed

bun run test
83 test files passed, 815 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M59 AI dock recovery and maintainability

The agent dock now exposes unavailable agent, session, skill, and job sources
with scoped retry actions. Sending is disabled when the required agent catalog
is unavailable. Starter prompts were extracted into a focused component to
preserve the project’s 400-line component-size contract.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/ai/M15AgentStream.test.tsx src/features/ai/M18AgentCraft.test.tsx
2 test files passed, 23 tests passed

bun run test
83 test files passed, 815 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M60 floating agent fail-closed recovery

The floating agent bar now reports an unavailable agent catalog and disables
dispatch while the source query is failed. It no longer silently substitutes a
default agent during that failure. The existing floating-agent and stream suites
cover the affected interaction paths.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/ai/FloatingAgentBar.test.tsx src/features/ai/M15AgentStream.test.tsx
2 test files passed, 25 tests passed

bun run test
83 test files passed, 815 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M61 Build project-query recovery

Build now distinguishes project discovery and project-detail failures from a
valid empty workspace. The page presents localized unavailable copy with retry,
and the Build workspace regression suite covers recovery from a failed project
list query.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/build/BuildWorkspace.test.tsx
58 tests passed

bun run test
83 test files passed, 816 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M62 live recovery-state visual review

The current worktree was opened through the running local Studio daemon with
agent-browser. Desktop Build rendered the localized project-unavailable state
and retry action. Mobile AI rendered within the 390px viewport without
horizontal overflow. Browser errors were empty, with only Vite connection
messages in the console.

```text
desktop Build
viewport=1280x633
project unavailable state visible
retry action visible

mobile AI
viewport=390x844
scrollWidth=390
browser errors
none
console
Vite connection messages only
```

## M63 slash-command and mention catalog recovery

Slash-command and mention popovers now keep built-in commands available while
showing an explicit localized unavailable state for failed server queries. Each
failed catalog has its own retry action. The result rendering was extracted
from the popover shell to keep the component-size contract intact.

```text
AgentMentionPopover.tsx
277 lines

bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/ai/FloatingAgentBar.test.tsx src/features/ai/M15AgentStream.test.tsx
2 test files passed, 26 tests passed

bun run test
83 test files passed, 817 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M64 preserve built-in slash commands during skill-query failure

The M63 audit found that the slash error branch hid built-in commands along
with unavailable server skills. The popover now keeps built-in commands
selectable, shows the localized retry state, and omits only server-provided
skills until the query recovers. The regression test asserts that
`/summarize` remains available during the failure.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/ai/FloatingAgentBar.test.tsx src/features/ai/M15AgentStream.test.tsx
2 test files passed, 26 tests passed

bun run test
83 test files passed, 817 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M65 staged dispatch fail-closed recovery

Agent-catalog failure now blocks staged dispatch in both the floating bar and
AI drawer. The draft remains visible and editable, the confirmation button and
Enter submission are disabled, and retry actions are available. The fallback
BYOK agent is no longer fabricated while the catalog query is failed.

The first regression test exposed an Enter-key bypass in the confirmation bar.
The submit guard now checks the same unavailable state as the button.

```text
AgentThreadView.tsx
399 lines

FloatingAgentBar.tsx
399 lines

bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/ai/FloatingAgentBar.test.tsx src/features/ai/M15AgentStream.test.tsx
2 test files passed, 27 tests passed

bun run test
83 test files passed, 818 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M66 MCP status recovery

The AI and MCP hub now treats an unavailable MCP status response as an
explicit failure. It no longer invents a protocol version, endpoint, or tool
catalog. Client setup cards remain copyable, while the live tool catalog shows
localized unavailable copy and the JSON-RPC tester stays disabled until status
recovers. A retry action is available in the status banner.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/ai/M14AiFeatures.test.tsx src/features/ai/FloatingAgentBar.test.tsx src/features/ai/M15AgentStream.test.tsx
3 test files passed, 34 tests passed

bun run test
83 test files passed, 819 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M67 remote ACP engine-registry recovery

Remote ACP binding now requires a confirmed engine registry. When engine
discovery fails, the panel shows a localized retry state, removes fabricated
engine options, hides the bind action for online nodes, and rejects direct
submit attempts. Remote nodes remain inspectable and can recover after retry.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/ai/M14AiFeatures.test.tsx src/features/ai/FloatingAgentBar.test.tsx src/features/ai/M15AgentStream.test.tsx
3 test files passed, 35 tests passed

bun run test
83 test files passed, 820 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M68 remote ACP entitlement recovery

Remote ACP enrollment now requires confirmed entitlement data. A missing or
failed license query no longer grants access through an implicit local fallback.
The panel shows localized unavailable copy with retry and disables enrollment
until the license status is confirmed. The existing remote-enrollment fixture
now supplies explicit Pro entitlement, making its intended authorization
visible in the test contract.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/ai/M14AiFeatures.test.tsx src/features/ai/FloatingAgentBar.test.tsx src/features/ai/M15AgentStream.test.tsx
3 test files passed, 36 tests passed

bun run test
83 test files passed, 821 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M69 generic Agent Manager remote-data recovery

The generic Agent Manager editor now uses only confirmed online nodes and
confirmed remote engines. It no longer offers fabricated Claude, Codex, or
OpenCode options when discovery is unavailable, and both the modal and parent
submit handlers block remote-agent creation until required data exists. A
localized status is shown inside the editor while the rest of the manager
remains usable.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/ai/M14AiFeatures.test.tsx src/features/ai/FloatingAgentBar.test.tsx src/features/ai/M15AgentStream.test.tsx
3 test files passed, 37 tests passed

bun run test
83 test files passed, 822 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M70 remote ACP protocol metadata recovery

The remote ACP header no longer displays a hardcoded protocol badge when the
engine registry query fails. The badge now shows localized unavailable copy,
while the static explanatory subtitle remains separate from live registry
metadata. The regression test targets the badge directly and confirms that
binding remains unavailable.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/ai/M14AiFeatures.test.tsx src/features/ai/FloatingAgentBar.test.tsx src/features/ai/M15AgentStream.test.tsx
3 test files passed, 37 tests passed

bun run test
83 test files passed, 822 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M71 research-watch agent-catalog recovery

Research-watch creation and editing now require a confirmed enabled agent from
server data. A failed agent query no longer inserts a fabricated Weft BYOK
option or permits saving a scheduled watch. The modal shows localized
unavailable copy with retry and preserves the rest of the draft form.

```text
ResearchWatchModal.tsx
398 lines

bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/ai/M14AiFeatures.test.tsx src/features/ai/FloatingAgentBar.test.tsx src/features/ai/M15AgentStream.test.tsx
3 test files passed, 38 tests passed

bun run test
83 test files passed, 823 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M72 command-palette partial-data recovery

The command palette now keeps built-in actions available while showing a
persistent localized warning when asset, audio, project, collection, or facet
sources fail. A single retry action refreshes the failed sources. Source
queries use deterministic fail-fast behavior so the recovery state is visible
without hidden retry delays.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/app/CommandPalette.test.tsx src/features/ai/M14AiFeatures.test.tsx src/features/ai/FloatingAgentBar.test.tsx src/features/ai/M15AgentStream.test.tsx
4 test files passed, 39 tests passed

bun run test
84 test files passed, 824 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M73 top-search spotlight recovery

The top-search spotlight now distinguishes search failure from an empty quick
match list. It shows localized recovery copy with retry while retaining the
full-search action, instead of implying that no matches exist. A focused test
covers the failed search request.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/search/SpotlightPreviewPopover.test.tsx src/app/CommandPalette.test.tsx src/features/ai/M14AiFeatures.test.tsx
3 test files passed, 13 tests passed

bun run test
85 test files passed, 825 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M74 Build asset-picker recovery

The Build project asset attachment modal now distinguishes an unavailable asset
catalog from a valid empty library. It shows localized recovery copy with
retry, keeps search and role controls intact, and no longer silently hides a
failed asset query.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/build/ProjectAssetStrip.test.tsx src/features/search/SpotlightPreviewPopover.test.tsx src/app/CommandPalette.test.tsx
3 test files passed, 3 tests passed

bun run test
86 test files passed, 826 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M75 asset-inspector catalog recovery

The Library asset inspector now distinguishes unavailable folder and project
catalogs from valid empty catalogs. Each attachment selector is disabled while
its catalog is loading or failed, the failure is shown inline with a localized
retry action, and the two catalog retries remain independent. This prevents an
attachment action from proceeding with missing supporting data.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/vault/AssetInspectorTags.test.tsx
1 test file passed, 1 test passed

bun run test
87 test files passed, 827 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M76 Library partial catalog recovery

The Library route now keeps loaded asset results visible when the supporting
folder catalog fails. Asset-list failure remains blocking only when no asset
results are available. Folder failure is shown as a separate localized banner
with its own retry action, and the batch folder selector is disabled until the
catalog recovers. This makes the existing partial-result recovery state
reachable and preserves usable asset actions during a folder outage.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/vault/useLibraryPageData.test.tsx src/features/vault/AssetInspectorTags.test.tsx
2 test files passed, 2 tests passed

bun run test
88 test files passed, 828 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M77 Build backlinks retry recovery

The Build document inspector now provides an explicit localized retry action
when the backlinks request fails. The existing error state remains contextual
inside the backlinks section, and the new regression assertion verifies that
manual recovery is available.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/build/BuildWorkspace.test.tsx
1 test file passed, 58 tests passed

bun run test
88 test files passed, 828 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M78 Build status-bar backlinks recovery

The Build document status bar no longer presents a failed backlinks request as
zero backlinks. It shows a localized unavailable label and retries the query
when the backlinks segment is activated. The detailed document inspector keeps
its inline retry action for the full error state.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/build/DocumentStatusBar.test.tsx src/features/build/BuildWorkspace.test.tsx
2 test files passed, 59 tests passed

bun run test
89 test files passed, 829 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M79 Library color-facet recovery

The Library color ribbon now distinguishes unavailable facet data from an empty
color spectrum. Facet loading uses fail-fast behavior, shows localized error
copy, and exposes an explicit retry action while preserving the spectrum toggle.
A focused gallery regression covers the failed-facet state.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/vault/m18Gallery.test.tsx
1 test file passed, 33 tests passed

bun run test
89 test files passed, 830 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M80 Vault overview facet recovery

The shell Vault overview now distinguishes unavailable facet data from a valid
empty vault. It shows a localized error state with retry instead of displaying
zero items, an empty spectrum, and absent media statistics. The capture action
remains available while the overview query recovers.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/app/VaultOverviewPanel.test.tsx
1 test file passed, 1 test passed

bun run test
90 test files passed, 831 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M81 Sync footer status recovery

The left-rail sync footer now distinguishes failed identity, runtime, and
license status queries from valid local or free-account data. It shows explicit
unavailable copy, exposes a shared retry action, and avoids presenting a
fallback account or license badge as confirmed server state.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/app/UserSyncFooter.test.tsx
1 test file passed, 1 test passed

bun run test
91 test files passed, 832 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M82 Build markdown asset-picker recovery

The Build markdown asset picker now distinguishes a failed vault asset catalog
from a valid empty search result. The vault tab shows localized unavailable
copy with retry, while project-linked assets and the picker controls remain
usable. The vault query uses fail-fast behavior so recovery is immediate and
explicit.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/build/BuildWorkspace.test.tsx
1 test file passed, 59 tests passed

bun run test
91 test files passed, 833 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M83 Tag preview asset recovery

The tag preview drawer now distinguishes a failed tagged-asset catalog from a
valid empty tag. The asset query uses fail-fast behavior and shows localized
error copy with retry while preserving the drawer and its other entity tabs.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/tags/TagsWorkspace.test.tsx
1 test file passed, 18 tests passed

bun run test
91 test files passed, 834 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M84 Asset inspector translation recovery

The asset inspector now distinguishes a failed translation request from an
asset with no translated version. It shows localized unavailable copy with a
retry action while preserving the original summary and note editors.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/features/vault/InspectorNotesSection.test.tsx
1 test file passed, 1 test passed

bun run test
92 test files passed, 835 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M85 Build project translation recovery

The shared bilingual control now distinguishes unavailable project translation
versions from a valid project with no translation. The Build project query
surfaces localized recovery copy and a retry action in the header, preserving
the original document workflow.

```text
bun run lint
passed

bun run typecheck
passed

bun run test -- src/components/translation/BilingualBarRecovery.test.tsx
1 test file passed, 1 test passed

bun run test
93 test files passed, 836 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.

## M86 Tasks and Topics partial catalog recovery

Tasks and Topics now keep their primary content visible when a supporting
catalog query fails. The affected views show localized partial-data copy and a
scoped retry action. Primary task/topic failures still use the blocking error
state, and unavailable values remain empty or unknown instead of being
presented as successful zero data.

```text
bun run lint
passed

bun run typecheck
passed

bun run test
93 test files passed, 836 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

The jsdom canvas and navigation messages remain expected environment warnings.
A dedicated route fixture was explored but removed after the shell bootstrap
requests left the mocked supporting request pending during hydration. The
stable product suites and full gates above remain the verification evidence.

## M87 seeded browser review and accessibility cleanup

Started a disposable backend with `WEFT_DATA=/tmp/weft-qc-data` and seeded the
native creator workspace through the real Library UI. Reviewed Music, Tasks,
and Topics at 1440x900 and 390x844 with agent-browser screenshots.

Evidence captured under `/tmp`:

- `weft-qc-music-1440.png`
- `weft-qc-music-390.png`
- `weft-qc-tasks-1440-final.png`
- `weft-qc-tasks-390-final.png`
- `weft-qc-topics-1440.png`

The browser review confirmed seeded content, canvas cards and edges, mobile
canvas navigation, Music playback surfaces, and Topics moodboard cards. The
initial accessibility audit found invalid unlabeled group containers. The
minimap and pinned-spaces group now use explicit group semantics, and the
floating Agent bar has a named region.

Final Tasks audit with axe 4.12.1 reported 0 violations, 41 passes, and 1
incomplete color-contrast check. The incomplete check is caused by the tool
being unable to infer backgrounds behind gradient surfaces. No visual browser
acceptance is claimed for unavailable backend states. The disposable backend
and browser session were used only for QA and do not modify project data.

```text
bun run lint
passed

bun run typecheck
passed

bun run test
94 test files passed, 838 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

## M88 route accessibility sweep

Ran a second disposable backend and audited the empty and available states of
Build, Tags, Search, Insights, and Monetize in the real browser. The seed
action was not retained as evidence for this pass. Initial audits identified
invalid aria-label usage on static containers and a heading-order issue on
empty route states.

Fixes include explicit group or image roles for Build progress, tag palettes,
plan comparison, QR previews, and other labeled containers. EmptyState titles
now use a consistent section-level `h2`, avoiding skipped heading levels below
route `h1` headings.

Final route axe results were zero violations for Build, Tags, Search, Insights,
and Monetize. Gradient surfaces still produce one incomplete
contrast check because axe cannot infer their backgrounds.

```text
bun run lint
passed

bun run typecheck
passed

bun run test
94 test files passed, 839 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

## M89 backend resilience and security verification

Inspected and verified the active backend changes for SSRF transport proxy
handling, meta-refresh resolution, BYOK provider failover, skill provider
failover, tagged translation-field preservation, and related HTTP sanitization
and research behavior. The active capture implementation was gofmt-normalized.

```text
GOWORK=off go test ./...
passed across all Go packages

gofmt check
passed

git diff --check
passed
```

Studio gates remain green at 94 test files and 839 tests, with lint, typecheck,
and build passing. No race tests were run. No commit or push was made.

## M90 SSRF proxy-boundary correction

The backend audit found that proxy-enabled SSRF requests bypassed destination
DNS validation. The transport now validates the requested host before choosing
an environment proxy, preserving proxy support while rejecting private and
loopback targets. A regression covers a loopback target through a configured
proxy.

```text
GOWORK=off go test ./...
passed across all Go packages

gofmt check
passed

git diff --check
passed
```

No race tests were run. No commit or push was made.

## M91 Studio v2 media-type fidelity

The protocol audit found that negotiated Studio v2 envelopes were still sent
with the legacy `application/json` content type. Success and error responses
now advertise `application/vnd.weft.studio.v2+json`, while legacy responses
retain their existing media type. HTTP API regression assertions cover both
paths.

```text
GOWORK=off go test ./...
passed across all Go packages

gofmt check
passed

git diff --check
passed
```

No race tests were run. No commit or push was made.
## M92 request-correlation hardening

The protocol audit found that arbitrary caller-supplied `X-Request-ID` values
were reflected into Studio response metadata. Request IDs now accept only
bounded trace-safe characters. Invalid or oversized values receive a fresh
server-generated identifier, with regression coverage.

```text
GOWORK=off go test ./...
passed across all Go packages

gofmt check
passed

git diff --check
passed
```

No race tests were run. No commit or push was made.
## M93 full release-quality verification

Ran the broad release checks after the protocol and security corrections.

```text
go vet ./...
passed

bun run lint
passed

bun run typecheck
passed

bun run test
94 test files passed, 839 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

Expected jsdom canvas and navigation warnings remain. No race tests were run.
No commit or push was made.
## M94 negotiated cache and runtime preflight closure

The Studio v2 audit found that hot-query cache responses bypassed the shared
JSON writer and could return legacy-shaped payloads despite the negotiated
`Accept` header. Cached JSON now receives the same `{ data, meta }` envelope,
media type, request ID, and representation-specific ETag as ordinary responses.
The headless runtime CORS preflight path now advertises `Accept` and
`X-Request-ID` consistently and initializes the same bounded request
correlation contract. The cached v2 ETag excludes request-scoped metadata so
conditional requests remain effective. Regression coverage includes cached
Insights envelopes, v2 conditional requests, and `q=0` media-type negotiation.

```text
GOWORK=off go test ./...
passed across all Go packages

go vet ./...
passed

bun run lint
passed

bun run typecheck
passed

bun run test
94 test files passed, 839 tests passed

bun run build
passed; no chunk-size warning

git diff --check
passed
```

Expected jsdom canvas and navigation warnings remain. No race tests were run.
No commit or push was made.
## M95 seeded route accessibility and visual closure

Reused a disposable backend at `127.0.0.1:18990`, seeded through the real
Library UI, and reviewed populated Build, Tags, Search, Insights, and Monetize
routes in Chromium at `1440x900` and `390x844`. Captures are stored under
`/tmp/weft-qc-m94-{route}-{viewport}.png`.

The seeded review found and fixed four real issues that empty-state review did
not expose. Build had nested interactive live-document blocks and duplicate
banner landmarks, Tags had low-contrast tag-cloud labels and redundant collage
image alternatives, and Insights had unlabeled zero-value matrix cells. Live
route audits now report zero axe violations and zero browser errors for all
five routes after hydration. Mobile Build was also rechecked after its async
project content appeared and reported zero violations.

The axe audit continues to report one incomplete gradient-background contrast
check on applicable desktop pages. It is an automated-tool limitation and
remains manually reviewed in the rendered captures.

## M96 integrated release and performance closure

The first integrated release run exposed nondeterministic bounded-cache
eviction when multiple entries shared the same test-clock timestamp. Cache
entries now carry a monotonic insertion sequence as a deterministic FIFO
tie-breaker. The full release verifier was rerun successfully after the fix.

```text
bash scripts/release-verify.sh
passed structural guards, pure-Go and desktop gates, exact MCP catalog,
seeded translation/showcase, deploy bundle/history, pack export/import,
tasks/topics/canvas/research, licensing, audio, trash, sync, and ACP checks

CGO_ENABLED=0 go test -count=1 -v -run 'Test10kSubMillisecondPerformance|TestPostM8HTTP10kSpeedupReport' ./internal/vault/index ./internal/httpapi
passed; query paths remained sub-millisecond and HTTP speedup reports passed

git diff --check
passed
```

No race tests were run. No commit or push was made.

