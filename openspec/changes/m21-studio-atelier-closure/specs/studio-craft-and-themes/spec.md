## ADDED Requirements

### Requirement: Three-zone top chrome layout

The top bar SHALL render as three zones in order: a contextual title area, one centered search capsule and a global action area. On desktop the bar SHALL be 48px tall and on phones 56px. The search capsule SHALL be the only boxed control at rest; every other icon action SHALL be borderless until hovered.

#### Scenario: Render the top bar at each breakpoint

- **WHEN** Studio renders the top bar at or above 768px and then below 768px
- **THEN** the bar is 48px tall with the theme switcher mounted in the first case, and 56px tall with the theme switcher absent and the menu button present in the second

### Requirement: In-bar read-only state

When the vault is read-only the top bar SHALL show a compact pill inside its contextual area. Studio SHALL NOT push the page content down with a full-width read-only banner.

#### Scenario: Open a read-only vault

- **WHEN** the daemon reports read-only mode
- **THEN** the top bar shows the read-only pill and the page body's top edge is unchanged

### Requirement: Collapsed inspector with vault overview

For a creator with no stored drawer preference the right drawer SHALL start collapsed. When the drawer is opened with no asset selected it SHALL show a vault overview built from existing facets rather than an empty panel, and selecting an asset SHALL replace it with the inspector.

#### Scenario: Open the drawer with nothing selected

- **WHEN** a new creator opens the right drawer without selecting an asset
- **THEN** the drawer shows the vault overview with a type breakdown and top tags drawn from the vault facets

### Requirement: Shared motion policy

Studio SHALL define four shared durations (`--dur-micro`, `--dur-popover`, `--dur-drawer`, `--dur-sheet`) and named easing tokens. Every shared motion surface SHALL provide a `prefers-reduced-motion` fallback, and an explicit reduced-motion preference SHALL neutralize the same surfaces.

#### Scenario: Neutralize shared motion under reduced motion

- **WHEN** reduced motion is requested by the operating system or by the studio preference
- **THEN** the interactive card, skeleton, cover and sticky-title surfaces render without transition or transform while their content stays visible

### Requirement: Single publish next step in Build

When the open project's stage is `realized` or `monetized` the Build header SHALL show exactly one filled action that links to `/monetize`, and that action SHALL NOT be duplicated in the overflow menu.

#### Scenario: Publish a realized project

- **WHEN** a creator opens a project whose stage is `realized`
- **THEN** the Build header shows one publish action linking to `/monetize` and the overflow menu lists no second promote action

### Requirement: Confirmed draft-safe revision restore

Restoring a project revision SHALL require an explicit confirmation, and the current draft SHALL be saved before the earlier Markdown replaces it, so the restore itself can be reversed.

#### Scenario: Restore an earlier revision

- **WHEN** a creator chooses an earlier revision and confirms the restore
- **THEN** the current draft is saved first and the document shows the earlier Markdown
