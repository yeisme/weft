# SOOTY query syntax

Use the same expression in Studio search, a Smart Folder's `query_expr`, a dynamic automation rule's `filter_query`, `weft find` or the MCP tool `weft_find`. Quote the whole expression in a shell, especially when using pipes, spaces or comparisons. For a leading minus, pass the CLI end-of-options marker, e.g. `weft find -- '-has:tag'`.

## Grammar

```text
expression  = conjunction { ("OR" | "或" | "|" | "｜") conjunction }
conjunction = unary { unary }
unary       = [ "NOT" ] atom | "-" word
atom        = "(" expression ")" | quoted-text | word
word        = "#" tag-value | field ":" value | bare-text
```

Adjacency means AND. Negation binds first, adjacency next and OR last. Use `NOT (...)` to negate a group. `OR` and `NOT` are uppercase keywords. The word `AND` is ordinary search text. Double quotes preserve spaces in phrases and field values. In a quoted text phrase, a backslash quotes the next character. Except in `text:`, predicate values separated by commas mean **any** of those values.

| Field | Matching rule | Example |
| --- | --- | --- |
| `tag` | Canonical key or value across namespaces. A trailing `*` matches a prefix. `#` is shorthand. | `tag:topic:ai`, `tag:style:*`, `#灵感` |
| `stage` | Asset stage | `stage:spark,curated`, `stage:building`, `stage:realized`, `stage:monetized` |
| `type` | Media kind or format family | `type:font`, `type:raw`, `type:image,video`, `type:audio`, `type:document,interactive` |
| `format` | Detected format ID or extension. Leading dot optional. | `format:.jpg,png`, `format:jpeg`, `format:psb` |
| `text` | Word or phrase inside a file | `text:"paper grid"`, `text:海报` |
| `source` | Capture provenance | `source:local,web`, `source:ai_chat,cli,mcp,skill` |
| `folder` | Explicit collection membership by ID or name | `folder:"Mood Board"` |
| `project` | Project membership by ID, slug or title | `project:"Editorial Kit"` |
| `rating` | Inclusive integer range within 0–5 | `rating:>=4`, `rating:1..3` |
| `qa` | Review state | `qa:pending,approved`, `qa:rejected` |
| `color` | Nearby palette swatch in RGB space, or indexed tone | `color:#FF6B35`, `color:warm,cool`, `color:mono` |
| `aspect` | Dimension-derived bucket | `aspect:wide,landscape`, `aspect:square,portrait` |
| `shape` | Alias for aspect | `shape:portrait` |
| `size` | Inclusive blob byte range. `b`, `kb`, `mb`, `gb` use powers of 1024. | `size:>=1.5mb`, `size:4kb..2mb` |
| `added` | UTC creation time. Accepts relative time, calendar day/month/year or two full dates. | `added:today`, `added:yesterday`, `added:24h`, `added:7d`, `added:2026-12-01..2026-12-07` |
| `has` | Field presence. Accepts `tag/tags`, `note/notes`, `url`, `summary`, `text` (extracted text), `preview` (a picture) or `folder` (filed in a folder). | `-has:tag`, `-has:folder` |
| `title` | Case-insensitive title substring | `title:"paper grid"` |
| `note` | Case-insensitive note substring | `note:contrast` |
| `url` | Case-insensitive source URL substring | `url:github.com` |
| `lang` | Language stored on the asset | `lang:go,typescript` |

Both numeric fields accept `n`, `=n`, `<n`, `<=n`, `>n`, `>=n` and `a..b`. Calendar inputs also accept `added:2026`, `added:2026-12` and `added:2026-12-07`. The matcher compares inclusive Unix-second bounds, including the next midnight for a calendar day. A plain word searches title, note, summary, excerpt, URL, tags and extracted file text. Use `text:` to search only inside files. The final word of a file query matches a prefix, so `text:"warm post"` finds “warm poster”. A single Latin letter matches a whole token. Overlapping pairs let both `海报` and `海` find `暖色海报`. Try `type:doc has:text -has:preview` for documents you can search even without a picture.

