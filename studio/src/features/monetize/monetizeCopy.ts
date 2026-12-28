import type { CreatorProjectDTO, LicenseTier, PackAuditResponse } from '../../api/types.gen'
import type { StudioLocale } from '../../i18n'
import { formatCraftCopy, type CraftCopyKey } from '../../i18n/craftCopy'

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

export type PackReadinessCheckId = 'cover' | 'summary' | 'blueprint' | 'assets'

export interface PackReadinessCheck {
  id: PackReadinessCheckId
  labelKey: CraftCopyKey
  passed: boolean
  fixTarget: 'build'
}

/** What a work still needs before it is worth handing over. */
export function evaluatePackReadiness(project: CreatorProjectDTO, audit?: PackAuditResponse): PackReadinessCheck[] {
  const hasCover = Boolean(audit?.has_cover ?? (project.cover_url || project.cover_asset_id))
  const hasSummary = Boolean(audit?.has_summary ?? project.summary?.trim())
  const hasBlueprint = Boolean(project.markdown_doc && project.markdown_doc.trim().length >= 16)
  const hasNonPrivateAssets = Boolean(audit ? audit.eligible_count > 0 : projectItemCount(project) > 0)
  return [
    { id: 'cover', labelKey: 'monetize.checkCover', passed: hasCover, fixTarget: 'build' },
    { id: 'summary', labelKey: 'monetize.checkSummary', passed: hasSummary, fixTarget: 'build' },
    { id: 'blueprint', labelKey: 'monetize.checkBlueprint', passed: hasBlueprint, fixTarget: 'build' },
    { id: 'assets', labelKey: 'monetize.checkLicense', passed: hasNonPrivateAssets, fixTarget: 'build' },
  ]
}

/** The write-up of a work as Markdown, to paste where it is announced. */
export function buildReleaseSummaryMarkdown(prj: CreatorProjectDTO, locale: StudioLocale): string {
  const count = projectItemCount(prj)
  const isZh = locale === 'zh-CN'
  const assetBullets = (prj.assets ?? [])
    .slice(0, 8)
    .map((link) => `- ${link.asset?.title || link.asset_id} (${link.role})`)
  return [
    `# ${prj.title}`,
    '',
    prj.summary || (isZh ? '基于 Weft 整理并打包的创作者作品交付包。' : 'Curated creator pack packaged with Weft.'),
    '',
    isZh ? '## 交付清单' : '## Deliverables',
    count > 0
      ? isZh
        ? `- 包含 **${count} 项关联素材**，封装于带 SHA-256 校验的 \`.weftpack\` 档案`
        : `- Includes **${count} linked assets** inside a verified \`.weftpack\` archive`
      : isZh
        ? '- 便携式 `.weftpack` 作品包，内置 SHA-256 内容完整性校验'
        : '- Portable `.weftpack` archive with SHA-256 content verification',
    isZh
      ? '- 隐私安全导出（自动排除私密素材，不含本机路径）'
      : '- Privacy-safe export (private assets excluded, zero local host paths)',
    ...assetBullets,
    prj.showcase_url ? `\n- **${isZh ? '分享链接' : 'Share Link'}**：${prj.showcase_url}` : '',
    prj.markdown_doc ? `\n## ${isZh ? '正文文档' : 'Notes'}\n\n${prj.markdown_doc.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n')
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

export function buildTierSummaryLine(prj: CreatorProjectDTO, locale: StudioLocale = 'en'): string {
  const tab = resolveCommercialTab(prj)
  const cur = prj.currency || 'USD'
  if (tab === 'mit' || prj.price_cents === 0) {
    return formatCraftCopy(locale, 'monetize.tierFree', { price: formatMoney(0, cur) })
  }
  const prices = resolveTierPrices(prj)
  return formatCraftCopy(locale, 'monetize.tierPaid', {
    personal: formatMoney(prices.personal, cur),
    commercial: formatMoney(prices.commercial, cur),
    team: formatMoney(prices.team, cur),
  })
}

const ROLE_LABEL_ZH: Record<string, string> = {
  inspiration: '参考素材',
  prototype: '过程原型',
  deliverable: '成品文件',
  pack_item: '包内交付项',
}

export function buildGumroadXListingMarkdown(
  prj: CreatorProjectDTO,
  locale: StudioLocale = 'en',
): string {
  const itemCount = projectItemCount(prj)
  const isFree = prj.license_tier === 'free' || prj.price_cents === 0
  const cur = prj.currency || 'USD'
  const prices = resolveTierPrices(prj)
  const tagLine = (prj.tags ?? []).map((t) => `#${t}`).join(' ')

  if (locale === 'zh-CN') {
    const headlinePrice = isFree ? '免费（MIT）' : formatMoney(prj.price_cents, cur)
    const assetBullets = (prj.assets ?? [])
      .slice(0, 8)
      .map((link) => `- ${link.asset?.title || link.asset_id}（${ROLE_LABEL_ZH[link.role] ?? link.role}）`)

    const listing = [
      `# ${prj.title}`,
      '',
      prj.summary || '基于 Weft 本地整理并打包的可迁移素材产品包。',
      '',
      '## 内容清单',
      itemCount > 0
        ? `- **包含 ${itemCount} 项精选素材**，封装于带 SHA-256 校验的 \`.weftpack\` 档案`
        : '- 便携式 `.weftpack` 档案，内置 SHA-256 内容完整性校验',
      '- 隐私安全导出（自动排除私密素材，不含本机路径）',
      '- 支持在 Weft 中一键导入（打包变现 → 导入 `.weftpack`）',
      ...assetBullets,
      '',
      '## 授权与定价',
      isFree
        ? `- **MIT 开源免费**：${formatMoney(0, cur)}，个人与商业项目均可直接使用`
        : [
            `- **个人版**：${formatMoney(prices.personal, cur)} — 单人创作与个人项目`,
            `- **商用版**：${formatMoney(prices.commercial, cur)} — 不限客户交付与商业项目`,
            `- **团队版（10 席以内）**：${formatMoney(prices.team, cur)} — 工作室内部共享授权`,
          ].join('\n'),
      prj.showcase_url ? `\n- **获取链接**：${prj.showcase_url}` : '',
      prj.markdown_doc ? `\n## 说明文档\n\n${prj.markdown_doc.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n')

    const socialPost = [
      '---',
      '### 发布动态文案',
      '',
      `刚整理发布了 **${prj.title}**（${headlinePrice}）。`,
      '',
      prj.summary || '从本地 Weft 素材库直接封装成可离线导入的 .weftpack 产品包。',
      itemCount > 0 ? `\n内含 ${itemCount} 项素材与完整说明文档，开箱即可导入。` : '',
      prj.showcase_url ? `\n查看详情：${prj.showcase_url}` : '',
      tagLine ? `\n${tagLine}` : '',
    ]
      .filter(Boolean)
      .join('\n')

    return `${listing}\n\n${socialPost}\n`
  }

  const headlinePrice = isFree ? 'Free (MIT)' : formatMoney(prj.price_cents, cur)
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
      ? `- **MIT / Free**: ${formatMoney(0, cur)} — open for personal & commercial creator workflows`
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
