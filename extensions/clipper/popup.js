// Popup controller for Weft Clipper 2.5 (MV3, zero external CDNs, strict CSP).
// Adds 1-click loopback Companion Pairing, Hover Save Overlay opt-in + per-domain mute,
// Region Crop launch, and Page Eyedropper (HEX + OKLCH + Save Swatch Spark).

import {
  DEFAULT_CLIPPER_SCOPES,
  DEFAULT_ENDPOINT,
  captureSnippet,
  captureThought,
  captureUrl,
  createDesignSystem,
  createPairingSession,
  dataUrlToBlob,
  ingestAssetFile,
  isDomainMutedRule,
  listFolders,
  loadConfig,
  normalizeDomainName,
  probeHealth,
  saveConfig,
  toggleMutedDomainRules,
} from './api.js'
import {
  buildColorSample,
  buildColorSwatchSparkPayload,
  pickColorNativeEyeDropper,
} from './color-picker.js'
import {
  buildDesignSystemPayload,
  buildFolderHierarchy,
  buildSelectionSparkMarkdown,
  cleanDisplayUrl,
  collectPageDesignTokensInPage,
  collectPageSnapshotInPage,
  deriveFilename,
  formatClipperError,
  htmlToCleanMarkdown,
  parseTagInput,
  summarizeMarkdownStats,
  toggleTagInInput,
} from './extractor.js'
import { t } from './i18n.js'

const el = (id) => document.getElementById(id)

const state = {
  config: {
    endpoint: DEFAULT_ENDPOINT,
    token: '',
    pairedClientId: '',
    pairedClientName: '',
    pairedScopes: [],
    locale: 'zh-CN',
    defaultFolderId: '',
    defaultStage: 'spark',
    lastMode: 'page',
    hoverSaveEnabled: false,
    hoverMutedDomains: [],
  },
  online: false,
  health: null,
  activeTab: null,
  mode: 'page', // 'page' | 'screenshot' | 'note' | 'design'
  pageFormat: 'markdown', // 'markdown' | 'url'
  noteKind: 'thought', // 'thought' | 'prompt' | 'snippet'
  stage: 'spark',
  folders: [],
  pageSnapshot: null,
  extractedMarkdown: '',
  screenshotDataUrl: '',
  screenshotMeta: null,
  designPayload: null,
  pickedColor: null,
  pairingSession: null,
  lastRetryFn: null,
  busy: false,
}

function hostnameOf(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '')
  } catch {
    return 'clipper'
  }
}

