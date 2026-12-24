## ADDED Requirements

### Requirement: Any file can be kept

The library SHALL store any non-empty file within the size limit. The format SHALL be decided from the content first and from the name only where formats share a container or are plain text. A file that matches nothing SHALL be stored as `other`.

#### Scenario: A camera negative

- **WHEN** a `.nef` file is dropped on the library
- **THEN** it is stored with format `nef`, family `raw` and media kind `image`

#### Scenario: A picture with the wrong name

- **WHEN** a PNG named `photo.jpg` is uploaded
- **THEN** it is stored as `image/png`

#### Scenario: A phone picture

- **WHEN** a HEIC file is uploaded
- **THEN** its MIME is `image/heic` and it is not listed among films

### Requirement: Previews are pictures or nothing

`thumb256` and `preview1024` MUST answer with a picture or with `404`. They MUST NOT return the original of a file that is not a picture. An asset SHALL say whether its picture is `pending`, `ready`, `client` or `none`, and give a reason when there is none except for sound and plain text formats. A picture SHALL carry its dimensions when known.

#### Scenario: A film without a picture

- **WHEN** `thumb256` is requested for a film that nothing could draw
- **THEN** the answer is `404`, and the asset has preview `none` with a reason

### Requirement: Untrusted files are looked at safely

Looking at a file MUST be bounded in memory, unpacked size, number of entries and time, and MUST NOT run anything found in the file or contact a network. A file that cannot be read SHALL affect only its own preview. A position on the map MUST NOT be read out.

#### Scenario: A zip bomb named as a document

- **WHEN** a `.docx` that unpacks to several gigabytes is uploaded
- **THEN** it is stored, its preview is `none`, and other files continue to be processed

### Requirement: Unknown files are only downloaded

The original of a format that a browser should not interpret SHALL be sent as an attachment under its original name with a sandboxing policy. Programs, scripts, saved pages and archives MUST NOT be opened in another app through Weft.

#### Scenario: A script

- **WHEN** opening a `.command` file in the default app is requested
- **THEN** the request is refused with `403`
