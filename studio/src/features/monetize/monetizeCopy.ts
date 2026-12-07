import type { CreatorProjectDTO, LicenseTier } from '../../api/types.gen'

export type CommercialLicenseTab = 'personal' | 'commercial' | 'team' | 'mit'

export function formatMoney(cents: number, currency = 'USD'): string {
  const amount = (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)
  if (currency === 'CNY') return `¥${amount}`
  if (currency === 'EUR') return `€${amount}`
  return `$${amount}`
}

export function currencySymbol(currency = 'USD'): string {
  if (currency === 'CNY') return '¥'
  if (currency === 'EUR') return '€'
  return '$'
}

export function isValidHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return true
  try {
    const u = new URL(trimmed)
    return u.protocol === 'https:' && Boolean(u.hostname)
  } catch {
    return false
  }
}

export function projectItemCount(prj: CreatorProjectDTO): number {
  if (prj.assets && prj.assets.length > 0) return prj.assets.length
  if (prj.asset_counts) {
    return Object.values(prj.asset_counts).reduce((sum, n) => sum + (Number(n) || 0), 0)
  }
  return 0
}

export function resolveCommercialTab(prj: CreatorProjectDTO): CommercialLicenseTab | 'private' {
  if (prj.license_tier === 'free') return 'mit'
  if (prj.license_tier === 'paid') return 'personal'
  if (prj.license_tier === 'commercial') {
    return prj.price_cents >= 9900 ? 'team' : 'commercial'
  }
  return 'private'
}

export function licensePatchForTab(
  tab: CommercialLicenseTab,
  currentPriceCents: number,
): { license_tier: LicenseTier; price_cents: number } {
  if (tab === 'mit') {
    return { license_tier: 'free', price_cents: 0 }
  }
  if (tab === 'personal') {
    return {
      license_tier: 'paid',
      price_cents: currentPriceCents > 0 && currentPriceCents < 5900 ? currentPriceCents : 2900,
    }
  }
  if (tab === 'commercial') {
    return {
      license_tier: 'commercial',
      price_cents: currentPriceCents >= 4900 && currentPriceCents < 9900 ? currentPriceCents : 5900,
    }
  }
  return {
    license_tier: 'commercial',
    price_cents: currentPriceCents >= 9900 ? currentPriceCents : 12900,
  }
}

function roundWholeUnitCents(cents: number): number {
  return Math.max(100, Math.round(cents / 100) * 100)
}

export function resolveTierPrices(prj: CreatorProjectDTO): {
  personal: number
  commercial: number
  team: number
} {
  const base = Math.max(0, prj.price_cents)
  const tab = resolveCommercialTab(prj)
  if (tab === 'mit' || base === 0) {
    return { personal: 0, commercial: 0, team: 0 }
  }
  if (tab === 'commercial') {
    return {
      personal: roundWholeUnitCents(base * 0.5),
      commercial: base,
      team: roundWholeUnitCents(base * 2.5),
    }
  }
  if (tab === 'team') {
    return {
      personal: roundWholeUnitCents(base * 0.25),
      commercial: roundWholeUnitCents(base * 0.5),
      team: base,
    }
  }
  return {
    personal: base,
    commercial: roundWholeUnitCents(base * 2),
    team: roundWholeUnitCents(base * 4),
  }
}

export function buildTierSummaryLine(prj: CreatorProjectDTO): string {
  const tab = resolveCommercialTab(prj)
  if (tab === 'mit' || prj.price_cents === 0) {
    return 'MIT · Open License · Free ($0)'
  }
  const cur = prj.currency || 'USD'
  const prices = resolveTierPrices(prj)
  return `Personal ${formatMoney(prices.personal, cur)} · Commercial ${formatMoney(prices.commercial, cur)} · Team ${formatMoney(prices.team, cur)}`
}

export function buildGumroadXListingMarkdown(prj: CreatorProjectDTO): string {
  const itemCount = projectItemCount(prj)
  const isFree = prj.license_tier === 'free' || prj.price_cents === 0
  const cur = prj.currency || 'USD'
  const headlinePrice = isFree ? 'Free (MIT)' : formatMoney(prj.price_cents, cur)
  const prices = resolveTierPrices(prj)
  const tagLine = (prj.tags ?? []).map((t) => `#${t}`).join(' ')
  const assetBullets = (prj.assets ?? [])
    .slice(0, 8)
    .map((link) => `- ${link.asset?.title || link.asset_id} (${link.role})`)

  const gumroad = [
    `# ${prj.title}`,
    '',
    prj.summary || 'Curated local-first creator release packaged with Weft.',
    '',
    '## What You Get',
    itemCount > 0
      ? `- **${itemCount} curated creator assets** bundled inside a verified \`.weftpack\` archive`
      : '- Portable `.weftpack` archive with SHA-256 content verification',
    '- Privacy-safe export (zero local host paths, private assets excluded)',
    '- 1-click import into Weft (`Monetize -> Import .weftpack`)',
    ...assetBullets,
    '',
    '## License & Pricing',
    isFree
      ? '- **MIT / Free**: $0 — open for personal & commercial creator workflows'
      : [
          `- **Personal**: ${formatMoney(prices.personal, cur)} — single creator & personal projects`,
          `- **Commercial**: ${formatMoney(prices.commercial, cur)} — unlimited client & commercial use`,
          `- **Team (up to 10 seats)**: ${formatMoney(prices.team, cur)} — shared studio rights`,
        ].join('\n'),
    prj.showcase_url ? `\n- **Live Link**: ${prj.showcase_url}` : '',
    prj.markdown_doc ? `\n## Notes\n\n${prj.markdown_doc.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  const xPost = [
    '---',
    '### X / Twitter Launch Post',
    '',
    `Just shipped **${prj.title}** (${headlinePrice}).`,
    '',
    prj.summary || 'Packaged straight from my local Weft creator vault into a portable .weftpack.',
    itemCount > 0 ? `\nIncludes ${itemCount} curated assets + ready-to-import .weftpack.` : '',
    prj.showcase_url ? `\nGet it here: ${prj.showcase_url}` : '',
    tagLine ? `\n${tagLine}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  return `${gumroad}\n\n${xPost}\n`
}