function activePageDomain() {
  const url = state.activeTab?.url || ''
  if (!/^https?:\/\//i.test(url)) return ''
  return normalizeDomainName(url)
}

function tr(key, vars) {
  return t(state.config.locale, key, vars)
}

function applyLocale() {
  const isZh = state.config.locale === 'zh-CN'
  document.documentElement.lang = isZh ? 'zh-CN' : 'en'
  el('langToggle').textContent = isZh ? 'EN' : '中'

  for (const node of document.querySelectorAll('[data-i18n]')) {
    const key = node.getAttribute('data-i18n')
    if (key) node.textContent = tr(key)
  }
  for (const node of document.querySelectorAll('[data-i18n-placeholder]')) {
    const key = node.getAttribute('data-i18n-placeholder')
    if (key) node.setAttribute('placeholder', tr(key))
  }

  renderConnectionPill()
  renderPairingBadge()
  renderHoverControls()
  renderFolderOptions()
  renderMarkdownStats()
  renderScreenshotMeta()
  renderDesignPreview()
  renderPickedColorCard()
  updateSubmitLabel()
  el('toggleTokenBtn').textContent = tr(el('tokenInput').type === 'text' ? 'tokenHide' : 'tokenShow')
  el('toggleMdPreviewBtn').textContent = tr(el('mdPreviewBox').classList.contains('hidden') ? 'mdPreviewShow' : 'mdPreviewHide')
  el('manualCfgToggle').textContent = tr(
    el('manualCfgFields').classList.contains('hidden') ? 'pairManualShow' : 'pairManualHide',
  )
}

function renderConnectionPill() {
  const pill = el('connPill')
  const dot = el('connDot')
  const txt = el('connText')
  const meta = el('connMeta')

  if (state.health === null && !state.online) {
    pill.className = 'conn-pill'
    dot.className = 'dot'
    txt.textContent = tr('connChecking')
    meta.textContent = ''
    return
  }

  if (state.online && state.health) {
    pill.className = 'conn-pill ok'
    dot.className = 'dot ok'
    const ro = state.health.mode === 'ro'
    txt.textContent = ro ? tr('connReadOnly') : tr('connOnline')
    const metaStr = tr('connMeta', {
      version: state.health.version || '0.2.0',
      count: state.health.indexed_assets ?? 0,
    })
    meta.textContent = metaStr
    pill.title = `${state.config.endpoint} · ${metaStr}`
  } else {
    pill.className = 'conn-pill err'
    dot.className = 'dot err'
    txt.textContent = tr('connOffline')
    meta.textContent = state.config.endpoint
    pill.title = state.config.endpoint
  }
}

function renderPairingBadge() {
  const badge = el('pairConnectedBadge')
  if (state.config.pairedClientId) {
    badge.textContent = tr('pairConnectedAs', {
      name: state.config.pairedClientName || 'Weft Clipper',
    })
    badge.classList.remove('hidden')
  } else {
    badge.textContent = ''
    badge.classList.add('hidden')
  }
}

function renderHoverControls() {
  el('hoverEnableChk').checked = Boolean(state.config.hoverSaveEnabled)

  const domain = activePageDomain()
  const muteBtn = el('hoverMuteCurrentBtn')
  const muted = state.config.hoverMutedDomains || []
  if (!domain) {
    muteBtn.disabled = true
    muteBtn.textContent = tr('hoverSiteUnavailable')
  } else {
    muteBtn.disabled = false
    const isMuted = isDomainMutedRule(domain, muted)
    muteBtn.textContent = tr(isMuted ? 'hoverUnmuteSiteBtn' : 'hoverMuteSiteBtn', { domain })
  }

  const list = el('hoverMutedList')
  list.innerHTML = ''
  if (muted.length === 0) {
    const empty = document.createElement('span')
    empty.className = 'meta-text'
    empty.textContent = tr('hoverMutedEmpty')
    list.appendChild(empty)
    return
  }

  for (const host of muted) {
    const chip = document.createElement('button')
    chip.type = 'button'
    chip.className = 'muted-chip'
    chip.textContent = `${host} ×`
    chip.addEventListener('click', async () => {
      const next = (state.config.hoverMutedDomains || []).filter((item) => item !== host)
      state.config = await saveConfig({ hoverMutedDomains: next })
      renderHoverControls()
    })
    list.appendChild(chip)
  }
}

function setSettingsOpen(open) {
  const panel = el('settingsPanel')
  const btn = el('settingsToggle')
  panel.classList.toggle('hidden', !open)
  btn.setAttribute('aria-expanded', String(Boolean(open)))
}

function clearFeedback() {
  el('feedbackBox').classList.add('hidden')
  el('feedbackActions').innerHTML = ''
  el('feedbackActions').classList.add('hidden')
  state.lastRetryFn = null
}

function showSuccess(title, detail = '', linkPath = '/library', linkLabelKey = 'openWeftLibrary') {
  const box = el('feedbackBox')
  box.className = 'feedback ok'
  el('feedbackTitle').textContent = title
  el('feedbackDetail').textContent = detail
  const actions = el('feedbackActions')
  actions.innerHTML = ''

  if (linkPath) {
    const openBtn = document.createElement('button')
    openBtn.type = 'button'
    openBtn.className = 'btn compact'
    openBtn.textContent = tr(linkLabelKey)
    openBtn.addEventListener('click', () => {
      void chrome.tabs.create({ url: `${state.config.endpoint}${linkPath}` })
    })
    actions.appendChild(openBtn)
    actions.classList.remove('hidden')
  } else {
    actions.classList.add('hidden')
  }
  state.lastRetryFn = null
}

function showError(err, retryFn = null) {
  const formatted = formatClipperError(err, state.config.locale, { endpoint: state.config.endpoint })
  const box = el('feedbackBox')
  box.className = 'feedback err'
  el('feedbackTitle').textContent = formatted.title
  el('feedbackDetail').textContent = formatted.detail

  const actions = el('feedbackActions')
  actions.innerHTML = ''
  state.lastRetryFn = typeof retryFn === 'function' ? retryFn : null

  if (formatted.retryable && state.lastRetryFn) {
    const retryBtn = document.createElement('button')
    retryBtn.type = 'button'
    retryBtn.className = 'btn compact'
    retryBtn.textContent = tr('retryBtn')
    retryBtn.addEventListener('click', () => {
      if (state.lastRetryFn) void state.lastRetryFn()
    })
    actions.appendChild(retryBtn)
  }

  if (formatted.openSettings) {
    const cfgBtn = document.createElement('button')
    cfgBtn.type = 'button'
    cfgBtn.className = 'btn compact'
    cfgBtn.textContent = tr('openSettingsBtn')
    cfgBtn.addEventListener('click', () => {
      setSettingsOpen(true)
    })
    actions.appendChild(cfgBtn)
  }

  actions.classList.toggle('hidden', actions.childElementCount === 0)
}

function setBusy(busy) {
  state.busy = busy
  const btn = el('submitBtn')
  btn.disabled = busy
  updateSubmitLabel()
}

function updateSubmitLabel() {
  const btn = el('submitBtn')
  if (state.busy) {
    btn.textContent = tr('submitting')
    return
  }
  if (state.mode === 'page') {
    btn.textContent = state.pageFormat === 'markdown' ? tr('submitPageMd') : tr('submitPageUrl')
  } else if (state.mode === 'screenshot') {
    btn.textContent = tr('submitScreenshot')
  } else if (state.mode === 'note') {
    btn.textContent = tr('submitNote')
  } else {
    btn.textContent = tr('submitDesign')
  }
}

function syncTagChipsFromInput() {
  const active = new Set(parseTagInput(el('tagsInput').value))
  for (const chip of document.querySelectorAll('.tag-chip')) {
    const tag = chip.getAttribute('data-tag') || ''
    const isOn = active.has(tag)
    chip.classList.toggle('active', isOn)
    chip.setAttribute('aria-pressed', String(isOn))
  }
}

function setStage(stage) {
  state.stage = stage
  for (const btn of document.querySelectorAll('.stage-btn')) {
    const isOn = btn.getAttribute('data-stage') === stage
    btn.classList.toggle('active', isOn)
    btn.setAttribute('aria-pressed', String(isOn))
  }
}

function renderFolderOptions() {
  const select = el('folderSelect')
  const prevValue = select.value || state.config.defaultFolderId || ''
  select.innerHTML = ''

  const rootOpt = document.createElement('option')
  rootOpt.value = ''
  rootOpt.textContent =
    state.online || state.folders.length > 0 ? tr('folderRoot') : `${tr('folderRoot')} · ${tr('folderOfflineHint')}`
  select.appendChild(rootOpt)

  const hierarchy = buildFolderHierarchy(state.folders)
  for (const node of hierarchy) {
    const opt = document.createElement('option')
    opt.value = node.id
    opt.textContent = node.optionLabel
    opt.title = node.pathLabel
    select.appendChild(opt)
  }

  if (prevValue && hierarchy.some((n) => n.id === prevValue)) {
    select.value = prevValue
  } else {
    select.value = ''
  }
}

async function refreshHealthAndFolders() {
  try {
    const health = await probeHealth(state.config.endpoint, state.config.token)
    state.online = Boolean(health?.ok)
    state.health = health
  } catch {
    state.online = false
    state.health = false
  }
  renderConnectionPill()

  if (state.online) {
    try {
      state.folders = await listFolders(state.config)
    } catch {
      state.folders = []
    }
  }
  renderFolderOptions()
  return state.online
}

async function startOneClickPairing() {
  clearFeedback()
  if (state.pairingSession) {
    state.pairingSession.cancel()
    state.pairingSession = null
  }

  const pairBtn = el('pairConnectBtn')
  const statusBox = el('pairStatusBox')
  const statusLabel = el('pairStatusLabel')
  const codeValue = el('pairCodeValue')
  const countdown = el('pairCountdown')

  pairBtn.disabled = true
  statusBox.classList.remove('hidden')
  statusLabel.textContent = tr('pairProbing')
  codeValue.textContent = '……'
  countdown.textContent = ''

  const session = createPairingSession({
    savedEndpoint: el('endpointInput').value.trim() || state.config.endpoint,
    clientName: 'Weft Clipper',
    clientKind: 'clipper',
    scopes: DEFAULT_CLIPPER_SCOPES,
    onStateChange: (snap) => {
      if (snap.phase === 'probing') {
        statusLabel.textContent = tr('pairProbing')
        codeValue.textContent = '……'
        countdown.textContent = ''
      } else if (snap.phase === 'awaiting_approval') {
        statusLabel.textContent = tr('pairCodeLabel')
        codeValue.textContent = snap.code || '------'
        countdown.textContent = tr('pairWaitingHint', { seconds: snap.remainingSeconds || 0 })
      }
    },
  })
  state.pairingSession = session

  const finalState = await session.run()
  pairBtn.disabled = false
  state.pairingSession = null

  if (finalState.phase === 'approved' && finalState.token) {
    statusBox.classList.add('hidden')
    state.config = await saveConfig({
      endpoint: finalState.endpoint,
      token: finalState.token,
      pairedClientId: finalState.clientId || '',
      pairedClientName: finalState.client?.name || 'Weft Clipper',
      pairedScopes: finalState.client?.scopes || DEFAULT_CLIPPER_SCOPES,
    })
    el('endpointInput').value = state.config.endpoint
    el('tokenInput').value = state.config.token
    renderPairingBadge()
    await refreshHealthAndFolders()
    showSuccess(tr('pairApproved'), state.config.endpoint, '')
    setSettingsOpen(false)
    return
  }

  statusBox.classList.add('hidden')
  if (finalState.phase === 'cancelled') return
  if (finalState.phase === 'denied') {
    showError({ status: 403, message: tr('pairDenied') }, startOneClickPairing)
    return
  }
  if (finalState.phase === 'expired' || finalState.phase === 'claimed') {
    showError({ status: 410, message: tr('pairExpired') }, startOneClickPairing)
    return
  }
  showError(finalState.error || { status: 0, message: tr('pairFailed') }, startOneClickPairing)
}

function renderMarkdownStats() {
  const strip = el('mdStatsStrip')
  const txt = el('mdStatsText')
  const previewBtn = el('toggleMdPreviewBtn')

  if (state.pageFormat !== 'markdown') {
    strip.classList.add('hidden')
    el('mdPreviewBox').classList.add('hidden')
    return
  }

  strip.classList.remove('hidden')
  if (state.extractedMarkdown) {
    const stats = summarizeMarkdownStats(state.extractedMarkdown)
    txt.textContent = tr('mdExtractedStats', {
      chars: stats.chars.toLocaleString(),
      headings: stats.headings,
    })
    previewBtn.classList.remove('hidden')
    el('mdPreviewBox').textContent = state.extractedMarkdown.slice(0, 4000)
  } else {
    txt.textContent = tr('mdUnavailable')
    previewBtn.classList.add('hidden')
    el('mdPreviewBox').classList.add('hidden')
  }
}

async function scanActivePageSnapshot() {
  const tab = state.activeTab
  if (!tab?.id) {
    state.pageSnapshot = null
    state.extractedMarkdown = ''
    renderMarkdownStats()
    return
  }
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: collectPageSnapshotInPage,
    })
    const snap = res?.result || null
    state.pageSnapshot = snap
    if (snap?.html) {
      state.extractedMarkdown = htmlToCleanMarkdown(snap.html, {
        baseUrl: snap.url || tab.url || '',
        title: snap.title || tab.title || '',
        includeHeader: false,
      })
    } else {
      state.extractedMarkdown = ''
    }
    if (snap?.selection && !el('noteContentInput').value.trim()) {
      el('noteContentInput').value = snap.selection
      el('noteSelectionBadge').classList.remove('hidden')
    }
  } catch {
    state.pageSnapshot = null
    state.extractedMarkdown = ''
  }
  renderMarkdownStats()
}

