## MODIFIED Requirements

### Requirement: M18-01 Five-level surface ladder and paper grain

Every theme SHALL tell the page from the shell and the side bar around it, and what lies higher MUST NOT be darker than what it lies on; in the dark themes canvas, surface and elevated SHALL each be lighter than the one below. Surfaces SHALL be flat: no grain, bevel, fold, binding or keycap. There SHALL be one shadow, for what floats, and a theme SHALL decide its colour and depth only.

#### Scenario: Compare surface levels

- **WHEN** the contrast gate reads the surface tokens of each theme
- **THEN** their relative luminance follows this order, and all three inks reach 4.5 : 1 on every ground words stand on

#### Scenario: Only what floats has a shadow

- **WHEN** the shadow tokens of a theme are read
- **THEN** those of cards and stages are empty and those of menus, messages and the Agent layer are the one shadow

### Requirement: M18-08 Physical micro-motion and stacked toasts

`SegmentedPill` SHALL slide one indicator between options. `ToastViewport` SHALL stack up to three messages, the newest in front and only the edges of the older ones showing. It SHALL fan them out on hover or focus, pause its timers meanwhile and use `role="alert"` for errors. On a desk messages SHALL come in at the top right. On a phone they SHALL stand above the bar at the bottom, and at the top while the conversation is open. They MUST NOT cover the Agent's box.

#### Scenario: Read stacked toasts

- **WHEN** three messages arrive within one second and the creator points at them
- **THEN** they fan out with `8px` between them, none dismisses itself, and an older one can still be undone

### Requirement: Studio shell motion and pointer feedback

Studio SHALL use `cubic-bezier(0.16, 1, 0.3, 1)` for shell movement and SHALL animate only transform, opacity and filter. Navigation indicators SHALL translate without animating dimensions. Pages SHALL be drawn completely on their first frame. Cards and buttons SHALL answer the pointer with colour; they MUST NOT tilt, lean toward the pointer or move their hit area. Virtualized rows MUST NOT replay an entrance when scrolling.

#### Scenario: Move across a card and a primary action

- **WHEN** a mouse moves across a card and a primary button
- **THEN** their colour changes and nothing moves
- **AND** keyboard users can reach card actions independently of the card's activation surface

#### Scenario: Reduce motion during navigation

- **WHEN** the system requests reduced motion or the Studio preference is enabled
- **THEN** navigation marks the current destination immediately and content stays readable without shimmer or entrance motion

### Requirement: M18-09 Frameless editorial cards

In the library a picture SHALL be its own tile: no border, no shadow, no padding around it. Words and links SHALL stand on one quiet ground without a line. Nothing at rest SHALL lie over a picture except what tells the kind of file, such as the length of a film.

#### Scenario: Count borders on a note card

- **WHEN** a picture and a note render on the wall
- **THEN** neither draws a border or a shadow, and a white picture is held by a hairline that lies on it

### Requirement: M18-11 Paper note cards

A thought or note SHALL be shown as its words: the title once, as much of the text as fits, fading out at the end. A short thought without a title SHALL be set large, as a quotation.

#### Scenario: Read a note card at rest

- **WHEN** a Markdown note whose first line repeats its title renders on the wall
- **THEN** the title stands there once, followed by the text

### Requirement: M18-13 Magazine bookmark cards

A saved link SHALL show the cover of its page when it has one, the headline without the name of the site, and the site. While the Agent reads it, and until somebody has looked at the report, the line of the site SHALL say so. A page that could not be read SHALL say why; when it can be read later, its text, title and cover SHALL come to the same card, and what the person did with the card SHALL stay.

#### Scenario: Open a web clip's source

- **WHEN** a creator opens the details of a saved link and activates its address
- **THEN** the source URL opens in a new tab and the Library selection does not change

#### Scenario: Read at the second try

- **WHEN** a link was saved while its site did not answer, and it is read again an hour later
- **THEN** the same card has the headline, the text and the cover, with the tags and folders it had

### Requirement: M18-16 Darkroom lightbox 2.0

Quick Look SHALL lie above the docks on one quiet ground, with one bar at the top, a strip of the neighbours below, zoom with `Fit` and `100%`, a lens that names the colour under it, marks that can be drawn and written on, and a divider between two pictures. Below `768px` its details MUST become a sheet at the bottom so the picture keeps the full width.

#### Scenario: Jump through the filmstrip

- **WHEN** a creator opens Quick Look and clicks the third picture in the strip
- **THEN** the stage shows that asset and the strip keeps it in view

## REMOVED Requirements

### Requirement: M18-03 Pinned Spaces grid in LeftRail

**Reason**: Four large tiles and the list below led to the same places, and took the room that folders need.

