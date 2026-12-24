## ADDED Requirements

### Requirement: Every stored file can be recognised and used

Studio SHALL accept any file at every entrance. Existing players and readers SHALL take precedence. A file without a picture, readable text or a dedicated card SHALL show its format, its size and the reason in a sentence. Quick Look SHALL offer to download any file, and to open it in the default app when that is allowed.

#### Scenario: A file this computer cannot draw

- **WHEN** Quick Look opens a file with preview `none` and no reader or text
- **THEN** it shows the format, the size, the reason and a download button, and no broken image
