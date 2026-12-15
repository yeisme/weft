# M17 · Audio library, mobile shell, Markdown craft and reversible history

## Why

Creators need a listening surface that treats audio as first-class research material, a phone-sized workspace that stays usable on a local network, and writing tools that keep the speed of Notion with the durable links of Obsidian. Editing also needs one understandable history model so a creator can reverse a tag edit, recover a deleted asset or restore an earlier project document without touching the filesystem by hand.

## What Changes

- Add a pure-Go audio metadata, 48-point waveform and synced-lyrics engine, and expose a `/music` Sosu-inspired library with albums, artists, playlists, a persistent mini-player, A–B loop and MediaSession controls.
- Make the Studio shell mobile-first below `768px`, ship an installable web app manifest with iOS home-screen metadata, and document LAN and headless listening.
- Add Notion × Obsidian Markdown authoring: `/` commands, a block gutter with drag reorder, a selection bubble, `==highlight==`, `[[wikilink]]`, collapsible callouts, inline audio and project backlinks.
- Unify reversible mutations with bidirectional `change_log` Undo/Redo, soft-delete Trash Restore and Project Markdown Revisions in Migration `011`.
- Extend release verification with schema 11 diagnostics and live M17 audio, backlink, `weft music`, undo/redo, trash, revision and migration checks.

## Capabilities

### New Capabilities

- `audio-mobile-markdown-undo` — audio library and player, responsive installable shell, Markdown authoring, backlinks and reversible history.

### Modified Capabilities

- `vault-and-bitset-index` — audio metadata, waveform peaks, lyrics and soft-delete history are indexed without changing existing asset IDs.
- `studio-craft-and-themes` — `/music`, mobile navigation and touch-friendly writing controls share the existing themes.
- `runtime-and-sync` — history mutations remain local, durable and safe to replay across embedded and headless runtimes.

## Impact

Migration `011` is additive for existing vaults. It adds audio metadata, playlist and project revision tables, and the redo state the existing change log needs. Existing blobs, asset IDs and Markdown remain readable, and audio ingested before M17 appears with synthesized default metadata. The release gate adds live checks 4y and 4z alongside the prior M16 checks and expects schema 11 diagnostics. [Design](design.md) · [Acceptance tasks](tasks.md)