function renderScreenshotMeta() {
  const img = el('shotPreviewImg')
  const placeholder = el('shotPlaceholder')
  const metaText = el('shotMetaText')

  if (!state.screenshotDataUrl) {
    img.classList.add('hidden')
    placeholder.classList.remove('hidden')
    metaText.textContent = tr('shotEmpty')
    return
  }

  img.src = state.screenshotDataUrl
  img.classList.remove('hidden')
  placeholder.classList.add('hidden')
  if (state.screenshotMeta) {
    metaText.textContent = tr('shotReadyMeta', state.screenshotMeta)
  }
}

async function captureVisibleViewport() {
  const tab = state.activeTab
  el('shotMetaText').textContent = tr('shotCapturing')
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(tab?.windowId, { format: 'png' })
    state.screenshotDataUrl = dataUrl
    const blob = dataUrlToBlob(dataUrl)
    const kb = Math.max(1, Math.round(blob.size / 1024))

    const img = el('shotPreviewImg')
    img.onload = () => {
      state.screenshotMeta = {
        width: img.naturalWidth || 0,
        height: img.naturalHeight || 0,
        kb,
      }
      renderScreenshotMeta()
    }
    state.screenshotMeta = { width: tab?.width || 0, height: tab?.height || 0, kb }
    renderScreenshotMeta()
  } catch (err) {
    state.screenshotDataUrl = ''
    state.screenshotMeta = null
    renderScreenshotMeta()
    showError(err, captureVisibleViewport)
  }
}

