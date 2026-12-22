import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

import {
  DEFAULT_CLIPPER_SCOPES,
  DEFAULT_ENDPOINT,
  NATIVE_HOST_NAME,
  WeftClipperError,
  collectCandidateEndpoints,
  createPairingSession,
  discoverEndpointViaNativeHost,
  isDomainMutedRule,
  pollCompanionPairing,
  probeCandidateEndpoints,
  startCompanionPairing,
  toggleMutedDomainRules,
} from './api.js'
import {
  MIN_CROP_SIZE,
  computeDeviceCropRect,
  formatCropDimensions,
  normalizeSelectionRect,
} from './region-crop.js'
import {
  buildColorSample,
  buildColorSwatchSparkPayload,
  formatOklch,
  hexToOklch,
  parseHexColor,
  pickColorNativeEyeDropper,
  rgbToOklch,
  samplePixelFromImageData,
} from './color-picker.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const hoverOverlay = require('./hover-overlay.js')

test('discoverEndpointViaNativeHost probes com.yeisme.weft safely and degrades when unavailable', async () => {
  const unavailable = await discoverEndpointViaNativeHost({ runtime: {} })
  assert.equal(unavailable.ok, false)
  assert.equal(unavailable.reason, 'unavailable')

  let postedMsg = null
  let disconnected = false
  const fakeRuntime = {
    connectNative(hostName) {
      assert.equal(hostName, NATIVE_HOST_NAME)
      const listeners = []
      return {
        onMessage: { addListener: (fn) => listeners.push(fn) },
        onDisconnect: { addListener: () => {} },
        postMessage(msg) {
          postedMsg = msg
          queueMicrotask(() => {
            for (const fn of listeners) {
              fn({ endpoint: 'http://127.0.0.1:19876/', version: '0.2.5' })
            }
          })
        },
        disconnect() {
          disconnected = true
        },
      }
    },
  }

  const found = await discoverEndpointViaNativeHost({ runtime: fakeRuntime, timeoutMs: 500 })
  assert.equal(found.ok, true)
  assert.equal(found.endpoint, 'http://127.0.0.1:19876')
  assert.equal(found.via, 'native_host')
  assert.equal(postedMsg.action, 'discover')
  assert.equal(disconnected, true)
})

test('probeCandidateEndpoints checks native host -> saved -> 127.0.0.1:17788 -> localhost:17788', async () => {
  const tried = []
  const res = await probeCandidateEndpoints({
    savedEndpoint: 'http://127.0.0.1:18888',
    nativeDiscover: async () => ({ ok: true, endpoint: 'http://127.0.0.1:19999' }),
    probeFn: async (ep) => {
      tried.push(ep)
      if (ep === DEFAULT_ENDPOINT) {
        return { ok: true, version: '0.2.5', indexed_assets: 42 }
      }
      throw new WeftClipperError({ status: 0, code: 'network_error', endpoint: ep })
    },
  })

  assert.equal(res.ok, true)
  assert.equal(res.endpoint, DEFAULT_ENDPOINT)
  assert.equal(res.via, 'default')
  assert.deepEqual(tried, [
    'http://127.0.0.1:19999',
    'http://127.0.0.1:18888',
    'http://127.0.0.1:17788',
  ])

  // Unpaired extension getting 403 on /api/v1/health is still treated as reachable for pairing.
  const unpairedRes = await probeCandidateEndpoints({
    savedEndpoint: DEFAULT_ENDPOINT,
    nativeDiscover: async () => ({ ok: false }),
    probeFn: async (ep) => {
      throw new WeftClipperError({ status: 403, code: 'forbidden_origin', endpoint: ep })
    },
  })
  assert.equal(unpairedRes.ok, true)
  assert.equal(unpairedRes.unpaired, true)
  assert.equal(unpairedRes.endpoint, DEFAULT_ENDPOINT)
})

