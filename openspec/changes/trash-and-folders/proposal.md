# A trash you can see, and folders you can work with

## Why

The owner asked for a trash in the side bar that works like the one on a Mac: drag things onto it, click it to look inside. They also said that the folders are awkward to use and show too little. What is there today, checked in the code on 2026-12-25:

- Deleting is soft and `GET /vault/trash` exists, but the only way in is a tab of the history popover on the document page. Pictures of trashed assets do not load, because reading one refuses it.
- A deleted folder is not in the trash at all. It lives in the last 100 entries of the change log. After that it is gone, and nobody is told.
- Studio says "12 days left", but nothing ever clears the trash. Deleting for good leaves the file on the disk until somebody runs the clean-up by hand.
- A folder counts trashed assets among its own. Folders stand in the order they were made and cannot be moved within a level, pinned or described. Nothing says how much a folder holds, of what kind, or since when.

## What Changes

- One trash for assets, folders and smart folders. A folder lies there whole, with its subfolders and, if wanted, the assets that are in no other folder. Everything put there in one go is one step to undo.
- Put back returns a thing to where it was. It can also go straight into another folder.
- Deleting for good and emptying free the disk space at once and say how much. What must be kept as evidence stays and says why.
- Nothing is cleared on its own unless the person asks for it: never (the default), after 7, 30 or 90 days.
- Folders have an order, a pin and a note. Several can be moved at once. Their numbers count what is really there.
- A summary for any place: how much, of what kind, how big, since when, which tags, colours and sites.

## Capabilities

### Modified Capabilities

- `vault-and-bitset-index`: trash for folders, order, pins, notes, listing with subfolders, summary.
- `audio-mobile-markdown-undo`: what restoring, purging and the retention mean.
- `sooty-query-and-tags`: `has:folder`.

## Impact

- **Data:** migration `022_trash_and_folders` adds columns to `collections` and `assets` and the table `trash_settings`. No file and no row is removed.
- **API:** new routes under `vault/trash`, `vault/collections:move`, `vault/collections:pin`, `vault/summary`; new filters on `vault/assets`. `DELETE vault/collections/{id}` keeps its meaning (subfolders move up) but the folder now lies in the trash.
- **Command line:** `weft trash` learns `rm`, `empty` and `restore --all`.
- **Not in this change:** the look of the side bar, the trash and the panels. Those belong to `gallery-white-and-agent-layer`.
