# Export-only sharing — dispatch plan

## Goal

Replace every sharing path with one file export (`weft.pack.v3`: a folder that is a static site, or the same folder as a `.weftpack`), with public, unlisted and sealed (client-side encrypted, access-code) visibility. Delete Cloudflare/Vercel deploy and Pro licensing. The specification is in [`openspec/changes/export-only-sharing/`](../openspec/changes/export-only-sharing/); design section numbers below refer to its `design.md`.

**Start conditions** (tasks 0.1–0.2, design owner):
- The uncommitted `prototype-playbook-studio` work (Migration `013`) is committed, because worktrees branch from a commit (M21–M24 is already merged on `main` at `742c464`).
- Open questions 1 (M23 links) and 2 (`/share` route) are answered; share export tables use Migration `014_share_exports`.

Phase 0 (contract) must land before any lane starts.

## File Plan & Leases

Leases do not overlap. A lane that needs a file outside its lease asks the owning lane.

| Lane | Phase | Owns (create/modify/delete) |
| --- | --- | --- |
| 0 Contract | CONTRACT | `docs/share-format-v3.md`, `pkg/apitypes/share.go`, stubs `cmd/weft/share_cli.go` + `internal/httpapi/share_export.go` (signatures only), `studio/src/viewer/__fixtures__/**` |
| A Core | BACKEND | `internal/share/**` (except `viewerdist/` build output), `internal/vault/migrate/migrations/01x_share_exports.*.sql`, `internal/vault/store/share_ledger.go` + tests |
| B Surface | BACKEND | bodies of `internal/httpapi/share_export.go` and `cmd/weft/share_cli.go` + tests, `internal/vault/pack/pack.go` + tests, `internal/mcpserver/tools.go` + tests |
| C Removals | BACKEND | `internal/deploy/**`, `internal/license/**`, `internal/httpapi/{deploy,license,server,options,research,sync,auth_oauth,remote_acp,showcase,projects_changes}.go` + their tests, `internal/domain/{errors,events}.go`, `internal/app/app.go`, `cmd/weft/{main,deploy_tasks,tasks_cli,m16_license_cli}.go` + tests, `pkg/apitypes/{m12,m16_license}.go`, `studio/src/api/types.gen.ts`, `scripts/release-verify.sh`; if M23 is dropped: `internal/httpapi/shares*.go`, `internal/vault/store/shares.go`, Migration `012`, `pkg/apitypes/shares.go` |
| D Viewer | FRONTEND | `studio/src/viewer/**`, `studio/viewer.html`, `studio/vite.viewer.config.ts`, `studio/src/features/share/{SharedDocumentPage,ShareReader*}.tsx`, `studio/package.json` (script only), `scripts/stage-ui.sh`, `internal/share/viewerdist/` |
| E Studio | FRONTEND | `studio/src/features/share/**` except D's files, `studio/src/features/monetize/**`, `studio/src/features/auth/**`, `studio/src/app/{AppRoutes,UserSyncFooter,LeftRail*}.tsx`, `studio/src/features/ai/{RemoteAcpPanel,RemoteNodeEnrollModal}.tsx`, `studio/src/features/sync/{AccountOAuthPanel,MultiDeviceSyncPanel}.tsx`, `studio/src/features/topics/ResearchWatchModal.tsx`, `studio/src/api/endpoints/{share,deploy,license,shares}.ts`, `studio/src/api/sse.ts`, `studio/src/i18n/**` |
| F Integration | INTEGRATION | `scripts/share-e2e.sh`, `docs/**` (except `share-format-v3.md` until 6.4), `README.md`, `CHANGELOG.md`, `openspec/changes/export-only-sharing/tasks.md` checkboxes |

**Order:**

| Wave | Lanes | Gates and dependencies |
| --- | --- | --- |
| 1 | A, C, D (4.1, 4.2, 4.4 against the fixture) | D task 4.3 waits for A task 1.3 (golden vectors) |
| 2 | B (needs A's writer/reader and C's wiring), E (needs B's routes; may start on contract DTOs with mocks) | — |
| 3 | F | — |

## Worker Dispatch Tier

| Lane | Worker | Review before merge |
| --- | --- | --- |
| 0 Contract | design owner (`claude opus --permission-mode plan`) | — |
| A Core | `codex gpt-6.3-astra medium` (security-sensitive) | design owner reviews the crypto diff against design §4–§5 |
| B Surface | `pi/auto:low` | `code-verify` |
| C Removals | `pi/auto:low` | `code-verify`; grep guards below |
| D Viewer | `codex gpt-6.3-astra medium` (WebCrypto plus a size budget) | `code-verify` + browser smoke |
| E Studio | `agy gemini-4-hydrogen-medium` | `code-verify` + browser smoke |
| F Integration | `pi/auto:low` | evidence directory reviewed by the design owner |

Never assign `opus`, `neon-xhigh` or the `gpt-6.2` series to a worker lane.

## Verification

```sh
# Go (every backend lane)
go vet ./... && CGO_ENABLED=0 go build ./... && go test ./...

# Studio and viewer (lanes D, E)
cd studio && bun run typecheck && bun run test && bun run build && bun run build:viewer

# Embedded single binary
bash scripts/stage-ui.sh

# Spec
openspec validate export-only-sharing --strict

# Guards (lane C and final)
! grep -rnE '"github.com/yeisme/weft/internal/(deploy|license)"' --include='*.go' .
! grep -rn '/api/v1' internal/share/viewerdist/
bash -n scripts/release-verify.sh

# End to end (lane F); writes redacted evidence to temp/integration-test-runs/<timestamp>/
bash scripts/share-e2e.sh
```

Smoke without the daemon, per the browser-smoke recipe:
1. Export a sealed share to `/tmp/weft-share-smoke/site`.
2. Serve it with a background static server on loopback.
3. Open `…/#c=<code>` in agent-browser.
4. Confirm the content renders and the fragment is gone.
5. Screenshot to the evidence directory.