test('createPairingSession calls pair:start directly without blocking on unpaired /api/v1/health CORS/403', async () => {
  const nowBase = Date.parse('2026-12-18T16:30:00Z')
  const expiresIso = new Date(nowBase + 120_000).toISOString()
  const startAttempts = []
  let healthCalls = 0

  // Even when /api/v1/health rejects unpaired extension origin with 403/CORS, pairing tries
  // POST /api/v1/companion/pair:start across candidate endpoints and succeeds on 127.0.0.1:17788.
  const session = createPairingSession({
    savedEndpoint: 'http://127.0.0.1:18888',
    collectCandidatesFn: () =>
      collectCandidateEndpoints({
        savedEndpoint: 'http://127.0.0.1:18888',
        nativeDiscover: async () => ({ ok: false }),
      }),
    probeCandidatesFn: async () => {
      healthCalls += 1
      return {
        ok: false,
        endpoint: 'http://127.0.0.1:18888',
        error: new WeftClipperError({ status: 403, code: 'forbidden_origin', message: 'unpaired origin' }),
      }
    },
    startFn: async (ep) => {
      startAttempts.push(ep)
      if (ep !== DEFAULT_ENDPOINT) {
        throw new WeftClipperError({ status: 0, code: 'network_error', endpoint: ep })
      }
      return {
        challenge_id: 'pair_unpaired_ok',
        code: '654321',
        status: 'pending',
        expires_at: expiresIso,
      }
    },
    pollFn: async () => ({
      challenge_id: 'pair_unpaired_ok',
      status: 'approved',
      token: 'wft_cmp_unpaired_flow_tok',
      client_id: 'cmp_77',
      client: { id: 'cmp_77', name: 'Weft Clipper', scopes: DEFAULT_CLIPPER_SCOPES },
    }),
    sleepFn: async () => {},
    nowFn: () => nowBase,
  })

  const finalState = await session.run()
  assert.equal(healthCalls, 1)
  assert.deepEqual(startAttempts, ['http://127.0.0.1:18888', DEFAULT_ENDPOINT])
  assert.equal(finalState.phase, 'approved')
  assert.equal(finalState.endpoint, DEFAULT_ENDPOINT)
  assert.equal(finalState.token, 'wft_cmp_unpaired_flow_tok')
})

