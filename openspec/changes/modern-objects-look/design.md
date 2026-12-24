# Design

## 1. The idea

The interface is quiet: one desk, hairlines, soft shadows, glass only for bars that float. The material is in the things. A person should recognise a film, a font or a letter from across the room, without a badge.

No design of another product is copied. Light comes from the upper left, as in the rest of Studio, and all five themes keep their colours.

## 2. One object for every family

| Family | On the wall | On hover |
|---|---|---|
| Photo, camera negative | A print with a narrow white border | Shutter and aperture in the label |
| Layered artwork | A stack of transparencies | The sheets part |
| Film | A strip made of its own frames | Move across it to see any moment |
| Sound | A sleeve, with its cover if it has one | The record slides out, a click plays it |
| Font | A specimen set in the font itself | A variable font changes its weight |
| 3D model | The model on a turntable | It turns all the way round |
| PDF, book | A booklet, thicker with more pages | It opens a little |
| Slides | A slide mount | |
| Table | A ledger page with its real first cells | The row and the column light up |
| Note, letter | Paper, as long as its text needs | |
| Code | A dark strip with coloured words | |
| Saved page | A clipping with its source | |
| Anything else | A box with its format stamped on it | |

Nothing moves by itself. Movement follows the pointer or a key and uses `transform` and `opacity` only. With reduced motion everything is in its final state at once.

## 3. The wall

- Rows are as wide as the wall. Every object keeps its own proportions and nothing is cropped to fill a row (`wallLayout.ts`). Only extreme shapes are cut: a picture wider than 3.6 : 1 shows its middle, a long screenshot taller than 1 : 2.4 shows its top.
- Tiles are placed side by side in one list, keyed by asset. A new layout moves them and does not build them again.
- What you look at stays where it is when the rows change: on zoom (the object under the pointer), when a panel opens, when something new comes in above (`useWall.ts`).
- Only rows near the window are drawn. Measured with 10,000 assets in a production build at 1440 × 900: 60 frames a second at 720, 3,600 and 14,400 pixels a second, the longest frame 19 ms, no task over 50 ms, about 1,300 nodes, 46 MB.
- Tab stops once in the wall. Arrow keys go left, right, and to the object right above or below. Enter and Space open. Escape lets go of a selection.

## 4. The cabinet

A drawer for every folder at the top level, in the colour of the folder. It opens by a click, by pulling, or with Enter. You look down into it: index cards stand in a row, the wheel, a drag or the arrow keys leaf through them. Enter or a click opens the card in front. Escape, the button or a click beside it pushes the drawer back, and the focus returns to its front. "Spread out" shows the folder on the wall. Assets can be dropped on a closed drawer.

The scene is CSS 3D with a small spring (`spring.ts`). It was checked in Chromium and in WebKit, which the desktop app uses.

## 5. A run of several agents

One card per request. Threads part at the question, every branch has a colour, a clock and its current step, and they are woven together at the answer. Trouble stays in its branch. A finished branch folds to one sentence unless somebody opened it. The footer shows time, sources and usage; a number an agent does not report is said to be missing. The sample plays marked sample data and starts no agent.

## 6. Kept, and replaced later

Kept: the five themes, the six views, the two rows of the composer, the one model menu, the serif reading page for documents. Replaced in phase 2: bevels, folded corners, binding pins, thick keys, serif titles in the interface.