```text
(type:image OR type:video) -qa:rejected rating:>=4
(source:cli 或 source:ai_chat) NOT (stage:realized OR stage:monetized)
"paper grid" aspect:wide color:#FF6B35
tag:style:* -has:note
```

The parser accepts partial input while you type. An unknown prefix becomes literal text, a known field with no value is skipped, and an unfinished quote or opening parenthesis can reach end of input. A malformed numeric or date range matches no assets for that predicate. An expression containing only an empty field can be effectively unfiltered. Inspect the returned `parsed_tokens` and preview matches before applying a bulk edit. [Parser](../internal/vault/index/query.go) · [Predicate evaluation](../internal/vault/index/index.go)

## Tags, visual gallery and saved searches

Flat `#纸张` stores value `纸张` under the default namespace `tag`. Scoped `style:纸张` keeps its namespace. Tags normalize to lowercase. Each segment is 1–64 runes and starts with a letter or digit. Namespaces use ASCII identifiers (`a-z`, `0-9`, `_`, `-`). Values also allow Unicode letters and digits, `.` and `/`.

A Tag Group organizes keys by name, color and position. Tag metadata can assign a group, color and pin to a key. `GET /api/v1/tags` attaches up to 4 `preview_assets` and up to 5 dominant `palette` swatches per tag in a single aggregate query so the Tags Visual Gallery (`/tags`) renders adaptive 1–4 tile collages and 3px palette strips alongside a compact governance Table view. Clicking any pair in the Insights Tag Co-occurrence Matrix navigates directly to `tag:a tag:b`.

Rename replaces a key across matching assets. Merge collapses one or more source keys into one target, including on assets that already have it. The store changes the assignments and records their before-state in a write transaction for undo.

A manual folder stores explicit asset links. A Smart Folder stores a SOOTY expression and follows matching content as tags or ratings change. Built-in seeded Smart Folders (`col_smart_high_rated`, `col_smart_untagged`, `col_smart_ai_captures`, `col_smart_ready_monetize`) display localized labels in `zh-CN` and `en` unless renamed. To create a Smart Folder through a write-enabled MCP session, call `weft_collection_manage` with `{"action":"create","kind":"smart","name":"Cover candidates","query_expr":"type:image rating:>=4"}`. The facet snapshot exposes `smart_folder_counts` by collection ID in O(1). [Tag storage](../internal/vault/store/tags.go) · [Smart Folder counts](../internal/vault/index/snapshots.go)

## Studio shortcuts

| Keys | Scope and action |
| --- | --- |
| `⌘K` / `Ctrl+K` | Focus and select the SOOTY query bar. `⌘P` / `Ctrl+P` opens live command palette search across assets, tags, Smart Folders and projects. |
| `⌘N` / `Ctrl+N` | Open local capture in a writable workspace. |
| `⌘J` / `⌘/` | Expand or focus the bottom Floating Agent Command Bar (`@` assets, `/` skills) and link live streaming to the right Agent drawer. |
| `Space` / `Enter` | Open Quick Look Lightbox on the selected Library asset. In the lightbox, `Space` closes a non-audio/video preview when focus permits. |
| `Esc` | Close what is open; in the Library, then clear the selection. |
| `1`–`5` / `0` | Set the selected asset's star rating in Library or Quick Look (`0` clears). |
| `⌘Z` / `Ctrl+Z` | Undo a logged change outside text inputs in a writable workspace. |
| `I` | Toggle the right drawer (`pinned` / `collapsed` hover-peek) or the lightbox inspector outside text inputs. |
| `←` / `→` | Move within the Library grid (the focus goes along) or navigate to neighboring assets in Quick Look Lightbox. |

See also: [Creator workflow](creator-workflow.md) · [SOOTY query and tags spec](../openspec/specs/sooty-query-and-tags/spec.md) · [Shell keys](../studio/src/app/AppShell.tsx) · [Library keys](../studio/src/features/vault/useLibraryKeyboard.ts) · [Lightbox keys](../studio/src/features/vault/AssetLightbox.tsx)
