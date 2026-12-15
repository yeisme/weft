# Prototype Studio and Designer Playbook Design

## Architecture & Constraints

- Pure Go single binary (`CGO_ENABLED=0`), zero new external Go modules, zero external CDN dependencies.
- Main Studio `DefaultCSP` (`internal/webui/webui.go`) remains untouched; interactive prototype previews run behind loopback HMAC capability URLs (`/api/v1/prototype-preview/{cap}`) with `Content-Security-Policy: sandbox allow-scripts; default-src 'none'; ...; connect-src 'none'` and zero `allow-same-origin`.
- Screen HTML and optional pattern HTML snippets are stored in Weft's SHA-256 CAS for deduplication, immutable revision snapshots, and future `weft.pack.v3` sharing.
- Every non-test `.tsx` file remains at or below 400 lines with zero native `<select>` elements, zero non-dropzone `border-dashed`, and 5-theme WCAG 2.1 contrast compliance.

## Core Decisions

1. **Layered Structured Primitives**: Vault remains the raw asset layer; `pattern_cards`, `prompt_recipes`, `design_systems`, `taste_rules`, `distill_inbox`, and `tag_aliases` persist in SQLite WAL (Migration `013`) with bidirectional references back to Vault assets and prototypes.
2. **Dual-Track Distillation**: Designers can extract knowledge on demand or accept proposals emitted into `distill_inbox` (Approve-Before-Apply).
3. **Six-Dimensional Tag Ontology**: Scoped namespaces `feature:`, `pattern:`, `component:`, `style:`, `domain:`, `platform:` backed by bilingual `tag_aliases`, while preserving freeform `#tag` flexibility.
4. **Dual-Track Offline Preview Styling**: Native Weft prototypes generate semantic HTML5 using `var(--ds-*)` CSS custom properties for 0ms design-system swapping and live Tweaks updates; an isolated offline utility/Tailwind compatibility stylesheet is inlined only inside `/api/v1/prototype-preview/{cap}` for external Stitch/community HTML imports.
5. **Expanded 14-Tool MCP Catalog**: Retains all 10 existing tools unchanged and adds `weft_design_system`, `weft_prototype_manage`, `weft_playbook_query`, and `weft_playbook_distill`, plus read-only MCP Resources. Personal `taste_rules` (`private_only=1`) and `distill_inbox` default to private and are excluded from public packs unless explicitly opted in.
