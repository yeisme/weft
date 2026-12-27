# Design

## Look

| | |
|---|---|
| Page | white (`--bg-canvas`), side bar and shell light grey (`--bg-rail`) |
| Tile for words | `--bg-tile`, no line, no shadow |
| Picture | is the tile: rounded corners, no line, no shadow. A white picture gets a hairline that lies on it |
| Shadow | one, `--float`, for the Agent layer, menus, messages and dialogs. A theme decides its colour and depth only |
| Type | the system's sans serif; monospaced for code only. The document page keeps its serif |
| Colour | one accent for selection, links and focus. The filled button is ink, one per screen |
| Space | separates first, one hairline second |

The names of the old materials (`--keycap`, `--paper-face`, `.at-paper` …) are still defined and draw nothing, so pages that have not been rebuilt lose their paper at once and nothing breaks. They go with the roll-out.

## The Agent layer

`features/ai/layer/AgentLayer.tsx` is mounted on `document.body`, centred over the page, at `--z-agent-layer` (74): above pages, docks, player, Quick Look and drawers; below dialogs and the unlock window, which want an answer first.

It is one sheet. The box has a line for the words and a line of controls: `+`, what the Agent can see, permission, model, send or stop. Above it is room for one panel at a time, in this order: a question to answer, the `@` and `/` lists, the conversation, what was pasted, suggestions. The page fades out behind it and docks move up by `--composer-clear`.

`useAgentThread` holds one conversation for the layer and for the docked panel; `revealAiDrawer` is the one way in from anywhere else. On a phone the figure stands in the bar at the bottom and opens the conversation over the whole screen.

**The figure** is one ball of yarn in eight states (idle, listening, reading, searching, writing, waiting, done, trouble), always with words beside it. A press opens what the Agents did, are doing and wait for.

**An error stands where it happened.** What keeps words from being sent is written in the box and goes with the next change. Messages are for things that happen elsewhere. On a desk they come in at the top right, because the bottom belongs to the Agent, the player and the selection.

**A report waits for nobody.** Its suggestions can be taken or left, so it is news until it was seen, and never "waiting for you".

## The library

- `useWall` and `wallLayout` place the tiles in rows of equal height and keep the place when rows change. Only rows near the window are drawn.
- Ticks belong to the person. Looking, arrows and stars keep them; a plain click starts over; Escape first closes, then clears. Space on one of several ticked goes through the ticked ones only.
- Folders are a tree with the keys of a tree view. Dragging a folder's asset to another folder moves it, with ⌥ it lies in both; from "All assets" it is added.
- Quick Look draws its own controls for every family. A page of the web runs in a sandboxed frame without network. In the trash it offers nothing that would change the asset.

## Live events

A browser allows six connections to one address, and an event stream holds one of them for as long as it lasts. A page that was left stays in the back/forward cache with its stream open, so after six of them the next page waited for up to half a minute; with six tabs open the seventh never loaded.

`api/eventStream.ts` ends the stream with the page (`pagehide`) and opens it again where it was (`pageshow`, `?since=`). A hidden tab gives its connection back after two seconds. One hidden tab goes on listening, chosen with `navigator.locks`, because a daemon that was started in the background stops when nobody listens. Where the browser has no locks (an address it does not trust) every hidden tab gives its connection back; there the daemon runs as a server and does not stop by itself.

Ids of events go on from the clock, so an id from before a restart is never taken for one of the new daemon. What was missed is sent again, which keeps an answer whole that is being written. A chunk of a run that is known to have ended changes nothing, because the conversation may have been read whole in between.

`state/refreshSoon.ts` gathers what events ask for: the first asks at once, the rest together, with pauses that grow from 0.3 s to 3 s for as long as more keeps coming.

## Preact

Studio runs on Preact, and so do its tests; only the reader for shared pages is built and tested with React. `app/preactGaps.ts` brings back what React does by itself: `autoFocus` for fields that open in place, and `tabIndex` on parts of a drawing. Events of a portal do not bubble to the component that opened it, so a dialog keeps Escape to itself.

## Risks

- **Pages that are not rebuilt yet** wear the new colours on the old layout until group 5 is done. That is why nothing is merged before the owner has approved the look.
