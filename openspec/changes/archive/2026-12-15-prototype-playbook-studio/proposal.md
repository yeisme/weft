# Prototype Studio and Designer Playbook Compounding Engine

## Why

Creators and product designers using Weft accumulate visual inspiration, web clips, research digests, and Markdown blueprints, yet lack a native local-first surface to turn those upstream assets into clickable product prototypes, portable `DESIGN.md` systems, interactive decks, and compounding reusable knowledge (feature/pattern cards, parameterized visual prompt recipes, six-dimensional tags, and personal taste memory).

## What Changes

- Add **Prototype Studio (`/prototypes`)** supporting multi-screen product UI prototypes, interactive decks, decision rooms, visual kits, and offline micro-tools backed by portable `DESIGN.md` + `tokens.css` design systems.
- Add a **capability-gated loopback sandboxed preview server (`/p/<cap>/*`)** with opaque origin (`sandbox allow-scripts`, zero `allow-same-origin`, `connect-src 'none'`), deterministic HTML compiler, zero-reload `postMessage` bridge (`weft-proto-bridge.js`), and an offline utility/Tailwind compatibility layer for external imports.
- Add **Designer Playbook (`/playbook`)** implementing four first-class compounding knowledge primitives persisted in SQLite + CAS: structured **Pattern/Feature Cards**, parameterized SQLite **Prompt Recipes** with visual proof and reverse prompting, personal **Taste Memory (`TASTE.md`)** + Approve-Before-Apply **Distill Inbox**, and a **6-dimensional scoped tag ontology** with bilingual alias normalization.
- Extend **Spatial Canvas** with `prototype` nodes and `flow` edges, **Build Markdown** with live `weft://prototype/<id>` and `weft://pattern/<id>` embeds, **CLI** with `weft design` / `weft proto` / `weft playbook`, and **MCP** from 10 to 14 golden tools (`weft_design_system`, `weft_prototype_manage`, `weft_playbook_query`, `weft_playbook_distill`).

## Capabilities

### New Capabilities
- `prototype-studio`: portable `DESIGN.md` systems, Vault palette extraction, multi-screen prototypes, variants, element-pinned annotations, isolated sandbox preview, hybrid critique, and engineering handoff export.
- `designer-playbook`: structured pattern/feature cards, parameterized SQLite prompt recipes with visual proof and reverse prompting, personal taste memory, Approve-Before-Apply distill inbox, 6-dimensional tag taxonomy with bilingual aliases, and 1-click domain synthesis playbooks.

### Modified Capabilities
- `spatial-canvas`: adds `prototype` node kind and `flow` edge style.
- `ai-skills-and-mcp`: expands the golden MCP catalog from 10 to 14 tools plus read-only prototype/playbook resources while preserving write gating and sensitivity checks.
