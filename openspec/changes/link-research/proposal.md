# Paste a link, get a report

## Why

The owner pasted two links into Weft and expected an Agent to look into them by itself and report back, the way OpenAI's Dots and Grok Bot do. What happens today, checked in the code and in a running copy on 2026-12-24:

- A pasted link is ordinary text in the composer. The library page refuses it; the capture window keeps only the first one.
- The built-in Agent has no tool that reads a page or searches. A research watch gives a model at most 1,400 characters per page, follows no links and needs a topic or an asset to hang on.
- Two separate pieces of code fetch pages. Neither takes a picture, a character set or a PDF into account, and neither can tell a sign-in page from an article.
- A run lives in memory. A restart loses it, a watch that was cut off stays "running" for ever, and a daemon that nobody is looking at may stop in the middle of a run because it always reports 0 jobs.

## What Changes

- Links pasted into the composer, the library or the capture window start one research run. It answers at once, works in the background, says in plain words what it is doing, takes a word in between, and can be stopped at any time.
- The run reads what was given, follows what matters, searches when it can, and leaves a report under the links: one sentence, points with their sources, what has to do with the library, what it could not find, and what to do next.
- Tags, folders, notes and a weekly look are suggestions. Nothing in the library changes until somebody accepts one, and each can be undone.
- Weft reads every page itself. An Agent only chooses what to open next and writes; it gets no tools, no library content while the network is in use, and no network once the library is.
- Every Agent turn is stored from its first moment. After a restart it is marked as interrupted instead of vanishing. Waiting messages can be seen, changed and removed; a turn can be redirected; a conversation can really be deleted, and taken back to an earlier message.
- One list says what the Agents did, are doing and wait for, with unread marks that survive a reload.

## Capabilities

### Modified Capabilities

- `scheduled-research`: research runs from links, their report and suggestions; three defects of watches.
- `three-source-capture`: how a page is read.
- `acp-and-dynamic-engine`: stored turns, the visible queue, redirecting, limits, activity.

## Impact

- **Data:** migration `021_runs_and_research` widens `agent_runs` and adds `agent_queue`, `research_runs`, `research_run_links`, `research_settings`.
- **API:** new routes under `research/runs`, `research/settings`, `agent/activity` and `agent/sessions/{id}`, listed in `pkg/apitypes/research_runs.go` and `agent_activity.go`. One new event, `research.run`. Nothing is removed.
- **Dependencies:** `golang.org/x/net` (BSD-3, the HTML parser and character sets of the Go project).
- **Cost:** a run uses the person's own model. Defaults: 12 pages, 6 searches, 10 minutes, at most 8 calls to the model.
- **Not in this change:** asking for permission in the middle of a turn, ACP sessions that stay open, several Agents on one request. They have their own changes.
