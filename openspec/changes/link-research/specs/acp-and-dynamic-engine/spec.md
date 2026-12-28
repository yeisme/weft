## ADDED Requirements

### Requirement: Runs outlive a restart

Every Agent turn SHALL be stored when it starts, with its steps, and its outcome when it ends. A turn that was running when the daemon stopped SHALL be shown as interrupted. The daemon MUST NOT stop for being idle while a turn or a research run is open.

#### Scenario: Restart in the middle

- **WHEN** the daemon is stopped while an Agent works and is started again
- **THEN** the conversation shows the turn as interrupted with the steps it had taken

### Requirement: Waiting messages belong to the person

Messages sent while a turn runs SHALL be listed with their text and MAY be changed or removed before they start. Stopping a turn SHALL offer to drop them as well. After a restart they SHALL wait until the person continues.

#### Scenario: Removing a waiting message

- **WHEN** a waiting message is removed
- **THEN** it does not run, and the others keep their order

### Requirement: Redirect, ask again, delete

A message SHALL be able to take the place of the running turn. A conversation SHALL be able to go back to an earlier message so that it can be changed or asked again, and deleting a conversation SHALL remove its messages, runs and waiting messages.

#### Scenario: Changing direction

- **WHEN** a message is sent as a redirection while a turn runs
- **THEN** the turn stops, what it had written is kept and marked as cut off, and the message runs next

### Requirement: One list of what Agents do

Weft SHALL list the turns, tasks and research runs of all Agents with status, current step, conversation and whether the person has seen the result or has to decide something. The marks SHALL survive a reload. An entry whose conversation was deleted SHALL open the card it was about, and an entry with nothing left to open MUST NOT be listed.

#### Scenario: Something finished while nobody looked

- **WHEN** a run ends and nobody has opened it
- **THEN** the list counts it as unread until it is opened or marked as read

#### Scenario: The conversation was deleted

- **WHEN** the conversation of a finished research is deleted and its card is still in the library
- **THEN** the entry stays and opens the card

### Requirement: Limits instead of six rounds

The built-in Agent SHALL work until it is done or reaches a limit of rounds or time. At a limit it SHALL say what was done and what is left. Tools that change nothing and are asked for together SHALL run together.

#### Scenario: A long task

- **WHEN** a task needs twelve rounds of tools
- **THEN** it is carried out, not ended after six with a fixed sentence

### Requirement: Usage is reported, not guessed

Weft SHALL store the tokens and the cost a model or tool reports for a run. When nothing is reported it SHALL say that nothing was reported.

#### Scenario: A server that reports nothing

- **WHEN** a model server returns no usage
- **THEN** no number is shown
