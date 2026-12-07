# SOOTY query syntax

Use the same expression in Studio search, a Smart Folder's `query_expr`, `weft find` or the MCP tool `weft_find`. Quote the whole expression in a shell, especially when using pipes, spaces or comparisons. For a leading minus, pass the CLI end-of-options marker, e.g. `weft find -- '-has:tag'`.

## Grammar

```text
expression  = conjunction { ("OR" | "或" | "|" | "｜") conjunction }
conjunction = unary { unary }
unary       = [ "NOT" ] atom | "-" word
atom        = "(" expression ")" | quoted-text | word
word        = "#" tag-value | field ":" value | bare-text
```

Adjacency means AND. Negation binds first, adjacency next and OR last. Use `NOT (...)` to negate a group. `OR` and `NOT` are uppercase keywords. The word `AND` is ordinary search text. Double quotes preserve spaces in phrases and field values. In a quoted text phrase, a backslash quotes the next character. Predicate values separated by commas mean **any** of those values.

| Field | Matching rule | Example |
| --- | --- | --- |
| `tag` | Canonical key or value across namespaces. A trailing `*` matches a prefix. `#` is shorthand. | `tag:topic:ai`, `tag:style:*`, `#灵感` |
| `stage` | Asset stage | `stage:spark,curated`, `stage:building`, `stage:realized`, `stage:monetized` |
| `type` | Indexed media kind | `type:image,video`, `type:audio`, `type:document,interactive` |
| `format` | File extension inferred from MIME or title. Leading dot optional. | `format:.jpg,png` |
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
| `has` | Field presence. Accepts `tag/tags`, `note/notes`, `url` or `summary`. | `-has:tag`, `has:url` |
| `title` | Case-insensitive title substring | `title:"paper grid"` |
| `note` | Case-insensitive note substring | `note:contrast` |
| `url` | Case-insensitive source URL substring | `url:github.com` |
| `lang` | Language stored on the asset | `lang:go,typescript` |

Both numeric fields accept `n`, `=n`, `<n`, `<=n`, `>n`, `>=n` and `a..b`. Calendar inputs also accept `added:2026`, `added:2026-12` and `added:2026-12-07`. The matcher compares inclusive Unix-second bounds, including the next midnight for a calendar day. Text searches lowercased title, note, summary, excerpt, URL and tags.

```text
(type:image OR type:video) -qa:rejected rating:>=4
(source:cli 或 source:ai_chat) NOT (stage:realized OR stage:monetized)
"paper grid" aspect:wide color:#FF6B35
tag:style:* -has:note
```

The parser accepts partial input while you type. An unknown prefix becomes literal text, a known field with no value is skipped, and an unfinished quote or opening parenthesis can reach end of input. A malformed numeric or date range matches no assets for that predicate. An expression containing only an empty field can be effectively unfiltered. Inspect the returned `parsed_tokens` and preview matches before applying a bulk edit. [Parser](../internal/vault/index/query.go) · [Predicate evaluation](../internal/vault/index/index.go)

## Tags, groups and saved searches

Flat `#纸张` stores value `纸张` under the default namespace `tag`. Scoped `style:纸张` keeps its namespace. Tags normalize to lowercase. Each segment is 1–64 runes and starts with a letter or digit. Namespaces use ASCII letters, digits, underscore and hyphen. Values also allow Unicode letters and digits, `.` and `/`.

A Tag Group organizes keys by name, color and position. Tag metadata can assign a group, color and pin to a key. Rename replaces a key across matching assets. Merge collapses one or more source keys into one target, including on assets that already have it. The store changes the assignments and records their before-state in a write transaction.

A manual folder stores explicit asset links. A Smart Folder stores an expression and follows matching content as tags or ratings change. To create one through a write-enabled MCP session, call `weft_collection_manage` with `{"action":"create","kind":"smart","name":"Cover candidates","query_expr":"type:image rating:>=4"}`. The facet snapshot exposes `smart_folder_counts` by collection ID. A warm count lookup is O(1). Opening the Smart Folder executes the saved expression. [Tag storage](../internal/vault/store/tags.go) · [Smart Folder counts](../internal/vault/index/snapshots.go)

## Studio shortcuts

| Keys | Scope and action at the M8 base |
| --- | --- |
| ⌘K / Ctrl+K | Focus and select the query bar. ⌘P / Ctrl+P opens the command palette. |
| ⌘N / Ctrl+N | Open local capture in a writable workspace. |
| ⌘J / Ctrl+J | Open the AI dock. |
| Space | Open Quick Look on the selected Library asset. In the lightbox, close a non-audio/video preview when focus permits. |
| 1–5 | Set the selected Library asset's star rating. 0 clears it. In the M8 lightbox, 1/2/3 set approved/rejected/pending QA. |
| ⌘Z / Ctrl+Z | Undo a logged change outside text inputs in a writable workspace. |
| I | Toggle the inspector outside a text input, including the lightbox inspector. |
| ← / → | Move within the grid or navigate to an available neighbor in the lightbox. |

M9 assigns live search/navigation to the command palette and rating keys to the lightbox. Use the [M9 checklist](../openspec/changes/m9-commercial-v1-release/tasks.md) for release acceptance. [Shell keys](../studio/src/app/AppShell.tsx) · [Library keys](../studio/src/features/vault/useLibraryKeyboard.ts) · [Lightbox keys](../studio/src/features/vault/AssetLightbox.tsx)
