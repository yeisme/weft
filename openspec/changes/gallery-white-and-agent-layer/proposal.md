# Gallery white, and an Agent that lies above everything

## Why

The owner looked at the current interface on 2026-12-24 and said three things: the labels and hints around the Agent's box lay in the middle of the page and covered the cards; the paper, bevels and folded corners look dated; the interaction is not good enough. On 2026-12-25 they added that the folders are awkward, that too little information is shown, that a trash like the one on a Mac is missing, and that the whole does not look professional. They named [SOOTY](https://sooty.app/zh/gift/) and [skillbay](https://skillbay.dev/skills) as what they have in mind.

What was found in the code: the box was part of the page and its chips, hints and previews were three separate layers; the paper material was used in 151 component files with three typefaces side by side; the toolbar of the library held 19 controls in one row.

## What Changes

- **Gallery white.** The pictures are the material, everything under them is flat: white page, light grey side bar, one typeface for the interface, one blue for what is selected, one shadow for what floats. The five themes stay, with new colours. The gestures stay as well: scrubbing a film, turning a card, dragging onto a folder that opens, leafing while sorting.
- **The wall.** A picture is its own tile, without frame. Every other family of files is told apart by its layout. The list is one table like the one in Finder.
- **The side bar.** One list: the pages as a row of icons, then the library, pins, folders as a tree, and the trash at the foot. What a place holds is shown in the panel at the right.
- **Quick Look** for every kind of file, with marks, a lens, comparison and playing speed.
- **The Agent layer.** One sheet over the page: the box and one panel above it. A small figure shows what the Agent does, and a sentence says it. Links, pictures, tables, colours and long texts are recognised when pasted.
- **Gone:** the paper look, `?look=next` with the card cabinet, the second toolbar row, the tiles in the side bar, chips and hints that hung over the page.

The library, the reading page and the Agent layer were rebuilt first and shown to the owner. **The other pages follow after the owner's approval** (tasks, group 5).

## Capabilities

### Modified Capabilities

- `visual-craft-system`: the look, the wall, the side bar, messages, Quick Look.
- `studio-craft-and-themes`: the Agent layer, the keyboard, pasting, the selection dock.

## Impact

- **Code:** `styles/{atelier,paperTokens}.css`, `features/ai/layer/`, `features/vault/{objects,table,folders,trash,place,look}/`, `app/rail/`, `components/ui/`. The token names stay, so pages that were not rebuilt yet take on the new colours.
- **Data and API:** none here. Folders, trash and summary come with `trash-and-folders`, kept runs and link research with `link-research`.
- **Replaces** `modern-objects-look`, whose sample was not taken up. Its wall, lists of any length and keyboard rules live on here.
- **Two designs the owner had approved before change:** the loose chips above the box became one panel (the box keeps its two lines and 640 px), and sending no longer opens the panel at the right. Both were put to the owner in the plan and approved.
