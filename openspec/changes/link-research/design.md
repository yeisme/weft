# Design

## 1. Who does what

```
links ──> Runner ──> webpage.Reader ──> pages, links, covers      (network; nothing from the library)
             │
             ├────> Agent without tools: "what next?"             (sees pages only)
             ├────> Searcher                                       (words that come from the pages and the question)
             ├────> Agent without tools: "write the report"
             │
             └────> Agent without tools: "what has it to do with the library?"   (no network from here on)
```

A web page can carry instructions for the Agent that reads it. Three rules keep that harmless, for every kind of Agent:

1. **No tools.** The Agent answers with JSON; Weft does the reading. An Agent whose tools cannot be switched off is not offered for research.
2. **Known addresses only.** Weft opens what the person gave, what a page it read links to, and what a search returned. The Agent names them by number, so it cannot make up an address that carries something away.
3. **Never both at once.** While pages are being read, no prompt contains anything from the library. When the library is compared, nothing can be sent anywhere any more.

Text from pages is put between markers with the note that it is material, not instructions.

## 2. Reading a page (`internal/webpage`)

`webpage.go` holds the interface and is part of the contract. The real reader:

- One client on `ssrftransport`: 5 s to connect, 15 s per page, at most 5 redirects and 2 meta refreshes, each checked again. 4 MiB of HTML, 20 MiB of a PDF. No cookies. `User-Agent: WeftReader/1.0`, `Accept-Language` from the locale of the run.
- `Normalize`: http and https only, no user info, no fragment unless it starts with `#!` or `#/`, lower-case host, default port and tracking parameters removed (`utm_*`, `fbclid`, `gclid`, `mc_*`, `spm`, `share_token`, `xsec_*` stay out of the comparison but are needed by the site, so they are kept in the address that is opened). Two addresses are the same when their normal forms are.
- Character set from the header, the document or a guess (`golang.org/x/net/html/charset`). GBK pages must read right.
- Text: parse with `golang.org/x/net/html`; take `article`, `main` or the densest block; drop `nav`, `header`, `footer`, `aside`, hidden parts, forms and cookie notices; write Markdown. For a page that is mostly links (`Kind` listing) keep the link texts, they are the content.
- Facts: Open Graph, `twitter:`, `application/ld+json`, `<title>`, `<link rel=icon>`, `<time>`.
- `login`: a 401 or 403, a password field with little text beside it, or a known sign-in address after a redirect. `script`: a page whose text is under 200 characters or whose `noscript` asks for JavaScript, with several scripts beside it.
- PDF: text through the reader in `internal/vault/preview`. Plain text and Markdown as they are. Everything else is `unsupported`.
- Followed pages: `robots.txt` of the host for `*` and `weftreader`, kept for the run. At most 3 pages at once, 2 per host, 300 ms apart.
- `Cover`: the page's picture, PNG, JPEG, WebP or GIF, at most 8 MiB, through the same client.

`internal/capture` and `internal/research/fetcher.go` use it instead of their own code. What a caller gets back today stays the same or gets better; their tests stay, except where a test nails down a wrong result.

**Saved links** get their cover: `ingest.Service.SetCover(ctx, assetID, image.Image)` stores it the way a preview is stored, for a text file too.

## 3. One run (`internal/research/links*.go`)

| Phase | What happens | Ends |
|---|---|---|
| queued | The row and its links exist, the conversation has the question. `POST` returns here, before anything is read. | a place is free (2 runs at once) |
| reading | The given pages, 3 at once. Each one that could be read is saved as a card with its cover; one that could not is saved as a bookmark. | all read or refused |
| choosing | The Agent sees the question, notes so far, new text, and a numbered list of links and what may still be spent. It answers `{"say","notes":[{"source","text"}],"open":[…],"search":[…],"enough"}`. | `enough`, nothing to open, or a limit |
| searching | Up to 3 searches per round; results join the numbered list. | |
| writing | `{"headline","points":[{"text","sources","inferred"}],"gaps":[…],"next":[…]}`. A point without a source that was read is dropped or marked as inferred. | |
| matching | Weft looks up at most 20 candidates by words and tags. The Agent answers `{"related":[{"asset_id","why"}],"tags":[…],"folder"}`; ids outside the list are dropped. Without an Agent, Weft uses its own similarity. | |
| finished | The report joins the conversation; the run is unread. | |

