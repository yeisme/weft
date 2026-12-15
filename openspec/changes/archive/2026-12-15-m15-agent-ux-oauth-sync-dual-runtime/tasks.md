# M15 acceptance

## 1. Backend and storage

- [ ] 1.1 Test migration 009 up/down on an existing vault, local owner and default workspace, OIDC discovery, OAuth state and PKCE callback, and owner-only credential persistence.
- [ ] 1.2 Test embedded and headless startup, expiring pairing and revocation, two-device push/pull, blob hash verification, replay, disjoint field merge, overlapping edits and all four resolutions.
- [ ] 1.3 Test async task and session prompts, incremental provider/offline output, sanitization, cancellation with partial output, queue ordering and terminal errors.

## 2. Studio

- [ ] 2.1 Check one pin per sidebar, keyboard and hover behavior, the footer and all four Account & Sync tabs in both locales.
- [ ] 2.2 Check the shared pill composer, staged dispatch in canvas/checklist/detail, Enter and Esc, per-session timeline, Stop and queue counts.

## 3. Documentation and operations

- [x] 3.1 Record the M15 change and sync the living capability specs. Publish the two guides, README and v1.5.0 release notes.
- [x] 3.2 Supply the headless Dockerfile and NAS/VPS Compose definition.
- [x] 3.3 Extend release verification with live daemon gates 4s (identity and OAuth), 4t (runtime and sync) and 4u (async task reply).
- [x] 3.4 Validate shell and embedded Python syntax, relative Markdown links and host-path hygiene in the leased files.

## 4. Integrated release

- [ ] 4.1 Run the pure-Go root and desktop gates, Studio lint/types/tests/build, and the full release script against the integrated M15 runtime.
- [ ] 4.2 Build and start Compose with a fresh volume. Verify a healthy headless service, persistence across recreation, pairing from another device and conflict resolution.
- [ ] 4.3 Exercise draft cancellation, streaming, Stop and queued follow-ups in a real browser. Check the account footer and conflict diff across all four themes.
