# Audio, mobile Markdown and reversible history

## ADDED Requirements

### Requirement: Pure-Go audio metadata and HI-RES classification

Weft SHALL read WAV, FLAC, MP3, M4A and OGG metadata (codec, sample rate, bit depth, bitrate, channels, duration, artist, album, track, disc, genre and year) in pure Go without an external media process. A track SHALL be `is_hires` when its sample rate is at least 48 kHz, its bit depth is at least 24 or its codec is FLAC, and SHALL carry exactly 48 waveform peaks in `[0.08, 1]`. Undecodable optional metadata SHALL leave the asset playable with empty fields.

#### Scenario: Analyze a 24-bit WAV

- **WHEN** a 48 kHz, 24-bit PCM WAV is ingested
- **THEN** its track reports `codec=pcm`, `sample_rate=48000`, `bit_depth=24` and `is_hires=true`
- **AND** its 48 peaks are derived from the PCM amplitude

#### Scenario: Classify a CD-quality MP3

- **WHEN** a 44.1 kHz MP3 is ingested
- **THEN** its track reports `is_hires=false`
- **AND** its 48 peaks come from an energy envelope of the audio payload

#### Scenario: Tolerate unreadable tags

- **WHEN** an MP3 contains a corrupt ID3 frame
- **THEN** the asset remains playable with empty optional metadata
- **AND** ingestion does not fail

### Requirement: Audio library API and byte-range playback

`GET /api/v1/audio/library` SHALL return `tracks`, `albums`, `artists`, `playlists`, `synced_devices` and `hires_count`. Each track SHALL expose its metadata, `is_hires`, `waveform_peaks`, `lyrics_lrc`, `audio_url`, `play_count` and `last_position_ms`. A valid `Range` request to `audio_url` SHALL return `206 Partial Content` with a matching `Content-Range`. Responses SHALL NOT contain credentials or machine-specific paths.

#### Scenario: Load a HI-RES library

- **WHEN** a creator opens `/music` after seeding the starter workspace
- **THEN** the library returns at least three tracks, album and artist facets, a playlist and `hires_count >= 3`
- **AND** the first track has 48 peaks, `is_hires=true` and lyrics that contain `[00:`

#### Scenario: Seek into a track

- **WHEN** a client requests `Range: bytes=0-63` from a track's `audio_url`
- **THEN** the response is `206` with `Content-Range: bytes 0-63/<size>` and 64 bytes of audio

#### Scenario: List audio from before M17

- **WHEN** a vault that already held a WAV before Migration `011` opens the library
- **THEN** the WAV is listed with synthesized default metadata and 48 peaks

### Requirement: Synced lyrics

`lyrics_lrc` SHALL preserve the stored text exactly. The player SHALL show lines that carry `[mm:ss.xx]` timestamps in time order, treat ` / ` as a primary and secondary line, and seek when a line is chosen. Lyrics SHALL come from embedded ID3 `USLT`, MP4 `©lyr` or Vorbis `LYRICS` tags or from edited `.lrc` text. `PATCH /api/v1/audio/tracks/{asset_id}` SHALL persist edits, and re-analysis SHALL NOT overwrite stored lyrics.

#### Scenario: Edit and persist lyrics

- **WHEN** a creator patches `lyrics_lrc` with timestamped lines
- **THEN** the response returns the same text
- **AND** a later library read returns it unchanged

#### Scenario: Show a bilingual line

- **WHEN** a line reads `[00:12.00] 夜色渐深 / Night falls`
- **THEN** the player shows `夜色渐深` as the primary line and `Night falls` as the secondary line at 12 seconds

### Requirement: Playback controls and state

The player SHALL provide A–B loop, 0.75× to 2× speed, repeat, shuffle and MediaSession metadata and actions. It SHALL persist position and play count through `POST /api/v1/audio/tracks/{asset_id}:play`, and the play count SHALL increase only when `increment_play` is true.

#### Scenario: Loop a passage

- **WHEN** a creator sets A at 10 seconds and B at 25 seconds
- **THEN** playback returns to 10 seconds whenever it reaches 25 seconds
- **AND** choosing another track or clearing the loop ends the repeat

#### Scenario: Resume a track

- **WHEN** the player reports a position of 70 seconds without `increment_play`
- **THEN** a later library read returns `last_position_ms=70000` and an unchanged `play_count`

### Requirement: Playlists and the music CLI

`POST /api/v1/audio/playlists` SHALL create an ordered playlist and return `201`. `PUT /api/v1/audio/playlists/{id}/items` SHALL replace the ordered track IDs atomically. `DELETE /api/v1/audio/playlists/{id}` SHALL remove only the playlist. `weft music ls`, `playlists` and `lyrics` SHALL provide read-only views and support `--no-daemon --json`.

#### Scenario: Reverse and delete a playlist

