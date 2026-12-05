# Implementation and Verification Tasks

- [ ] 1 Policy alignment: review and align the optional `<!-- weft:source role=<role> digest=sha256:<hex> -->` convention with `docs/locale-policy.md` owners, verifying non-template and non-digest invariants remain intact.
- [ ] 2 Reader parser (`internal/repo`): implement strict single-line marker parsing in `LocaleMirror` evaluation with `marker` precedence, `marker_invalid` diagnostic handling, multi-role lookup, and `git_timestamp` fallback when absent.
- [ ] 3 Lossless marker helper (`internal/repo` / `studio/`): add a byte-preserving action to insert or update the marker line below the `locale-policy.md` review notice in `docs/template-zh-CN.md` via `PUT .../files/docs/template-zh-CN.md` with `If-Match`.
- [ ] 4 Studio UI (`studio/src/features/designer/MirrorPanel.tsx`): display `basis` (`marker` / `git_timestamp` / `marker_invalid`) alongside `fresh` / `stale` / `missing` / `legacy_registered_zh` badges without modifying canonical prompts or metadata.
- [ ] 5 Verification suite: add unit tests covering fresh marker, stale marker after prompt edit, multi-role markers, malformed/duplicate markers, legacy fallback without marker, and `catalog validate` + `solutionDigest` invariance.