**Migration**: Pages are a row of icons at the head of the side bar. Folders and smart folders can be pinned.

### Requirement: M18-40 Agent capsule 2.0

**Reason**: The capsule, its context chip and its quick actions were separate things over the page. They covered cards and each other.

**Migration**: The box of the Agent layer shows what the Agent can see as one control in its own row; suggestions stand in the panel above it.

## ADDED Requirements

### Requirement: A page is an index

Every page SHALL be set like an index: the name of a part in a column at the left, what belongs to it at the right, a hairline between entries. Content MUST NOT stand in a box, on a sheet of its own or on a resting shadow; a ground SHALL mean that something is pointed at or chosen. Pictures SHALL lie straight on the page with their words below them.

#### Scenario: Look for a box

- **WHEN** tasks, topics, documents, the Playbook, tags, insights, delivery or a part of the settings is shown
- **THEN** no entry has a border on all sides, a shadow or a ground of its own while nothing points at it

#### Scenario: On a narrow page

- **WHEN** the page is narrower than 780px
- **THEN** the name of a part stands above what belongs to it, and nothing scrolls sideways

### Requirement: Marks are words and actions wait

Kinds of things SHALL be words on the line of the page, and a mark behind a name SHALL be a word, not a badge. A window SHALL have one filled button. What can be done with an entry SHALL appear with the pointer or the keyboard, and SHALL always show where there is no pointer; more than two actions SHALL go into a menu, which SHALL also open with the right button.

#### Scenario: Point at an entry

- **WHEN** somebody points at an entry, or walks to it with the keyboard
- **THEN** its actions appear without moving anything
- **AND** on a screen that is touched they are there all the time

### Requirement: A page brings only what it needs

What every page waits for MUST NOT include the Markdown parser, YAML, formulas, archives or QR codes; they SHALL come with the pages that use them.

#### Scenario: Something heavy gets in

- **WHEN** a part of the shell begins to import the Markdown parser
- **THEN** a test fails and names the chain of files that brought it in

### Requirement: The side bar is one list

The side bar SHALL hold, from the top: the pages, the whole library with what is not filed and what was used last, the pinned folders, all folders as a tree, smart folders, and at its foot the trash and the account. Each entry SHALL show how much it holds. A page or folder MUST NOT appear twice in the same group.

#### Scenario: Navigate from a pinned folder

- **WHEN** a creator pins a folder and clicks it under the pins
- **THEN** the library shows that folder and the entry has `aria-current="page"`

### Requirement: Every family of files is told apart by its layout

Each asset SHALL be drawn from its own content: a film by its frames and length, a sound by its waveform, a font by its letters, a PDF by its first page, a table by its first rows, colours by swatches, a model by its picture. It SHALL keep its proportions; only a picture wider than 3.6 : 1 or taller than 1 : 2.4 SHALL be cut, and a tall one SHALL show its top. A file Weft cannot look into SHALL show its format and name.

#### Scenario: A mixed library

- **WHEN** the wall holds a photo, a film, a font and an unknown file
- **THEN** each can be told from the others without reading its name

### Requirement: The wall keeps your place

When rows change through zoom, a new width or new assets, the asset being looked at SHALL keep its position. Only rows near the window SHALL be drawn. Another folder, search or order SHALL start at the top. Up and down SHALL go to the asset right above or below.

#### Scenario: Zooming

- **WHEN** someone zooms with the pointer over an asset
- **THEN** that asset stays under the pointer

### Requirement: The list is a table

As a list the library SHALL show name, kind, size, tags, stars and dates in columns that sort both ways. Rows SHALL be selected, ticked, dragged and opened as on the wall.

#### Scenario: Largest first

- **WHEN** a creator clicks the heading of the size
- **THEN** the largest files of the whole library are at the top, not only of the part that was loaded

### Requirement: A place says what it holds

With nothing selected, the panel at the right SHALL say what the open place holds: how many assets of which kinds and how large, since when, its tags, colours and sites, and its note. Its kinds, tags and colours SHALL narrow the list when they are clicked.

#### Scenario: A folder with subfolders

- **WHEN** a creator opens a folder with subfolders and nothing is selected
- **THEN** the panel counts what lies in it and below it, each asset once

### Requirement: The Agent shows and says what it does

The Agent SHALL be shown as one figure that looks different while it is idle, listening, reading, searching, writing, waiting, done or in trouble, always with words that name the current step. What ended while nobody looked SHALL be marked until somebody opened it, also after a reload. Only a question that stops the work SHALL be called waiting for the person; suggestions of a finished report MUST NOT be.

#### Scenario: A report with suggestions

- **WHEN** a research has ended, its report was read and its suggestions are still open
- **THEN** the activity list shows the headline of the report among what was done, without a mark
