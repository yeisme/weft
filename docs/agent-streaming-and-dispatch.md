# Work with a streaming Agent

## Give the Agent context

Type in the floating Agent bar, or open the Agent tab in the right drawer. Studio keeps one composer visible at a time. Type `@` and search for an asset, task, topic, module, project or tag. Selecting a result replaces the search fragment with a removable pill showing its title and thumbnail or type icon. The text box contains your instruction. For example, attach the cover and the release checklist, then type *Check the cover against the checklist*.

Click the pill's remove button to detach it. With an empty input, Backspace removes the last attachment. Asset IDs and readable references travel with the submitted prompt. You can continue editing the sentence without editing a `weft://` address. Use `/` to pick an available skill or command.

## Review a task before dispatch

1. Open a task in the Spatial Canvas, Compact Checklist or task detail view and choose **Dispatch Agent**. A confirmation bar shows the task title, priority, linked context, selected Agent and an editable instruction. Find it in the drawer if the Agent tab is visible, or at the bottom of the canvas otherwise.
2. Adjust the instruction, change Agent, or add and remove attachment pills. For example, ask *Check margins on the attached cover and propose two changes*. Press **Esc** or **Cancel** to discard the draft. The task stays in its previous state.
3. Press **Enter** or **Confirm dispatch** to start the turn. Studio sends one `POST /api/v1/tasks/{id}:run-agent` with `prompt_override`, `agent_id`, `asset_ids`, `locale` and `async: true`. Follow the returned session in the right drawer.

Task dispatch starts a conversation. Changes proposed by the Agent still require your approval before they are applied to the vault.

## Follow, stop or queue a turn

Expand the timeline above the reply. As the Agent loads context, mounts assets and invokes a model or tool, the active step appears, then changes to done. Text arrives incrementally. Compatible BYOK providers stream model tokens, and the offline fallback can deliver a saved answer in smaller chunks. Proposal cards appear as they become available. For an HTML reference, the reply uses its title, link and a short description. You can open the reference itself for its source.

- **Stop** cancels the active turn. The partial reply remains in the session, marked as cancelled. If you close the drawer, the floating bar still offers Stop and a way back to the live output.
- **Queue a follow-up** by typing during generation and pressing Enter. The queue count increases. Follow-ups run one at a time in submission order in the same session when the active turn ends.
- **Reopen a session** with the session switcher to inspect its messages. Use the completed assistant message for the final Markdown, or review its proposals individually.

API clients subscribe to `GET /api/v1/events` and match events by `session_id`. A `202` acknowledges an asynchronous request. Use session status and the stored assistant message to determine its outcome.

| Event | What to render |
| --- | --- |
| `agent.chunk`, kind `step` | Update the row identified by `step_id` with its label and running/done state. |
| `agent.chunk`, kind `tool` | Show the tool invocation on the timeline. |
| `agent.chunk`, kind `text` | Append the delta to the current reply. |
| `agent.chunk`, kind `proposal` | Display a reviewable proposal. |
| `agent.status` | Update running, completed, cancelled or error state and the queued count. |

For a follow-up, send `{"prompt":"Check the second page too","async":true,"queue":true}` to `POST /api/v1/acp/sessions/{id}:prompt`. Read the persisted turn from `GET /api/v1/agent/sessions/{id}`. [Agent setup and session history](acp-and-engine.md)
