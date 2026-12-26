# Work with a streaming Agent

## Give the Agent context

Type `@` or `＠` in the floating bar or the Agent drawer, then enter part of a name. Use the type filters to narrow the results. **More** opens a second row with topics, modules, folders, prototypes and tags. Type `/` for commands and skills. In larger libraries the picker searches the local asset index after you finish composing a search term.

- Use **↑** and **↓** to move through results. With an empty search, **←** and **→** change the filter. Press **Enter** or **Tab** to insert the highlighted name at the cursor. **Shift+Enter** starts a new line. **Esc** closes the picker.
- Choose **Select multiple** to combine items across filters. Click each result or use **Enter** to toggle it. Choose **Insert** or press **⌘+Enter** on macOS or **Ctrl+Enter** elsewhere to insert the group in selection order. The same shortcut on a single result begins a group.
- Use **Backspace** or **Delete** on a highlighted name to remove the reference as a unit. Use the remove button for attachments above the text box. Undo and redo restore text and references together.
- The floating bar and drawer share one draft per session. Studio keeps the 32 most recently edited drafts in memory while the app shell is mounted. Reloading the page clears them. Sending clears only an unchanged draft after the server accepts it.

The submitted message contains readable links at the positions of the references. Studio sends the current asset IDs with each turn, including an empty list when there are none. For other workspace objects, the prompt request includes `workspace_context.references` with the selected kind and ID. The runtime checks each reference against the message and looks up metadata for up to 12 distinct tasks, blueprints, topics, modules, folders, prototypes or tags per turn. Folder references use `collection` in links. This lookup excludes folder children and blueprint bodies. Active workspace context is handled separately. A selected tag is encoded as `@[Title](weft://tag/<encoded-key>)`. Typing a plain hashtag alone does not grant a metadata lookup.

The picker stays aligned with the input. The command preview appears only when the menu has at least 520 pixels of space. Escape dismisses the menu. A lone trigger cannot be sent.

## Compare assets locally

1. In Library, select **Compare assets** in the toolbar or the batch selection bar. The Agent drawer also offers **Compare assets**. Type `/compare` in either composer to start with the referenced assets. Review the choices in the dialog before running.
2. Choose two to six distinct assets. Search keeps the previous choices. Remove a selection to replace it. Restricted assets are unavailable.
3. **Compare** opens a new thread. Return to the earlier thread or the new conversation draft to resume editing. This action runs on the local daemon without a model request. Sending the history to a different provider later requires confirmation.
4. Use A and B to choose a pair. Picking the other side swaps the two. **Differences only** hides shared values. **Open asset** navigates to the current library item. The comparison itself is a snapshot of the original metadata.
5. Export a UTF-8 CSV in a browser, or use **Copy CSV** in the desktop app. Both include the displayed pair, IDs and visible fields. **Save to canvas** preserves the active pair, filter and remaining alternatives in an editable note. Saving leaves the conversation unchanged.

The authenticated endpoint `POST /api/v1/agent/asset-comparison` accepts `asset_ids` and `locale` (`en` or `zh-CN`). It requires a writable library and the enabled built-in Agent. It invokes the read-only `weft_asset_compare` tool and commits the new session, run and messages in a single transaction. The result includes limited titles, media types, stage, rating, tags and available size, dimensions and palette. File bodies and source URLs are excluded.

## Keep a generated result

One sheet groups the question, response and generated content for each turn. Use the format menu by the input to request a visual output. Open **Steps** to inspect tool calls. Approvals and errors remain visible when the steps are closed.

