# Design

## The trash

**A trashed thing keeps its row.** For assets that is so today (`deleted_at`). Folders now do the same: `deleted_at` is set, and members, parent and position stay as they are. Every query on folders in use says `deleted_at = ''`. There is no second copy of a folder to get out of step.

**`trash_root` says what went together.** When a folder goes to the trash, the folder, its subfolders and the assets taken along carry the ID of that folder. Only things that went alone, or that lead such a group, are entries of the trash. The rest is found inside them (`GET /vault/trash?in=<id>`).

| Put in the trash | `deleted_at` | `trash_root` |
|---|---|---|
| an asset | now | empty |
| a folder | now | its own ID |
| a subfolder or an asset that went with it | the same instant | the ID of that folder |

A subfolder that was already in the trash on its own stays an entry of its own.

**With assets.** Without `with_assets` the assets stay in the library, only the folder goes. With it, an asset goes along if it lies in the folders being deleted and in no other folder in use. The rest stays, and the answer says how many (`kept_assets`).

**Subfolders.** They go along. With `keep_subfolders` they move up to the parent first. `DELETE /vault/collections/{id}`, the MCP tool and the older undo entries work that way and go on doing so.

**Put back.** An asset is in use again and in the folders it was in, as far as these are in use. A folder comes back with everything that carries its ID as `trash_root`. It goes under its old parent; if that one is in the trash or gone, under the nearest ancestor in use, otherwise to the top level. Its position stays. `into` files the assets in that folder as well and puts the folders under it.

**Looking inside.** `GET /vault/trash?in=<id>` shows one level: the folders right below that one, in their order, and the assets filed in it. `folder` says which one it is and `trail` names the folders above it, from the entry of the trash down. `total` counts the entries of the list that was asked for, folders and items; the numbers about the whole trash stand beside it. A folder's `asset_count` and `folder_count` count what went with it, at any depth; `item_count` counts what is filed there and stayed in the library.

**A part of a group.** A folder inside a trashed folder can be put back or deleted on its own. It takes its own branch with it and nothing else. An asset that lies in another folder of the same group as well stays with that one. If the folder that led the group has been put back or deleted since, what is left of the group stays together under its topmost folder, so nothing is lost from sight.

**One step.** Each call writes one entry to the change log with `entity_kind = 'trash'`. Its payload holds, for every row touched, the state before and after (`deleted_at`, `trash_root`, for folders also `parent_id`, for `into` also the memberships added). Undo writes the state before, redo the state after, and both leave a row alone when it is no longer in the state the step left it in: somebody has done something else with it since. Old entries of kind `collection` must still undo and redo.

**For good.** Only what lies in the trash can be deleted for good. A folder goes with all that went with it. The row goes first, in one transaction per entry; then the file, if no other asset, trashed or not, has the same content. A file that cannot be deleted is logged and left to the clean-up; the row is gone and the answer is still a success. An asset that is the recorded output of a render stays in the trash and is named in `kept`. When a folder holds such an asset, the folder goes and the asset becomes an entry of its own.

`trash:empty` with `all` needs `before`: the newest `deleted_at` the person has seen. Something that landed in the trash a second later, from another window or an Agent, stays there.

Agents and MCP tools can put things in the trash. Nothing they can reach deletes for good. A paired companion needs the full scope for it, as for deleting in bulk.

**Clearing on its own.** `trash_settings.auto_clear_days` is 0 unless somebody changes it. The daemon looks once, some minutes after it starts, and then once a day. It never runs in read-only mode and it writes one line to the log with the number and size of what went.

**Reading.** All addresses in the trash list carry `trashed=1`, whatever parameters they have already. With it `GET /vault/assets/{id}` and `/content` also answer for an asset in the trash; without it they answer 404 as today. Changing a trashed asset stays impossible.

## Folders

**Order.** `position` orders siblings, `pin_position` the pinned ones. Both are plain numbers with gaps of 1024. Moving puts the new ones evenly into the gap. If the gap is below 1e-6 the siblings are numbered afresh in the same transaction. Lists come out as: smart folders by position, then folders by position; ties by creation time and ID. A new folder goes to the end of its level.

**Moving.** `collections:move` takes several folders, a parent and the sibling they go in front of. It refuses a folder that would end up below itself, a smart folder with a parent, and a parent in the trash. Descendants of a folder that is also in the list are left out: they move with it. One undo step (`entity_kind = 'folder_place'`) puts back parents and positions; a folder that has moved on since is left alone.

**Counting.** `item_count` counts assets in use that lie directly in the folder. `deep_count` counts the same for the folder and everything below it, each asset once. Both come from the index.

**Listing.** `GET /vault/assets?collection_id=X&deep=1` lists the folder with everything below it. `sort` learns `size` and `format`; `reverse=1` turns any order around.

**`has:folder`** finds what lies in a folder in use, `-has:folder` what lies in none.

## Summary

`GET /vault/summary` takes the filters of `GET /vault/assets` (with `deep`) and answers from the index without touching the database. Tags Weft writes itself (`lang:`, `site:` and the like) say nothing about what somebody collected, so they are left out. Colours that people can hardly tell apart count as one. Sites are named by their host, as a link card names them. For 10,000 assets it answers within 20 ms.

## Risks

- **A query that forgets `deleted_at = ''`** shows a trashed folder. All queries on `collections` and `collection_items` are listed in the tasks and each has a test.
- **Deleting the wrong file.** The content store shares files between assets. The check "no other asset has this content" and the deletion of the row are in one transaction, and the file is only touched after it has been committed. An import that finds the content already on the disk does not write it again, so importing and deleting for good exclude each other through one lock in the ingest service.
- **An older Weft on the same library.** Migrations only go forward for the user; the down migration brings trashed folders back into use, so nothing is lost.
