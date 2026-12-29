# Product Prototype Studio and Designer Playbook

Weft combines a **local-first Product Prototype Studio (`/prototypes`)** with a **Designer Playbook & Knowledge Compounding Engine (`/playbook`)** so inspirations collected in the Vault continuously compound into reusable design systems (`DESIGN.md`), interactive multi-screen prototypes, structured feature pattern cards, parameterized prompt recipes, six-dimensional tags, and personal taste memory (`TASTE.md`).

---

## 1. Product Prototype Studio (`/prototypes` and `/prototypes/:id`)

### Five interactive artifact modes

| Mode (`artifact_kind`) | Purpose |
| --- | --- |
| `prototype` | Multi-screen clickable product flows with `data-weft-nav` transitions, live states (`default`/`loading`/`empty`/`error`), and `weft-tweaks` controls |
| `deck` | 16:9 editorial magazine decks grounded in Vault research and metrics |
| `decision_room` | Structured comparison tables and executive decision briefings |
| `visual_kit` | Brand-aligned launch cards and social visual kits (`4:5` / `16:9`) |
| `micro_tool` | Offline interactive calculators and parameter simulators |

### Design System Studio (`DESIGN.md` & `tokens.css`)

- Ships with **5 built-in design systems** (`Swiss Warm Paper`, `Obsidian Darkroom`, `Linear Precision`, `Stripe Crisp`, `Sage Archive`) seeded idempotently under a concurrency mutex.
- **Extract from Vault (`POST /api/v1/design-systems:extract`)**: analyzes dominant hex palettes from Vault assets or a SOOTY query offline in pure Go, enforces WCAG 2.1 contrast (`>= 4.5:1`), and generates portable `DESIGN.md` + `tokens.css` (`--ds-*` CSS custom properties).
- **Import `DESIGN.md`**: paste Google Stitch / OpenDesign-compatible `DESIGN.md` specs to create or update reusable token sets with a live **Component Specimen Preview**.

### Opaque loopback preview sandbox & 0ms `postMessage` bridge

Every screen HTML snapshot is stored in Weft's SHA-256 CAS (`prototype_revisions`) and served through a short-lived capability URL:

1. Studio requests `POST /api/v1/prototypes/{id}/screens/{sid}:preview-cap`, receiving `{ url: "/api/v1/prototype-preview/<cap>", bridge_nonce, stripped_external_scripts, compat_css_active }`.
2. Studio renders `<iframe src={cap.url} sandbox="allow-scripts" referrerPolicy="no-referrer" />` (**zero `allow-same-origin`**).
3. `GET /api/v1/prototype-preview/{cap}` enforces strict opaque-origin isolation without weakening Studio's main `DefaultCSP`:
   ```text
   Content-Security-Policy: sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src http://127.0.0.1:* data: blob:; font-src data:; media-src http://127.0.0.1:* blob:; connect-src 'none'; form-action 'none'; base-uri 'none'
   ```
4. External `<script src="http...">` and `<link rel="stylesheet" href="http...">` tags are stripped during compilation; `weft://asset/<id>` references are rewritten to loopback media URLs; offline `compat.css`, `tokens.css`, and `bridge.js` are inlined automatically (0 bytes added to the main Studio JS bundle).
5. Nonce-authenticated `postMessage` channels drive:
   - `weft:host:apply-tokens` — **0ms** Design System swap without reloading the iframe.
   - `weft:host:set-tweak` — **0ms** live `<!-- weft-tweaks: [...] -->` slider/color/text updates.
   - `weft:host:set-state` — live `default` / `loading` / `empty` / `error` state preview.
   - `weft:host:inspect` / `weft:proto:pin` — element-pinned review annotations queued for batch AI/edit resolution (`apply_queued_pins: true`).
   - `weft:proto:navigate` — click-through multi-screen navigation in **Play Flow** mode.

### What a prototype begins with

