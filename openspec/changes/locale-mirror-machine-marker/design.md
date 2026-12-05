# Design: Locale Mirror Machine Marker

## 1. Marker Grammar & Placement

Each canonical English template role (`prompts/<role>.en.md`) may be anchored inside `docs/template-zh-CN.md` with a single-line HTML comment:

```markdown
> 人工审阅译文。编译与 Agent 投递以 `../prompts/main.en.md` 为准；本文件不注册为模板、不进入 catalog，也不参与编译。

<!-- weft:source role=main digest=sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef -->
```

### Formal Syntax
- Exact token grammar (single line, ASCII spaces):
  `^<!--\s+weft:source\s+role=([A-Za-z0-9][A-Za-z0-9_.-]*)\s+digest=(sha256:[0-9a-f]{64})\s+-->$`
- `role`: matches `promptrepo`'s `companionIdentifierPattern` (`^[A-Za-z0-9][A-Za-z0-9_.-]*$`), corresponding to `prompts/<role>.en.md`.
- `digest`: lowercase `sha256:<64hex>` computed identically to `promptrepo.PromptBytesDigest(rawPromptBytes)` (and matching `solution.json.templates[].digest` and `contracts/<role>.en.json.template_digest`).
- **Multi-role solutions**: Solutions with multiple roles (up to 7+ roles) MAY include one marker per role (either grouped below the top notice or immediately preceding each role's heading in `docs/template-zh-CN.md`). Duplicate markers for the same `role` within one file are flagged as malformed (`marker_invalid`) to prevent ambiguity.

### Preservation of `locale-policy.md` Invariants
1. The mandatory human review blockquote (`locale-policy.md:45-49`) MUST remain intact at the top of `docs/template-zh-CN.md`.
2. HTML comments are invisible in rendered Markdown viewers and carry zero semantic effect for human readers.
3. `docs/template-zh-CN.md` MUST NEVER be registered in `solution.json.templates`, MUST NEVER enter `catalog.json`, MUST NEVER be compiled by `promptrepo` / `template-registry`, and MUST NEVER contribute to `solutionDigest`, `template_digest`, or `contract.digest`.

## 2. Deterministic Staleness Resolution

```mermaid
flowchart TD
  A["Inspect role (prompts/<role>.en.md)"] --> B{"Legacy zh-CN template registered in solution.json?"}
  B -- Yes --> L["State: legacy_registered_zh (read-only)"]
  B -- No --> C{"docs/template-zh-CN.md exists?"}
  C -- No --> M["State: missing"]
  C -- Yes --> D{"Scan for weft:source marker for <role>"}
  D -- "Valid single marker" --> E{"marker.digest == live sha256(prompts/<role>.en.md)?"}
  E -- Yes --> F["State: fresh (basis=marker)"]
  E -- No --> S["State: stale (basis=marker)"]
  D -- "Malformed or duplicate marker" --> I["State: stale (basis=marker_invalid)"]
  D -- "No marker present" --> G["Fallback: git log -1 --format=%ct comparison (basis=git_timestamp)"]
```

### Edge Cases
- **Uncommitted local edits to `prompts/<role>.en.md`**: Live SHA-256 changes immediately on save, so `marker.digest != liveDigest` flips the mirror to `stale` instantaneously without waiting for a Git commit.
- **Shallow clones / rebases / zip snapshots**: Because marker comparison hashes the file bytes directly, freshness remains 100% deterministic even when `.git` history is unavailable or rewritten.
- **Non-blocking fault tolerance**: A malformed or duplicate marker NEVER fails repository loading, `catalog validate`, or prompt rendering; it only surfaces `state=stale`, `basis=marker_invalid` in Weft's `LocaleMirror` view.

## 3. Safe Authoring & Lossless Write Boundary

- Updating or inserting a `<!-- weft:source ... -->` marker writes ONLY to `docs/template-zh-CN.md` via Weft's atomic, root-jailed `fsx.WriteHumanFile` guarded by `If-Match`.
- Only the single marker line is inserted or replaced; all surrounding prose, whitespace, line endings, and headings remain byte-for-byte untouched (zero Markdown AST re-serialization).
- Marking a review document as synchronized is always an explicit human action in Weft Studio ("Update review marker") after reviewing the Chinese mirror—never automatic upon editing `prompts/<role>.en.md`.
