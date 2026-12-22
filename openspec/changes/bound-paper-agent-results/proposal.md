# Bound paper surfaces and generated Agent results

## Why

An Agent turn could contain several frames, repeated format controls and competing progress indicators. Interactive results looked different after saving, and a reader of an exported document could see component syntax. The Studio routes, mobile shell and desktop capsule also used different edges and elevations.

## What Changes

- Group a question, response, generated controls and execution details on one bound sheet. Keep review decisions, errors and the current stop action accessible.
- Recognize the same declarative data in reading, editing, copying, saving and sharing. Save the current selections on explicit action.
- Give the product surfaces a common upper-left light source, paper edges, a binding gutter and tactile controls. Use thin dividers within a group. Keep independent items individually operable.
- Display the saved values in the share readers without edit or callback controls.

## Capabilities

- `generated-results` covers transport, user choices, snapshots and read-only rendering.
- `visual-craft-system` covers the shell, material hierarchy and response to input.

## Impact

Studio and its two browser entrypoints share CSS and pure data helpers. The local service retains its existing API, storage, model requests and export formats. The public website is outside this change.
