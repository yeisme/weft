# M17 acceptance

## 1. Audio and storage

- [x] 1.1 Parse WAV, FLAC, MP3, M4A and OGG metadata in pure Go with deterministic nullable fallback behavior.
- [x] 1.2 Persist HI-RES classification (sample rate of at least 48 kHz, bit depth of at least 24 or FLAC), 48 waveform peaks, embedded or edited `.lrc` lyrics, album and artist facets, play position and MediaSession metadata.
- [x] 1.3 Add A–B loop, byte-range audio delivery, `:play` progress reports, playlist create/reorder/delete and `weft music ls|playlists|lyrics` with `--no-daemon --json`.
- [x] 1.4 Add Migration `011` up/down for `audio_tracks`, `audio_playlists`, `audio_playlist_items`, `project_revisions` and the `change_log` redo state without changing existing IDs.

## 2. Mobile and Markdown

- [x] 2.1 Make the Studio shell, navigation sheets, player and editor usable below `768px` with touch targets of at least `44px` and no horizontal overflow.
- [x] 2.2 Ship a Web App Manifest (`standalone`, `start_url=/library` with `/music` shortcut) and iOS home-screen metadata for Add to Home Screen, with no service worker and no offline API or media cache.
- [x] 2.3 Implement `/` commands, block-gutter drag, selection bubble, `==highlight==`, `[[wikilink]]`, `> [!kind]+/-` callouts, `<details>` collapsibles, inline audio and project backlinks.
- [x] 2.4 Keep existing readable `@[Title](weft://...)` references and Markdown translation sentinels lossless.

## 3. History and recovery

- [x] 3.1 Make `change_log` bidirectional with apply, Undo and Redo, preserving before and after state, accepting explicit or implicit change IDs and keeping the latest 100 entries.
- [x] 3.2 Add Trash listing, restore and explicit permanent purge with a 30-day window, plus `weft trash ls|restore` with `--no-daemon --json`.
- [x] 3.3 Save a complete project Markdown revision before each differing patch, keep the newest 30 per project and restore a selected revision through the API without losing the replaced draft.
- [x] 3.4 Reject M17 mutations on a read-only vault with the existing `DAEMON_REQUIRED` error.

## 4. Documentation and release verification

- [x] 4.1 Publish this OpenSpec package and the audio/mobile and Markdown/history guides.
- [x] 4.2 Update README and prepend the v1.7.0 changelog entry.
- [x] 4.3 Upgrade doctor checks to schema 11, integer `audio_tracks` and `trash_count`, and tolerate starter asset growth.
- [x] 4.4 Add live release checks 4y for audio/backlinks/music and 4z for Undo/Redo, Trash, revisions and Migration `011` tables.
- [x] 4.5 Run the integrated pure-Go, Studio and real-browser mobile gates after all M17 implementation lanes are merged.
- [x] 4.6 Run `bash -n scripts/release-verify.sh`, compile every embedded Python block and grep the leased files for zero host paths or secrets.
