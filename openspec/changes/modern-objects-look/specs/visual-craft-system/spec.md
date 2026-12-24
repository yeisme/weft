## ADDED Requirements

### Requirement: A new look can be tried without changing the current one

`?look=next` SHALL show the library page of that window in the new look, and `?look=off` or the cross on the sample switch SHALL end it. Other pages and other windows SHALL keep the current look. Sample data SHALL be labelled as such.

#### Scenario: Leaving the sample

- **WHEN** someone in the sample presses the cross
- **THEN** the library appears in the current look, also after a reload

### Requirement: Every family of files is one recognisable object

In the new look each asset SHALL be drawn as the object of its family, made from its own content: frames for a film, letters for a font, cells for a table. It SHALL keep its proportions; only a picture wider than 3.6 : 1 or taller than 1 : 2.4 SHALL be cut, and a tall one SHALL show its top. A file without a picture SHALL appear as a box with its format.

#### Scenario: A mixed library

- **WHEN** the wall holds a photo, a film, a font and an unknown file
- **THEN** it shows a print, a strip of frames, a specimen and a stamped box

### Requirement: The wall keeps your place

When rows change through zoom, a new width or new assets, the object being looked at SHALL keep its position. Only rows near the window SHALL be drawn. Another folder, search or order SHALL start at the top. Up and down SHALL go to the object right above or below.

#### Scenario: Zooming

- **WHEN** someone zooms with the pointer over an object
- **THEN** that object stays under the pointer

### Requirement: Folders open as card drawers

Each folder at the top level SHALL be a drawer that opens by click, by pulling or with Enter. Cards SHALL be leafed through with wheel, drag or arrow keys, and Enter or a click SHALL open the one in front. Escape SHALL push the drawer back and return the focus to its front. With reduced motion the drawer SHALL be open or closed at once.

#### Scenario: Keys only

- **WHEN** someone opens a drawer with Enter, goes on three cards, opens one and presses Escape twice
- **THEN** the asset closes first, the drawer second, and the focus is on the drawer's front

### Requirement: A run of several agents is one card

The card SHALL show a clock, a state and the current step for each branch. A branch in trouble SHALL NOT change the others. A finished branch SHALL fold to its result unless someone opened it. Usage that is not reported SHALL be shown as missing, never as an estimate.

#### Scenario: One branch is held up

- **WHEN** one of three branches has to wait and tries again
- **THEN** only that branch says so, and the other two go on
