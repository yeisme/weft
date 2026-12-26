# Modern objects: the interface gets lighter, the things get real

> **Superseded on 2026-12-25 by `gallery-white-and-agent-layer`.** The owner did not take up this sample and chose a flat look. The switch, the cabinet and the paper objects are gone from the code. The wall, lists of any length and the keyboard rules went into the new change. This change is not to be archived into the specifications.

## Why

The library shows every file as the same card. Pictures are cropped to fit, text cards take most of the space, and the tactile feeling comes from bevels, folded corners and thick keys, not from what a person has collected. The owner asked for a modern look with a skeuomorphic core, chose a card cabinet as the signature interaction, one recognisable object for every kind of file, and the whole product in the new look at once. They want to see a sample first.

## What Changes

Phase 1, this change so far:

- `?look=next` shows the library page of one window in the new look: the wall of objects, the card cabinet, and a run of several agents as one card. Everything else, and every other window, stays as it is.
- Fixes found on the way, for the current look as well: every asset of a long list can be reached, Enter opens what the arrow keys picked, Quick Look has the keyboard while it is open, the selection dock keeps clear of the Agent composer.

Phase 2, only after the owner has approved the sample: the new material layer replaces the old one in the whole Studio, the switch goes away, and sections 4.10 and 4.11 of the visual design system are rewritten. Nothing of phase 2 has been built.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `visual-craft-system`: the sample, the objects, the wall, the cabinet and the run card.
- `studio-craft-and-themes`: focus and keys in the library, room for the selection dock.
- `vault-and-bitset-index`: lists of any length in Studio.

## Impact

- **Code:** `studio/src/look/` (the switch and the shell), `features/vault/objects/`, `features/vault/drawers/`, `features/ai/crew/`, `components/tactile/FolderPocket.tsx`. Existing components ask `useNextLook()` in the few places where they differ. The sample is loaded on demand.
- **Data and API:** none. Lists use the cursor the server already returns.
- **Not in the sample:** the views list, deck, ledger and timeline keep their old drawing inside the new shell. Colour cards and the run card show marked sample data: picking colours comes with batch 3, the engine for several agents with batch 2.
