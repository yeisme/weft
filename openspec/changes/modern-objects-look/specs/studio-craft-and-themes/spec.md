## ADDED Requirements

### Requirement: The keyboard acts on what is selected

In the library the focus SHALL follow the selection made with arrow keys, and Enter or Space SHALL open the selected asset. While Quick Look is open it SHALL have the focus unless someone is typing. When it closes, the focus SHALL return to the asset shown last. Escape SHALL first close what is open and then clear the selection.

#### Scenario: Arrow, then Enter

- **WHEN** someone clicks an asset, presses the right arrow and then Enter
- **THEN** Quick Look opens the next asset, and after Escape that asset has the focus

### Requirement: The selection dock keeps clear of the composer

The dock with actions for selected assets SHALL stand above the floating Agent composer, however many lines or chips the composer has.

#### Scenario: A chip on the composer

- **WHEN** an asset is attached to the composer and another one is selected
- **THEN** no action of the dock is covered
