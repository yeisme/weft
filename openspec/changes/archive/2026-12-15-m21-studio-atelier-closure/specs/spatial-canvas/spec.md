## ADDED Requirements

### Requirement: Unified canvas grid spacing

The dot grid, the snap grid and the smart guides SHALL read one shared spacing constant so that the visual dots and the snapping step never disagree.

#### Scenario: Snap a node to the visible dots

- **WHEN** a creator drags a node with snapping enabled
- **THEN** the node comes to rest aligned to a visible dot and the smart guides report positions on the same step

### Requirement: Pointer-capture-safe dragging

Node and viewport dragging SHALL use pointer capture and SHALL handle `pointercancel`. A drag that ends outside the window SHALL leave the canvas in a clean non-dragging state.

#### Scenario: Release a drag outside the window

- **WHEN** a creator drags a node past the window edge and releases the pointer there
- **THEN** the node settles at its last position and the canvas no longer reports a drag in progress

### Requirement: Undoable keyboard deletion

With a node or edge selected and focus outside an editable field, `Delete` or `Backspace` SHALL remove the selection, register the removal in the undo store and announce it with a toast. The key SHALL NOT delete anything while the creator is typing in a node title or note.

#### Scenario: Delete a selected node

- **WHEN** a creator selects a node and presses `Delete`
- **THEN** the node is removed, a toast describes the removal and `⌘Z` restores the node

#### Scenario: Type inside a note without deleting it

- **WHEN** a creator presses `Backspace` while editing a sticky note's text
- **THEN** only the character is removed and the note stays on the canvas

### Requirement: Confirmed undoable edge deletion

Selecting an edge SHALL NOT delete it. Deletion SHALL require an explicit delete action or confirmation and SHALL be registered in the undo store.

#### Scenario: Delete a connection

- **WHEN** a creator selects an edge, chooses the delete action and confirms
- **THEN** the edge is removed and `⌘Z` restores it

### Requirement: Frames carry contained nodes

Moving or auto-arranging a frame SHALL move the nodes contained inside it, and an arranged frame SHALL keep its contained nodes inside its bounds.

#### Scenario: Move a populated frame

- **WHEN** a creator drags a frame that contains three nodes
- **THEN** the three nodes move with the frame and remain inside it

### Requirement: Per-board viewport memory

Studio SHALL persist the viewport pan and zoom per board under a versioned key and SHALL restore it when the board opens. A board with no saved viewport SHALL open on a default view.

#### Scenario: Reopen a board

- **WHEN** a creator pans and zooms a board, leaves and returns
- **THEN** the board opens at the saved pan and zoom

### Requirement: Identity-colored sticky notes

Sticky note colors SHALL come from the shared paper swatches and SHALL NOT borrow the semantic success, signal or danger tokens, so a note keeps its identity color across themes.

#### Scenario: Switch theme with a colored note

- **WHEN** a creator switches from `light` to `midnight` with a colored note on the canvas
- **THEN** the note keeps the same swatch color

### Requirement: Single canvas next-step action

The canvas toolbar SHALL surface exactly one filled next-step action that exports the board to a Build project. No other filled accent control SHALL compete with it on the same screen.

#### Scenario: Export a board to Build

- **WHEN** a creator activates the canvas's primary action
- **THEN** the board is exported as a project and Studio opens it in Build
