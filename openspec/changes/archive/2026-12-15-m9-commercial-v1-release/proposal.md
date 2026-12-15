# Commercial v1.0 release

## Why

M8 made a 10k-asset library fast enough to browse and supplied the first creator workflow. A paying buyer still needs a working import, a public page with an actual checkout destination and a build that can be reproduced on a clean machine.

## What Changes

| Gap at the M8 base | M9 outcome |
| --- | --- |
| Desktop packaging depends on machine-specific inputs and the old smoke workflow. | Build the CLI, app, disk image and tarball from this repository, with a versioned release verification script. |
| A fresh import allocates IDs and loses blueprint references, roles and positions. | Remap references and cover IDs, restore typed links and derive previews in the buyer vault. |
| The showcase is text-only and creators cannot check public contents or complete an offer in Studio. | Audit the pack, render eligible visual media and a checkout CTA, download standalone HTML and record sales. |
| The public entry point, guides and maintained capability specs are missing. | Provide a product README, release history, five operating guides and five testable canonical specs. |
| Repeated Studio actions take too many steps. | Add live command search, keyboard selection, saved queries, folder drops, cover selection, project promotion and lightbox ratings. |

## Capabilities

### New Capabilities

- None. M9 extends the commercial workflow and documents the existing creator capabilities.

### Modified Capabilities

- `commercial-pack-and-showcase` — public selection and audit, buyer import fidelity, visual storefront and v1.0 release packaging.

## Impact

The release touches the packer, project DTOs and HTTP handlers, desktop packaging, Studio and the public documentation. The archive stays at `weft.pack.v2`. The import response adds an optional field. Existing clients can ignore it. See the [design](design.md), [delta](specs/commercial-pack-and-showcase/spec.md) and [acceptance tasks](tasks.md).
