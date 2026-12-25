## ADDED Requirements

### Requirement: Find by being filed or not

`has:folder` SHALL find assets that lie in at least one folder in use, and `-has:folder` those that lie in none. A folder in the trash does not count.

#### Scenario: What still has to be sorted

- **WHEN** a creator searches for `stage:spark -has:folder`
- **THEN** the result has as many assets as `unfiled_count` in the facets says
