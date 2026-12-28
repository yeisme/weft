# Run a headless server and sync devices

Each installation has a vault and a device ID. Everything about accounts and devices is in **Settings**, which opens from the button beside your name at the foot of the side bar: **Account** (`/settings/account`), **Devices & sync** (`/settings/devices`), **Sync conflicts** (`/settings/conflicts`) and **Running & diagnostics** (`/settings/runtime`). The old address `/sync` leads to Account.

| Runtime | When to use it | How it starts |
| --- | --- | --- |
| Embedded backend | Edit on one computer, including offline. | Open the desktop client. It starts its bundled backend. |
| Headless server | Keep a vault available to authorized clients or use a NAS/VPS as a sync hub while desktops are asleep. | Run the M15 `weft` binary or the Compose service below. The daemon serves Studio and the API. |

Choosing a server under **Running & diagnostics** changes which backend the client uses. To keep a local vault available offline, use the embedded runtime and pair it with the headless hub under **Devices & sync**. Each installation needs its own data directory and device identity.

## Start the server

From a source checkout, build the embedded Studio with `bash scripts/stage-ui.sh` and build the CLI as described in the [quick start](../README.md). With `weft` on your path, run the following on the server. Set the public URL to the origin the browser and peers can reach.

```sh
export WEFT_DATA="${XDG_DATA_HOME:-$HOME/.local/share}/weft-server"
weft serve --headless --bind 0.0.0.0:18990 --public-url https://weft.example.org
```

For Docker, run these commands from the repository root. The image builds Studio into the pure-Go executable and runs as UID/GID 10001. The named volume holds SQLite, media objects, runtime state and the owner-only credentials file under `/data`.

```sh
docker compose -f deploy/docker/docker-compose.headless.yml up --build -d
docker compose -f deploy/docker/docker-compose.headless.yml ps
curl --fail http://127.0.0.1:18990/api/v1/health
curl --fail http://127.0.0.1:18990/api/v1/runtime/info
```

Look for a healthy container and `"mode":"headless"`. By default the host publishes TCP 18990 on loopback. On a VPS, point a TLS reverse proxy with access controls at this port, allow long-lived SSE responses, and set the Compose variable `WEFT_PUBLIC_URL` to its external HTTPS origin before starting the service. For a trusted LAN listener set `WEFT_PUBLISH_IP` to the server's LAN address and set `WEFT_PUBLIC_URL` accordingly. Opening the desktop app with its embedded backend reports `"mode":"embedded"` at the same API path.

To stop the Compose deployment while preserving the named volume, run `docker compose -f deploy/docker/docker-compose.headless.yml down`. For a backup, stop the service and copy the whole volume, including the credential store, with permissions intact. Treat backups as credentials. A host bind mount at `/data` must be writable by UID 10001. [Dockerfile](../deploy/docker/Dockerfile.headless) · [Compose file](../deploy/docker/docker-compose.headless.yml)

## Local identity and optional OAuth sign-in

A fresh vault opens as `usr_local_owner` in `ws_default`. Under **Settings → Account**, create or switch local profiles and workspaces. `GET /api/v1/auth/me` reports the active pair and the available choices. A local profile works offline.

1. Register a client with the chosen identity provider. Use the externally reachable Weft origin and the exact callback path from the table. Use HTTPS for a network-facing callback. For embedded use, register the loopback origin and port shown for that instance.
2. Open the provider card in **Account**. Enter the client ID, write-only client secret (if required), redirect URI and any issuer settings. Save and enable the provider.
3. Choose **OAuth sign-in**, follow the browser authorization and return to Weft. Check the active profile and workspace. If the provider rejects the redirect, compare scheme, hostname, port, provider slug and path on both sides.

| Provider card | Registration | Callback path |
| --- | --- | --- |
| GitHub | Create an OAuth App and set its authorization callback URL. | `/api/v1/auth/oauth/github/callback` |
| Google | Create a web application OAuth client and add an authorized redirect URI. | `/api/v1/auth/oauth/google/callback` |
| Feishu | Register a Feishu app, enable user authorization and add the redirect URL to its security settings. | `/api/v1/auth/oauth/feishu/callback` |
| Generic OIDC | Create a client for authorization code flow with PKCE. Enter the issuer URL so Weft can discover its authorization, token and userinfo endpoints. | `/api/v1/auth/oauth/oidc/callback` |

The four provider cards start disabled. Starting sign-in creates a short-lived state and RFC 7636 S256 challenge. The callback validates state, exchanges the code with the verifier, saves tokens in the backend's `0600` credential store and issues an HttpOnly session cookie. Provider reads return public configuration and `has_secret`. SQLite stores public provider settings, identities and workspace ownership.

