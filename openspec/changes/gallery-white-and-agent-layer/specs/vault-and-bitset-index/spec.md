## MODIFIED Requirements

### Requirement: Sequenced EventHub SSE stream

`GET /api/v1/events` SHALL broadcast sequenced domain events with `Last-Event-ID` resume support, including `vault.asset`, `vault.collection`, `creator.project`, `creator.tags`, `creator.change`, `creator.task`, `creator.topic`, `deploy.progress`, `canvas.updated`, `research.digest`, `research.run`, `acp.remote.node`, `daemon.state`, `resync`, `agent.chunk`, `agent.status`, `sync.status`, `sync.conflict`, `engine.run` and `translation.updated`.

Every stream SHALL begin with `stream.open`, whose id says where it stands. A client that says which event it saw last, in the header or as `?since=<id>`, SHALL get what came after it in order, or one `resync` when the daemon no longer has all of it, also after the daemon was restarted. Studio SHALL end its stream with the page, SHALL go on where it was when the page comes back, and of several hidden pages only one SHALL keep a stream. What many events in a row ask for SHALL be asked for together.

#### Scenario: Stream live agent, planning, canvas, research, remote ACP, deploy and translation updates

- **WHEN** an active agent session emits chunks, a task/topic/canvas mutates, a research watch persists a digest, a remote ACP node changes state, a deployment advances or a translation is persisted via `POST /api/v1/translate:run`
- **THEN** subscribed SSE clients receive sequenced `agent.chunk`, `agent.status`, `creator.task`, `creator.topic`, `canvas.updated`, `research.digest`, `acp.remote.node`, `deploy.progress` or `translation.updated` events without polling

#### Scenario: Back to a page that was left

- **WHEN** a creator leaves the library for another page, something is added meanwhile, and the creator goes back
- **THEN** the library shows the new thing without being loaded again

#### Scenario: Many tabs

- **WHEN** nine tabs with Weft are opened one after the other
- **THEN** each of them loads, and each shows what changed elsewhere as soon as it is looked at

#### Scenario: The daemon was restarted

- **WHEN** a page asks to go on after an event of the daemon before
- **THEN** it gets `resync` and reads everything it shows again, without a message about it

#### Scenario: An answer that was read whole meanwhile

- **WHEN** the rest of an answer arrives as events after the page has fetched the finished conversation
- **THEN** the answer is shown once

#### Scenario: Forty files at once

- **WHEN** forty files are added while the library is open
- **THEN** the wall ends with all of them, and the page has asked for the list a handful of times, not once for every file