- **Copy** replaces recognized UI blocks with readable text, including the checked rows, the current option and the displayed A/B pair. Ordinary prose and fenced code keep their original structure.
- **More actions** includes the original reply. Open the code icon on a block to inspect and copy just its source. Returning to the preview preserves the current choices.
- **Save to canvas** creates a note. With a Build document open, use **More actions** to insert the same result. Each action has its own undo entry. The saved note or document retains the other options for later editing.
- Unsaved changes belong to the open result. They do not change the source message, model history or provider request. The [share reader](sharing-and-export.md#read-only-results) displays only the saved values.

## Switch between details and the Agent

Select a task or tag to see **Details** in the right sidebar. Return to **Agent** to continue drafting. Use the lock beside the Agent tab to keep the conversation in front while browsing. The reference button adds the selected object explicitly. Selecting an object alone leaves the draft unchanged.

In Library, selecting a tile updates an open Details panel. With Agent locked, use **Attach** to add the selection to your draft. An unlocked Agent shows the selected asset above the composer. **Detach** removes that automatic reference from the current draft in both composers. Explicit mentions remain separate.

Choose the model beside the input to change the Agent, provider or model for the thread. One menu lists the Agents as tabs and, for the selected Agent, its providers and models. Search narrows the list, and typing an ID that is not listed offers it as a custom model. Picking a row applies it at once. **Manage agents** and **Manage providers** open the underlying settings. The decision lens is a separate tool. For a different Agent or provider, a strip above the composer shows the destination, history count and context when you send. Share and continue, start a new thread with just this request and its context, or cancel to keep editing. The strip does not block the draft. See [model selection and consent](acp-and-engine.md#model-selection-and-history-sharing).

The floating composer keeps one fixed shape: text on the first row, then the model, format, `@`, `/`, drawer and send controls. It does not change size when it takes focus.

## Review a task before dispatch

1. Open a task from Kanban, swimlanes, the canvas or the checklist and choose **Dispatch Agent**. A confirmation bar shows the task title, priority, linked context, selected Agent and an editable instruction. Find it in the drawer if the Agent tab is visible, or at the bottom of the canvas otherwise.
2. Adjust the instruction, choose the Agent and model, or add and remove references. For example, ask *Check margins on the attached cover and propose two changes*. Press **Esc** or **Cancel** to discard the draft. The task stays in its previous state.
3. Press **Enter** or **Confirm dispatch** to start the turn. Studio sends one `POST /api/v1/tasks/{id}:run-agent` with the edited prompt, Agent, target overrides, asset IDs, workspace references, locale and `async: true`. Follow the returned session in the right drawer.

Task dispatch starts a conversation. **Agent runs** in the task details reopens the recorded session and offers a new dispatch after failure or cancellation. Changes proposed by the Agent still require your approval before they are applied to the vault.

## Follow, stop or queue a turn

Expand the steps within the turn to see the timeline. As the Agent loads context, mounts assets and invokes a model or tool, the active step appears, then changes to done. Text arrives incrementally. Compatible BYOK providers stream model tokens, and the offline fallback can deliver a saved answer in smaller chunks. Proposal cards appear as they become available. For an HTML reference, the reply uses its title, link and a short description. You can open the reference itself for its source.

- **Scroll up** to read an earlier passage without following incoming text. Return to the bottom or use the jump button to resume following the reply.
- In a live turn, complete rows can appear before a generated block closes. Once the turn ends, an invalid or unfinished block shows a source fallback in Studio. It no longer looks like ongoing work.
- **Stop** cancels the active turn. The partial reply remains in the session, marked as cancelled. If you close the drawer, the floating bar still offers Stop and a way back to the live output.
- **Queue a follow-up** by typing during generation and pressing Enter. The queue count increases. Follow-ups run one at a time in submission order in the same session when the active turn ends.
- **Reopen a session** with the session switcher to inspect its messages. The drawer shows the current selection. The executor under a reply comes from that turn. Older messages may have no model recorded. Use the completed assistant message for the final Markdown, or review its proposals individually.

API clients subscribe to `GET /api/v1/events` and match events by `session_id`. A `202` acknowledges an asynchronous request. Use session status and the stored assistant message to determine its outcome.

### Keep the stream without losing anything

- The first event of every stream is `stream.open`. Its `id` says where the stream stands, even when nothing has happened yet.
- Remember the `id` of the last event. When you open the stream again, pass it as `GET /api/v1/events?since=<id>`, or send the `Last-Event-ID` header as browsers do when they reconnect by themselves. What you missed comes first, in order.
- The daemon keeps the last 1,024 events. When more were missed, or the daemon was restarted, you get `resync` instead: read again whatever you show.
- An event can report something that you already read a moment ago. A chunk whose `run_id` belongs to a finished run changes nothing.

A browser allows six connections to one address, and an open stream takes one of them for as long as it lasts. Studio therefore closes its stream when a page is left. Of all hidden Weft tabs only one goes on listening; the others go on where they were as soon as you look at them.

| Event | What to render |
| --- | --- |
| `agent.chunk`, kind `step` | Update the row identified by `step_id` with its label and running/done state. |
| `agent.chunk`, kind `tool` | Show the tool invocation on the timeline. |
| `agent.chunk`, kind `text` | Append the delta to the current reply. |
| `agent.chunk`, kind `proposal` | Display a reviewable proposal. |
| `agent.status` | Update running, completed, cancelled or error state and the queued count. |

For a follow-up, send `{"prompt":"Check the second page too","async":true,"queue":true}` to `POST /api/v1/acp/sessions/{id}:prompt`. Read the persisted turn from `GET /api/v1/agent/sessions/{id}`. [Agent setup and session history](acp-and-engine.md)