A new prototype has something to look at without a model: a home page with its plans, a cover and three points, a comparison one can decide in, a poster, or a sum. The pages lie in `internal/prototype/starters/`. They are set like Weft itself, with words on the page, a line of ink where a part begins, hairlines between entries and no boxes, and take colours, type and corners from the design system. Each speaks one language, the one asked for or else the one its title is written in, and says what to write in its place instead of showing made-up results.

**From a document** (`POST /api/v1/projects/{id}:to-prototype`), the introduction and the first three `##` sections become screens of what is written there: paragraphs, points, things to tick, and the pictures of that section. Formulas, blocks of data and Markdown signs stay in the document, and nothing is added to fill a screen.

**Without a model** a change understands a few things to say: dark or light, closer or wider, round or square, a new title, and parts to add (top bar, opening, figures, prices, form, table, steps, questions). Anything else holds a place in the page with your words and says that no model is connected.

### The bench: the picture and one panel

Open a prototype and its screens are in the side bar; the address says which one is open (`?screen=`). The picture has the middle to itself, and one panel at its side changes it. From 720 px on the panel stands beside the picture, which keeps at least 380 px; below that it covers it. A desktop is never drawn narrower than 1024 px. It is made small instead, so its lines break where they really do.

- **Picture, source, versions** are three ways to look at the same screen. The source has the whole width and saves with `⌘S`; what is written stays while you look at something else. Every version says what it changed and can be brought back.
- **Change:** say what should be different, or make versions of the screen that stay close, go further or begin anew (`:variants`), and keep the best one (`:promote`).
- **Check:** one number, one sentence and a list in plain words. A finding names the place, shows the change that mends it, and makes exactly that change when you agree. A script that fails keeps a screen from being called ready.
- **Tweaks:** the controls that the page itself offers (`weft-tweaks`), applied while you drag.
- **Notes** are written where you press the picture. Pressing a note shows what it is about. Open notes go along with the next change.
- **Play** takes the whole window and follows the links from screen to screen.
- **On the canvas (`:sync-canvas`):** the screens lie in a row below everything that is on the board, in their proportions, with the ways between them as lines. Doing it again adds only what is missing.
- **Hand over (`:handoff`)** names what each file is for and packs them together: `PROTOTYPE.md`, `DESIGN.md`, `tokens.css`, `flow.json` and `screens/*.html`, for Claude Code, Codex, Cursor or a person.

---

## 2. Designer Playbook (`/playbook`)

Raw inspirations stay clean in `/library` (`assets`), while distilled reusable knowledge compounds in four structured layers with bidirectional provenance:

1. **Pattern Cards (`pattern_cards`)**: reusable feature/interaction blueprints containing user flow steps, state matrices, layout notes, acceptance checklists, optional CAS HTML snippets, and 1-click **Copy PRD Snippet**.
2. **Parameterized Prompt Recipes (`prompt_recipes`)**: SQLite-backed prompt templates with `{{variable}}` slots, default/option values, negative constraints, visual proof references, and reuse counters (`POST /api/v1/playbook/prompts/{id}:render`). Recipes also surface automatically inside `AgentPromptLibrary` across Studio.
3. **Six-Dimensional Tag Taxonomy (`tag_aliases`)**: combines freeform `#tag` freedom with six canonical namespaces—`feature:`, `pattern:`, `component:`, `style:`, `domain:`, `platform:`—backed by 31 seeded bilingual aliases (e.g., `定价页` / `pricing-page` -> `feature:pricing`).
4. **Personal Taste Memory (`taste_rules` / `TASTE.md`)**: explicit `prefer`, `avoid`, and `craft` guardrails marked **`private_only` by default**, compiled live at `GET /api/v1/playbook/taste.md`, and excluded from public `.weftpack` / storefront exports and unauthorized MCP reads.

### Read, edit and reuse a card

Open a title in the current tab or a new one. The address keeps the drawer, card and filters. For example, `/playbook?drawer=patterns&item=pricing-cadence-matrix&ns=feature&tag=feature%3Apricing&q=pricing` opens the pricing pattern in English. The default drawer is `patterns`. The other drawers are `prompts`, `taste` and `inbox`. Below 900 px the sheet replaces the list.

