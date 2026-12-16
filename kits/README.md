# Official Free `.weftpack` Starter Kits

Five MIT-licensed, offline-portable `.weftpack` starter kits built directly from Weft's canonical `weft.pack.v2` format:

1. **`saas-pricing-patterns.weftpack`** — 3-tier SaaS pricing layouts, contrast checklist, and wireframe SVG.
2. **`swiss-editorial-design-system.weftpack`** — Warm-paper `DESIGN.md` tokens, ink hierarchy, and palette swatch.
3. **`indie-launch-kit.weftpack`** — 7-day launch sprint checklist, Show HN / Product Hunt templates, and funnel diagram.
4. **`design-engineer-mcp-pack.weftpack`** — Bidirectional MCP 2.5 + AAIF `SKILL.md` workflow guide & architecture diagram.
5. **`bilingual-research-brief-kit.weftpack`** — EN/zh-CN competitive analysis matrix and visual quadrant card.

## Build Locally

```bash
go run ./kits/build_kits.go --out dist/kits
```

## Import Any Kit Into Weft

```bash
weft pack import dist/kits/swiss-editorial-design-system.weftpack
```

Or drag and drop the `.weftpack` file into Weft Studio (`/share` or `/build`).