async function triggerRegionCrop() {
  clearFeedback()
  const tab = state.activeTab
  if (!tab?.id) {
    showError(new Error('No active tab'))
    return
  }
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'weft:start-region-crop',
      tabId: tab.id,
    })
    if (res?.ok) {
      window.close()
    } else {
      showError(new Error(res?.error || 'Could not start region crop on this page'))
    }
  } catch (err) {
    showError(err)
  }
}

function renderPickedColorCard() {
  const card = el('pickedColorCard')
  if (!state.pickedColor) {
    card.classList.add('hidden')
    return
  }
  card.classList.remove('hidden')
  el('pickedColorDot').style.backgroundColor = state.pickedColor.hex
  el('pickedColorHex').textContent = state.pickedColor.hex
  el('pickedColorOklch').textContent = state.pickedColor.oklchCss
}

async function triggerPageEyedropper() {
  clearFeedback()
  // Prefer Chromium's native EyeDropper API right inside the popup so the user immediately sees HEX + OKLCH.
  const nativeResult = await pickColorNativeEyeDropper()
  if (nativeResult.supported) {
    if (nativeResult.ok && nativeResult.sample) {
      state.pickedColor = nativeResult.sample
      renderPickedColorCard()
      await chrome.storage.local.set({
        lastPickedColor: {
          ...nativeResult.sample,
          pageUrl: cleanDisplayUrl(state.activeTab?.url || ''),
          pageTitle: String(state.activeTab?.title || '').trim(),
          timestamp: Date.now(),
        },
      })
      void navigator.clipboard?.writeText(nativeResult.sample.hex).catch(() => {})
      el('copyColorHint').textContent = tr('copiedColor', { color: nativeResult.sample.hex })
    }
    return
  }

  // Fallback for browsers without window.EyeDropper: launch canvas pixel sampler overlay on the active tab.
  if (!state.activeTab?.id) return
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'weft:start-canvas-eyedropper',
      tab: state.activeTab,
    })
    if (res?.ok) {
      window.close()
    } else {
      showError(new Error(res?.error || 'Could not launch canvas eyedropper'))
    }
  } catch (err) {
    showError(err)
  }
}

