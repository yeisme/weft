## ADDED Requirements

### Requirement: Every card can be read in full

A pattern or prompt SHALL open into a sheet with its own address that shows all of its content. Reloading, and going back and forward, SHALL keep the place.

#### Scenario: Reload while reading

- **WHEN** the creator reads a prompt and reloads the page
- **THEN** the same prompt is open

#### Scenario: A pattern with everything

- **WHEN** a pattern has seven steps, four states, layout notes, a snippet and five checks
- **THEN** all of them can be read on its sheet, and the snippet runs only inside a sandbox

### Requirement: Prompts are filled in where they are read

Each variable of a prompt SHALL be a field in its place in the text, and the finished prompt SHALL follow every change. Using the prompt SHALL count once; typing SHALL NOT count.

#### Scenario: The same variable twice

- **WHEN** a prompt names `style` in two places and the creator fills in one
- **THEN** both places and the finished prompt show the new value

### Requirement: Cards can be edited and deletion undone

A card SHALL be editable on its sheet. A deleted card SHALL come back unchanged when the deletion is undone. A built-in card SHALL be resettable to its shipped text.

#### Scenario: Undo a deletion

- **WHEN** the creator deletes a prompt with rating 4 and chooses undo
- **THEN** the prompt is listed again with its text, rating and use count

#### Scenario: Reset a built-in card

- **WHEN** an edited built-in pattern is reset
- **THEN** its shipped text returns, and its rating and use count stay

### Requirement: Built-in cards in the reader's language

A built-in card that was not edited SHALL be shown in the language of the interface, and search SHALL match the shown text.

#### Scenario: Chinese interface

- **WHEN** the interface is Chinese and the creator searches a Chinese word from a built-in prompt
- **THEN** that prompt is found and shown in Chinese

### Requirement: The composer offers every prompt

The prompt panel of the composer SHALL search all prompts and ask for the variables of the chosen one before it inserts the text.

#### Scenario: The ninth prompt

- **WHEN** there are twelve prompts and the creator types part of the title of the least used one
- **THEN** it is offered, and choosing it shows its fields first

### Requirement: Synthesis is a category

A prompt filed under `synthesis` SHALL be stored and listed under `synthesis`.

#### Scenario: Save a synthesis prompt

- **WHEN** a prompt is created with category `synthesis`
- **THEN** reading it back gives `synthesis`