- **WHEN** a creator creates a playlist with three tracks, replaces its items in reverse order and deletes it
- **THEN** creation returns `201`, the replacement returns the reversed IDs and deletion returns `200`
- **AND** the three tracks remain in the library

#### Scenario: List tracks from the CLI

- **WHEN** an operator runs `weft music ls --no-daemon --json`
- **THEN** the command exits `0` and prints the track list

### Requirement: Mobile-first responsive shell

Below `768px`, Studio SHALL use a single-column shell with a compact top bar, a bottom navigation dock, full-width cards and bottom-sheet drawers that respect safe-area insets. Primary touch targets SHALL be at least `44px`. The editor and the player SHALL NOT scroll horizontally. The mini-player SHALL sit above the dock and below modals and toasts. At `768px` and wider the desktop layout SHALL be unchanged.

#### Scenario: Use Studio on a phone

- **WHEN** a creator opens Studio at a `390px` wide viewport
- **THEN** a bottom dock replaces the desktop rails and no page scrolls horizontally
- **AND** the mini-player sits above the dock

#### Scenario: Return to a wide window

- **WHEN** the viewport grows to `768px` or wider
- **THEN** the desktop rails and drawers return with the M16 behavior

### Requirement: Installable web app and LAN or headless listening

Studio SHALL serve a Web App Manifest with `display: standalone`, `start_url: /music` and theme colors, plus iOS home-screen metadata, so a mobile browser can add it to the home screen. Studio SHALL NOT register a service worker or cache API or media responses, so every request reaches the live Weft endpoint. A phone SHALL be able to use the player through a LAN address or a headless server URL that passes the existing Host and Origin checks.

#### Scenario: Install and listen

- **WHEN** a creator opens the LAN or headless Studio URL in a mobile browser and chooses Add to Home Screen
- **THEN** the installed app opens in standalone mode on `/music`
- **AND** byte-range audio streams from the server while the phone can reach it

#### Scenario: Lose the connection

- **WHEN** the phone can no longer reach the server
- **THEN** Studio shows its normal connection error
- **AND** it does not present cached library or player state as current

### Requirement: Slash menu and selection bubble

The live Markdown editor SHALL open a `/` command menu when `/` starts a line or an empty block, filterable in Chinese and English and operable with the arrow keys, Enter and Esc. Selecting text SHALL show a bubble with bold, italic, code, strikethrough, `==highlight==`, link and Agent polish actions.

#### Scenario: Insert a block from the slash menu

- **WHEN** a creator types `/callout` at the start of an empty block and presses Enter
- **THEN** a callout block replaces the command text

#### Scenario: Highlight a selection

- **WHEN** a creator selects a phrase and chooses highlight from the bubble
- **THEN** the source wraps the phrase in `==` delimiters

### Requirement: Block gutter and reversible edits

Each block SHALL show a gutter with an insert control, a drag handle and a menu to turn the block into another type, move it, duplicate it or delete it. Every block edit, reorder, conversion, duplicate and delete SHALL register a coalesced `markdown` Undo entry.

#### Scenario: Reorder with the gutter

- **WHEN** a creator drags a block's handle below the next block
- **THEN** the source Markdown shows the new order
- **AND** `⌘Z` restores the original order

### Requirement: Obsidian-style syntax, callouts and inline audio

The Markdown renderer SHALL support `==highlight==` when both delimiters touch non-space text, `[[target]]` and `[[target|alias]]` wikilinks, `> [!kind]` callouts with `+` and `-` collapse markers and an optional title, and an inline player for an asset reference or card that points to an audio asset. The existing `:::note|tip|warn` blocks and `<details>` collapsibles SHALL keep working.

#### Scenario: Render Obsidian syntax

- **WHEN** a document contains `==Key idea==`, `[[Launch notes|notes]]` and `> [!tip]- More`
- **THEN** the phrase renders as a highlight and the wikilink renders as a clickable label `notes`
- **AND** the tip renders collapsed with the title `More`

#### Scenario: Keep prose literal

- **WHEN** a document contains `a == b == c`
- **THEN** no highlight is rendered

#### Scenario: Play audio inside a document

- **WHEN** a document references an audio asset
- **THEN** an inline player appears
- **AND** pressing play starts the global mini-player on that track

### Requirement: Lossless Weft references

Readable `@[Title](weft://...)` references, bare `weft://` references and `[[WEFT_KEEP_N]]` translation sentinels SHALL survive editing, rendering and translation unchanged.

#### Scenario: Translate a document with references

- **WHEN** a document containing `@[Title](weft://asset/<id>)` and a bare `weft://asset/<id>` is edited and translated
- **THEN** both references are unchanged
- **AND** no `[[WEFT_KEEP_N]]` sentinel appears in the output

### Requirement: Project backlinks

