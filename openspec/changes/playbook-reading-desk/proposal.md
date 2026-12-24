# Playbook: a desk to read at

## Why

The Playbook keeps what a creator has learned, and none of it can be read. Checked in the code on 2026-12-22 and 2026-12-23:

- A card has no way to open. A prompt is cut off after three lines; a pattern shows four steps, the names of its states and a count of its checks. Layout notes, the HTML snippet and the source material are never shown.
- Nothing can be edited, although `GET` and `PATCH` for single cards have existed since the page was built.
- Deleting is immediate and final for the reader, although the row is only marked as deleted.
- The built-in cards exist in English only.
- The form offers the category `synthesis`; the table refuses it and the prompt is filed under `prototype`.
- The prompt panel of the composer lists six prompts and inserts them with default values already filled in.

## What Changes

- Every card opens into a reading sheet with its own address. Reload, back and forward keep the place.
- A pattern sheet shows all of it: every step, each state, layout notes, the snippet in a sandbox, the checks, the source material.
- A prompt sheet shows the whole text, with its variables as fields inside the text and the finished prompt beside it. From there it goes to the Agent, into a document or onto the clipboard.
- Cards are edited where they are read. Deleting can be undone, and a built-in card can be put back to how it shipped.
- Built-in cards are shown in Chinese or English.
- The composer's prompt panel searches all prompts and asks for the variables before it inserts.

## Capabilities

### Modified Capabilities

- `designer-playbook`: reading, editing, undo, languages, use from the composer.

## Impact

- **Data:** migration `020_prompt_synthesis_category` rebuilds `prompt_recipes` with every row kept.
- **API:** `POST …/patterns/{id}:restore|:reset`, `POST …/prompts/{id}:restore|:reset`; `locale` on list and single reads; `builtin` and `modified` on cards; `source_asset_ids` when patching a pattern; `append_markdown` when patching a project, which adds to the end of a document without replacing what is there.
- **Not in this change:** the drawers and the new look. They restyle this page later through the shared material layer.
