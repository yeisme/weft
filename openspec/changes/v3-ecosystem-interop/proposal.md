# Proposal: Weft V3 Ecosystem Interop & Extension Kernel (Wave 6)

## Why
Weft v0.2.0 established a fast local-first MIT creator workbench with Prototype Studio, Designer Playbook, 22-tool MCP 2.5, and basic external MCP client support. To support richer workflows and seamlessly anchor the broader Yeisme creative constellation (Astralis, LayerLab, DriveBridge, MuWeave, Lares, DSH/Feishu) while absorbing OP Studio's best architectural patterns via clean self-built design, Weft needs:
1. A formal **Extension Kernel** (L1 Declarative Packs, L2 Connector Hub + Dynamic Engine external MCP/Webhook actions, L3 `weft-plugin.json` sandboxed stdio plugins).
2. **MCP Apps (`yeisme.mcp-app.v1`)** and a **1-Core Multi-Host Connect CLI (`weft connect`)** so Weft's prototypes, asset picker, compare view, and playbook cards render directly inside Claude, Cursor, Codex, VS Code, DSH, WorkBuddy, QwenWork, and Doubao.
3. **W3C DTCG (`yeisme.design-token.v1`), BrandKit extraction, and Deterministic Design Lint 2.0 (`yeisme.design-lint.v1`)** so Weft serves as the authoritative design & taste SSOT consumed by Astralis, LayerLab, and MuWeave.

## Scope & Non-Goals
- **In Scope**: Wave 6 backend contracts, HTTP/MCP/CLI surfaces, `feat/astralis-mcp-bridge` integration, Studio Ecosystem/Connectors/Plugins/MCP-Apps/Lint/DTCG UI with Tactile Atelier craft and animations.
- **Out of Scope**: Embedding OP Studio runtime/WASM, building a vector/3D engine inside Weft, or modifying any sibling repo's database directly.

## Reference
- Normative contracts: `docs/v3-ecosystem-interop-and-contracts.md`