async function savePickedColorSwatch() {
  if (!state.pickedColor) return
  clearFeedback()
  const folderId = el('folderSelect').value || ''
  const tags = parseTagInput(el('tagsInput').value)
  const stage = state.stage || 'spark'
  const payload = buildColorSwatchSparkPayload(state.pickedColor, {
    pageTitle: state.activeTab?.title || '',
    pageUrl: cleanDisplayUrl(state.activeTab?.url || ''),
  })

  setBusy(true)
  try {
    const res = await captureThought(
      state.config,
      {
        title: payload.title,
        content: payload.content,
        kind: 'thought',
        source_type: 'web',
        tool_name: 'weft-clipper',
        tags: [...tags, ...payload.tags],
        stage,
        collection_id: folderId,
        auto_tag: true,
        auto_summarize: false,
      },
      { sourceUrl: payload.sourceUrl, note: payload.note },
    )
    showSuccess(
      tr('savedColorSwatch'),
      `${state.pickedColor.hex} · ${state.pickedColor.oklchCss} (${res?.asset?.id || 'saved'})`,
      '/library',
      'openWeftLibrary',
    )
  } catch (err) {
    showError(err, savePickedColorSwatch)
  } finally {
    setBusy(false)
  }
}

function renderDesignPreview() {
  const badge = el('designModeBadge')
  const swatchGrid = el('designSwatchGrid')
  const fontList = el('designFontList')
  const radiiList = el('designRadiiList')
  const mdPreview = el('designMdPreview')

  swatchGrid.innerHTML = ''
  fontList.innerHTML = ''
  radiiList.innerHTML = ''

  if (!state.designPayload) {
    badge.textContent = tr('designSampling')
    mdPreview.textContent = ''
    return
  }

  const dp = state.designPayload
  badge.textContent = dp.tokens.color_mode === 'dark' ? tr('designModeDark') : tr('designModeLight')

  for (const hex of dp.palette || []) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'swatch-btn'
    btn.title = hex

    const dot = document.createElement('span')
    dot.className = 'swatch-dot'
    dot.style.backgroundColor = hex

    const label = document.createElement('span')
    label.textContent = hex

    btn.appendChild(dot)
    btn.appendChild(label)
    btn.addEventListener('click', () => {
      state.pickedColor = buildColorSample(hex)
      renderPickedColorCard()
      void navigator.clipboard?.writeText(hex).then(() => {
        el('copyColorHint').textContent = tr('copiedColor', { color: hex })
        setTimeout(() => {
          el('copyColorHint').textContent = ''
        }, 1600)
      })
    })
    swatchGrid.appendChild(btn)
  }

  const fonts = dp.fonts?.length ? dp.fonts : [{ name: 'System Sans', stack: dp.tokens.typography.body_font }]
  for (const f of fonts) {
    const chip = document.createElement('span')
    chip.className = 'token-chip'
    chip.textContent = f.name
    chip.title = f.stack
    fontList.appendChild(chip)
  }

  const radii = dp.radii?.length ? dp.radii : Object.values(dp.tokens.shape || {})
  for (const r of radii) {
    const chip = document.createElement('span')
    chip.className = 'token-chip mono'
    chip.textContent = r
    radiiList.appendChild(chip)
  }

  mdPreview.textContent = dp.design_md || ''
}

async function sampleActivePageDesign() {
  const tab = state.activeTab
  state.designPayload = null
  renderDesignPreview()
  if (!tab?.id) {
    showError(new Error('No active tab'), sampleActivePageDesign)
    return
  }
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: collectPageDesignTokensInPage,
    })
    const sample = res?.result
    if (!sample) throw new Error('Could not read computed styles from this page')
    state.designPayload = buildDesignSystemPayload(sample)
    if (!el('designNameInput').value.trim()) {
      el('designNameInput').value = state.designPayload.name
    }
    renderDesignPreview()
  } catch (err) {
    el('designModeBadge').textContent = tr('connOffline')
    showError(err, sampleActivePageDesign)
  }
}

function switchMode(nextMode) {
  state.mode = nextMode
  clearFeedback()
  for (const tabBtn of document.querySelectorAll('.mode-tab')) {
    const active = tabBtn.getAttribute('data-mode') === nextMode
    tabBtn.classList.toggle('active', active)
    tabBtn.setAttribute('aria-selected', String(active))
  }
  for (const modeName of ['page', 'screenshot', 'note', 'design']) {
    el(`panel-${modeName}`).classList.toggle('hidden', modeName !== nextMode)
  }
  updateSubmitLabel()
  void saveConfig({ lastMode: nextMode })

  if (nextMode === 'screenshot' && !state.screenshotDataUrl) {
    void captureVisibleViewport()
  } else if (nextMode === 'design' && !state.designPayload) {
    void sampleActivePageDesign()
  }
}

