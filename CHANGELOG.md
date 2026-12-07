# Changelog

## v1.0.0 · M9 commercial release (in progress)

The commercial release contract covers the buyer's import, the public product page and distribution on a clean machine. Release acceptance is tracked in the [M9 checklist](openspec/changes/m9-commercial-v1-release/tasks.md).

- **Pack delivery.** Preserve project link roles and fractional positions on import, rewrite blueprint references to destination asset IDs and derive previews from newly imported media.
- **Storefront.** Audit eligible and excluded items before export. Download a standalone page with an eligible cover, bounded thumbnails, a palette and an HTTPS checkout link. Record sales and revenue in the project.
- **Studio.** Search assets, tags, Smart Folders and projects from the palette, save a query, file assets by dragging, and set a project cover from Build.
- **Distribution.** Package the CLI and Studio together. Build the MyGo app, macOS disk image and portable tarball from clean sources. Verify signing order and the pack round trip.
- **Documentation.** Introduce five capability specs and five guides covering architecture, queries, CLI/MCP, buyer delivery and desktop release.

## M8 · SOOTY redesign and creator workbench

Shipped at `4ec6e6b`. The 10k benchmark measured gains above 100× on warm facets, insights and visual filtering. Core LOC fell 59.48% and raw Studio JS fell 94.45%. [Measured comparisons](README.md#what-changed-on-the-way-to-v10)

- Replaced repeated database aggregation with a hydrated bitset and n-gram index, generation-cached snapshots and live Smart Folder counts.
- Added three-source capture, Unicode tags, project stages, five Creator Skills, proposal review, batch undo and a ten-tool MCP surface.
- Shipped the starter workspace, virtualized Library, asset inspector and lightbox, Build blueprints and an initial HTML showcase.

## M7 · Multimodal baseline

`4bdff53` expanded the vault across image, audio, video, document and interactive media. Studio added a universal lightbox and WeftMarkdown. The daemon, CLI, MCP and insights surfaces formed the baseline for the M8 measurements.

## M6 · Project and exchange foundations

Projects could link assets, export work and exchange versioned packs. Overview analytics and the desktop workspace established the project-to-delivery workflow.
