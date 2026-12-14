## MODIFIED Requirements

### Requirement: Local-first core and on-demand authentication

A fresh installation SHALL initialize a local owner and a default workspace. It SHALL allow the core capture, organization, research, writing, pack and share workflows without login. Studio SHALL open an on-demand `AuthModal` with exactly two paths: `OAuth PKCE` and `Headless Server`. Closing the modal SHALL preserve local work. No capability SHALL depend on a license, trial or entitlement.

#### Scenario: Work offline before signing in

- **WHEN** a creator opens a fresh vault with no network connection
- **THEN** local capture, editing, export and sharing remain available as the local owner
- **AND** no provider login prompt blocks the first-run workflow

#### Scenario: Choose an authentication route

- **WHEN** a creator opens AuthModal from Account
- **THEN** the modal shows the OAuth PKCE and Headless Server tabs and no license tab
- **AND** closing the modal leaves the local owner, drafts and vault data unchanged

## REMOVED Requirements

### Requirement: Signed license and trial state

**Reason**: Weft is open source, so there is nothing to license. The placeholder all-zero verification key also accepted forged keys.
**Migration**: None required. `${WEFT_DATA}/license.json` is ignored, and the owner may delete it.

### Requirement: Five entitlement gates and stable errors

**Reason**: Every capability is available to everyone.
**Migration**: The former limits on sync peers, research watches, workspaces, Remote ACP and white label no longer apply. `402 PRO_REQUIRED` is never returned.

### Requirement: License CLI

**Reason**: Removed together with licensing.
**Migration**: `weft license` no longer exists. Remove the call from any script that uses it.

### Requirement: Free attribution and Pro white label

**Reason**: Attribution is now a free, creator-controlled share setting.
**Migration**: Use the share dialog or `--no-attribution`. See the `static-share-export` requirement "Free attribution footer".
