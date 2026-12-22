## MODIFIED Requirements

### Requirement: Studio Prototype Workbench (`/prototypes` and `/prototypes/:id`)

Studio SHALL expose `/prototypes` (Artifacts grid + Design Systems Studio with live Component Specimen preview) and `/prototypes/:id` (`ScreenTreeRail`, `SandboxedPreviewStage`, Desktop/Tablet/Mobile viewports, 4-state switcher, 0ms Design System switcher, Pin Comment mode, Play Flow mode, `PrototypeInspectorTabs`, and `HandoffExportModal`), keeping every non-test `.tsx` file `<= 400` lines with zero native `<select>` elements. The workbench SHALL lay its panes out by its own measured width, not the window: at 1100px or wider the screens rail, preview and inspector are inline; from 760px the screens rail collapses into a header screen picker; below 760px the inspector becomes an overlay sheet opened from the header. While panes are inline the preview SHALL keep at least 360px, and header labels SHALL NOT wrap per character.

#### Scenario: Inspect a prototype screen in the Studio workbench

- **WHEN** a creator opens `/prototypes/:id` and clicks Run Critique Audit and Handoff
- **THEN** the sandboxed preview iframe renders without `allow-same-origin`, the 5-axis critique card displays scores on the `0–10` scale, and the handoff modal presents copyable `PROTOTYPE.md` and `DESIGN.md` files

#### Scenario: Open the workbench beside a wide Agent sidebar

- **WHEN** a creator opens `/prototypes/:id` in a 1440px window with the right drawer resized to 680px
- **THEN** the screens rail is a header picker, the inspector is an overlay sheet, the preview is at least 360px wide and no header label wraps

## ADDED Requirements

### Requirement: Prototype titles and summaries are prose

`CreatePrototype` SHALL reduce a title that contains a code fence or a line break to its first prose line, then to the first prose line of the prompt, then to `Untitled Prototype`, and SHALL keep a title typed on one plain line as typed; a blank title SHALL still be refused. It SHALL remove fenced blocks from the summary and from the brief printed on starter screens, while the first revision keeps the whole prompt.

#### Scenario: A client sends a bare fence marker as the title

- **WHEN** a request to create a prototype has the title ```` ```weft-ui ```` and a prompt whose first prose line is "Checkout redesign for indie packs"
- **THEN** the stored title is "Checkout redesign for indie packs" and no starter screen contains the fence marker or the card JSON
- **AND** the first revision still records the whole prompt

#### Scenario: Every fence shape is removed

- **WHEN** the summary holds backtick fences, tilde fences, indented fences, a longer outer fence around an inner one, and a final block that is never closed
- **THEN** none of their lines or markers remain in the stored summary or on a starter screen

### Requirement: Project synthesizer skips fenced blocks

The project synthesizer (`parsePRDSections`) SHALL skip fenced bodies instead of reading their lines as headings, bullets or paragraphs, and SHALL strip fenced blocks from the project summary before it becomes a paragraph.

#### Scenario: A PRD with a card and a code sample

- **WHEN** a PRD contains a ```` ```weft-ui ```` card and a `~~~json` block with lines that look like `## Heading` and `- bullet`
- **THEN** the generated sections contain neither those lines nor the card JSON

### Requirement: Saving an agent reply titles it by prose

Studio's Save to Prototype and Distill into Playbook actions SHALL title the artifact with the title of a leading `weft-ui` card, else the first prose line of the reply, with heading, list and quote marks and wrapping emphasis removed and the result capped at 60 characters. They SHALL send a summary without fenced blocks and the whole reply as the prompt or layout notes.

#### Scenario: Save a reply that opens with a card

- **WHEN** a creator saves to a prototype a reply that starts with a ```` ```weft-ui ```` card and continues with prose
- **THEN** the prototype's title is the card's title, never the fence marker, and its summary contains no fence
