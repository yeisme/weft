## ADDED Requirements

### Requirement: Folder deletion is reversible

Deleting a folder or smart folder SHALL store a snapshot in `change_log`, and the response SHALL carry its `change_id`. Undo SHALL restore the folder with its original ID, place in the list, colour, parent and members in order. If the old parent is gone the folder SHALL return at the root. Redo SHALL delete it again.

#### Scenario: Undo a folder with contents

- **WHEN** a creator deletes a folder that holds three assets and one subfolder, then presses undo
- **THEN** the folder has the same ID and the same three assets in the same order, and the subfolder is inside it again

### Requirement: Undo respects later moves

Undoing a folder deletion SHALL return each subfolder that the deletion moved up, unless the creator has moved it since. Undo and redo SHALL refresh the folder index for HTTP and MCP callers.

#### Scenario: The subfolder was moved in between

- **WHEN** the subfolder is moved to another folder before undo
- **THEN** the deleted folder returns with its assets and the subfolder stays where the creator put it

### Requirement: Filing by drag is reversible

Dropping assets on a folder SHALL register one undo entry that removes only the assets the drop added.

#### Scenario: Drop onto a folder that already has one of the assets

- **WHEN** two assets are dropped on a folder that already contains one of them, and the drop is undone
- **THEN** the folder still contains the asset it had before

### Requirement: Purge does not depend on folders

Purging a trashed asset SHALL work while the asset is still a member of a folder, and SHALL remove its memberships in the same transaction. An asset that render evidence refers to MUST NOT be purged; the request SHALL fail with `EVIDENCE_IMMUTABLE` and change nothing.

#### Scenario: Purge a trashed asset that a folder still holds

- **WHEN** a creator moves an asset to the trash without taking it out of its folder, then purges it
- **THEN** the asset is gone, the folder no longer counts it, and its other assets are unchanged