For scripted provisioning on the Compose host, supply `OAUTH_CLIENT_ID` and `OAUTH_CLIENT_SECRET` in the provisioning process environment (for example from a secret manager). This example configures GitHub through the API using the container's local API token and the default loopback port mapping. Set `WEFT_PUBLIC_URL` to the registered browser origin. The script consumes the optional environment values once, independently of daemon startup.

```sh
python3 - <<'PY'
import json, os, subprocess
from urllib.request import Request, urlopen

public_url = os.environ["WEFT_PUBLIC_URL"].rstrip("/")
token = subprocess.check_output([
    "docker", "compose", "-f", "deploy/docker/docker-compose.headless.yml",
    "exec", "-T", "weft", "cat", "/data/run/token",
], text=True).strip()
body = {
    "client_id": os.environ["OAUTH_CLIENT_ID"],
    "client_secret": os.environ["OAUTH_CLIENT_SECRET"],
    "redirect_uri": public_url + "/api/v1/auth/oauth/github/callback",
    "enabled": True,
}
request = Request("http://127.0.0.1:18990/api/v1/auth/oauth/providers/github",
                  data=json.dumps(body).encode(), method="PUT",
                  headers={"Content-Type": "application/json", "X-Weft-Token": token})
with urlopen(request, timeout=10) as response:
    assert json.load(response)["provider"]["has_secret"] is True
PY
```

## Pair a device and run the first sync

1. Under **Devices & sync**, enable LAN discovery on both machines if they share a trusted subnet. Allow UDP 18999 for discovery and TCP access to the peers' HTTP endpoints. In Compose, uncomment the UDP port mapping and recreate the service. Container bridges, VLANs and VPNs can filter broadcast traffic. A reachable explicit peer URL also works.
2. On the device to pair, choose **Generate pairing code**. Read its advertised endpoint and six digits, including any leading zero. On the other device enter the endpoint and code, then choose **Pair** within five minutes. For a hub, use the hub's reachable URL. The code authorizes an exchange of device HMAC key material held in each backend's credential store.
3. Select the paired peer and choose **Sync now**. Inspect pushed and pulled operations, automatically merged edits, new conflicts, transferred blobs and the last HLC. From the vault's host, `weft sync status --no-daemon --json` shows local sync state and `weft doctor --json` reports schema version 9.
4. If discovery is empty, check the advertised address from the other device. If a code expired, generate a fresh code on the issuing device. To withdraw trust, revoke the peer in the device list.

## What crosses the wire

Each supported asset metadata, task, topic, project or canvas-node mutation records an upsert or delete in `sync_oplog`. The operation carries a unique ID, entity ID, device, changed fields, base revision and hybrid logical clock (HLC). The HLC encodes milliseconds in 16 hexadecimal digits, a four-digit logical counter and the device ID. The counter advances when wall time alone cannot order two edits. A paired device signs its exchange request with `X-Weft-Sync-Sig`. A push/pull request to `POST /api/v1/sync/exchange` includes the sender's device ID, outgoing `ops` and a `since_seq` cursor into the peer's journal. The reply includes new operations, the server HLC and merge counts. Operation IDs make replay idempotent. Missing media transfer separately via `/api/v1/sync/blobs/{sha256}`, keyed and verified by SHA-256.

For example, start from a task titled *Cover* with priority P2. Change its title on a laptop and its priority on the hub while offline. Sync compares each field to their common base and keeps both edits. If both devices give the same title different new values, clock ordering alone cannot decide the author's intent.

## Resolve overlapping edits

Open **Settings → Sync conflicts**; the foot of the side bar says when there are any. Select an open conflict to compare the field names, local and remote snapshots, remote device and both clocks. Until you choose, both versions and the common base remain available.

| Choice | Result |
| --- | --- |
| Keep local (`keep_local`) | Apply the local values to the disputed fields. |
| Keep remote (`keep_remote`) | Adopt the peer's values. |
| Keep both (`keep_both`) | Preserve both versions as separate entities where a copy can be created. |
| Manual merge (`manual_merge`) | Edit the desired fields in the diff and save the merged result. |

Resolving records a new operation and HLC. Sync again to propagate the decision. For automation, list `GET /api/v1/sync/conflicts?status=open`, then send `POST /api/v1/sync/conflicts/{id}:resolve` with the chosen `strategy` and, for a manual merge, the `merged_fields` object. The resolved item leaves the open queue and remains visible with `status=all`.