| Keys | Action |
| --- | --- |
| `/` | Focus search |
| `↑` / `↓` or `k` / `j`, then `Enter` | Move through cards and open one |
| `←` / `→` | Read the previous or next card in the same history entry |
| `e`, then `⌘S` or `⌘Enter` | Edit and save |
| `Esc` | Leave the editor, confirming unsaved changes, or return to the list |
| `⌘Z` | Undo a save, deletion or reset outside text fields |

A pattern shows every step, state, layout note and check. Switch between sandboxed HTML and its source, open reference images in the library, or copy the requirements. A prompt shows fields inside its text. Repeated names share a value. Leave a field blank to use its default. For example, `{{size:small|large}}` offers two choices and defaults to small. Chinese field names work too. The preview updates locally. Copying or sending to the Agent calls `:render` once. Sending fills the Agent draft for review. Once you have a document in Build, **Put into a document** adds the finished prompt at its end; what somebody else has typed there meanwhile stays.

In the Agent prompt panel, the most used Playbook prompts come first. Search covers the full collection. Select a prompt, fill its fields and press Enter in the last field to insert it. A prompt without fields goes straight into the draft. Custom prompts saved in this browser remain available.

### Playbook HTTP details

- List and single reads under `/api/v1/playbook/{patterns,prompts,taste}` accept `locale=zh-CN` or `locale=en`. The response marks shipped cards with `builtin` and edits with `modified`. Search uses the displayed language. Edited cards keep the saved text across language changes. Pass the same locale to `:render` to use the displayed defaults.
- `POST /api/v1/playbook/{patterns,prompts}/{id}:restore` brings back the deleted row. `:reset` restores shipped content and retains the rating and use count. Resetting a custom card returns HTTP 409.
- Pattern patches accept `source_asset_ids`, including an empty array to clear the references. A prompt body patch without `variables` rediscovers fields and keeps metadata for surviving names. The `synthesis` category can be saved and filtered directly.

### Approve-Before-Apply Distill Inbox, Reverse Prompting & Domain Synthesis

- **Distill Inbox (`distill_inbox`)**: automated extraction (`POST /api/v1/playbook:distill`, or **Distill to Playbook** inside `/prototypes/:id`) and **Reverse Prompt** (`POST /api/v1/playbook:reverse-prompt`) queue reviewable proposals first. Designers review and click **Approve & Commit** (`:approve`) or **Dismiss** (`:dismiss`).
- **Domain Knowledge Synthesis (`POST /api/v1/playbook:synthesize`)**: aggregates matching Pattern Cards and Vault assets for any scoped tag (e.g., `feature:pricing`) or SOOTY query into a structured Markdown playbook with `weft-ui` metric blocks and optional 1-click saving as a `/build` project (`save_as_build: true`).

---

## 3. CLI & MCP Quick Reference

```sh
# Design systems
weft design list --json
weft design extract --name "Warm SaaS" --query "tag:style:minimal" --json

# Product prototypes
weft proto create --title "SaaS Pricing & Checkout" --kind prototype --device desktop --json
weft proto list --json
weft proto handoff <prototype-id> --out ./handoff-bundle

# Designer Playbook
weft playbook patterns --json
weft playbook prompts --json
weft playbook render <recipe-id-or-slug> --var topic="Q4 Launch" --json
weft playbook taste
weft playbook distill --query "stage:curated" --json
weft playbook synthesize --tag "feature:pricing" --save-build --json
```

All 4 MCP tools (`weft_design_system`, `weft_prototype_manage`, `weft_playbook_query`, `weft_playbook_distill`) share the same read/write authorization matrix as the core 10 tools. See [CLI and MCP reference](cli-and-mcp.md) and the living specs ([Prototype Studio](../openspec/specs/prototype-studio/spec.md) · [Designer Playbook](../openspec/specs/designer-playbook/spec.md)).
