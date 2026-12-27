## MODIFIED Requirements

### Requirement: Trash Restore and Project Revisions

Deleting assets, folders and smart folders SHALL be soft. `GET /api/v1/vault/trash` SHALL list what lies in the trash and where it goes back to, `POST /api/v1/vault/trash:restore` SHALL put it back, and `DELETE /api/v1/vault/trash/{id}` and `POST /api/v1/vault/trash:empty` SHALL delete for good only what already lies there. Deleting for good SHALL free the file at once unless another asset has the same content. An asset recorded as the output of a render MUST stay and be named in the answer. Nothing SHALL be cleared on its own unless the person has chosen 7, 30 or 90 days, and cleaning up storage (`weft vault gc`) MUST leave alone what lies there. Before a patch replaces a different `markdown_doc`, Weft SHALL save the previous document as a project revision, keeping the newest 30. Restoring a revision SHALL return `200` with the earlier Markdown and SHALL first save the current draft.

#### Scenario: Recover a deleted thought and an earlier draft

- **WHEN** a creator trashes and restores a thought, then patches a project twice and restores an earlier revision
- **THEN** the thought returns `200` from `GET /api/v1/vault/assets/{id}` and the project returns the earlier Markdown
- **AND** the replaced draft is available as a revision

#### Scenario: Two assets share a file

- **WHEN** one of two assets with the same content is deleted for good
- **THEN** the other one still opens, and the file is only removed when that one is deleted for good as well

#### Scenario: Something lands in the trash while it is being emptied

- **WHEN** the trash is emptied up to the newest entry the person has seen, and another entry came in later
- **THEN** the later entry is still there

#### Scenario: Left alone for months

- **WHEN** an entry has been in the trash for 100 days, automatic clearing has never been switched on and storage was cleaned up in between
- **THEN** it can still be put back, with its file
