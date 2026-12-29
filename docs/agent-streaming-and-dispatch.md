# Work with the Agent

## Where the Agent is

The Agent has one sheet above the library, Quick Look and the side bars. As the box grows, the end of the document or list scrolls clear of it. Open `⌘K` or a dialog and the box fades out. It cannot take clicks or keyboard focus until the last dialog closes. Your draft stays in the box. The full-screen player has its own controls.

- **`⌘J`** puts the caret into the box from anywhere. After sending it stays there. **`Esc`** folds the conversation, and once more brings you back to where you were on the page.
- **Dock to the right** in the head of the conversation moves it into the side bar, beside Quick Look or a document. Weft remembers it.
- **On a phone** the figure stands in the bar at the bottom and opens the conversation over the whole screen.
- **The figure** looks different while the Agent is idle, listening, reading, searching, writing, waiting for you, done or in trouble. Words beside it always say what it is doing. Press it to see what is going on and what was done, also in other conversations. What ended while you were away is marked until you open it.

The box says what the Agent can see: the thing in front of you, the open folder or document, or what you ticked. The eye or the cross beside it takes that away. Right of it you choose how far the Agent may go and which model answers.

| Permission | The built-in Agent | Other Agents |
| --- | --- | --- |
| Look only | Reads and answers, changes nothing | The same |
| Ask first | Shows each change and waits for your click | Runs read-only and suggests its changes |
| Go ahead | Changes things directly; each step can be undone | Changes files in its folder directly |

For a tool Weft cannot hold to a permission, the menu says so instead of offering a choice.

## Give the Agent something to work with

**Paste** and the box recognises it:

- Links, each one once. The Agent reads them by itself unless you switch that off beside them. Read [Paste a link and go on](spatial-canvas-and-research.md#6-paste-a-link-and-go-on).
- Pictures and files become attachments.
- Cells from a spreadsheet become a table, colours become swatches, and a text of more than 1,500 characters folds into one piece. Press the piece to put it back into the box.

**`+`** adds files, something from the library, a prompt from the Playbook, the shape of the answer, or switches from chat to research.

**`@`** finds assets, tasks, topics, modules, folders, projects, prototypes and tags. **`/`** finds commands and skills.

- **↑** and **↓** move through the results. With an empty search, **←** and **→** change the filter. **Enter** or **Tab** inserts the highlighted name. **Shift+Enter** starts a new line. **Esc** closes the list.
- Choose **Select multiple** to combine items across filters. Choose **Insert** or press **⌘+Enter** on macOS or **Ctrl+Enter** elsewhere to insert the group in selection order.
- **Backspace** or **Delete** removes a name as a unit.
- With an empty box, **↑** brings back your last message.

Words, links and attachments you have not sent are kept per conversation, also over a reload. Weft keeps the 32 most recent drafts in this browser.

The submitted message contains readable links at the positions of the references. Studio sends the current asset IDs with each turn, including an empty list when there are none. For other workspace objects, the prompt request includes `workspace_context.references` with the selected kind and ID. The runtime checks each reference against the message and looks up metadata for up to 12 distinct tasks, blueprints, topics, modules, folders, prototypes or tags per turn. Folder references use `collection` in links. This lookup excludes folder children and blueprint bodies. A selected tag is encoded as `@[Title](weft://tag/<encoded-key>)`. Typing a plain hashtag alone does not grant a metadata lookup.

## Compare assets locally

1. Tick assets in the library and choose **Compare**, pick it among the ways to begin in an empty Agent box, or type `/compare` to start with the assets you referenced. Review the choices in the dialog before running.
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

## Choose who answers

The button with the name of the model opens one menu: the Agents as tabs and, for the chosen one, its providers and models. Search narrows the list, and an ID that is not listed can be typed. Picking a row applies it at once. **Manage agents** and **Manage providers** open the settings.

When you go on with a different Agent or provider, a strip above the box shows where the conversation would go, how many messages and what else goes along. Share and continue, start a new conversation with just this request, or cancel. See [model selection and consent](acp-and-engine.md#model-selection-and-history-sharing).

With the Agent docked, the side bar has two tabs, **Details** and **Agent**. The lock beside the Agent tab keeps the conversation in front while you select other things.

## Review a task before dispatch

1. Open a task from Kanban, swimlanes, the canvas or the checklist and choose **Hand to an Agent**. In the place of the box stands one sentence with the title of the task, its priority and topic, what goes along, and an instruction you can change.
2. Adjust the instruction, choose the Agent and model, or add and remove references. For example, ask *Check margins on the attached cover and propose two changes*. Press **Esc** or **Cancel** to leave it. The task stays as it was.
3. Press **Enter** or **Hand over** to start the turn. Studio sends one `POST /api/v1/tasks/{id}:run-agent` with the edited prompt, Agent, target overrides, asset IDs, workspace references, locale and `async: true`. The conversation opens above the box.

Task dispatch starts a conversation. **Agent runs** in the task details reopens the recorded session and offers a new dispatch after failure or cancellation. Changes proposed by the Agent still require your approval before they are applied to the vault.

## Follow, stop or queue a turn

Open the steps under an answer to see what was done: a line each, in words and in your language, with how long it took. What a tool was asked and what it answered opens under its line. While the Agent works the step it is at turns, and then has a tick. Text arrives incrementally. Compatible BYOK providers stream model tokens, and the offline fallback can deliver a saved answer in smaller chunks. What the Agent wants to change stands under the answer: a sentence, the lines that go and the lines that come, and two answers. A change of tags or stage that was made can be taken back from its own line. For an HTML reference, the reply uses its title, link and a short description. You can open the reference itself for its source.

- **Scroll up** to read an earlier passage without following incoming text. Return to the bottom or use the jump button to resume following the reply.
- In a live turn, complete rows can appear before a generated block closes. Once the turn ends, an invalid or unfinished block shows a source fallback in Studio. It no longer looks like ongoing work.
- **Stop** ends what is being written and keeps the text so far, marked as cut off. **Stop all** also clears what waits.
- **Enter while it works** puts your next message in line. You see what waits, and can change or remove each one. They are answered in order.
- **`⌘+Enter` while it works** takes over: the answer stops, keeps what it had, and your message is next. In a running research a message changes its direction at once.
- **Ask again.** Under your last question you can edit it and send it anew, and any answer can be written once more. What came after it is removed.
- **A restart loses nothing.** Turns, waiting messages, usage and what you have not seen yet are kept. A turn the restart cut off is marked, and waiting messages are sent only when you say so.
- **Earlier conversations** are behind the title of the open one. Find, rename or delete them there. Deleting is for good and asks first. The executor under a reply comes from that turn. Older messages may have no model recorded. Use the completed assistant message for the final Markdown, or review its proposals individually.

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
