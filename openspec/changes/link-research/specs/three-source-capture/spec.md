## ADDED Requirements

### Requirement: One careful reader for web pages

Weft SHALL read pages through one component that connects only to public addresses, sends no cookies, runs nothing found on a page and stops at fixed limits of time and size. It SHALL give the title, the main text as Markdown, the cover, the author, the date and the links, in the page's own character set.

A page that does not describe itself SHALL be described by its first paragraph.

#### Scenario: An article of a wiki

- **WHEN** a link to an encyclopedia article with a notice to its authors, a box of facts and captioned pictures is saved
- **THEN** the text begins with the facts as a list, the pictures stand by their captions, and neither the notice nor any edit link is in it

#### Scenario: A page in GBK

- **WHEN** a page declares or uses GBK
- **THEN** its title and text read correctly

#### Scenario: An address inside the network

- **WHEN** a link, a redirect or a meta refresh leads to a private or loopback address
- **THEN** nothing is requested from it and the page is reported as blocked

### Requirement: Say why a page could not be read

A page that shows its content only after signing in, builds it with scripts, is missing, too large or refused MUST be reported with that reason. Weft MUST NOT present a sign-in form as the content of a page.

#### Scenario: A sign-in page

- **WHEN** a link answers with a sign-in form
- **THEN** the link is kept as a bookmark with the reason `login`, and its text is not saved as an article

### Requirement: Saved links have a cover

A link saved from a page that names a cover picture SHALL show that picture in the library.

#### Scenario: A page with a cover

- **WHEN** a link whose page names a reachable cover picture is saved
- **THEN** the asset has a preview made from that picture
