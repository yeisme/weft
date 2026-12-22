## MODIFIED Requirements

### Requirement: Mutually exclusive direct Floating Agent bar

`FloatingAgentBar` MUST stay hidden while the right AI drawer is open or peeking on its AI tab. It SHALL be a centered box with one fixed shape: `data-surface="solid"`, `data-layout="two-row"`, an opaque `bg-[var(--bg-surface)]` background and a `rounded-2xl` radius. The first row SHALL be the input and the second SHALL hold the model button, output format, `@`, `/`, the drawer toggle and send. Its width, resting height, radius and surface MUST NOT change when it is hovered, focused, dragged over, or holds multiline text or entity chips; only the text row grows, up to its existing height cap. The composer inside the right drawer SHALL keep the same fixed radius. Selector and popover clicks SHALL preserve focus, and Enter SHALL reveal the AI drawer.

#### Scenario: Enforce mutual exclusion and direct send on FloatingAgentBar

- **WHEN** the right AI drawer is open or edge-peeking on the AI tab
- **THEN** `FloatingAgentBar` is not rendered
- **AND** when the right AI drawer is closed, typing directly into `FloatingAgentBar` with `@`/`/` and pressing `Enter` dispatches to the active agent and smoothly reveals the right AI drawer

#### Scenario: Keep one shape while typing

- **WHEN** a creator focuses the bar, types two lines with an `@` mention and then clears the text
- **THEN** the bar keeps `data-layout="two-row"` and `data-surface="solid"`, and its bounding box has the same left edge, width and radius when idle, focused and holding text
- **AND** dragging an asset over it does not change its shape

### Requirement: Agent pickers, session bar and Save to Canvas

`FloatingAgentBar` and `AgentThreadView` SHALL wire identical upward `MarkdownMentionPopover` pickers (`placement="top"`) for `@` (assets, tasks, topics, modules, projects and tags) and `/` (built-in commands, including `/canvas` sticky notes and `/research` quick-create, plus ACP skills). `AgentThreadView` SHALL embed `AgentSessionBar` with a session switcher, New Session and Delete Session, and SHALL offer a 1-click Save to Canvas action on every assistant message.

Agent, provider and model SHALL be chosen in one place. The composer's model button SHALL open a single menu, a popover above the composer or a bottom sheet below `768px`, with a search field, one tab per enabled agent and, for the BYOK agent, one group per usable provider. The menu SHALL list models from the live or probed catalogue, SHALL fall back to built-in presets and "Agent default" when a catalogue is unavailable, SHALL show a provider without credentials as unavailable without requesting its catalogue, and SHALL offer a single explicit "Use “…”" row as the only way to type a model ID. Choosing a row SHALL apply it immediately, with no confirmation button and no dialog. `AgentSessionBar` SHALL show the session's agent as a read-only label and SHALL NOT switch agents.

When the daemon requires consent to share the thread's history because the destination changed, Studio SHALL show a non-modal strip above the composer with three actions — share and send, start a new thread without history, and cancel — instead of a dialog. Cancel (also on `Esc`) SHALL keep the draft and return focus to the composer.

Provider and agent forms SHALL choose the default model from a catalogue dropdown. A provider that is not saved yet SHALL load its catalogue on request with the entered key, SHALL NOT be savable without a model, and SHALL keep a "Custom…" entry for an ID that is not listed.

#### Scenario: Save an assistant reply to the canvas

- **WHEN** a creator clicks Save to Canvas on an assistant message in `AgentThreadView`
- **THEN** an undoable sticky `note` holding the reply is created on canvas board `default`

#### Scenario: Switch provider and model without a dialog

- **WHEN** a creator opens the model button, picks another provider group and one of its models
- **THEN** no dialog opens, the button caption shows the chosen model, and the next turn is sent with that provider and model
- **AND** no model ID had to be typed

#### Scenario: Confirm sharing history inline

- **WHEN** a creator switches the destination of a thread that already has messages and the daemon asks for consent
- **THEN** a strip with "Share and send", "New thread without history" and "Cancel" appears above the composer and no dialog opens
- **AND** pressing `Esc` cancels, keeps the typed draft and returns focus to the composer

#### Scenario: Offline BYOK does not probe providers

- **WHEN** no BYOK provider has credentials
- **THEN** the model button reads "Local tools", no catalogue request is made, and the menu explains how to add a provider

### Requirement: Spacebar Quick Look lightbox

With a Library asset selected and focus outside editable inputs and buttons, `Space` SHALL toggle `AssetLightbox`, which SHALL support `←`/`→` stepping, `1`–`5` star ratings with `0` clearing the rating and `Esc` to close. On image stages `i` SHALL toggle the Pixel Loupe; on every other stage `i` SHALL toggle the right sidebar.

Above `768px` the lightbox SHALL render inside the page stage, below the Floating Agent bar, and the global right sidebar SHALL stay mounted beside it: the file on the left, the Agent on the right. Opening Quick Look SHALL reveal the sidebar on its Agent tab when it was collapsed or on Details, and closing SHALL restore the sidebar only if the creator has not changed, retabbed or used it meanwhile. The asset's region-aware inspector SHALL appear on the sidebar's Details tab without forcing that tab open. The filmstrip, action bar and stage padding SHALL reserve their own space, lifted above the Floating Agent bar while it is visible. Below `768px` the existing full-screen overlay with a bottom-sheet inspector SHALL remain. In a narrow window where the right drawer already overlays the page, the drawer SHALL stay above the lightbox and opening Quick Look SHALL NOT reveal it.

#### Scenario: Step and rate inside Quick Look

- **WHEN** a creator presses `Space` on a selected asset, then `→` and `4`
- **THEN** `asset-lightbox` shows the next asset and stores a rating of four stars for it

#### Scenario: Read a file beside the Agent

- **WHEN** a creator opens Quick Look on a Markdown asset in a 1440px window with the right drawer collapsed
- **THEN** the document fills the stage on the left, `right-inspector` stays mounted on its Agent tab with the composer reachable, and the asset is attached as context
- **AND** closing Quick Look returns the drawer to its previous state

### Requirement: Repository structural invariants

The repository SHALL keep every non-test `.tsx` file under `studio/src/` at or below 400 lines, `desktop/main.go` at or below 150 lines, zero native `<select>` elements in non-test `.tsx`, zero `allow-same-origin` directives in non-test source and zero absolute host home-path leaks in non-test source, scripts or documentation. Page content SHALL lay itself out by the width it is given, not by the window: files that render inside the page stage MUST NOT add viewport `lg:`, `xl:` or `2xl:` utilities except where the container-layout contract lists them as shell chrome, and MUST NOT put `container-type` on the stage, `<main>`, `PageFrame` or a page root, because a container at that level changes how every page inside it is sized and, in some engines, positioned.

#### Scenario: Audit Chinese mode and component bounds

- **WHEN** `npm run typecheck && npm test && npm run build` and `scripts/release-verify.sh` structural guards run
- **THEN** ZH/EN parity tests pass, all non-test `.tsx` files stay at or below 400 lines, and zero forbidden HTML controls, CSP directives or host paths are present

#### Scenario: Keep page layout independent of the window

- **WHEN** a page file adds a viewport `xl:grid-cols-3` utility
- **THEN** `design/layoutContainerContract.test.ts` fails and names the file and the class
