## MODIFIED Requirements

### Requirement: Mutually exclusive direct Floating Agent bar

The conversation SHALL be shown in one place at a time: in the Agent layer over the page, or docked at the right. While it is docked the layer MUST NOT be rendered. The layer SHALL be mounted on `document.body` above pages, docks, the player, Quick Look and drawers, and below dialogs and the unlock window. Everything it shows SHALL be part of one opaque sheet: the box and at most one panel above it. No chip, hint or preview of it SHALL stand on the page by itself.

#### Scenario: Enforce mutual exclusion and direct send on FloatingAgentBar

- **WHEN** the conversation is docked at the right and the panel shows it
- **THEN** the Agent layer is not rendered
- **AND** when it is not docked, typing into the box and pressing `Enter` sends to the chosen Agent, and the conversation opens in the panel above the box

#### Scenario: Nothing of the page shows through

- **WHEN** the conversation is open over the library, over Quick Look or on a phone
- **THEN** every point of the sheet belongs to the Agent layer

#### Scenario: Something has to be answered first

- **WHEN** a dialog opens while the layer is on the screen
- **THEN** the dialog lies above it and has the keyboard

#### Scenario: Docked

- **WHEN** the creator docks the conversation at the right and reloads the page
- **THEN** it is still docked, with the same conversation and draft, and the layer is not rendered

### Requirement: Agent pickers, session bar and Save to Canvas

The box SHALL offer the same `@` list (assets, tasks, topics, modules, projects and tags) and `/` list (built-in commands, prompts and skills) in the layer and in the docked panel, opening in the panel above it. The head of a conversation SHALL lead to earlier ones, where each can be found by name, renamed and deleted for good after a question. Every answer SHALL offer Save to Canvas.

#### Scenario: Save an assistant reply to the canvas

- **WHEN** a creator clicks Save to Canvas on an answer
- **THEN** an undoable sticky `note` holding the reply is created on canvas board `default`

#### Scenario: Rename a conversation

- **WHEN** a creator presses the pencil of an earlier conversation, types and presses Return
- **THEN** the new name is stored, and the focus is on that conversation again

### Requirement: Shared page frame and floating surface layering

All routed pages SHALL reuse `PageFrame` (with `bottomClearance`). Everything that floats SHALL lie on one kind of sheet: opaque, one hairline, the one shadow, at a named layer (`--z-*`). Popovers SHALL be drawn on `document.body`, SHALL stay inside the window and SHALL close each other. Page `<header>` elements SHALL sit at `relative z-20` so popovers never fall behind page chrome. What stands at the bottom of a page SHALL keep clear of the Agent's box through `--composer-clear`.

#### Scenario: Clear the floating docks at the bottom of a page

- **WHEN** `/tags`, `/tasks` or `/topics` renders its page body
- **THEN** `tags-page-body`, `tasks-page-body` and `topics-page-body` carry `pb-24` so the last row stays above the floating docks

#### Scenario: A field that opens in place

- **WHEN** a name, a tag or a search opens inside a list or a menu
- **THEN** the caret is in it at once

### Requirement: Spacebar Quick Look lightbox

With an asset selected and the focus outside inputs, `Space` SHALL toggle Quick Look for every kind of file. It SHALL support `←`/`→`, `0`–`5` for stars, `i` for the details, `Esc` to close, and SHALL have the keyboard while it is open. A film SHALL go frame by frame and at other speeds, a sound SHALL repeat a stretch between two points, a PDF, a Word file, a table, a font and a 3D model SHALL show their content, and any other file its name, size and the application that opens it. A saved page SHALL run in a frame without access to the network or to Weft. A saved link SHALL show its cover, its name, its address and a way to open the page, and the report about it when there is one, else the words of the page. When several assets are ticked it SHALL go through those only and keep the ticks; when exactly two pictures are ticked it SHALL offer to compare them.

#### Scenario: Step and rate inside Quick Look

- **WHEN** a creator presses `Space` on a selected asset, then `→` and `4`
- **THEN** `asset-lightbox` shows the next asset and stores a rating of four stars for it

#### Scenario: Looking through what is ticked

- **WHEN** a creator ticks three assets, presses `Space`, goes on twice and closes
- **THEN** exactly those three were shown, and all three are still ticked

#### Scenario: A link that was looked into

- **WHEN** a creator opens a saved link about which there is a report
- **THEN** the headline of the report and its points are shown, one press leads to the words of the page, and the details beside it repeat neither the picture nor the report

### Requirement: Floating Batch Dock

When assets are ticked and the vault is writable, a dock SHALL offer what can be done with all of them: file, tag, set the stage, send to the canvas, hand to the Agent, export and put in the trash. It SHALL stand above the Agent's box however tall that is, and each action SHALL be one step to undo.

#### Scenario: Tag three selected assets

- **WHEN** a creator ticks three assets and applies a tag from `batch-dock-tag-popover`
- **THEN** all three assets carry the tag and the change can be undone with `⌘Z`

## ADDED Requirements

### Requirement: The keyboard acts on what is selected

