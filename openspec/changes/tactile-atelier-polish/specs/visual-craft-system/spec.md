## ADDED Requirements

### Requirement: Tactile material and light

Studio SHALL render surfaces under one light source at the top-left with three materials, paper, ink and glass, derived from four per-theme inputs (`--shadow-rgb`, `--hi-rgb`, `--depth`, `--hi-strength`) defined in `studio/src/styles/atelier.css`. The theme aliases `--specular-top`, `--shadow-card`, `--shadow-card-hover`, `--shadow-stage`, `--shadow-float` and `--shadow-popover` SHALL reference the derived stacks and MUST NOT hard-code a colour.

#### Scenario: Every theme supplies the inputs

- **WHEN** the atelier contract test reads `atelier.css` and `index.css`
- **THEN** each of `light`, `dark`, `sage`, `sand` and `midnight` defines the four inputs
- **AND** its six shadow aliases point at the derived stacks without any `rgba(` literal

#### Scenario: Dark themes get depth, not an outline

- **WHEN** the `dark` and `midnight` inputs are compared with the paper themes
- **THEN** their `--depth` is at least 1.5 times as large and their `--hi-strength` is below 0.1

### Requirement: Press state never moves a control

`.at-press` and `.at-ink` SHALL show a held control through an inset shadow only. They MUST NOT declare `transform` or `transition`, so a hit area never moves and the shell's own press motion keeps ownership of `transform` on the magnetic button face, plain buttons and tilting cards.

#### Scenario: Hold a primary button

- **WHEN** a creator presses and holds a primary button, a secondary button or a card marked `.at-press`
- **THEN** the surface sinks through the `--press` inset shadow
- **AND** its bounding box does not change

### Requirement: Publication type roles

Page headers built with `PageFrame` SHALL support an optional kicker above a serif title, with a standfirst and a short rule below. Omitting the kicker SHALL NOT change the layout, and a kicker SHALL NOT repeat the page title. Kickers, folios and counters SHALL use the mono stack, large figures SHALL use lining tabular serif numerals, and Chinese text SHALL carry no letter-spacing.

#### Scenario: Header with a kicker

- **WHEN** a page passes `kicker` to `PageFrame`
- **THEN** the kicker renders above the serif `h1` and the existing `data-testid` values and slots are unchanged
- **AND** the title wraps instead of truncating at 390px

#### Scenario: Font stacks without a download

- **WHEN** a page uses `font-serif`, `font-sans` or `font-mono`
- **THEN** each resolves to the system stack in `docs/visual-design-system.md` and no network font is requested

### Requirement: Desk and sheet frame

On desktop the stage and the pinned right drawer SHALL be sheets lying on the desk colour `--bg-shell`, each with a hairline edge, a lit top and left edge and a contact shadow. The drawer's tabs SHALL read as index tabs in which the active tab belongs to the sheet below it.

#### Scenario: Drawer pinned beside a page

- **WHEN** the right drawer is pinned at 1440px
- **THEN** the stage and the drawer are visibly separate sheets on the desk in all five themes
- **AND** the layout contract test still passes, the Floating Agent bar keeps its geometry and Quick Look stays beside the sidebar

### Requirement: Tactile controls

The shared controls SHALL be physical: the primary action a slab of ink, the secondary action raised paper, inputs, search capsules and segmented tracks pressed into the page, and menus, modals and toasts held sheets. Every focusable control SHALL show a `:focus-visible` ring, and text and control borders SHALL meet WCAG AA contrast in every theme.

#### Scenario: Compare actions on one page

- **WHEN** a page shows a primary, a secondary and a ghost button together
- **THEN** the primary is visibly the heaviest object and the secondary a raised paper key
- **AND** the ghost shows no surface until it is hovered

### Requirement: Editorial prose

Rendered Markdown SHALL be typeset as a publication with serif headings, a measure of about 68 characters (34 to 38em for Chinese) and generous leading. It SHALL use pull-quotes instead of boxed quotes, callouts and properties as paper notes, three-line tables and fenced code on the ink stage. The change SHALL NOT alter Markdown parsing or editor behaviour.

#### Scenario: Read a note in every theme

- **WHEN** a note with a heading, a quotation, a callout, a table and a code block is shown in each theme
- **THEN** each numeric table header aligns with its cells and the code block's edge is visible
- **AND** no text falls below 4.5:1 contrast
