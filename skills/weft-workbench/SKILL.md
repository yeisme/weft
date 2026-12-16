---
name: weft-workbench
description: Connect Claude Code, Codex, Cursor, or Antigravity to a creator's local Weft workbench via MCP and CLI — read TASTE.md guardrails, DESIGN.md tokens, visual references, and interactive Prototype Handoffs before building UI or shipping deliverables.
---

# Weft Creator Workbench Bridge

Use this skill whenever the user wants to design, build UI, draft product specs, organize visual references, or ship deliverables grounded in their local **Weft** vault.

## Golden Workflow (Design-to-Agent Loop)

1. **Orient first (`weft_workspace_snapshot`)**:
   - Start with `weft_workspace_snapshot` to inspect active projects, prototypes (with critique scores & open review pins), open tasks, and recent assets.
2. **Ground in Taste & Design System before writing UI**:
   - Read personal aesthetic guardrails via `weft_playbook_query(target="taste_md")` or resource `weft://playbook/taste`.
   - Read active design tokens via `weft_design_system(action="export_md")` or `weft_prototype_manage(action="handoff")`.
   - Never hallucinate ad-hoc colors or spacing when a `DESIGN.md` token set exists in Weft.
3. **Inspect visual references directly**:
   - Search references with `weft_find` (SOOTY filters like `tag:style:minimal stage:curated`) or `weft_search` (cross-entity).
   - Call `weft_asset_get(asset_id=..., include_image=true)` to inspect actual image pixels when available.
   - Use `weft_find_similar(asset_id=...)` to find perceptually and semantically related references.
4. **Respect Approve-Before-Apply**:
   - Preview batch tag/stage updates with `weft_tag_mutate(..., dry_run=true)` first.
   - For prototype edits, run `weft_prototype_manage(action="observe")` before editing and `weft_prototype_manage(action="critique")` after editing.
   - Use `weft_history_undo(action="list")` if a reversible change needs inspection or rollback.
5. **Close the loop back into Weft**:
   - Capture finished artifacts, decisions, or design notes back into Weft via `weft_capture` or `weft_project_manage(action="patch_doc")`.

## Quick CLI Companion Commands

```sh
weft doctor --json
weft mcp setup --client claude --install
weft search "<query>" --json
weft proto handoff <prototype-id> --out ./handoff
weft playbook taste
weft share export --project <project-id> --visibility sealed --out delivery.weftpack
```