In the library the focus SHALL follow the selection made with the arrow keys, and Enter or Space SHALL open it. `⇧` with an arrow SHALL tick on the way, `x` SHALL tick one after another, `0`–`5` SHALL rate everything ticked, `F` SHALL file, `T` SHALL tag and `⌘C` SHALL copy. A plain click SHALL start over. When Quick Look closes, the focus SHALL return to the asset shown last. Escape SHALL first close what is open and then clear the selection.

#### Scenario: Arrow, then Enter

- **WHEN** someone clicks an asset, presses the right arrow and then Enter
- **THEN** Quick Look opens the next asset, and after Escape that asset has the focus

### Requirement: Copying takes the thing itself

Copying an asset SHALL take the file in the desktop app. In a browser it SHALL take the picture, the words of a note, code or a table, and the address of anything else. The message SHALL say which of them it was. In the desktop app the menu of a note SHALL also offer its words.

#### Scenario: A note in the browser

- **WHEN** a creator copies a note in the browser and pastes it into a letter
- **THEN** the letter has the text of the note

### Requirement: From the page to the Agent and back

`⌘J` SHALL put the caret into the box from anywhere. After sending it SHALL stay there. Escape SHALL first close what is open in the sheet, then fold the conversation, and then return the focus to where it was on the page. The first stop of the Tab key on every page SHALL be a way past the side bar to the content, and every stop SHALL be visible. On a phone, asking the Agent about something SHALL open the conversation with that thing in the box.

#### Scenario: Ask about a picture without the mouse

- **WHEN** someone walks to a picture with the arrow keys, presses `⌘J`, asks two questions and presses Escape twice
- **THEN** both were sent without another click, and the focus is on the picture again

#### Scenario: Ask on a phone

- **WHEN** someone chooses to ask the Agent about a picture on a phone
- **THEN** the conversation covers the screen, with the picture in the box

### Requirement: What breaks stands alone

When a page cannot be drawn, the side bar, the Agent and the way to every other page SHALL go on working. When the Agent's sheet cannot be drawn, the page SHALL go on working and the place of the sheet SHALL say so, with one button that opens it again.

#### Scenario: The Agent's sheet fails

- **WHEN** something in the conversation cannot be drawn
- **THEN** the library stays as it is, and one line in the place of the box says that the page is not affected

### Requirement: The window is named after what is open

The title of the window SHALL be the name of the thing that is looked at, else of the open folder, document, prototype or topic, else of the page, followed by "Weft".

#### Scenario: Three tabs

- **WHEN** one tab shows a picture, one a folder and one the trash
- **THEN** each can be told from the others by its title

### Requirement: What is pasted into the box is recognised

The box SHALL turn pasted addresses into links, each once, tables into tables, colours into swatches, pictures and files into attachments, and a text of more than 1,500 characters into one piece that can be opened again. Links SHALL be read by the Agent unless the person switches that off beside them. Each piece SHALL be removable. What keeps something from being sent SHALL be said in the box and SHALL go with the next change.

#### Scenario: The same link twice

- **WHEN** somebody pastes the same address twice, one of them with tracking parameters
- **THEN** there is one link in the box, and sending it starts one research

#### Scenario: A link into the own network

- **WHEN** somebody sends an address such as `http://192.168.1.1/admin`
- **THEN** nothing is opened, the box says that Weft only opens public pages, and the words are still there

### Requirement: Words while the Agent works

While an answer is being written, Return SHALL put the next message in line and `⌘Return` SHALL stop the answer and go on with the new message at once. Messages in line SHALL be shown, and each can be changed or removed. While a research runs, a message SHALL change its direction and MUST NOT be shown as waiting. After a restart, waiting messages SHALL stay and be sent only when the person says so. The last question SHALL be editable and any answer repeatable, with everything after it removed.

#### Scenario: Taking over

- **WHEN** one answer is being written, one message is in line and a third is sent with `⌘Return`
- **THEN** the answer stops and keeps its text, the third message is answered next, and the one in line after it

### Requirement: Folders as a tree

The side bar SHALL show folders as a tree with the keys of a tree view. Folders SHALL be made and renamed in place, moved and ordered by dragging, pinned, and opened when something is held over them. Dragging an asset from a folder onto another SHALL move it, with `⌥` it SHALL lie in both, and from the whole library it SHALL be added. Each of these SHALL be one step to undo.

#### Scenario: Move with one drag

- **WHEN** a creator drags two ticked assets from one folder onto another
- **THEN** both lie in the second folder only, and one undo puts them back

### Requirement: The trash is part of the side bar

The trash SHALL stand at the foot of the side bar with the number of its entries, SHALL take assets and folders that are dropped on it, and SHALL open as a page in which each entry says where it goes back to. Things there SHALL open in Quick Look without being put back. Putting one asset in the trash SHALL need no question, because one step brings it back; taking a folder's assets along SHALL ask once; deleting for good SHALL always ask and say that it cannot be undone.

#### Scenario: Drag and take back

- **WHEN** a creator drags three assets onto the trash and presses `⌘Z`
- **THEN** the number at the trash goes up by three and down again, and the assets are where they were
