# Audio, mobile Markdown and reversible history

## Purpose

Treat audio as first-class creative material, keep Studio usable on a phone and make writing and editing reversible, so a creator can listen, link and recover without touching the filesystem.

## Requirements

### Requirement: Pure-Go audio library and listening surface

Weft SHALL read WAV, FLAC, MP3, M4A and OGG metadata in pure Go without an external media process. `GET /api/v1/audio/library` SHALL return tracks, albums, artists, playlists, `synced_devices` and `hires_count`. A track SHALL be `is_hires` at 48 kHz or more, 24 bits or more, or FLAC, and SHALL carry 48 `waveform_peaks`, `lyrics_lrc` and an `audio_url`. A valid `Range` request to an audio URL SHALL return `206 Partial Content`.

#### Scenario: Load a HI-RES library

- **WHEN** a creator opens `/music` after seeding a workspace with supported audio
- **THEN** the library returns at least three tracks, album and artist facets, a playlist, HI-RES flags and 48 peaks for the first track
- **AND** a valid `Range: bytes=0-63` request returns `206`

### Requirement: Synced lyrics and playback controls

The player SHALL preserve `lyrics_lrc` text exactly, show `[mm:ss.xx]` lines in time order and seek when a line is chosen. Lyrics SHALL come from embedded tags or edited `.lrc` text, and re-analysis SHALL NOT overwrite stored lyrics. The player SHALL expose A–B loop, speed, repeat, shuffle and MediaSession controls and SHALL persist position and play count. `PATCH /api/v1/audio/tracks/{asset_id}` SHALL persist track edits.

#### Scenario: Edit lyrics

- **WHEN** a creator patches `lyrics_lrc` with timestamped lines
- **THEN** the response and a later library read return the same text

### Requirement: Playlists and the music CLI

Playlist creation, item replacement and deletion SHALL be available through `POST /api/v1/audio/playlists`, `PUT .../items` and `DELETE`. `weft music ls|playlists|lyrics` SHALL provide read-only views with `--no-daemon --json`.

#### Scenario: Reverse and delete a playlist

- **WHEN** a creator creates a playlist, reverses its track IDs and deletes it
- **THEN** creation returns `201`, `PUT .../items` returns the replacement order and deletion returns `200`

### Requirement: Mobile-first installable shell

Below `768px`, Studio SHALL provide a single-column shell with a bottom navigation dock, bottom-sheet drawers, touch targets of at least `44px` and no horizontal overflow, and SHALL leave the desktop layout unchanged from `768px` upward. Studio SHALL serve a Web App Manifest (`standalone`, `start_url=/music`) and iOS home-screen metadata, SHALL NOT register a service worker or cache API or media responses, and SHALL remain usable through a LAN address or a headless server URL.

#### Scenario: Install and listen on a phone

- **WHEN** a creator opens the LAN or headless Studio URL in a mobile browser and chooses Add to Home Screen
- **THEN** the installed app opens in standalone mode on `/music`
- **AND** it streams a range request from the server while the phone can reach it

### Requirement: Notion and Obsidian Markdown blocks

The Markdown editor SHALL support line-start `/` commands, block-gutter insert, drag and menu actions, and a selection bubble. The renderer SHALL support `==highlight==`, `[[wikilink]]`, `> [!kind]+/-` callouts, `:::note|tip|warn`, `<details>` and inline audio. Readable `@[Title](weft://...)` references SHALL remain lossless.

#### Scenario: Write with blocks

- **WHEN** a creator types `/` at the start of a line, picks a callout and highlights a phrase
- **THEN** the source contains the callout and `==` delimiters
- **AND** the document renders both

### Requirement: Project backlinks

`GET /api/v1/projects/{id}/backlinks` SHALL list the projects, tasks, topics and canvas nodes that cite a project with `weft://project/{id}` or `[[Title]]`, or share an asset with it, and SHALL return `{project_id, items, total}`.

#### Scenario: Cite a project

- **WHEN** a second project's document links the first with `[[Title]]`
- **THEN** the first project's backlinks include the second with `total >= 1`

### Requirement: Bidirectional Undo and Redo

Reversible batch mutations SHALL store before and after state in `change_log`. `POST /api/v1/changes:undo` SHALL restore the before state and mark the entry undone. `POST /api/v1/changes:redo` SHALL re-apply the after state and clear the marker. A request without `change_id` SHALL target the latest eligible entry. Studio SHALL merge edits that share a coalesce key within 1.5 seconds into one Undo entry.

#### Scenario: Undo and redo a tag

- **WHEN** a creator applies a tag, undoes the change and redoes it
- **THEN** the tag is absent after Undo and present after Redo
- **AND** the final Undo leaves the asset as it was found

### Requirement: Trash Restore and Project Revisions

Asset deletion SHALL be soft. `GET /api/v1/vault/trash` SHALL list deleted assets for a 30-day window, `POST /api/v1/vault/trash:restore` SHALL make them readable again and `DELETE /api/v1/vault/trash/{id}` SHALL purge one permanently. Before a patch replaces a different `markdown_doc`, Weft SHALL save the previous document as a project revision, keeping the newest 30. Restoring a revision SHALL return `200` with the earlier Markdown and SHALL first save the current draft.

#### Scenario: Recover a deleted thought and an earlier draft

- **WHEN** a creator trashes and restores a thought, then patches a project twice and restores an earlier revision
- **THEN** the thought returns `200` from `GET /api/v1/vault/assets/{id}` and the project returns the earlier Markdown
- **AND** the replaced draft is available as a revision

### Requirement: Migration 011 and diagnostics

Migration `011` SHALL provide `audio_tracks`, `audio_playlists`, `audio_playlist_items` and `project_revisions`, and SHALL add `entity_kind`, `redo_payload_json` and `undone_at` to `change_log`. `weft doctor --json` SHALL report schema 11 with integer `audio_tracks` and `trash_count`. A read-only vault SHALL reject mutating audio, playlist, trash, redo and revision requests with the `DAEMON_REQUIRED` error.

#### Scenario: Upgrade and diagnose

- **WHEN** a schema 10 vault starts after Migration `011` is installed
- **THEN** the four tables exist in SQLite and existing assets, projects and tasks remain readable
- **AND** `weft doctor --json` reports schema 11 with integer audio and trash counts

See also: [Audio and mobile guide](../../../docs/audio-library-and-mobile-ux.md) · [Markdown and history guide](../../../docs/markdown-and-undo-history.md)