test('startCompanionPairing and pollCompanionPairing match backend-core HTTP contract', async () => {
  const calls = []
  const mockFetch = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null })
    if (url.endsWith('/api/v1/companion/pair:start')) {
      return new Response(
        JSON.stringify({
          challenge_id: 'chg_01ABC',
          code: '482910',
          name: 'Weft Clipper',
          kind: 'clipper',
          scopes: ['capture', 'read', 'tag'],
          status: 'pending',
          expires_at: '2026-12-18T17:00:00Z',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      )
    }
    return new Response(
      JSON.stringify({
        challenge_id: 'chg_01ABC',
        status: 'approved',
        token: 'wft_cmp_scoped_secret_999',
        client_id: 'cmp_01',
        client: { id: 'cmp_01', name: 'Weft Clipper', kind: 'clipper', scopes: ['capture', 'read', 'tag'] },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const started = await startCompanionPairing('http://127.0.0.1:17788', {}, mockFetch)
  assert.equal(started.challenge_id, 'chg_01ABC')
  assert.equal(started.code, '482910')
  assert.deepEqual(calls[0].body, {
    name: 'Weft Clipper',
    kind: 'clipper',
    scopes: DEFAULT_CLIPPER_SCOPES,
  })

  const polled = await pollCompanionPairing('http://127.0.0.1:17788', 'chg_01ABC', mockFetch)
  assert.equal(polled.status, 'approved')
  assert.equal(polled.token, 'wft_cmp_scoped_secret_999')
  assert.equal(calls[1].method, 'GET')
  assert.ok(calls[1].url.endsWith('/api/v1/companion/pair/chg_01ABC'))
})

test('createPairingSession transitions cleanly through probing -> awaiting_approval -> approved / denied / expired / cancelled', async () => {
  const nowBase = Date.parse('2026-12-18T16:00:00Z')
  const expiresIso = new Date(nowBase + 120_000).toISOString()

  // 1) Happy path: pending -> pending -> approved
  const phases = []
  let pollCount = 0
  const okSession = createPairingSession({
    probeCandidatesFn: async () => ({ ok: true, endpoint: DEFAULT_ENDPOINT, via: 'default' }),
    startFn: async () => ({
      challenge_id: 'chg_happy',
      code: '739204',
      status: 'pending',
      expires_at: expiresIso,
    }),
    pollFn: async () => {
      pollCount += 1
      if (pollCount < 3) return { challenge_id: 'chg_happy', status: 'pending', expires_at: expiresIso }
      return {
        challenge_id: 'chg_happy',
        status: 'approved',
        token: 'wft_cmp_live_tok',
        client_id: 'cli_99',
        client: { id: 'cli_99', name: 'Weft Clipper', scopes: ['capture', 'read', 'tag'] },
      }
    },
    sleepFn: async () => {},
    nowFn: () => nowBase + pollCount * 1500,
    onStateChange: (s) => phases.push(s.phase),
  })

  const approved = await okSession.run()
  assert.equal(approved.phase, 'approved')
  assert.equal(approved.code, '739204')
  assert.equal(approved.token, 'wft_cmp_live_tok')
  assert.equal(approved.clientId, 'cli_99')
  assert.equal(phases[0], 'probing')
  assert.equal(phases[1], 'awaiting_approval')
  assert.equal(phases[phases.length - 1], 'approved')

  // 2) Denied in Studio
  const deniedSession = createPairingSession({
    probeCandidatesFn: async () => ({ ok: true, endpoint: DEFAULT_ENDPOINT, via: 'default' }),
    startFn: async () => ({ challenge_id: 'chg_deny', code: '111222', status: 'pending', expires_at: expiresIso }),
    pollFn: async () => ({ challenge_id: 'chg_deny', status: 'denied' }),
    sleepFn: async () => {},
    nowFn: () => nowBase,
  })
  assert.equal((await deniedSession.run()).phase, 'denied')

  // 3) Expired via HTTP 410
  const expiredSession = createPairingSession({
    probeCandidatesFn: async () => ({ ok: true, endpoint: DEFAULT_ENDPOINT, via: 'default' }),
    startFn: async () => ({ challenge_id: 'chg_exp', code: '333444', status: 'pending', expires_at: expiresIso }),
    pollFn: async () => {
      throw new WeftClipperError({ status: 410, code: 'expired', message: 'Challenge expired' })
    },
    sleepFn: async () => {},
    nowFn: () => nowBase,
  })
  assert.equal((await expiredSession.run()).phase, 'expired')

  // 4) User cancels mid-poll
  const cancelSession = createPairingSession({
    probeCandidatesFn: async () => ({ ok: true, endpoint: DEFAULT_ENDPOINT, via: 'default' }),
    startFn: async () => ({ challenge_id: 'chg_can', code: '555666', status: 'pending', expires_at: expiresIso }),
    pollFn: async () => ({ challenge_id: 'chg_can', status: 'pending', expires_at: expiresIso }),
    sleepFn: async () => {
      cancelSession.cancel()
    },
    nowFn: () => nowBase,
  })
  assert.equal((await cancelSession.run()).phase, 'cancelled')
})

test('hover-overlay eligibility enforces >= 160x120 and domain/subdomain muting rules', () => {
  assert.equal(hoverOverlay.HOVER_MIN_WIDTH, 160)
  assert.equal(hoverOverlay.HOVER_MIN_HEIGHT, 120)

  // Eligible visual
  assert.equal(
    hoverOverlay.isImageEligible({
      src: 'https://cdn.example.com/hero.jpg',
      width: 320,
      height: 200,
      naturalWidth: 640,
      naturalHeight: 400,
      hidden: false,
      opacity: 1,
    }),
    true,
  )

  // Boundary exact 160x120 eligible
  assert.equal(
    hoverOverlay.isImageEligible({
      src: 'https://cdn.example.com/thumb.png',
      width: 160,
      height: 120,
      naturalWidth: 160,
      naturalHeight: 120,
    }),
    true,
  )

  // Below threshold rejected
  assert.equal(
    hoverOverlay.isImageEligible({ src: 'https://cdn.example.com/icon.png', width: 159, height: 120 }),
    false,
  )
  assert.equal(
    hoverOverlay.isImageEligible({ src: 'https://cdn.example.com/strip.png', width: 200, height: 119 }),
    false,
  )
  // Stretched tiny natural pixel rejected
  assert.equal(
    hoverOverlay.isImageEligible({
      src: 'https://cdn.example.com/pixel.gif',
      width: 300,
      height: 200,
      naturalWidth: 1,
      naturalHeight: 1,
    }),
    false,
  )
  // Hidden / transparent / self-overlay rejected
  assert.equal(
    hoverOverlay.isImageEligible({ src: 'https://cdn.example.com/a.jpg', width: 300, height: 200, hidden: true }),
    false,
  )
  assert.equal(
    hoverOverlay.isImageEligible({ src: 'https://cdn.example.com/a.jpg', width: 300, height: 200, opacity: 0 }),
    false,
  )
  assert.equal(
    hoverOverlay.isImageEligible({
      src: 'https://cdn.example.com/a.jpg',
      width: 300,
      height: 200,
      insideWeftOverlay: true,
    }),
    false,
  )
  // Tiny SVG placeholder rejected
  assert.equal(
    hoverOverlay.isImageEligible({
      src: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>',
      width: 400,
      height: 300,
    }),
    false,
  )

  // Domain normalization & mute matching
  assert.equal(hoverOverlay.normalizeDomain('https://www.Dribbble.com/shots/123'), 'dribbble.com')
  assert.equal(hoverOverlay.isDomainMuted('sub.dribbble.com', ['dribbble.com']), true)
  assert.equal(hoverOverlay.isDomainMuted('www.dribbble.com', ['dribbble.com']), true)
  assert.equal(hoverOverlay.isDomainMuted('notdribbble.com', ['dribbble.com']), false)

  const added = hoverOverlay.toggleMutedDomain(['figma.com'], 'https://www.are.na/block/1')
  assert.deepEqual(added, ['figma.com', 'are.na'])
  const removed = hoverOverlay.toggleMutedDomain(added, 'are.na')
  assert.deepEqual(removed, ['figma.com'])

  // Unmuting a subdomain covered by a parent rule removes the parent rule (never appends duplicate).
  const unmutedSubHover = hoverOverlay.toggleMutedDomain(['example.com', 'figma.com'], 'sub.example.com')
  assert.deepEqual(unmutedSubHover, ['figma.com'])
  assert.equal(isDomainMutedRule('sub.example.com', ['example.com']), true)
  const unmutedSubApi = toggleMutedDomainRules(['example.com', 'figma.com'], 'sub.example.com')
  assert.deepEqual(unmutedSubApi, ['figma.com'])
  assert.equal(isDomainMutedRule('sub.example.com', unmutedSubApi), false)

  // Badge position clamped inside viewport
  const pos = hoverOverlay.computeBadgePosition(
    { left: 1180, right: 1400, top: 20, bottom: 320 },
    { width: 1280, height: 800 },
    { width: 88, height: 28 },
  )
  assert.equal(pos.left, 1186)
  assert.equal(pos.top, 30)

  const payload = hoverOverlay.resolveHoverImagePayload(
    { currentSrc: 'https://img.test/pic.webp', alt: 'Swiss Grid Poster', width: 420.4, height: 300.2 },
    { pageUrl: 'https://design.test/gallery', pageTitle: 'Gallery' },
  )
  assert.deepEqual(payload, {
    srcUrl: 'https://img.test/pic.webp',
    alt: 'Swiss Grid Poster',
    pageUrl: 'https://design.test/gallery',
    pageTitle: 'Gallery',
    width: 420,
    height: 300,
  })
})

test('region-crop math normalizes drag directions and scales DPR accurately without overflow', () => {
  // Reverse drag (bottom-right to top-left) clamped to viewport
  const rect = normalizeSelectionRect(320, 240, -15, 40, 1280, 720)
  assert.deepEqual(rect, { x: 0, y: 40, width: 320, height: 200 })

  // Retina DPR=2 exact scaling
  const retina = computeDeviceCropRect({ x: 100, y: 50, width: 300, height: 200 }, 2, 2560, 1440)
  assert.equal(retina.sx, 200)
  assert.equal(retina.sy, 100)
  assert.equal(retina.sw, 600)
  assert.equal(retina.sh, 400)

  // Fractional zoom using actual captured bitmap vs viewport ratio
  const zoomed = computeDeviceCropRect(
    { x: 100, y: 100, width: 200, height: 100 },
    2,
    1920,
    1080,
    { width: 1280, height: 720 },
  )
  assert.equal(zoomed.sx, 150)
  assert.equal(zoomed.sy, 150)
  assert.equal(zoomed.sw, 300)
  assert.equal(zoomed.sh, 150)

  // Clamped safely at image right/bottom edge
  const edge = computeDeviceCropRect({ x: 900, y: 500, width: 500, height: 400 }, 2, 2000, 1200)
  assert.equal(edge.sx, 1800)
  assert.equal(edge.sw, 200)
  assert.equal(edge.sy, 1000)
  assert.equal(edge.sh, 200)

  // Tiny accidental click rejected
  assert.equal(computeDeviceCropRect({ x: 10, y: 10, width: MIN_CROP_SIZE - 1, height: 50 }, 2, 2000, 1200), null)
  assert.equal(formatCropDimensions(600.4, 400.6), '600 × 401 px')
})

test('color-picker converts HEX/RGB to accurate OKLCH, samples canvas pixels, and builds Swatch Sparks', async () => {
  assert.deepEqual(parseHexColor('#a8482a'), { r: 168, g: 72, b: 42, hex: '#A8482A' })
  assert.deepEqual(parseHexColor('#fff'), { r: 255, g: 255, b: 255, hex: '#FFFFFF' })
  assert.equal(parseHexColor('not-hex'), null)

  // Achromatic white & black exact bounds
  assert.equal(formatOklch(rgbToOklch(255, 255, 255)), 'oklch(100.0% 0.000 0)')
  assert.equal(formatOklch(rgbToOklch(0, 0, 0)), 'oklch(0.0% 0.000 0)')
  const neutralGray = rgbToOklch(128, 128, 128)
  assert.equal(neutralGray.c, 0)
  assert.equal(neutralGray.h, 0)

  // Editorial Atelier Terracotta #A8482A -> L ~0.52-0.55, C ~0.12-0.15, H ~34-42 deg
  const terracotta = hexToOklch('#A8482A')
  assert.ok(terracotta.l > 0.48 && terracotta.l < 0.58, `unexpected L: ${terracotta.l}`)
  assert.ok(terracotta.c > 0.11 && terracotta.c < 0.17, `unexpected C: ${terracotta.c}`)
  assert.ok(terracotta.h > 30 && terracotta.h < 46, `unexpected H: ${terracotta.h}`)

  const sample = buildColorSample('#A8482A')
  assert.equal(sample.hex, '#A8482A')
  assert.equal(sample.rgbCss, 'rgb(168, 72, 42)')
  assert.match(sample.oklchCss, /^oklch\(\d+\.\d% \d+\.\d{3} \d+\)$/)
  assert.equal(sample.contrastInk, '#FFFEFB')

  // Canvas fallback pixel sampling at DPR 2
  const width = 4
  const height = 4
  const data = new Uint8ClampedArray(width * height * 4)
  // Pixel (2, 2) -> CSS (1, 1) at DPR 2 = #2E6B45 (46, 107, 69)
  const idx = (2 * width + 2) * 4
  data[idx] = 46
  data[idx + 1] = 107
  data[idx + 2] = 69
  data[idx + 3] = 255
  const sampled = samplePixelFromImageData({ data, width, height }, 1, 1, 2)
  assert.equal(sampled.hex, '#2E6B45')

  // Swatch Spark payload
  const spark = buildColorSwatchSparkPayload(sampled, {
    pageTitle: 'Atelier System',
    pageUrl: 'https://atelier.example/tokens',
  })
  assert.ok(spark.title.includes('#2E6B45'))
  assert.ok(spark.content.includes(sampled.oklchCss))
  assert.ok(spark.content.includes('[Atelier System](https://atelier.example/tokens)'))
  assert.deepEqual(spark.tags, ['clipper', 'color', 'swatch'])

  // Native EyeDropper wrapper & fallback detection
  const unsupported = await pickColorNativeEyeDropper(undefined)
  assert.equal(unsupported.supported, false)

  class MockEyeDropper {
    async open() {
      return { sRGBHex: '#f8f7f3' }
    }
  }
  const picked = await pickColorNativeEyeDropper(MockEyeDropper)
  assert.equal(picked.supported, true)
  assert.equal(picked.ok, true)
  assert.equal(picked.sample.hex, '#F8F7F3')
  assert.equal(picked.sample.contrastInk, '#161513')
})

test('Clipper 2.5 manifest and new modules maintain strict MV3 CSP and zero external CDNs', () => {
  const manifest = JSON.parse(readFileSync(join(HERE, 'manifest.json'), 'utf8'))
  assert.equal(manifest.version, '2.5.0')
  assert.ok(manifest.optional_permissions.includes('nativeMessaging'))
  assert.ok(Array.isArray(manifest.content_scripts))
  assert.ok(manifest.content_scripts.some((cs) => cs.js.includes('hover-overlay.js')))
  assert.ok(manifest.commands['region-crop'])
  assert.ok(manifest.commands['pick-color'])

  for (const file of ['hover-overlay.js', 'region-crop.js', 'color-picker.js']) {
    const fullPath = join(HERE, file)
    assert.ok(existsSync(fullPath), `missing file: ${file}`)
    const src = readFileSync(fullPath, 'utf8')
    assert.ok(
      !/(fonts\.googleapis\.com|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com)/i.test(src),
      `external CDN found in ${file}`,
    )
  }

  // Ensure hover-overlay.js uses no ESM import/export syntax so MV3 content_scripts loads it cleanly.
  const hoverSrc = readFileSync(join(HERE, 'hover-overlay.js'), 'utf8')
  assert.ok(!/^\s*(import|export)\s+/m.test(hoverSrc), 'hover-overlay.js must remain a classic MV3 content script')
})
