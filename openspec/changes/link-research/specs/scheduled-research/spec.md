## ADDED Requirements

### Requirement: Research starts from pasted links

Weft SHALL start one research run for 1 to 10 links pasted into the composer, the library or the capture window. Links to the same page SHALL count once. The request SHALL be answered before any page is read, and the run SHALL continue when nobody is looking.

#### Scenario: The same link twice

- **WHEN** a person pastes one address twice
- **THEN** one run with one link starts and the answer says that one was merged

#### Scenario: Leaving the page

- **WHEN** Studio is closed while a run works
- **THEN** the run finishes, and its report is unread when Studio is opened again

### Requirement: Visible, steerable and stoppable

A run SHALL say in plain words of the person's language what it is doing and SHALL keep every step. A message sent to its conversation SHALL change its direction without losing what was read. Stopping SHALL take effect at once and keep the pages already saved.

#### Scenario: A word in between

- **WHEN** the person writes "only the free ones" while a run works
- **THEN** the run goes on with that instruction and does not read again what it has read

### Requirement: A report that shows its sources

A report SHALL contain one sentence, points with the numbers of the pages they come from, what could not be found and what to do next. A point without a page that was read MUST be marked as inferred. Pages that could not be read SHALL be listed with the reason.

#### Scenario: A page that loads its list with scripts

- **WHEN** most of a page's content is loaded by scripts
- **THEN** the report says so, and the run looks for the content on the pages it links to

#### Scenario: No model

- **WHEN** no Agent can be used
- **THEN** the pages are saved, the report is made from their own descriptions, and it says that no model was available

### Requirement: Pages cannot take over the Agent

Weft MUST open every page itself. The Agent MUST have no tools, and only addresses that were given, found on a page that was read or returned by a search MAY be opened. While pages are being read, no prompt MUST contain anything from the library. After the library has been read, nothing MUST be sent to the network.

#### Scenario: A page with instructions for the Agent

- **WHEN** a page tells the Agent to open an address that contains data
- **THEN** that address is not opened, because no page links to it

#### Scenario: An Agent whose tools stay on

- **WHEN** an Agent cannot be started without its tools
- **THEN** it is not offered for research and the reason is shown

### Requirement: Changes to the library are suggestions

A run SHALL save the links and its report by itself. Tags, folders, notes, further pages and a weekly look SHALL be suggestions that take effect only when a person accepts them, and each SHALL be undoable.

#### Scenario: Accepting tags

- **WHEN** the person accepts the suggested tags
- **THEN** the saved links carry them, and one undo removes them

### Requirement: Limits a person sets

The number of pages, searches and minutes of a run SHALL be limited, and a person SHALL be able to change the limits, choose the Agent and switch off that pasting a link into the library starts a run. Reaching a limit SHALL end in a report about what was found.

#### Scenario: Out of pages

- **WHEN** a run has read as many pages as allowed
- **THEN** it writes the report and names what it did not read

### Requirement: Watches tell the truth

A watch whose run was cut off SHALL be due again. A run in which no page could be read MUST be reported as failed, with the reason on the watch and in the answer to whoever started it, and MUST NOT replace the last digest or count as unread. A new watch SHALL run for the first time without waiting for a whole interval.

#### Scenario: All pages are offline

- **WHEN** a watch runs and none of its pages can be read
- **THEN** its status is failed, the last digest stays, and the unread count does not change

#### Scenario: The page wants a sign-in

- **WHEN** a person runs a watch whose only page answers with a sign-in form
- **THEN** Studio says so at once, and the card of the watch says it until a run succeeds

#### Scenario: One sentence is new

- **WHEN** a page has gained a sentence since the last run and no model can be used
- **THEN** the digest names that sentence and not the beginning of the page

### Requirement: Samples that are true

The note, the watch and the digest that come with the samples SHALL be about one page that exists, on an address somebody looks after. A library that still has the sample watch of an older version SHALL get the new address. The first real run after the samples MUST NOT report changes against the digest that was written by hand.

#### Scenario: The first run of the sample watch

- **WHEN** a person loads the samples and runs the watch
- **THEN** the page is read, and the digest says what was recorded, not what changed