async function executeSubmit() {
  clearFeedback()
  const folderId = el('folderSelect').value || ''
  const tags = parseTagInput(el('tagsInput').value)
  const stage = state.stage || 'spark'

  if (state.mode === 'page') {
    const url = el('pageUrlInput').value.trim()
    const title = el('pageTitleInput').value.trim() || state.activeTab?.title || hostnameOf(url)
    const note = el('pageNoteInput').value.trim()
    if (!url) {
      showError({ status: 400, message: tr('errUrlRequired') })
      return
    }
    setBusy(true)
    try {
      const sameAsActiveTab = state.activeTab?.url && cleanDisplayUrl(state.activeTab.url) === cleanDisplayUrl(url)
      if (state.pageFormat === 'markdown' && sameAsActiveTab && state.extractedMarkdown) {
        const md = htmlToCleanMarkdown(state.pageSnapshot?.html || '', {
          baseUrl: url,
          title,
          note,
          includeHeader: true,
        })
        const blob = new Blob([md || state.extractedMarkdown], { type: 'text/markdown;charset=utf-8' })
        const res = await ingestAssetFile(state.config, {
          blob,
          filename: deriveFilename(title, 'md', 'web-clip'),
          title,
          note,
          summary: state.pageSnapshot?.description || '',
          language: 'markdown',
          stage,
          sourceType: 'web',
          sourceUrl: cleanDisplayUrl(url),
          sourceLabel: hostnameOf(url),
          tags: [...tags, 'markdown'],
          collectionId: folderId,
        })
        showSuccess(
          tr('savedPageMd') + (res?.deduplicated ? tr('savedDeduplicated') : ''),
          res?.asset?.title || title,
          '/library',
          'openWeftLibrary',
        )
      } else {
        const res = await captureUrl(state.config, {
          url,
          title,
          note,
          html_snapshot: sameAsActiveTab ? state.pageSnapshot?.html || '' : '',
          tags,
          stage,
          collection_id: folderId,
          auto_tag: true,
        })
        showSuccess(
          tr('savedPageUrl') + (res?.deduplicated ? tr('savedDeduplicated') : ''),
          res?.fetch_note || res?.asset?.title || title,
          '/library',
          'openWeftLibrary',
        )
      }
    } catch (err) {
      showError(err, executeSubmit)
    } finally {
      setBusy(false)
    }
    return
  }

  if (state.mode === 'screenshot') {
    if (!state.screenshotDataUrl) {
      showError({ status: 400, message: tr('errScreenshotRequired') }, captureVisibleViewport)
      return
    }
    const pageUrl = cleanDisplayUrl(state.activeTab?.url || '')
    const title = el('shotTitleInput').value.trim() || `${state.activeTab?.title || 'Viewport'} — Screenshot`
    const note = el('shotNoteInput').value.trim()
    setBusy(true)
    try {
      const blob = dataUrlToBlob(state.screenshotDataUrl)
      const res = await ingestAssetFile(state.config, {
        blob,
        filename: deriveFilename(title, 'png', 'weft-screenshot'),
        title,
        note,
        stage,
        sourceType: 'web',
        sourceUrl: pageUrl,
        sourceLabel: hostnameOf(pageUrl),
        tags: [...tags, 'screenshot'],
        collectionId: folderId,
      })
      showSuccess(
        tr('savedScreenshot') + (res?.deduplicated ? tr('savedDeduplicated') : ''),
        res?.asset?.title || title,
        '/library',
        'openWeftLibrary',
      )
    } catch (err) {
      showError(err, executeSubmit)
    } finally {
      setBusy(false)
    }
    return
  }

  if (state.mode === 'note') {
    const rawContent = el('noteContentInput').value.trim()
    if (!rawContent) {
      showError({ status: 400, message: tr('errContentRequired') })
      return
    }
    const attachSource = el('noteAttachSourceChk').checked
    const pageUrl = attachSource ? cleanDisplayUrl(state.activeTab?.url || '') : ''
    const pageTitle = attachSource ? String(state.activeTab?.title || '').trim() : ''
    const title =
      el('noteTitleInput').value.trim() ||
      (pageTitle ? `${pageTitle.slice(0, 52)} — Note` : rawContent.split(/\r?\n/)[0].slice(0, 56))

    setBusy(true)
    try {
      let res
      if (state.noteKind === 'snippet') {
        const content = pageUrl ? `${rawContent}\n\n// Source: ${pageUrl}` : rawContent
        res = await captureSnippet(
          state.config,
          {
            title,
            content,
            language: 'markdown',
            note: pageTitle,
            tags: [...tags, 'snippet'],
            stage,
            collection_id: folderId,
            auto_tag: true,
          },
          { sourceUrl: pageUrl },
        )
      } else {
        const content =
          attachSource && (pageUrl || pageTitle)
            ? buildSelectionSparkMarkdown({ selectionText: '', pageTitle, pageUrl, note: rawContent })
            : rawContent
        res = await captureThought(
          state.config,
          {
            title,
            content,
            kind: state.noteKind,
            source_type: 'web',
            tool_name: 'weft-clipper',
            tags,
            stage,
            collection_id: folderId,
            auto_tag: true,
            auto_summarize: true,
          },
          { sourceUrl: pageUrl, note: pageTitle },
        )
      }
      showSuccess(
        tr('savedNote') + (res?.deduplicated ? tr('savedDeduplicated') : ''),
        res?.asset?.title || title,
        '/library',
        'openWeftLibrary',
      )
    } catch (err) {
      showError(err, executeSubmit)
    } finally {
      setBusy(false)
    }
    return
  }

  if (state.mode === 'design') {
    if (!state.designPayload) {
      showError({ status: 400, message: tr('errDesignRequired') }, sampleActivePageDesign)
      return
    }
    const customName = el('designNameInput').value.trim() || state.designPayload.name
    const alsoSaveVault = el('designAlsoVaultChk').checked
    const payload = {
      ...state.designPayload,
      name: customName,
      design_md: state.designPayload.design_md.replace(/^#\s+.+$/m, `# ${customName}`),
    }

    setBusy(true)
    try {
      const created = await createDesignSystem(state.config, payload)
      if (alsoSaveVault) {
        const pageUrl = cleanDisplayUrl(state.activeTab?.url || '')
        const blob = new Blob([payload.design_md], { type: 'text/markdown;charset=utf-8' })
        await ingestAssetFile(state.config, {
          blob,
          filename: deriveFilename(customName, 'md', 'DESIGN'),
          title: `${customName} (DESIGN.md)`,
          summary: payload.summary,
          language: 'markdown',
          stage,
          sourceType: 'web',
          sourceUrl: pageUrl,
          sourceLabel: hostnameOf(pageUrl),
          tags: [...tags, 'design-system'],
          collectionId: folderId,
        })
      }
      showSuccess(
        alsoSaveVault ? tr('savedDesignAndNote') : tr('savedDesign'),
        created?.name || customName,
        '/prototypes',
        'openWeftPrototypes',
      )
    } catch (err) {
      showError(err, executeSubmit)
    } finally {
      setBusy(false)
    }
  }
}

async function checkRecentBackgroundResult() {
  try {
    const { lastBackgroundResult, lastPickedColor } = await chrome.storage.local.get({
      lastBackgroundResult: null,
      lastPickedColor: null,
    })
    if (lastPickedColor?.hex && Date.now() - (lastPickedColor.timestamp || 0) < 30 * 60 * 1000) {
      state.pickedColor = buildColorSample(lastPickedColor.hex)
      renderPickedColorCard()
    }
    if (!lastBackgroundResult || !lastBackgroundResult.timestamp) return
    if (Date.now() - lastBackgroundResult.timestamp > 5 * 60 * 1000) return
    const banner = el('bgBanner')
    banner.className = lastBackgroundResult.ok ? 'bg-banner' : 'bg-banner err'
    el('bgBannerText').textContent =
      tr('bgLastPrefix') +
      (lastBackgroundResult.ok
        ? lastBackgroundResult.title
        : `${lastBackgroundResult.title} — ${lastBackgroundResult.detail || ''}`)
    banner.classList.remove('hidden')
  } catch {
    // ignore
  }
}

function bindEvents() {
  el('connPill').addEventListener('click', () => {
    if (!state.online) {
      setSettingsOpen(true)
    }
    void refreshHealthAndFolders()
  })

  el('langToggle').addEventListener('click', async () => {
    const nextLocale = state.config.locale === 'zh-CN' ? 'en' : 'zh-CN'
    state.config = await saveConfig({ locale: nextLocale })
    applyLocale()
  })

  el('settingsToggle').addEventListener('click', () => {
    const isClosed = el('settingsPanel').classList.contains('hidden')
    setSettingsOpen(isClosed)
  })

  el('pairConnectBtn').addEventListener('click', () => {
    void startOneClickPairing()
  })

  el('pairCancelBtn').addEventListener('click', () => {
    state.pairingSession?.cancel()
    state.pairingSession = null
    el('pairStatusBox').classList.add('hidden')
    el('pairConnectBtn').disabled = false
  })

  el('manualCfgToggle').addEventListener('click', () => {
    const fields = el('manualCfgFields')
    const nowHidden = fields.classList.toggle('hidden')
    el('manualCfgToggle').textContent = tr(nowHidden ? 'pairManualShow' : 'pairManualHide')
  })

  el('toggleTokenBtn').addEventListener('click', () => {
    const input = el('tokenInput')
    const show = input.type === 'password'
    input.type = show ? 'text' : 'password'
    el('toggleTokenBtn').textContent = tr(show ? 'tokenHide' : 'tokenShow')
  })

  el('saveCfgBtn').addEventListener('click', async () => {
    clearFeedback()
    const endpoint = el('endpointInput').value.trim() || DEFAULT_ENDPOINT
    const token = el('tokenInput').value.trim()
    state.config = await saveConfig({ endpoint, token })
    const ok = await refreshHealthAndFolders()
    if (ok && state.health) {
      showSuccess(
        tr('settingsSavedOk', {
          version: state.health.version || '0.2.0',
          count: state.health.indexed_assets ?? 0,
        }),
        state.config.endpoint,
        '',
      )
      setSettingsOpen(false)
    } else {
      showError(
        { status: 0, message: 'Failed to fetch', endpoint: state.config.endpoint },
        refreshHealthAndFolders,
      )
    }
  })

  el('hoverEnableChk').addEventListener('change', async () => {
    state.config = await saveConfig({ hoverSaveEnabled: el('hoverEnableChk').checked })
    renderHoverControls()
  })

  el('hoverMuteCurrentBtn').addEventListener('click', async () => {
    const domain = activePageDomain()
    if (!domain) return
    const next = toggleMutedDomainRules(state.config.hoverMutedDomains || [], domain)
    state.config = await saveConfig({ hoverMutedDomains: next })
    renderHoverControls()
  })

  el('bgBannerClose').addEventListener('click', () => {
    el('bgBanner').classList.add('hidden')
    void chrome.storage.local.remove('lastBackgroundResult')
  })

  for (const tabBtn of document.querySelectorAll('.mode-tab')) {
    tabBtn.addEventListener('click', () => {
      switchMode(tabBtn.getAttribute('data-mode') || 'page')
    })
  }

  for (const fmtBtn of document.querySelectorAll('[data-page-fmt]')) {
    fmtBtn.addEventListener('click', () => {
      state.pageFormat = fmtBtn.getAttribute('data-page-fmt') || 'markdown'
      for (const b of document.querySelectorAll('[data-page-fmt]')) {
        b.classList.toggle('active', b === fmtBtn)
      }
      renderMarkdownStats()
      updateSubmitLabel()
    })
  }

  el('toggleMdPreviewBtn').addEventListener('click', () => {
    const box = el('mdPreviewBox')
    const nowHidden = box.classList.toggle('hidden')
    el('toggleMdPreviewBtn').textContent = tr(nowHidden ? 'mdPreviewShow' : 'mdPreviewHide')
  })

  el('rescanPageBtn').addEventListener('click', () => {
    void scanActivePageSnapshot()
  })

  el('retakeShotBtn').addEventListener('click', () => {
    clearFeedback()
    void captureVisibleViewport()
  })

  el('regionCropBtn').addEventListener('click', () => {
    void triggerRegionCrop()
  })

  el('pickColorBtn').addEventListener('click', () => {
    void triggerPageEyedropper()
  })

  el('copyPickedHexBtn').addEventListener('click', () => {
    if (!state.pickedColor) return
    void navigator.clipboard?.writeText(state.pickedColor.hex).then(() => {
      el('copyColorHint').textContent = tr('copiedColor', { color: state.pickedColor.hex })
    })
  })

  el('copyPickedOklchBtn').addEventListener('click', () => {
    if (!state.pickedColor) return
    void navigator.clipboard?.writeText(state.pickedColor.oklchCss).then(() => {
      el('copyColorHint').textContent = tr('copiedColor', { color: state.pickedColor.oklchCss })
    })
  })

  el('savePickedSwatchBtn').addEventListener('click', () => {
    void savePickedColorSwatch()
  })

  for (const kindBtn of document.querySelectorAll('[data-note-kind]')) {
    kindBtn.addEventListener('click', () => {
      state.noteKind = kindBtn.getAttribute('data-note-kind') || 'thought'
      for (const b of document.querySelectorAll('[data-note-kind]')) {
        b.classList.toggle('active', b === kindBtn)
      }
      el('noteContentInput').classList.toggle('mono', state.noteKind === 'snippet')
    })
  }

  el('resampleDesignBtn').addEventListener('click', () => {
    clearFeedback()
    el('designNameInput').value = ''
    void sampleActivePageDesign()
  })

  el('toggleDesignMdBtn').addEventListener('click', () => {
    el('designMdPreview').classList.toggle('hidden')
  })

  el('folderSelect').addEventListener('change', () => {
    const nextFolder = el('folderSelect').value || ''
    state.config.defaultFolderId = nextFolder
    void saveConfig({ defaultFolderId: nextFolder })
  })

  el('refreshFoldersBtn').addEventListener('click', () => {
    void refreshHealthAndFolders()
  })

  for (const stageBtn of document.querySelectorAll('.stage-btn')) {
    stageBtn.addEventListener('click', () => {
      const stage = stageBtn.getAttribute('data-stage') || 'spark'
      setStage(stage)
      state.config.defaultStage = stage
      void saveConfig({ defaultStage: stage })
    })
  }

  el('tagsInput').addEventListener('input', syncTagChipsFromInput)

  for (const chip of document.querySelectorAll('.tag-chip')) {
    chip.addEventListener('click', () => {
      const tag = chip.getAttribute('data-tag') || ''
      el('tagsInput').value = toggleTagInInput(el('tagsInput').value, tag)
      syncTagChipsFromInput()
    })
  }

  el('submitBtn').addEventListener('click', () => {
    void executeSubmit()
  })

  document.addEventListener('keydown', (ev) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter' && !state.busy) {
      ev.preventDefault()
      void executeSubmit()
    }
  })

  window.addEventListener('unload', () => {
    state.pairingSession?.cancel()
  })
}

async function init() {
  bindEvents()
  state.config = await loadConfig()
  el('endpointInput').value = state.config.endpoint
  el('tokenInput').value = state.config.token
  setStage(state.config.defaultStage || 'spark')
  syncTagChipsFromInput()

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  state.activeTab = tab || null
  if (tab) {
    el('pageTitleInput').value = tab.title || ''
    el('pageUrlInput').value = cleanDisplayUrl(tab.url || '')
    el('shotTitleInput').value = tab.title ? `${tab.title} — Screenshot` : 'Viewport Screenshot'
  }

  applyLocale()

  const initialMode = ['page', 'screenshot', 'note', 'design'].includes(state.config.lastMode)
    ? state.config.lastMode
    : 'page'
  switchMode(initialMode)

  await Promise.all([
    refreshHealthAndFolders(),
    scanActivePageSnapshot(),
    checkRecentBackgroundResult(),
  ])
}

void init()