`GET /api/v1/projects/{id}/backlinks` SHALL return `{project_id, items, total}`. It SHALL list the projects, tasks, topics and canvas nodes that cite the project with `weft://project/{id}` or `[[Title]]`, or that share an asset with it, and SHALL NOT list the project itself. Each item SHALL carry `source_kind`, `source_id`, `title`, `excerpt`, `route` and `relation`.

#### Scenario: Cite a project

- **WHEN** a second project's document contains `[[Target title]]` and `weft://project/<target id>`
- **THEN** the target's backlinks include the second project with `total >= 1`

#### Scenario: Ignore self references

- **WHEN** a project's own document cites itself
- **THEN** its backlinks omit that project

### Requirement: Bidirectional change log

Reversible batch mutations SHALL record before and after state, actor, summary and affected count in `change_log`, which SHALL keep the latest 100 entries. `POST /api/v1/changes:undo` SHALL restore the before state, mark the entry undone and report `{undone_change_id, restored_count}`. `POST /api/v1/changes:redo` SHALL re-apply the after state, clear the marker and report `{change_id, restored_count}`. A request without a `change_id` SHALL target the latest eligible entry.

#### Scenario: Undo and redo a tag

- **WHEN** a creator applies the tag `m17-verify` to an asset, undoes the change and then redoes it
- **THEN** the tag is absent after Undo and present after Redo
- **AND** `GET /api/v1/changes` reports `undone=true` and then `undone=false` for that entry

#### Scenario: Undo the latest change by default

- **WHEN** a client posts an empty body to `POST /api/v1/changes:undo`
- **THEN** the latest change that is not yet undone is reverted

### Requirement: Session Undo stack

Studio SHALL keep a 60-entry session Undo stack bound to `⌘Z` and `⇧⌘Z`. Edits that share a coalesce key within 1.5 seconds SHALL merge into one entry that keeps the earliest Undo and the latest Redo. An entry whose Undo fails SHALL return to the stack.

#### Scenario: Coalesce a typing burst

- **WHEN** three edits share a coalesce key within 1.5 seconds
- **THEN** one Undo entry remains
- **AND** Undo returns the text to its state before the burst

### Requirement: Soft-delete Trash Restore

Deleting an asset SHALL set `deleted_at` and remove it from normal reads. `GET /api/v1/vault/trash` SHALL list soft-deleted assets with `retention_days_left` for a 30-day window. `POST /api/v1/vault/trash:restore` SHALL make the listed assets readable again. `DELETE /api/v1/vault/trash/{id}` SHALL permanently remove a soft-deleted asset row. `weft trash ls` and `restore` SHALL support `--no-daemon --json`.

#### Scenario: Restore a deleted thought

- **WHEN** a creator deletes a thought, sees it in the trash and restores it
- **THEN** `GET /api/v1/vault/assets/{id}` returns `200` again
- **AND** the trash no longer lists it

#### Scenario: Purge permanently

- **WHEN** a creator deletes a restored thought again and purges it from the trash
- **THEN** the trash no longer lists it
- **AND** the asset stays unreadable

### Requirement: Project Markdown Revisions

Before a patch replaces a different `markdown_doc`, Weft SHALL save the previous complete document with its title, summary, actor, reason, `char_count` and timestamp as a revision and SHALL keep the newest 30 per project. `GET /api/v1/projects/{id}/revisions` SHALL list them newest first. `POST /api/v1/projects/{id}/revisions/{revision_id}:restore` SHALL apply the selected revision after saving the current draft as a revision, so the restore can itself be reversed.

#### Scenario: Restore a previous draft

- **WHEN** a creator patches a project's Markdown twice and restores an earlier revision
- **THEN** the response is `200` with `restored=true` and the project returns the earlier Markdown
- **AND** the replaced draft is available as a revision

#### Scenario: Cap revision history

- **WHEN** a project accumulates more than 30 revisions
- **THEN** only the newest 30 remain

### Requirement: Migration 011, diagnostics and read-only safety

Migration `011` SHALL create `audio_tracks`, `audio_playlists`, `audio_playlist_items` and `project_revisions` and add `entity_kind`, `redo_payload_json` and `undone_at` to `change_log` without changing existing IDs or content, with matching up and down scripts. `weft doctor --json` SHALL report `schema_version` 11 and integer `audio_tracks` and `trash_count`. A read-only vault SHALL reject mutating audio, playlist, trash, redo and revision requests with the `DAEMON_REQUIRED` error.

#### Scenario: Upgrade an existing vault

- **WHEN** a schema 10 vault starts after Migration `011` is installed
- **THEN** the four new tables and the three `change_log` columns exist in SQLite
- **AND** existing assets, projects and tasks remain readable

#### Scenario: Reject a write on a read-only vault

- **WHEN** a read-only vault receives `PUT /api/v1/audio/playlists/{id}/items`
- **THEN** the response is the `DAEMON_REQUIRED` error
- **AND** the playlist order is unchanged
