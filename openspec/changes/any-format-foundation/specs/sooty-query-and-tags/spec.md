## ADDED Requirements

### Requirement: Search by family and inside files

`type:` SHALL accept a format family besides the five media kinds. `text:` SHALL find words inside files, and a plain word SHALL match metadata and file text. The last word SHALL match by prefix. A single CJK character SHALL match pairs beginning with it. A single Latin letter SHALL match only itself. `has:text` and `has:preview` SHALL filter by what was read from a file.

#### Scenario: A word inside a Word document

- **WHEN** a `.docx` contains 暖色海报 and the query is `海报`
- **THEN** the document is among the results

#### Scenario: Fonts only

- **WHEN** the query is `type:font`
- **THEN** only fonts are returned
