# Design

## Address

`/playbook?drawer=patterns|prompts|taste|inbox&item=<slug>&q=&ns=&tag=`

- No `drawer` means `patterns`. An unknown `item` shows the list with a short notice, not an error page.
- Opening a card adds a history entry. Moving to a neighbour replaces it. Closing removes `item` and returns the focus to the card.
- Search, dimension and tag are part of the address too, written with `replace`.

## Reading

- From 900 px of page width the list becomes a narrow column (title, one line, rating) and the sheet stands beside it. Below that the sheet takes the place of the list, with a way back. Width is measured with container queries, as everywhere in Studio.
- The whole card is the way in: a real link around the title, stretched over the card, so middle click and "open in new tab" work. Buttons on the card keep working.

**Pattern sheet**, in this order, each part left out when it is empty: title and summary; steps, all of them, numbered; states as tabs (`default`, `empty`, `loading`, `error`, then the others by name) with their description; layout notes as Markdown (`WeftMarkdown`); the snippet in `HtmlPreviewFrame` with a switch to its code and a copy button; the checks as a list; source material as pictures that open in the library, and the source screen as a link to the prototype. Actions: copy as a requirement document, send to the Agent, edit, delete.

**Prompt sheet**: the full text with each `{{variable}}` as a field in its place. A variable with options is a menu, others are text fields that grow with their content; the same name in two places is one value. The finished prompt stands beside or below and changes with every key. What to avoid, the model hint and the proof picture follow. Actions: send to the Agent, copy, put into a document, edit, delete. A document is chosen from a list, the ones changed last first; the server adds the text to its end in one transaction, so a text open elsewhere is never replaced, and the version before stays in the document's history. A field left empty uses its default, as the server does. `POST …:render` is called once when the prompt is used, because it counts uses.

`promptTemplate.ts` parses and fills templates exactly like `internal/playbook/prompt_render.go`. One list of cases in `internal/playbook/testdata/prompt_render_cases.json` is run by a Go test and a Vitest test.

## Keys

Active when no field has the focus and no dialog is open: `↓`/`↑` (also `j`/`k`) move, `Enter` opens, `←`/`→` go to the neighbour while reading, `e` edits, `/` goes to the search, `Esc` leaves editing first and then the sheet. The hints on screen name only keys that work.

## Editing

- The sheet turns into a form in place. The same form creates a new card. `⌘S` or `⌘Enter` saves, `Esc` asks only when something was changed.
- A saved card shows a toast with undo, which writes the previous values back.
- Because a built-in card may be shown in translation, saving sends every text field as it is shown, not only the changed ones.
- When the body of a prompt changes and `variables` is not sent, the server reads the variables again and keeps labels, options and defaults of the names that stay.
- Deleting closes the sheet and shows a toast with undo (`:restore`).

## Built-in cards

- `internal/playbook` holds a Chinese text for every built-in pattern, prompt and taste rule, by slug or title. Prompt bodies are translated too and use the same variable names.
- `GET` takes `locale`. A built-in row that still equals what shipped is shown in that language; one that was edited is shown as it is. Search and filters look at the text that is shown.
- `builtin` says that the card shipped with Weft, `modified` that it was changed. `:reset` puts the shipped text back and keeps rating and use count; it answers `409` for a card that is not built in.

## The composer's prompt panel

It lists the most used prompts first, searches all of them on the server, and shows the fields of the chosen prompt before it inserts. `Enter` in the last field inserts. A prompt without variables is inserted at once. The composer keeps its shape.

## Rules

- The look comes from the shared classes. No new colours, no shadows written by hand, no `at-fold` outside the files that have it today.
- Files `.tsx` stay below 400 lines. Copy exists in Chinese and English. Targets are at least 44 px on a phone. Motion uses the shared durations, moves only `transform` and `opacity`, and has a reduced form.
- States: loading uses skeletons of the final shape; an empty drawer says what goes in it and offers to create one; an error says what failed and offers to try again.

## Files

Owned by this lane: `studio/src/features/playbook/**`, `studio/src/api/endpoints/playbook.ts`, `studio/src/features/ai/PlaybookPromptSection.tsx` and its host panel, `studio/src/i18n/playbookDeskCopy.ts` (new), `internal/playbook/**`, `internal/httpapi/playbook*.go`, `internal/vault/store/playbook*.go`, `internal/domain/playbook.go`, `pkg/apitypes/playbook.go`, `docs/prototype-studio-and-playbook.md`.
