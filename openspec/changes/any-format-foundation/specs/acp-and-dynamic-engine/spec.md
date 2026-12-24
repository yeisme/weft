## ADDED Requirements

### Requirement: Agents receive any attached file

For an attached asset with a picture the agent SHALL receive that picture, whatever the format of the original. When the file has text, the context SHALL include its beginning. The existing size limits SHALL apply.

#### Scenario: A PDF attached to a question

- **WHEN** a PDF with a picture of its first page is attached for a model that accepts pictures
- **THEN** the request carries that picture and not the PDF bytes
