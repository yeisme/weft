## ADDED Requirements

### Requirement: Every asset of a list can be reached

Studio SHALL load long lists page by page with the cursor of the previous answer, in the library, in Quick Look and in a drawer. An asset that moves between two pages SHALL appear once. Counts SHALL give the length of the whole list, not of the part that is loaded.

#### Scenario: A library of 10,000 assets

- **WHEN** someone scrolls to the end or steps on in Quick Look
- **THEN** the last asset is reached, and Quick Look counts against 10,000
