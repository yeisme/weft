## ADDED Requirements

### Requirement: Folders go to the trash whole

Putting a folder in the trash SHALL take its subfolders along and SHALL keep its members, order, colour, pin and note. Its assets SHALL stay in the library unless the request asks to take them, and then only those that lie in no other folder in use. A trashed folder MUST NOT appear in any list, count, search or suggestion of folders in use.

#### Scenario: A folder with subfolders

- **WHEN** a folder with two subfolders and five assets goes to the trash without its assets
- **THEN** the trash has one new entry, the three folders are gone from the folder list and all five assets are still in the library

#### Scenario: Taking the assets along

- **WHEN** the same folder goes to the trash with its assets and one of them also lies in another folder
- **THEN** four assets go with it, one stays, and the answer says that one was kept

### Requirement: Put back where it was

Restoring SHALL bring a folder back with everything that went with it, under its old parent and at its old place. If that parent is not in use, it SHALL come back under the nearest ancestor that is, or at the top level.

#### Scenario: The parent is in the trash too

- **WHEN** a subfolder went to the trash first, then its parent, and only the subfolder is restored
- **THEN** it comes back under the nearest ancestor in use, or at the top level

#### Scenario: Straight into a folder

- **WHEN** an asset is restored into a named folder
- **THEN** it is in use again, in its old folders and in that one

### Requirement: Look through a trashed folder level by level

`GET /api/v1/vault/trash?in=<folder>` SHALL list what lies directly in a trashed folder and SHALL name the folders above it. Every address in the answer MUST open while the thing lies in the trash. A folder inside a trashed folder SHALL be restorable and deletable on its own, together with what lies below it and nothing else.

#### Scenario: One level at a time

- **WHEN** a folder with a subfolder and assets in both lies in the trash and is asked for with `in`
- **THEN** the answer lists the subfolder and the assets of the folder itself, not those of the subfolder

#### Scenario: Only the subfolder comes back

- **WHEN** the subfolder is restored on its own
- **THEN** it is in use again with its assets, and the folder it was in is still in the trash

### Requirement: Folder order, pins and notes

A folder SHALL have a place among its siblings, MAY be pinned at a place among the pinned ones, and MAY have a note. Moving or pinning several folders MUST be one step to undo. A folder MUST NOT end up below itself.

#### Scenario: Moving two folders between two others

- **WHEN** two folders are moved in front of a sibling
- **THEN** they stand there in the order given, and one undo puts both back

### Requirement: Folder numbers count what is there

`item_count` SHALL count the assets in use that lie directly in a folder. `deep_count` SHALL count those in the folder and everything below it, each asset once.

#### Scenario: An asset goes to the trash

- **WHEN** an asset that lies in a folder is put in the trash
- **THEN** both numbers of that folder go down by one

### Requirement: Summary of a place

`GET /api/v1/vault/summary` SHALL take the filters of the asset list and answer with the number of assets, their size, kinds, formats, tags, sites, colours, dates and up to six assets that have a picture. It MUST leave out tags that Weft writes itself.

#### Scenario: A folder with subfolders

- **WHEN** the summary of a folder is asked for with `deep=1`
- **THEN** the numbers cover the folder and everything below it, and an asset that lies in two of these folders counts once
