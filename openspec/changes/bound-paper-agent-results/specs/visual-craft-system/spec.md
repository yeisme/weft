## ADDED Requirements

### Requirement: Paper groups and discrete objects

Studio, the capsule and the standalone share reader SHALL derive their paper, keycap and debossed surfaces from the same five theme palettes. Dense related rows SHALL belong to a single group. Independently actionable assets and board tasks SHALL retain their own cards.

#### Scenario: Moving between workspaces

- **WHEN** a user opens a list, a settings group or a search result group
- **THEN** the group uses one paper edge and inner separators
- **AND** a separately actionable object has a visible independent boundary

#### Scenario: Desktop and phone shells

- **WHEN** a user changes from a desktop width to a phone viewport
- **THEN** the stage keeps its rounded paper edge and the navigation respects safe areas
- **AND** primary phone actions have at least a 44 by 44 CSS pixel touch target
- **AND** the fixed-width desktop capsule keeps its compact desktop controls

### Requirement: Material feedback at rest and in use

Studio SHALL keep idle cards stationary and use input-driven feedback for pressing, turning a page or dragging. Reduced motion and visible keyboard focus SHALL remain available.

#### Scenario: Window activation and changing card faces

- **WHEN** content mounts in a hidden desktop window or a user turns a card
- **THEN** rendering the current face does not depend on a route entrance animation
- **AND** the opposite face cannot cover the content or receive keyboard input

#### Scenario: Returning to a result

- **WHEN** a user presses and releases a control inside a result
- **THEN** feedback is confined to the control and the card stays in position
