import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  buildDesignSystemPayload,
  buildFolderHierarchy,
  buildSelectionSparkMarkdown,
  cleanDisplayUrl,
  dedupeFontFamilies,
  dedupePaletteColors,
  dedupeRadii,
  deriveFilename,
  detectColorMode,
  formatClipperError,
  htmlToCleanMarkdown,
  inferImageFilename,
  parseTagInput,
  rgbToHex,
  summarizeMarkdownStats,
  toggleTagInInput,
} from './extractor.js'
import { MESSAGES, t } from './i18n.js'

const HERE = dirname(fileURLToPath(import.meta.url))

test('htmlToCleanMarkdown extracts clean article Markdown and strips page chrome', () => {
  const html = `
    <!doctype html>
    <html>
      <head><title>Ignored Head</title><style>.x{color:red}</style></head>
      <body>
        <nav><a href="/home">Home</a><a href="/pricing">Pricing</a></nav>
        <aside>Subscribe to newsletter!</aside>
        <article>
          <h1>Swiss Grid Systems</h1>
          <input type="hidden" name="csrf" value="secret-token" />
          <p>Good typography uses <strong>clear hierarchy</strong> and <em>calm rhythm</em> &mdash; see <a href="/guide">the guide</a> and <a href="javascript:alert(1)">bad link</a>.</p>
          <h2>Core Rules</h2>
          <ul>
            <li>Use <code>4px</code> baseline spacing</li>
            <li>Keep line measure readable</li>
          </ul>
          <ol>
            <li>Audit contrast</li>
            <li>Lock tokens</li>
          </ol>
          <blockquote><p>Less, but better.</p></blockquote>
          <pre><code class="language-ts">const unit = 4;\nconsole.log(unit);</code></pre>
          <img src="/assets/grid.png" alt="Grid diagram" width="600" height="400" />
          <img src="https://tracker.example/p.gif" width="1" height="1" alt="pixel" />
        </article>
        <footer>Copyright 2026</footer>
        <script>window.evil = true</script>
      </body>
    </html>
  `

  const md = htmlToCleanMarkdown(html, {
    baseUrl: 'https://design.example.com/posts/grid?utm_source=x&ref=home',
    title: 'Swiss Grid Systems',
    note: 'Great typography reference',
    includeHeader: true,
  })

  // Header includes title, cleaned URL (without utm_source), and note; does not duplicate matching H1
  assert.match(md, /^# Swiss Grid Systems\n/)
  assert.equal((md.match(/^# Swiss Grid Systems$/gm) || []).length, 1)
  assert.ok(md.includes('Source: https://design.example.com/posts/grid?ref=home'))
  assert.ok(md.includes('> Great typography reference'))

  // Chrome & scripts stripped
  assert.ok(!md.includes('Subscribe to newsletter'))
  assert.ok(!md.includes('Copyright 2026'))
  assert.ok(!md.includes('window.evil'))
  assert.ok(!md.includes('javascript:alert'))
  assert.ok(!md.includes('tracker.example'))

  // Structure preserved
  assert.ok(md.includes('**clear hierarchy**'))
  assert.ok(md.includes('*calm rhythm* — see [the guide](https://design.example.com/guide)'))
  assert.ok(md.includes('## Core Rules'))
  assert.ok(md.includes('- Use `4px` baseline spacing'))
  assert.ok(md.includes('1. Audit contrast\n2. Lock tokens'))
  assert.ok(md.includes('> Less, but better.'))
  assert.ok(md.includes('```ts\nconst unit = 4;\nconsole.log(unit);\n```'))
  assert.ok(md.includes('![Grid diagram](https://design.example.com/assets/grid.png)'))

  const stats = summarizeMarkdownStats(md)
  assert.ok(stats.chars > 120)
  assert.equal(stats.headings, 2)
})

test('rgbToHex & dedupePaletteColors normalize CSS colors and merge near-duplicates', () => {
  assert.equal(rgbToHex('rgb(168, 72, 42)'), '#A8482A')
  assert.equal(rgbToHex('rgba(22, 21, 19, 0.9)'), '#161513')
  assert.equal(rgbToHex('rgb(248 247 243 / 100%)'), '#F8F7F3')
  assert.equal(rgbToHex('#fff'), '#FFFFFF')
  assert.equal(rgbToHex('transparent'), null)
  assert.equal(rgbToHex('rgba(0, 0, 0, 0)'), null)
  assert.equal(rgbToHex('#ffffff00'), null)

  const deduped = dedupePaletteColors(
    [
      { value: 'rgb(248, 247, 243)', weight: 10 },
      { value: '#faf9f5', weight: 4 }, // near-duplicate of #F8F7F3
      { value: 'rgba(0, 0, 0, 0)', weight: 50 }, // ignored transparent
      { value: 'rgb(22, 21, 19)', weight: 9 },
      { value: '#191816', weight: 3 }, // near-duplicate of #161513
      { value: 'rgb(168, 72, 42)', weight: 6 },
      { value: '#a8482a', weight: 2 }, // exact duplicate
    ],
    { threshold: 18, limit: 8 },
  )

  assert.deepEqual(deduped, ['#F8F7F3', '#161513', '#A8482A'])
  assert.equal(detectColorMode('#F8F7F3'), 'light')
  assert.equal(detectColorMode('#121211'), 'dark')
})

test('dedupeFontFamilies & dedupeRadii deduplicate typography stacks and border radii', () => {
  const fonts = dedupeFontFamilies([
    '"Newsreader", Georgia, serif',
    "'newsreader', serif",
    '"Inter", -apple-system, BlinkMacSystemFont, sans-serif',
    'Inter, Arial, sans-serif',
    '"JetBrains Mono", ui-monospace, monospace',
  ])

  assert.deepEqual(
    fonts.map((f) => f.name),
    ['Newsreader', 'Inter', 'JetBrains Mono'],
  )

  const radii = dedupeRadii(['0px', '6px', '10px', '6px', '16px 16px 0px 0px', '9999px', '50%'])
  assert.deepEqual(radii.list, ['6px', '10px', '16px', '9999px'])
  assert.deepEqual(radii.shape, {
    radius_sm: '6px',
    radius_md: '10px',
    radius_lg: '16px',
    radius_pill: '9999px',
  })
})

test('buildDesignSystemPayload produces Weft-compatible DESIGN.md and structured tokens', () => {
  const payload = buildDesignSystemPayload({
    title: 'Atelier Editorial',
    url: 'https://atelier.example.com/?utm_medium=social',
    bg: 'rgb(18, 18, 17)',
    surface: 'rgb(27, 26, 24)',
    ink: 'rgb(237, 236, 232)',
    primary: 'rgb(232, 145, 108)',
    headingFonts: ['"Space Grotesk", sans-serif', 'Space Grotesk, sans-serif'],
    bodyFonts: ['"Inter", sans-serif'],
    monoFonts: ['"JetBrains Mono", monospace'],
    radii: ['6px', '10px', '14px', '9999px'],
  })

  assert.equal(payload.source_kind, 'url')
  assert.equal(payload.tokens.color_mode, 'dark')
  assert.equal(payload.tokens.colors.bg, '#121211')
  assert.equal(payload.tokens.colors.primary, '#E8916C')
  assert.equal(payload.tokens.colors.primary_fg, '#161513')
  assert.equal(payload.tokens.shape.radius_md, '10px')
  assert.ok(payload.design_md.includes('# Atelier Editorial Tokens'))
  assert.ok(payload.design_md.includes('Mode: dark'))
  assert.ok(payload.design_md.includes('https://atelier.example.com/'))
  assert.ok(!payload.design_md.includes('utm_medium'))
})

test('buildFolderHierarchy formats nested parent_id trees, excludes smart folders, and guards cycles', () => {
  const collections = [
    { id: 'f-root', kind: 'folder', name: 'Brand Systems', parent_id: '', item_count: 5 },
    { id: 'f-child', kind: 'folder', name: 'Typography', parent_id: 'f-root', item_count: 3 },
    { id: 'f-grand', kind: 'folder', name: 'Swiss Grids', parent_id: 'f-child', item_count: 2 },
    { id: 'f-smart', kind: 'smart', name: 'Recent Sparks', parent_id: '', item_count: 14 },
    { id: 'f-orphan', kind: 'folder', name: 'Loose Archive', parent_id: 'missing-id', item_count: 0 },
    { id: 'cyc-a', kind: 'folder', name: 'Cycle A', parent_id: 'cyc-b', item_count: 1 },
    { id: 'cyc-b', kind: 'folder', name: 'Cycle B', parent_id: 'cyc-a', item_count: 1 },
  ]

  const tree = buildFolderHierarchy(collections)
  assert.equal(tree.some((n) => n.id === 'f-smart'), false)

  assert.deepEqual(
    tree.slice(0, 4).map((n) => ({ id: n.id, depth: n.depth, path: n.pathLabel, opt: n.optionLabel })),
    [
      { id: 'f-root', depth: 0, path: 'Brand Systems', opt: 'Brand Systems (5)' },
      { id: 'f-child', depth: 1, path: 'Brand Systems / Typography', opt: '\u00A0\u00A0↳ Typography (3)' },
      {
        id: 'f-grand',
        depth: 2,
        path: 'Brand Systems / Typography / Swiss Grids',
        opt: '\u00A0\u00A0\u00A0\u00A0↳ Swiss Grids (2)',
      },
      { id: 'f-orphan', depth: 0, path: 'Loose Archive', opt: 'Loose Archive' },
    ],
  )

  // Both cyclic folders rescued without infinite recursion
  assert.ok(tree.some((n) => n.id === 'cyc-a'))
  assert.ok(tree.some((n) => n.id === 'cyc-b'))
})

test('tag parsing, JEV chip toggling, selection spark, and filenames work cleanly', () => {
  assert.deepEqual(parseTagInput('#Clipper, jev:go，灵感, clipper'), ['clipper', 'jev:go', '灵感'])
  assert.equal(toggleTagInInput('clipper', 'jev:evidence'), 'clipper, jev:evidence')
  assert.equal(toggleTagInInput('clipper, jev:evidence', 'jev:evidence'), 'clipper')

  const spark = buildSelectionSparkMarkdown({
    selectionText: 'Design is how it works.\nKeep craft quiet.',
    pageTitle: 'Craft Manifesto',
    pageUrl: 'https://weft.example.com/craft?utm_campaign=launch',
  })
  assert.ok(spark.includes('> Design is how it works.\n> Keep craft quiet.'))
  assert.ok(spark.includes('Source: [Craft Manifesto](https://weft.example.com/craft)'))

  assert.equal(cleanDisplayUrl('https://a.test/p?utm_source=ig&id=9'), 'https://a.test/p?id=9')
  assert.equal(deriveFilename('Hero: Dark / Mode?', 'png'), 'Hero-Dark-Mode.png')
  assert.equal(inferImageFilename('https://cdn.example.com/shots/cover.webp?v=2', 'image/webp'), 'cover.webp')
})

test('formatClipperError produces actionable bilingual diagnostics instead of opaque strings', () => {
  const offlineZh = formatClipperError(new TypeError('Failed to fetch'), 'zh-CN', {
    endpoint: 'http://127.0.0.1:17788',
  })
  assert.equal(offlineZh.code, 'daemon_offline')
  assert.equal(offlineZh.retryable, true)
  assert.equal(offlineZh.openSettings, true)
  assert.ok(offlineZh.detail.includes('127.0.0.1:17788'))

  const authEn = formatClipperError({ status: 403, code: 'forbidden_origin', message: 'missing or invalid authentication token' }, 'en')
  assert.equal(authEn.openSettings, true)
  assert.ok(authEn.detail.includes('X-Weft-Token'))

  const restricted = formatClipperError(new Error('Cannot access a chrome:// URL'), 'zh-CN')
  assert.equal(restricted.code, 'restricted_page')
  assert.ok(restricted.detail.includes('chrome://'))

  // Bilingual catalog parity check
  const zhKeys = Object.keys(MESSAGES['zh-CN']).sort()
  const enKeys = Object.keys(MESSAGES.en).sort()
  assert.deepEqual(zhKeys, enKeys)
  assert.equal(t('en', 'connOnline'), 'Connected')
  assert.equal(t('zh-CN', 'connOnline'), '已连接')
})

test('manifest.json is valid MV3 with strict CSP and zero external CDN scripts', () => {
  const manifestPath = join(HERE, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))

  assert.equal(manifest.manifest_version, 3)
  assert.equal(manifest.name, 'Weft Clipper')
  assert.match(manifest.version, /^2\.\d+\.\d+$/)

  for (const perm of ['activeTab', 'contextMenus', 'scripting', 'storage']) {
    assert.ok(manifest.permissions.includes(perm), `missing permission: ${perm}`)
  }
  assert.ok(manifest.host_permissions.includes('http://127.0.0.1/*'))
  assert.ok(manifest.host_permissions.includes('http://localhost/*'))

  assert.equal(manifest.background.type, 'module')
  assert.ok(existsSync(join(HERE, manifest.background.service_worker)))
  assert.ok(existsSync(join(HERE, manifest.action.default_popup)))

  const csp = manifest.content_security_policy?.extension_pages || ''
  assert.ok(csp.includes("script-src 'self'"))
  assert.ok(!csp.includes('unsafe-inline'))
  assert.ok(!csp.includes('unsafe-eval'))

  // Verify popup.html has no inline script bodies, no inline event handlers, and all local assets exist.
  const popupHtml = readFileSync(join(HERE, manifest.action.default_popup), 'utf8')
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(popupHtml), 'popup.html must not contain inline scripts')
  assert.ok(!/\son[a-z]+\s*=/i.test(popupHtml), 'popup.html must not contain inline event handlers')

  for (const m of popupHtml.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const ref = m[1]
    assert.ok(!/^https?:\/\//i.test(ref), `external CDN reference disallowed: ${ref}`)
    assert.ok(existsSync(join(HERE, ref)), `referenced asset missing: ${ref}`)
  }

  // Zero CDN links across all extension source files
  for (const file of ['popup.html', 'styles.css', 'popup.js', 'background.js', 'api.js', 'extractor.js', 'i18n.js']) {
    const src = readFileSync(join(HERE, file), 'utf8')
    assert.ok(
      !/(fonts\.googleapis\.com|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com)/i.test(src),
      `CDN URL found in ${file}`,
    )
  }

  // Verify every popup.js el('id') exists in popup.html and every i18n key resolves in both locales.
  const popupJs = readFileSync(join(HERE, 'popup.js'), 'utf8')
  const bgJs = readFileSync(join(HERE, 'background.js'), 'utf8')
  const htmlIds = new Set([...popupHtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))
  for (const m of popupJs.matchAll(/\bel\('([^']+)'\)/g)) {
    assert.ok(htmlIds.has(m[1]), `popup.js references missing HTML id: ${m[1]}`)
  }
  for (const m of popupHtml.matchAll(/data-i18n(?:-placeholder)?="([^"]+)"/g)) {
    assert.ok(m[1] in MESSAGES['zh-CN'] && m[1] in MESSAGES.en, `missing i18n key in popup.html: ${m[1]}`)
  }
  for (const m of popupJs.matchAll(/\btr\('([^']+)'/g)) {
    assert.ok(m[1] in MESSAGES['zh-CN'] && m[1] in MESSAGES.en, `missing i18n key in popup.js: ${m[1]}`)
  }
  for (const m of bgJs.matchAll(/\bt\(locale,\s*'([^']+)'\)/g)) {
    assert.ok(m[1] in MESSAGES['zh-CN'] && m[1] in MESSAGES.en, `missing i18n key in background.js: ${m[1]}`)
  }
})
