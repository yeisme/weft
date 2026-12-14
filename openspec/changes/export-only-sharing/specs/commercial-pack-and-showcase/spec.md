## MODIFIED Requirements

### Requirement: Portable project import with translations

Backup export SHALL produce a Store-mode ZIP with a `weft.pack.v2` manifest, SHA-256-addressed objects and a `translations` array of eligible project and asset translations. Import SHALL accept `weft.pack.v1`, `weft.pack.v2` and `weft.pack.v3` packs, where sealed v3 packs need a valid access code. Import SHALL:
- verify object checksums;
- map source asset IDs to destination IDs and remap the cover;
- rewrite `weft://asset/<oldID>` in readable `@[Title](weft://asset/<oldID>)` links and bare URIs, in primary and translated blueprints;
- preserve link roles and positions;
- persist translations under the remapped IDs.

#### Scenario: Import a bilingual pack with readable asset mentions into another vault

- **WHEN** a project with `zh-CN` primary content and an `en` translation uses `@[Title](weft://asset/<id>)` to reference an original the buyer already owns and another that is new
- **THEN** both linked assets resolve to destination IDs, keeping their roles, positions and readable `@[Title](weft://asset/<newID>)` labels
- **AND** supported newly imported media can produce local previews
- **AND** the buyer vault receives the remapped `en` translation records in `content_translations`

#### Scenario: Import a sealed v3 share with a code

- **WHEN** a recipient imports a sealed `weft.pack.v3` export with an active access code
- **THEN** the same remapping, cover, mention and translation rules apply as for a `weft.pack.v2` import

### Requirement: Reproducible release packaging and verification

The release SHALL build, from repository inputs:
- a pure-Go (`CGO_ENABLED=0`) CLI with the embedded Studio and share viewer;
- a desktop bundle (`desktop/main.go` at most 150 lines);
- a macOS disk image;
- a portable tarball.

The macOS signing plan MUST sign the bundled CLI, then the desktop executable, then the outer app. `scripts/release-verify.sh` SHALL verify:
- structural guards and the exact ten-tool MCP catalog;
- the localized starter seed and lossless `POST /api/v1/translate:run`;
- the bilingual `showcase.html`, ACP agents, dynamic-rule dry runs, topics, tasks and cross-entity tags;
- a share round trip: export a sealed share with two codes, revoke one, export version 2, check which codes open which version, and import into a fresh vault with readable `@[Title](weft://asset/<id>)` rewriting.

#### Scenario: Run the M12 release verification gate

- **WHEN** `bash scripts/release-verify.sh` runs on an integrated checkout
- **THEN** all structural, Go, desktop, MCP, ACP, engine, translation, showcase, tasks, topics, tag and share round-trip checks pass
- **AND** the run reports zero `-race` failures, zero `allow-same-origin`, zero plaintext tokens or access codes, and zero host path leaks
