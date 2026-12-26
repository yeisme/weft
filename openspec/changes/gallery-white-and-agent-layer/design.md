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

## Preact

Studio runs on Preact, which writes `autoFocus` as an attribute that browsers heed once per page. `app/autofocus.ts` brings React's behaviour back through `options.vnode`, so a field that opens in place is typed into at once.

## Risks

- **Pages that are not rebuilt yet** wear the new colours on the old layout until group 5 is done. That is why nothing is merged before the owner has approved the look.
- **Performance of the wall** with 10,000 assets: checked with the new tiles before the batch is handed over.
