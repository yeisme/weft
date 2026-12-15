## ADDED Requirements

### Requirement: Listen Now stage

When the audio library holds at least one track, the first screen of `/music` SHALL show a Listen Now stage containing a cover, one filled play control, a waveform scrubber operable by keyboard and essential track metadata. With an empty library Studio SHALL show the existing empty state.

#### Scenario: Open the music library after seeding

- **WHEN** a creator opens `/music` in a workspace seeded with tracks
- **THEN** the Listen Now stage is the first screen and its play control is the only filled accent control

### Requirement: Visible persisted volume control

The player SHALL expose a visible volume control bound to the persisted audio store on desktop and inside the Now Playing sheet on phones. The control SHALL respond to arrow keys and SHALL be at least 44px tall below 768px.

#### Scenario: Set volume on a phone

- **WHEN** a creator adjusts the volume inside the Now Playing sheet and reloads
- **THEN** playback volume follows the control and the value is restored after the reload

### Requirement: Gesture-gated desktop spectrum

The spectrum SHALL attach a Web Audio analyser only on desktop and only after a user gesture. On phones it SHALL render from stored waveform peaks without routing the audio element through Web Audio, so background playback is unaffected.

#### Scenario: Show the spectrum on a phone

- **WHEN** the player is open below 768px
- **THEN** the spectrum renders from waveform peaks and no media-element source is created

### Requirement: Surfaced track metadata

Track rows SHALL surface play count, last-played time, genre, release year, codec and bitrate where the audio library already returns them, keeping at most one title line and two metadata lines per row. A HI-RES track SHALL be marked with a theme-token badge rather than a fixed blue.

#### Scenario: Read a track row

- **WHEN** a creator views a track with play history and HI-RES classification
- **THEN** its row shows the play count, a localized last-played time and a HI-RES badge drawn from the theme tokens