- **Prompt sizes:** 12,000 characters per page and round, 60,000 per prompt. A longer page is given in parts, the most relevant first, and the report says that it was long.
- **An answer that is not JSON** is asked for once more, then taken as text: the first sentence is the headline, the run ends `partial`.
- **No usable Agent:** the pages are saved and the report is made from their descriptions, `by: "weft"`, with the gap "no model was available".
- **`steer`** ends the call in progress, adds the words to the question and goes back to choosing with everything read so far. It adds 3 minutes, at most twice the limit.
- **`cancel`** ends at once. Pages already read stay saved.
- **Restart:** open runs become `interrupted`. `retry` starts again in the same conversation and opens only what is missing.
- **Lines for the person** (`note`, step labels) are written by Weft in the locale of the run: "在读 skillbay.dev 的全部目录". `say` from the Agent is shown as a line of its own, at most 60 characters, no address, no Markdown.
- **Writes** go through `context.WithoutCancel`, so a cancelled run is stored as cancelled.
- **Events:** `research.run` at most every 120 ms per run; a change of status or phase goes out at once. The conversation also gets `agent.status`, so everything that shows a running conversation keeps working.
- While a run is open in a conversation, a prompt sent there is a `steer`.

### The Agent

`acp.Manager.CompleteWithoutTools` runs one prompt and returns text and usage:

| Kind | How | Offered |
|---|---|---|
| built in | the model alone | when a provider with a key works |
| `claude` | `-p --output-format stream-json --verbose --tools "" --strict-mcp-config --permission-mode dontAsk --no-session-persistence`, prompt on stdin | when installed and enabled |
| `codex` | `exec --json --ephemeral --sandbox read-only --web-search disabled --disable shell_tool --disable unified_exec --disable apps --disable plugins --skip-git-repo-check -`, no MCP servers, prompt on stdin | when installed and enabled |
| everything else | cannot be told to leave its tools alone | no, reason `has_tools` |

It runs in the folder Weft made for the Agent. The flags are checked by a test against recorded `--help` output, and by one real run each.

`PickAgent`: the Agent named in the request, the one from the settings, the built-in one, `claude`, `codex`, none.

### Search

`Searcher.Search(ctx, query) ([]Hit, error)`. First the Agent's own: `claude` with `--tools "WebSearch"` and `codex` with `--web-search live`, each in a call of its own that sees only the query. Then a connected MCP server whose tool is called `*search*` and is marked read only (the Firecrawl preset). Otherwise there is no search, and the report says so when it matters.

## 4. Suggestions

| Kind | Applying it |
|---|---|
| `tags` | adds them to the saved links; one entry in the history |
| `folder` | puts the saved links into an existing folder, or into a new one |
| `note` | writes the report as a Markdown note |
| `save_page` | saves a followed page as a card |
| `watch` | a weekly `ResearchWatch` on the first saved link |

Tags come from the ones in use first. Applying uses the same functions as the interface, so undo works. A suggestion that was applied or dismissed stays in the run with its state.

## 5. Turns that are kept (`internal/acp`)

- `prepareTurn` writes the row (`running`), `upsertRunStep`, phases and artifacts update it at most every 500 ms, the end writes status, usage and error. `SaveRun` becomes an upsert. `GetSessionStatus` uses the row when nothing is in memory.
- At start: rows still `running` become `interrupted`, their conversation `failed` with a line that says why, and waiting messages are kept but do not run (`paused`).
- `ActiveTurns()` plus the open research runs feed the idle monitor and `/health`.
- **Queue:** rows in `agent_queue` beside the in-memory order. `redirect` puts the new message first and cancels the turn; the stopped answer keeps its text and is marked, so the model knows it was cut off.
- **`cancel`** without a body behaves as today. With `{"queue":true}` the waiting messages go too.
- **Limits of the built-in loop:** 40 rounds or 20 minutes instead of 6 rounds. At the limit one more call without tools asks for a summary of what was done and what is left. Read-only tools of one round run at once, at most 4; a round with a writing tool runs in order.
- **Usage** is read from what comes back: the last chunk of OpenAI (`stream_options.include_usage`, left out again when a server refuses it), Anthropic, Gemini, the closing lines of `claude` and `codex`.
- **A provider that fails in the first round** is followed by the next one with its tools, instead of an answer without tools.

## 6. Watches

A run that was cancelled is stored as failed. A run in which no page could be read is failed, not unread, and does not replace the last digest. A new watch runs at the next tick. Pages come from `internal/webpage`; the model gets 6,000 characters per page.
