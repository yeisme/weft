# Identity and workspaces

## Purpose

Support offline creators, workspace selection and optional OAuth provider sign-in.

## Requirements

### Requirement: Local owner and workspace selection

A fresh vault SHALL initialize a local owner (`usr_local_owner`), default workspace (`ws_default`) and disabled provider records for `github`, `google`, `feishu` and `oidc`. The account panel SHALL support creating and switching profiles and workspaces and returning to the local identity on logout.

#### Scenario: Open a vault offline

- **WHEN** the client starts a fresh installation without network access
- **THEN** `GET /api/v1/auth/me` returns the local owner, active default workspace, user and workspace lists, device ID and runtime mode
- **AND** a local user can edit the vault and select a workspace without a provider login

### Requirement: PKCE authorization and credential isolation

Each provider SHALL support authorization code flow with RFC 7636 S256, expiring CSRF state and an exact registered redirect URI. Generic OIDC SHALL use issuer discovery. OAuth client secrets, access and refresh tokens, pairing handshake secrets and device HMAC keys SHALL reside exclusively in the owner-only `0600` credential store. Public provider records SHALL expose `has_secret` without secret values.

#### Scenario: Configure and start an OAuth provider

- **WHEN** a user saves a GitHub client ID and secret with `PUT /api/v1/auth/oauth/providers/github`
- **THEN** the response and subsequent provider list expose `has_secret: true` and omit the secret
- **AND** `POST /api/v1/auth/oauth/github:start` returns an authorization URL with a state and an S256 challenge

#### Scenario: Complete or reject a callback

- **WHEN** the provider returns a code and valid state to `/api/v1/auth/oauth/{provider}/callback`
- **THEN** the server exchanges the code with its verifier, binds the user and issues an HttpOnly session cookie
- **AND** a callback with mismatched or expired state cannot create a session
