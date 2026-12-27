# Tasks

## 1. Contract

- [x] 1.1 Migration 023, wire types, design

## 2. Trash

- [x] 2.1 Folders in use: every query on `collections` and `collection_items` leaves out trashed ones (store, index, mentions, counts, previews, sync, export)
- [x] 2.2 `POST vault/trash`: assets, folders, with assets, keep subfolders; one change-log entry
- [x] 2.3 `DELETE vault/collections/{id}` and the MCP tool go through the same code
- [x] 2.4 `GET vault/trash`: entries, `in`, pages, counts, bytes, places to go back to
- [x] 2.5 `POST vault/trash:restore`: assets, folders, all, into
- [x] 2.6 Undo and redo of both; old `collection` entries still work
- [x] 2.7 `trash:empty` and `DELETE vault/trash/{id}`: rows, files, evidence, `before`
- [x] 2.8 Settings and the daily look
- [x] 2.9 Reading with `trashed=1`
- [x] 2.10 `facets.trash_count`
- [x] 2.11 `weft trash ls | restore | rm | empty`

## 3. Folders

- [x] 3.1 `position`, `pinned`, `note`, `item_count`, `deep_count` in the folder list; note in PATCH
- [x] 3.2 `collections:move` with undo
- [x] 3.3 `collections:pin` with undo
- [x] 3.4 `deep`, `reverse`, `sort=size|format`, `has:folder`

## 4. Summary

- [x] 4.1 `GET vault/summary`

## 5. Studio

- [x] 5.1 Side bar: the trash, the tree, pins (with `gallery-white-and-agent-layer`)
- [x] 5.2 The trash page: level by level, Quick Look, put back, delete, empty, clear by itself
- [x] 5.3 What a place holds, in the details panel
- [x] 5.4 The trash tab of the history popover leads to the page

## 6. Acceptance

- [x] 6.1 Against a real daemon: put in, look, put back, undo, redo, empty, restart in between
- [x] 6.2 Disk space before and after emptying, with two assets that share a file
- [x] 6.3 10,000 assets: list, summary and folder list stay fast
