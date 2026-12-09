## ADDED Requirements

### Requirement: Single sidebar control and account capsule

Each sidebar header SHALL own exactly one pin/unpin action. TopQueryBar SHALL have no sidebar collapse controls. Peek SHALL retain pointer-leave retraction and the existing focus and streaming guards without an extra close ×. The bottom of LeftRail SHALL show UserSyncFooter in pinned and peek modes, with the active avatar or initial, display name, runtime, asset count, sync state, open-conflict count when positive and a separate shortcuts action.

#### Scenario: Dock a peek and open Account & Sync

- **WHEN** a creator hovers either collapsed edge and clicks its pin, then uses the left footer
- **THEN** the selected rail docks and the account capsule navigates to `/sync`
- **AND** the left and right keyboard toggles (⌘B and ⌘.) still work with the single header controls

### Requirement: Rich mention composer in both Agent surfaces

RichMentionComposer SHALL support asset, task, topic, module, project and tag attachments. Selecting an entity SHALL replace the typed trigger with a titled, removable visual pill and keep raw `weft://` syntax out of the input. The floating and drawer composers SHALL submit asset IDs and readable entity context with the instruction.

#### Scenario: Remove a reference while editing

- **WHEN** the creator selects an asset using `@` and types an instruction
- **THEN** the thumbnail or type icon and title appear in a pill alongside the plain editable instruction
- **AND** the pill can be removed via its button or by pressing Backspace on the empty input

## MODIFIED Requirements

### Requirement: Primary workspace navigation for Search, Tasks and Topics

`LeftRail` (and its symmetrical edge-hover drawer `LeftDrawerHost`) SHALL expose primary entries for `/search` (directly beneath Workbench), `/tasks` (Spatial Canvas & Compact Checklist with open task count) and `/topics` (with active topic count) alongside existing creator flow routes, and `CommandPalette` (`⌘P`) SHALL jump directly to `/search`, `/tasks` and `/topics`. All pages SHALL reuse `PageFrame` (`bottomClearance`), `SegmentedPill`, `weft-glass-float` and `weft-card-interactive` across all four themes, with all floating popovers using solid opaque elevated surfaces at `z-[70]`–`z-[85]` and `<header>` at `relative z-20`.

The account capsule in LeftRail SHALL link to `/sync` in both pinned and peek modes.

#### Scenario: Navigate to account and sync from a peek

- **WHEN** a creator opens the collapsed left rail and activates the account capsule
- **THEN** Studio opens Account & Sync with the active user, workspace and runtime
