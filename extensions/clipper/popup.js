// The window of the extension: 网页 · 截图 · 记一笔 · 取色, then where it goes, then one button.
// What it shows is decided here; what is sent is made by api.js and extractor.js.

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
  normalizeEndpoint,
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
} from './extractor.js'
import { t } from './i18n.js'

const el = (id) => document.getElementById(id)

const MODES = ['page', 'screenshot', 'note', 'design']
const STAGE_WORDS = { spark: 'stageSpark', curated: 'stageCurated', building: 'stageBuilding', realized: 'stageRealized' }
/** What a thing is for. The library keeps these as tags; the window only ever says the words. */
const USE_WORDS = { 'jev:go': 'useGo', 'jev:evidence': 'useEvidence', 'jev:value': 'useValue', 'jev:incubate': 'useLater' }
/** Tags the extension sets by itself. Nobody wants to be offered them. */
const MACHINE_TAGS = new Set(['clipper', 'markdown', 'screenshot', 'web-image', 'hover-save', 'region-crop', 'highlight', 'snippet', 'swatch'])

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
  /** 'checking' | 'ok' | 'readonly' | 'unpaired' | 'offline' */
  connection: 'checking',
  health: null,
  activeTab: null,
  mode: 'page',
  pageFormat: 'markdown',
  noteKind: 'thought',
  stage: 'spark',
  tags: ['clipper'],
  uses: new Set(),
  suggested: [],
  folders: [],
  folderIndex: 0,
  pageSnapshot: null,
  pageRead: false,
  extractedMarkdown: '',
  screenshotDataUrl: '',
  screenshotFailed: false,
  designPayload: null,
  designTitle: '',
  designFailed: false,
  pickedColor: null,
  pairingSession: null,
  banner: null,
  /** What the foot says, instead of the button or above it. */
  result: null,
  /** The save that found no way in, to be made again once there is one. */
  again: null,
  settingsOpen: false,
  busy: false,
  /** Names the window wrote itself: rewritten on a change of language unless they were edited. */
  autoShotTitle: '',
  autoDesignName: '',
}

function tr(key, vars) {
  return t(state.config.locale, key, vars)
}

// Keep a normal article anchor, never the sign-in data of the tab.
export function clipSource(raw) {
  try {
    const url = new URL(cleanDisplayUrl(raw))
    if (!['https:', 'http:'].includes(url.protocol)) return ''
    url.username = url.password = ''
    const privateQuery = /^(?:(?:access|refresh|id|session|auth)[_-]?)?token$|^(?:code|passcode|password|key|api[_-]?key|signature|sig|auth|session|x-amz-signature)$/i
    for (const key of [...url.searchParams.keys()]) if (privateQuery.test(key)) url.searchParams.delete(key)
    if (url.hash.includes('=')) url.hash = ''
    return url.href
  } catch {
    return ''
  }
}

export function clipPageFormat(mode, url, tabUrl, snapshot, markdown) {
  return mode === 'markdown' && !!markdown && !!clipSource(url) &&
    clipSource(url) === clipSource(tabUrl) && clipSource(url) === clipSource(snapshot?.url)
}

function applyAppearance(choice) {
  const theme = ['light', 'dark', 'sage', 'sand', 'midnight'].includes(choice) ? choice : 'system'
  document.documentElement.dataset.theme = theme
  press('[data-look]', (button) => button.dataset.look === theme)
}

/** The label that goes with what is saved. */
function hostnameOf(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '')
  } catch {
    return 'clipper'
  }
}

/** The site as it is shown, or the whole address where it has none. */
function siteOf(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '') || rawUrl
  } catch {
    return rawUrl
  }
}

function activePageDomain() {
  const url = state.activeTab?.url || ''
  if (!/^https?:\/\//i.test(url)) return ''
  return normalizeDomainName(url)
}

function word(label) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'word'
  if (label !== undefined) button.textContent = label
  return button
}

/** A word that goes away when pressed: its text and a cross. */
function removable(text, label, onRemove) {
  const item = document.createElement('li')
  const button = word()
  const name = document.createElement('span')
  name.textContent = text
  const cross = document.createElement('i')
  cross.textContent = '×'
  cross.setAttribute('aria-hidden', 'true')
  button.setAttribute('aria-label', label)
  button.append(name, cross)
  button.addEventListener('click', onRemove)
  item.append(button)
  return item
}

function press(selector, isOn) {
  for (const node of document.querySelectorAll(selector)) node.setAttribute('aria-pressed', String(isOn(node)))
}

/* ── Language ─────────────────────────────────────────────────────────── */

function applyLocale() {
  document.documentElement.lang = state.config.locale === 'zh-CN' ? 'zh-CN' : 'en'
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = tr(node.dataset.i18n)
  for (const node of document.querySelectorAll('[data-i18n-placeholder]')) node.setAttribute('placeholder', tr(node.dataset.i18nPlaceholder))
  for (const node of document.querySelectorAll('[data-i18n-label]')) node.setAttribute('aria-label', tr(node.dataset.i18nLabel))
  for (const node of document.querySelectorAll('[data-i18n-title]')) node.setAttribute('title', tr(node.dataset.i18nTitle))
  for (const node of document.querySelectorAll('[data-i18n-alt]')) node.setAttribute('alt', tr(node.dataset.i18nAlt))
  press('[data-locale]', (node) => node.dataset.locale === state.config.locale)
  renameAutomatic()
  renderPageAbout()
  renderShot()
  renderNote()
  renderPicked()
  renderDesign()
  renderFolders()
  renderTags()
  renderChoices()
  renderSettings()
  renderBanner()
  renderFoot()
}

function renameAutomatic() {
  const shot = el('shotTitleInput')
  const shotTitle = state.activeTab?.title ? `${state.activeTab.title} — ${tr('shotSuffix')}` : tr('shotSuffix')
  if (shot.value === state.autoShotTitle) shot.value = shotTitle
  state.autoShotTitle = shotTitle

  if (!state.designPayload) return
  const name = el('designNameInput')
  const designName = tr('designDefaultName', { title: state.designTitle })
  if (!name.value || name.value === state.autoDesignName) name.value = designName
  state.autoDesignName = designName
}

/* ── The four views ───────────────────────────────────────────────────── */

function showPanels() {
  const open = state.settingsOpen
  el('panel-page').hidden = open || state.mode !== 'page'
  el('panel-screenshot').hidden = open || state.mode !== 'screenshot'
  el('panel-note').hidden = open || state.mode !== 'note'
  el('panel-design').hidden = open || state.mode !== 'design'
  el('orgCard').hidden = open
  el('formatLine').hidden = state.mode !== 'page'
  el('settingsPanel').hidden = !open
}

function switchMode(mode, { focus = false, remember = true } = {}) {
  if (state.busy) return
  closeFolders()
  el('tokenInput').type = 'password'
  state.mode = mode
  state.result = null
  state.again = null
  state.settingsOpen = false
  document.body.removeAttribute('data-settings')
  el('settingsToggle').setAttribute('aria-expanded', 'false')
  for (const tab of document.querySelectorAll('.tab')) {
    const on = tab.dataset.mode === mode
    tab.setAttribute('aria-selected', String(on))
    tab.tabIndex = on ? 0 : -1
    if (on && focus) tab.focus()
  }
  showPanels()
  el('content').scrollTop = 0
  renderBanner()
  renderFoot()
  if (remember) void saveConfig({ lastMode: mode })

  if (mode === 'screenshot' && !state.screenshotDataUrl) void captureVisibleViewport()
  else if (mode === 'design' && !state.designPayload) void sampleActivePageDesign()
}

function setSettingsOpen(open) {
  if (state.busy) return
  closeFolders()
  el('tokenInput').type = 'password'
  state.settingsOpen = open
  document.body.toggleAttribute('data-settings', open)
  el('settingsToggle').setAttribute('aria-expanded', String(open))
  showPanels()
  el('content').scrollTop = 0
  renderSettings()
  renderBanner()
  renderFoot()
}

/* ── The page ─────────────────────────────────────────────────────────── */

function renderPageAbout() {
  const url = el('pageUrlInput').value.trim()
  el('pageSiteBtn').textContent = url ? siteOf(url) : tr('urlLabel')
  const asText = state.pageFormat === 'markdown'
  const matches = clipPageFormat(state.pageFormat, url, state.activeTab?.url, state.pageSnapshot, state.extractedMarkdown)
  const chars = matches ? summarizeMarkdownStats(state.extractedMarkdown).chars : 0
  el('mdStatsText').textContent = !asText || !state.pageRead ? '' : chars ? tr('factChars', { chars: chars.toLocaleString(state.config.locale) }) : tr('factNoText')

  const box = el('mdPreviewBox')
  const toggle = el('toggleMdPreviewBtn')
  toggle.hidden = !asText || !chars
  if (toggle.hidden) box.hidden = true
  box.textContent = matches ? state.extractedMarkdown.slice(0, 4000) : ''
  toggle.textContent = tr(box.hidden ? 'mdPreviewShow' : 'mdPreviewHide')
  toggle.setAttribute('aria-expanded', String(!box.hidden))
}

async function scanActivePage() {
  const tab = state.activeTab
  try {
    if (!tab?.id) return
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectPageSnapshotInPage })
    const snap = res?.result || null
    state.pageSnapshot = snap
    state.extractedMarkdown = snap?.html
      ? htmlToCleanMarkdown(snap.html, { baseUrl: clipSource(snap.url || tab.url), title: snap.title || tab.title || '', includeHeader: false })
      : ''
    if (snap?.selection && !el('noteContentInput').value.trim()) {
      el('noteContentInput').value = snap.selection
      el('noteSelectionBadge').hidden = false
      renderNote()
    }
  } catch {
    state.pageSnapshot = null
    state.extractedMarkdown = ''
  } finally {
    state.pageRead = true
    renderPageAbout()
    renderFoot()
  }
}

/** The picture the page names for itself, read from the same document. Left out when it does not load. */
async function readPagePicture() {
  const tab = state.activeTab
  if (!tab?.id) return
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      // Reuse a picture the page already loaded. Opening the popup must not contact another host.
      func: () => {
        const meta = document.querySelector('meta[property="og:image"], meta[property="og:image:url"], meta[name="twitter:image"]')?.getAttribute('content')
        if (!meta) return ''
        const src = new URL(meta, document.baseURI).href
        const image = Array.from(document.images).find((img) => img.complete && img.naturalWidth && img.currentSrc === src)
        if (!image) return ''
        const canvas = document.createElement('canvas')
        const scale = Math.min(1, 720 / image.naturalWidth, 480 / image.naturalHeight)
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
        try { return canvas.toDataURL('image/jpeg', 0.86) } catch { return '' }
      },
    })
    const address = res?.result
    if (!address?.startsWith('data:image/jpeg;base64,')) return
    const picture = el('pagePicture')
    picture.addEventListener('load', () => { picture.hidden = false }, { once: true })
    picture.addEventListener('error', () => { picture.hidden = true }, { once: true })
    picture.src = address
  } catch {
    // A page that cannot be read has no picture here.
  }
}

/* ── The screenshot ───────────────────────────────────────────────────── */

function renderShot() {
  const picture = el('shotPreviewImg')
  const empty = el('shotPlaceholder')
  picture.hidden = !state.screenshotDataUrl
  if (state.screenshotDataUrl) picture.src = state.screenshotDataUrl
  empty.hidden = Boolean(state.screenshotDataUrl)
  empty.textContent = tr(state.screenshotFailed ? 'shotEmpty' : 'shotCapturing')
}

/** Something could not be done to the page itself: say why, above all for the pages no extension may touch. */
function explain(err, otherwise) {
  const failure = formatClipperError(err, state.config.locale, { endpoint: state.config.endpoint })
  if (failure.code === 'restricted_page') state.result = { bad: true, title: failure.title, detail: failure.detail }
  else if (otherwise) state.result = { bad: true, title: otherwise }
  else return
  renderFoot()
}

async function captureVisibleViewport() {
  state.screenshotFailed = false
  renderShot()
  try {
    state.screenshotDataUrl = await chrome.tabs.captureVisibleTab(state.activeTab?.windowId, { format: 'png' })
  } catch (err) {
    state.screenshotDataUrl = ''
    state.screenshotFailed = true
    explain(err)
  }
  renderShot()
}

async function triggerRegionCrop() {
  clearResult()
  try {
    const res = await chrome.runtime.sendMessage({ type: 'weft:start-region-crop', tabId: state.activeTab?.id })
    if (res?.ok) window.close()
    else explain(new Error(res?.error || ''), tr('errCannotCrop'))
  } catch (err) {
    explain(err, tr('errCannotCrop'))
  }
}

/* ── Writing something down ───────────────────────────────────────────── */

function renderNote() {
  const content = el('noteContentInput')
  content.dataset.kind = state.noteKind
  el('noteTitleInput').hidden = !content.value.trim()
  press('[data-note-kind]', (node) => node.dataset.noteKind === state.noteKind)
}

/* ── Colours and style ────────────────────────────────────────────────── */

let copiedTimer = 0

function copy(value) {
  void navigator.clipboard?.writeText(value).then(() => {
    el('copyColorHint').textContent = tr('copiedColor', { color: value })
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { el('copyColorHint').textContent = '' }, 2000)
  }, () => {})
}

function renderPicked() {
  const colour = state.pickedColor
  el('pickedColorCard').hidden = !colour
  el('savePickedSwatchBtn').hidden = !colour
  if (!colour) return
  el('pickedColorDot').style.backgroundColor = colour.hex
  el('pickedColorHex').textContent = colour.hex
  el('pickedColorOklch').textContent = colour.oklchCss
  el('pickedColorRgb').textContent = colour.rgbCss
  for (const [button, value] of [[el('copyPickedHexBtn'), colour.hex], [el('copyPickedOklchBtn'), colour.oklchCss], [el('copyPickedRgbBtn'), colour.rgbCss]]) {
    button.title = tr('copyCode', { code: value })
    button.setAttribute('aria-label', button.title)
  }
}

function plate(hex) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'plate'
  button.title = tr('copyCode', { code: hex })
  button.setAttribute('aria-label', button.title)
  const colour = document.createElement('i')
  colour.style.backgroundColor = hex
  const code = document.createElement('code')
  code.textContent = hex
  button.append(colour, code)
  button.addEventListener('click', () => {
    state.pickedColor = buildColorSample(hex)
    renderPicked()
    copy(hex)
  })
  return button
}

function renderDesign() {
  const design = state.designPayload
  el('designModeBadge').textContent = design ? '' : tr(state.designFailed ? 'designUnread' : 'designSampling')
  el('designDetails').hidden = !design
  el('designSwatchGrid').replaceChildren(...(design?.palette || []).map(plate))

  const fonts = !design ? [] : design.fonts?.length ? design.fonts : [{ name: tr('designSystemFont'), stack: design.tokens.typography.body_font }]
  el('designFontList').replaceChildren(...fonts.map((font) => {
    const item = document.createElement('li')
    const name = document.createElement('b')
    name.textContent = font.name
    name.style.fontFamily = font.stack
    item.title = font.stack
    item.append(name)
    return item
  }))

  const radii = !design ? [] : design.radii?.length ? design.radii : Object.values(design.tokens.shape || {})
  el('designRadiiList').replaceChildren(...radii.map((radius) => {
    const item = document.createElement('li')
    const shape = document.createElement('i')
    shape.style.borderRadius = radius
    const size = document.createElement('code')
    size.textContent = radius
    item.append(shape, size)
    return item
  }))

  const draft = el('designMdPreview')
  draft.textContent = design?.design_md || ''
  el('toggleDesignMdBtn').textContent = tr(draft.hidden ? 'designPreviewShow' : 'designPreviewHide')
  el('toggleDesignMdBtn').setAttribute('aria-expanded', String(!draft.hidden))
}

async function sampleActivePageDesign() {
  const tab = state.activeTab
  state.designPayload = null
  state.designFailed = false
  renderDesign()
  try {
    if (!tab?.id) throw new Error(tr('errNoTab'))
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectPageDesignTokensInPage })
    if (!res?.result) throw new Error(tr('designUnread'))
    state.designPayload = buildDesignSystemPayload({ ...res.result, url: clipSource(res.result.url) })
    state.designTitle = String(res.result.title || tab.title || tr('tabPage')).trim().slice(0, 42)
    renameAutomatic()
  } catch (err) {
    state.designFailed = true
    explain(err)
  }
  renderDesign()
}

async function triggerPageEyedropper() {
  clearResult()
  // The browser's own eyedropper first: the colour is there as soon as it is picked.
  const native = await pickColorNativeEyeDropper()
  if (native.supported) {
    if (!native.ok || !native.sample) return
    state.pickedColor = native.sample
    renderPicked()
    await chrome.storage.local.set({
      lastPickedColor: {
        ...native.sample,
        pageUrl: clipSource(state.activeTab?.url),
        pageTitle: String(state.activeTab?.title || '').trim(),
        timestamp: Date.now(),
      },
    })
    copy(native.sample.hex)
    return
  }
  // Without it, a magnifier is drawn over the page itself.
  try {
    const res = await chrome.runtime.sendMessage({ type: 'weft:start-canvas-eyedropper', tab: state.activeTab })
    if (res?.ok) window.close()
    else explain(new Error(res?.error || ''), tr('errCannotPick'))
  } catch (err) {
    explain(err, tr('errCannotPick'))
  }
}

/* ── Where it goes ────────────────────────────────────────────────────── */

function closeFolders() {
  el('folderOptions').hidden = true
  el('folderSelect').setAttribute('aria-expanded', 'false')
  el('folderSelect').removeAttribute('aria-activedescendant')
}

function focusFolder(index) {
  const list = el('folderOptions')
  const trigger = el('folderSelect')
  if (!list.children.length) return
  state.folderIndex = Math.min(list.children.length - 1, Math.max(0, index))
  list.hidden = false
  trigger.setAttribute('aria-expanded', 'true')
  const current = list.children[state.folderIndex]
  list.querySelector('[data-current]')?.removeAttribute('data-current')
  current.toggleAttribute('data-current', true)
  trigger.setAttribute('aria-activedescendant', current.id)
  current.scrollIntoView({ block: 'nearest' })
}

function chooseFolder(index) {
  const trigger = el('folderSelect')
  const option = el('folderOptions').children[index]
  if (!option) return
  trigger.value = option.dataset.folder
  trigger.textContent = option.textContent
  closeFolders()
  trigger.focus()
  trigger.dispatchEvent(new Event('change', { bubbles: true }))
}

function renderFolders() {
  const trigger = el('folderSelect')
  const entries = [{ id: '', pathLabel: tr('folderRoot') }, ...buildFolderHierarchy(state.folders)]
  const current = entries.find((folder) => folder.id === state.config.defaultFolderId) || entries[0]
  trigger.value = current.id
  trigger.textContent = current.pathLabel
  closeFolders()
  el('folderOptions').replaceChildren(...entries.map(({ id, pathLabel }, index) => {
    const option = document.createElement('li')
    option.id = 'folder-option-' + index
    option.dataset.folder = id
    option.textContent = pathLabel
    option.setAttribute('role', 'option')
    option.setAttribute('aria-selected', String(current.id === id))
    option.addEventListener('mousedown', (event) => event.preventDefault())
    option.addEventListener('click', () => chooseFolder(index))
    return option
  }))
}

export function nextFolder(key, index, length) {
  switch (key) {
    case 'Home': return 0
    case 'End': return length - 1
    case 'ArrowDown': return Math.min(index + 1, length - 1)
    case 'ArrowUp': return Math.max(0, index - 1)
    default: return null
  }
}

function bindFolders() {
  const trigger = el('folderSelect')
  const list = el('folderOptions')
  const selected = () => Array.from(list.children).findIndex((node) => node.dataset.folder === trigger.value)
  on(trigger, 'click', () => list.hidden ? focusFolder(selected()) : closeFolders())
  on(trigger, 'blur', closeFolders)
  on(trigger, 'keydown', (event) => {
    if (composing(event) || event.metaKey || event.ctrlKey) return
    const key = event.key
    const next = nextFolder(key, list.hidden ? selected() : state.folderIndex, list.children.length)
    if (next !== null) focusFolder(next)
    else if (!list.hidden && (key === 'Enter' || key === ' ')) chooseFolder(state.folderIndex)
    else if (key === 'Escape' && !list.hidden) closeFolders()
    else return
    event.preventDefault()
    event.stopPropagation()
  })
}

function renderTags() {
  el('tagList').replaceChildren(...state.tags.map((tag) => removable(tag, tr('tagRemove', { tag }), () => {
    state.tags = state.tags.filter((other) => other !== tag)
    choicesChanged()
    el('tagsInput').focus()
  })))

  const offered = state.suggested.filter((tag) => !state.tags.includes(tag)).slice(0, 6)
  el('tagSuggestions').hidden = offered.length === 0
  el('tagSuggestions').replaceChildren(...offered.map((tag) => {
    const button = word(tag)
    button.setAttribute('aria-label', tr('tagAdd', { tag }))
    button.addEventListener('click', () => addTags(tag))
    return button
  }))
}

function renderChoices() {
  press('[data-page-fmt]', (node) => node.dataset.pageFmt === state.pageFormat)
  press('[data-stage]', (node) => node.dataset.stage === state.stage)
  press('[data-use]', (node) => state.uses.has(node.dataset.use))
  // Behind 更多 nothing is hidden from the eye: the closed line says what is chosen.
  el('moreSummary').textContent = [tr(STAGE_WORDS[state.stage] || 'stageSpark'), ...state.tags, ...[...state.uses].map((tag) => tr(USE_WORDS[tag]))].join(' · ')
}

function choicesChanged() {
  renderTags()
  renderChoices()
  clearResult()
}

function addTags(raw) {
  for (const tag of parseTagInput(raw)) {
    if (Object.hasOwn(USE_WORDS, tag)) state.uses.add(tag)
    else if (!state.tags.includes(tag)) state.tags.push(tag)
  }
  choicesChanged()
}

function commitTagEntry() {
  const entry = el('tagsInput')
  const typed = entry.value
  if (!typed.trim()) return
  entry.value = ''
  addTags(typed)
}

async function readTopTags(config) {
  try {
    const headers = config.token ? { 'X-Weft-Token': config.token } : {}
    const res = await fetch(`${normalizeEndpoint(config.endpoint)}/api/v1/tags`, { headers, signal: AbortSignal.timeout(5000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    return (data.items || [])
      .filter((tag) => tag.ns === 'tag' && tag.count > 0 && !MACHINE_TAGS.has(tag.value))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
      .map((tag) => tag.value)
  } catch {
    return []
  }
}

let connectionRequest = 0
async function refreshConnection() {
  const seq = ++connectionRequest
  const config = state.config
  state.connection = 'checking'
  state.health = null
  state.folders = []
  state.suggested = []
  renderFoot()
  renderTags()
  renderFolders()
  try {
    const health = await probeHealth(config.endpoint, config.token)
    if (seq !== connectionRequest) return
    if (health?.ok) {
      const [folders, suggested] = await Promise.all([listFolders(config).catch(() => []), readTopTags(config)])
      if (seq !== connectionRequest) return
      state.folders = folders
      state.suggested = suggested
    }
    state.health = health
    state.connection = !health?.ok ? 'offline' : health.mode === 'ro' ? 'readonly' : 'ok'
  } catch (err) {
    if (seq !== connectionRequest) return
    state.connection = err?.status === 401 || err?.status === 403 ? 'unpaired' : 'offline'
  }
  renderFolders()
  renderTags()
  renderSettings()
  renderFoot()
}

async function retryConnection() {
  const again = state.again
  state.again = null
  state.result = null
  await refreshConnection()
  if (again && state.connection === 'ok') await again()
}

/* ── The foot ─────────────────────────────────────────────────────────── */

/** The one sentence that stands where the button was, when nothing can be saved. */
function connectionView() {
  const retry = { label: tr('retryBtn'), run: retryConnection }
  const settings = (label) => ({ label, run: () => setSettingsOpen(true) })
  if (state.connection === 'offline') return { title: tr('connectionOffline'), instead: true, actions: [retry, settings(tr('settings'))] }
  if (state.connection === 'readonly') return { title: tr('connectionReadOnly'), instead: true, actions: [retry] }
  if (state.connection === 'unpaired') return { title: tr('connectionUnpaired'), instead: true, actions: [settings(tr('goPair')), retry] }
  return null
}

function renderFoot() {
  el('foot').hidden = state.settingsOpen
  const view = state.result || connectionView()
  const box = el('feedbackBox')
  box.hidden = !view
  box.toggleAttribute('data-bad', Boolean(view?.bad))
  el('feedbackTitle').textContent = view?.title || ''
  el('feedbackDetail').textContent = view?.detail || ''
  el('feedbackActions').replaceChildren(...(view?.actions || []).map((action) => {
    const button = word(action.label)
    button.addEventListener('click', () => void action.run())
    return button
  }))
  const submitButton = el('submitBtn')
  submitButton.hidden = Boolean(view?.instead)
  submitButton.disabled = !canSubmit()
  el('savePickedSwatchBtn').disabled = state.busy || state.connection !== 'ok'
  submitButton.textContent = tr(state.busy ? 'submitting' : 'submit')
}

function clearResult() {
  state.again = null
  if (!state.result) return
  state.result = null
  renderFoot()
}

/* ── Saving ───────────────────────────────────────────────────────────── */

function chosen() {
  return { folderId: el('folderSelect').value || '', tags: parseTagInput([...state.tags, ...state.uses]), stage: state.stage || 'spark' }
}

function placeName() {
  const folder = state.folders.find((item) => item.id === el('folderSelect').value)
  return folder ? tr('inFolder', { name: folder.name }) : tr('inLibrary')
}

function asAsset(res, fallback) {
  return {
    what: res?.asset?.title || fallback,
    where: placeName(),
    duplicate: Boolean(res?.deduplicated),
    path: res?.asset?.id ? `/library?asset=${encodeURIComponent(res.asset.id)}` : '/library',
  }
}

async function savePage() {
  const { folderId, tags, stage } = chosen()
  const url = clipSource(el('pageUrlInput').value)
  const title = el('pageTitleInput').value.trim() || state.activeTab?.title || hostnameOf(url)
  const note = el('pageNoteInput').value.trim()
  if (clipPageFormat(state.pageFormat, url, state.activeTab?.url, state.pageSnapshot, state.extractedMarkdown)) {
    const markdown = htmlToCleanMarkdown(state.pageSnapshot?.html || '', { baseUrl: url, title, note, includeHeader: true })
    const blob = new Blob([markdown || state.extractedMarkdown], { type: 'text/markdown;charset=utf-8' })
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
    return asAsset(res, title)
  }

  const res = await captureUrl(state.config, {
    url,
    title,
    note,
    tags,
    stage,
    collection_id: folderId,
    auto_tag: true,
  })
  return { ...asAsset(res, title), more: res?.fetch_note || '' }
}

async function saveShot() {
  const { folderId, tags, stage } = chosen()
  const pageUrl = clipSource(state.activeTab?.url)
  const title = el('shotTitleInput').value.trim() || state.autoShotTitle
  const note = el('shotNoteInput').value.trim()
  const res = await ingestAssetFile(state.config, {
    blob: dataUrlToBlob(state.screenshotDataUrl),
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
  return asAsset(res, title)
}

async function saveNote() {
  const { folderId, tags, stage } = chosen()
  const rawContent = el('noteContentInput').value.trim()
  const attachSource = el('noteAttachSourceChk').checked
  const pageUrl = attachSource ? clipSource(state.activeTab?.url) : ''
  const pageTitle = attachSource ? String(state.activeTab?.title || '').trim() : ''
  const title =
    el('noteTitleInput').value.trim() ||
    (pageTitle ? `${pageTitle.slice(0, 52)} — ${tr('noteSuffix')}` : rawContent.split(/\r?\n/)[0].slice(0, 56))

  if (state.noteKind === 'snippet') {
    const content = pageUrl ? `${rawContent}\n\n// Source: ${pageUrl}` : rawContent
    const res = await captureSnippet(
      state.config,
      { title, content, language: 'markdown', note: pageTitle, tags: [...tags, 'snippet'], stage, collection_id: folderId, auto_tag: true },
      { sourceUrl: pageUrl },
    )
    return asAsset(res, title)
  }

  const content =
    attachSource && (pageUrl || pageTitle)
      ? buildSelectionSparkMarkdown({ selectionText: '', pageTitle, pageUrl, note: rawContent })
      : rawContent
  const res = await captureThought(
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
  return asAsset(res, title)
}

async function saveDesign() {
  const { folderId, tags, stage } = chosen()
  const name = el('designNameInput').value.trim() || state.autoDesignName || state.designPayload.name
  const keepCopy = el('designAlsoVaultChk').checked
  const payload = {
    ...state.designPayload,
    name,
    design_md: state.designPayload.design_md.replace(/^#\s+.+$/m, `# ${name}`),
  }
  const created = await createDesignSystem(state.config, payload)
  if (keepCopy) {
    const pageUrl = clipSource(state.activeTab?.url)
    try {
      await ingestAssetFile(state.config, {
        blob: new Blob([payload.design_md], { type: 'text/markdown;charset=utf-8' }),
        filename: deriveFilename(name, 'md', 'DESIGN'),
        title: `${name} (DESIGN.md)`,
        summary: payload.summary,
        language: 'markdown',
        stage,
        sourceType: 'web',
        sourceUrl: pageUrl,
        sourceLabel: hostnameOf(pageUrl),
        tags: [...tags, 'design-system'],
        collectionId: folderId,
      })
    } catch {
      // The design already exists. Retrying the whole operation would create another one.
      return { what: created?.name || name, where: tr('inPrototypes'), more: tr('designCopyFailed'), path: '/prototypes' }
    }
  }
  return { what: created?.name || name, where: tr('inPrototypes'), more: keepCopy ? tr('savedDesignAndNote') : '', path: '/prototypes' }
}

async function saveSwatch() {
  const { folderId, tags, stage } = chosen()
  const payload = buildColorSwatchSparkPayload(state.pickedColor, {
    pageTitle: state.activeTab?.title || '',
    pageUrl: clipSource(state.activeTab?.url),
  })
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
  return { ...asAsset(res, payload.title), what: state.pickedColor.hex }
}

const SAVERS = { page: savePage, screenshot: saveShot, note: saveNote, design: saveDesign }

function missing() {
  if (state.mode === 'page' && !el('pageUrlInput').value.trim()) return tr('errUrlRequired')
  if (state.mode === 'page' && !clipSource(el('pageUrlInput').value)) return tr('webAddressOnly')
  if (state.mode === 'screenshot' && !state.screenshotDataUrl) return tr('errScreenshotRequired')
  if (state.mode === 'note' && !el('noteContentInput').value.trim()) return tr('errContentRequired')
  if (state.mode === 'design' && !state.designPayload) return tr('errDesignRequired')
  return ''
}

function showSaved({ what, where, duplicate, more, path }) {
  const first = [what && tr('savedWhat', { what }), where].filter(Boolean).join(' · ')
  state.result = {
    title: tr('saved'),
    detail: [first, duplicate && tr('savedDeduplicated'), more].filter(Boolean).join('\n'),
    instead: true,
    actions: [{ label: tr('open'), run: () => chrome.tabs.create({ url: `${state.config.endpoint}${path}` }) }],
  }
}

/** Nothing that was written is touched: a failure only changes what the foot says. */
function showFailure(err, again) {
  const failure = formatClipperError(err, state.config.locale, { endpoint: state.config.endpoint })
  const refused = (err?.status === 401 || err?.status === 403) && !/disallowed host/i.test(err?.message || '')
  if (failure.code === 'daemon_offline' || refused) {
    state.connection = refused ? 'unpaired' : 'offline'
    state.again = again
    state.result = null
    renderSettings()
    return
  }
  state.result = {
    bad: true,
    title: failure.title,
    detail: failure.detail,
    actions: failure.openSettings ? [{ label: tr('settings'), run: () => setSettingsOpen(true) }] : [],
  }
}

async function attempt(save) {
  if (state.busy || state.connection !== 'ok' || state.settingsOpen) return
  commitTagEntry()
  state.busy = true
  el('content').inert = true
  state.result = null
  state.again = null
  renderFoot()
  try {
    showSaved(await save())
  } catch (err) {
    showFailure(err, () => attempt(save))
  } finally {
    state.busy = false
    el('content').inert = false
    renderFoot()
  }
}

function canSubmit() {
  return !state.busy && state.connection === 'ok' && !state.settingsOpen && !state.result?.instead &&
    (state.mode !== 'page' || state.pageFormat === 'url' || state.pageRead)
}

async function submit() {
  // Saved once is saved: the button comes back with the next change.
  if (!canSubmit()) return
  const what = missing()
  if (what) {
    state.result = { bad: true, title: what }
    renderFoot()
    return
  }
  await attempt(SAVERS[state.mode])
}

/* ── Settings ─────────────────────────────────────────────────────────── */

function renderSettings() {
  const health = state.health
  const short = { offline: 'connShortOffline', readonly: 'connShortReadOnly', unpaired: 'connShortUnpaired' }[state.connection]
  el('connMeta').textContent = short
    ? tr(short)
    : health?.ok
      ? `${tr('connOnline')} · ${tr('connMeta', { version: health.version || '?', count: (health.indexed_assets ?? 0).toLocaleString(state.config.locale) })}`
      : ''

  const paired = el('pairConnectedBadge')
  paired.hidden = !state.config.pairedClientId
  paired.textContent = tr('pairConnectedAs', { name: state.config.pairedClientName || 'Weft Clipper' })
  el('pairConnectBtn').textContent = tr(state.config.pairedClientId ? 'pairAgain' : 'pairConnectBtn')
  el('toggleTokenBtn').textContent = tr(el('tokenInput').type === 'text' ? 'tokenHide' : 'tokenShow')

  el('hoverEnableChk').checked = Boolean(state.config.hoverSaveEnabled)
  const muted = state.config.hoverMutedDomains || []
  const domain = activePageDomain()
  const mute = el('hoverMuteCurrentBtn')
  mute.hidden = !domain
  if (domain) mute.textContent = tr(isDomainMutedRule(domain, muted) ? 'hoverUnmuteSiteBtn' : 'hoverMuteSiteBtn', { domain })
  el('hoverMutedList').replaceChildren(...muted.map((host) => removable(host, tr('hoverMutedRemove', { domain: host }), async () => {
    state.config = await saveConfig({ hoverMutedDomains: (state.config.hoverMutedDomains || []).filter((item) => item !== host) })
    renderSettings()
  })))
}

function formatCode(code) {
  const digits = String(code || '').trim()
  return digits.length === 6 ? `${digits.slice(0, 3)} ${digits.slice(3)}` : digits
}

async function startPairing() {
  state.pairingSession?.cancel()
  const button = el('pairConnectBtn')
  const box = el('pairStatusBox')
  const said = el('pairSaid')
  button.disabled = true
  said.textContent = ''
  box.hidden = false
  el('pairStatusLabel').textContent = tr('pairProbing')
  el('pairCodeValue').textContent = ''
  el('pairCountdown').textContent = ''

  const session = createPairingSession({
    savedEndpoint: el('endpointInput').value.trim() || state.config.endpoint,
    clientName: 'Weft Clipper',
    clientKind: 'clipper',
    scopes: DEFAULT_CLIPPER_SCOPES,
    onStateChange: (snap) => {
      if (snap.phase !== 'awaiting_approval') return
      el('pairStatusLabel').textContent = tr('pairCodeLabel')
      el('pairCodeValue').textContent = formatCode(snap.code)
      el('pairCountdown').textContent = tr('pairWaitingHint', { seconds: snap.remainingSeconds || 0 })
    },
  })
  state.pairingSession = session
  const final = await session.run()
  // Cancelled and perhaps started afresh in the meantime: then this one has nothing to say.
  if (state.pairingSession !== session) return
  state.pairingSession = null
  button.disabled = false
  box.hidden = true

  if (final.phase === 'approved' && final.token) {
    state.config = await saveConfig({
      endpoint: final.endpoint,
      token: final.token,
      pairedClientId: final.clientId || '',
      pairedClientName: final.client?.name || 'Weft Clipper',
      pairedScopes: final.client?.scopes || DEFAULT_CLIPPER_SCOPES,
    })
    el('endpointInput').value = state.config.endpoint
    el('tokenInput').value = state.config.token
    setSettingsOpen(false)
    state.result = { title: tr('pairApproved') }
    await refreshConnection()
    return
  }
  if (final.phase === 'cancelled') return
  said.textContent = tr(final.phase === 'denied' ? 'pairDenied' : final.phase === 'expired' || final.phase === 'claimed' ? 'pairExpired' : 'pairFailed')
}

function cancelPairing() {
  const session = state.pairingSession
  state.pairingSession = null
  session?.cancel()
  el('pairStatusBox').hidden = true
  el('pairConnectBtn').disabled = false
}

/* ── What happened without the window ─────────────────────────────────── */

function renderBanner() {
  const banner = el('bgBanner')
  const last = state.banner
  banner.hidden = !last || state.settingsOpen
  banner.toggleAttribute('data-bad', Boolean(last && !last.ok))
  el('bgBannerText').textContent = !last
    ? ''
    : last.ok
      ? `${tr('bgLastPrefix')}${last.title}`
      : `${tr('bgFailedPrefix')}${[last.title, last.detail].filter(Boolean).join(' · ')}`
}

async function checkRecentBackgroundResult() {
  try {
    const { lastBackgroundResult, lastPickedColor } = await chrome.storage.local.get({ lastBackgroundResult: null, lastPickedColor: null })
    if (lastPickedColor?.hex && Date.now() - (lastPickedColor.timestamp || 0) < 30 * 60 * 1000) {
      state.pickedColor = buildColorSample(lastPickedColor.hex)
      renderPicked()
    }
    if (!lastBackgroundResult?.timestamp || Date.now() - lastBackgroundResult.timestamp > 5 * 60 * 1000) return
    state.banner = lastBackgroundResult
    renderBanner()
  } catch {
    // Without storage there is nothing to recall.
  }
}

/* ── Events ───────────────────────────────────────────────────────────── */

const on = (node, type, handler) => node.addEventListener(type, handler)

/** While an input method is composing, Enter and the comma are its keys. */
const composing = (event) => event.isComposing || event.keyCode === 229

function bindEvents() {
  bindFolders()
  for (const button of document.querySelectorAll('[data-look]')) {
    on(button, 'click', () => {
      applyAppearance(button.dataset.look)
      void chrome.storage.local.set({ clipperTheme: button.dataset.look })
    })
  }
  for (const button of document.querySelectorAll('[data-hint]')) {
    const hint = el('hint')
    const show = () => {
      const rect = button.getBoundingClientRect()
      hint.textContent = tr(button.dataset.hint)
      hint.style.top = rect.bottom + 4 + 'px'
      hint.hidden = false
      button.setAttribute('aria-describedby', hint.id)
    }
    const hide = () => { hint.hidden = true; button.removeAttribute('aria-describedby') }
    on(button, 'mouseenter', show)
    on(button, 'focus', show)
    for (const event of ['click', 'mouseleave', 'blur']) on(button, event, hide)
  }
  const tabs = [...document.querySelectorAll('.tab')]
  for (const tab of tabs) {
    on(tab, 'click', () => switchMode(tab.dataset.mode))
    on(tab, 'keydown', (event) => {
      const at = MODES.indexOf(tab.dataset.mode)
      const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: MODES.length - 1 }[event.key]
      if (to === undefined) return
      event.preventDefault()
      switchMode(MODES[(to + MODES.length) % MODES.length], { focus: true })
    })
  }
  on(el('settingsToggle'), 'click', () => setSettingsOpen(!state.settingsOpen))
  on(el('bgBannerClose'), 'click', () => {
    state.banner = null
    renderBanner()
    void chrome.storage.local.remove('lastBackgroundResult')
  })

  // Anything written after a save brings the button back.
  on(el('content'), 'input', clearResult)
  on(el('content'), 'change', clearResult)

  // A title is one line: Enter moves on and never sends.
  for (const [title, next] of [[el('pageTitleInput'), el('pageNoteInput')], [el('shotTitleInput'), el('shotNoteInput')], [el('noteTitleInput'), el('noteContentInput')], [el('designNameInput'), el('designAlsoVaultChk')]]) {
    on(title, 'keydown', (event) => {
      if (event.key !== 'Enter' || composing(event) || event.metaKey || event.ctrlKey) return
      event.preventDefault()
      next.focus()
    })
    on(title, 'input', () => {
      if (/[\r\n]/.test(title.value)) title.value = title.value.replace(/\s*[\r\n]+\s*/g, ' ')
    })
  }

  on(el('pageSiteBtn'), 'click', () => {
    const field = el('pageUrlInput')
    field.hidden = !field.hidden
    el('pageSiteBtn').setAttribute('aria-expanded', String(!field.hidden))
    if (!field.hidden) field.focus()
  })
  on(el('pageUrlInput'), 'input', renderPageAbout)
  on(el('toggleMdPreviewBtn'), 'click', () => {
    el('mdPreviewBox').hidden = !el('mdPreviewBox').hidden
    renderPageAbout()
  })
  for (const button of document.querySelectorAll('[data-page-fmt]')) {
    on(button, 'click', () => {
      state.pageFormat = button.dataset.pageFmt
      renderPageAbout()
      renderFoot()
      choicesChanged()
    })
  }

  on(el('retakeShotBtn'), 'click', () => {
    clearResult()
    void captureVisibleViewport()
  })
  on(el('regionCropBtn'), 'click', () => void triggerRegionCrop())

  on(el('noteContentInput'), 'input', renderNote)
  for (const button of document.querySelectorAll('[data-note-kind]')) {
    on(button, 'click', () => {
      state.noteKind = button.dataset.noteKind
      renderNote()
      clearResult()
    })
  }

  on(el('pickColorBtn'), 'click', () => void triggerPageEyedropper())
  on(el('copyPickedHexBtn'), 'click', () => copy(state.pickedColor.hex))
  on(el('copyPickedOklchBtn'), 'click', () => copy(state.pickedColor.oklchCss))
  on(el('copyPickedRgbBtn'), 'click', () => copy(state.pickedColor.rgbCss))
  on(el('savePickedSwatchBtn'), 'click', () => void attempt(saveSwatch))
  on(el('resampleDesignBtn'), 'click', () => {
    clearResult()
    el('designNameInput').value = ''
    void sampleActivePageDesign()
  })
  on(el('toggleDesignMdBtn'), 'click', () => {
    el('designMdPreview').hidden = !el('designMdPreview').hidden
    renderDesign()
  })

  on(el('folderSelect'), 'change', () => {
    state.config.defaultFolderId = el('folderSelect').value || ''
    renderFolders()
    void saveConfig({ defaultFolderId: state.config.defaultFolderId })
  })
  on(el('moreToggle'), 'click', () => {
    el('moreLines').hidden = !el('moreLines').hidden
    el('moreToggle').setAttribute('aria-expanded', String(!el('moreLines').hidden))
    if (!el('moreLines').hidden) el('moreLines').scrollIntoView({ block: 'nearest' })
  })
  for (const button of document.querySelectorAll('[data-stage]')) {
    on(button, 'click', () => {
      state.stage = button.dataset.stage
      state.config.defaultStage = state.stage
      void saveConfig({ defaultStage: state.stage })
      choicesChanged()
    })
  }
  for (const button of document.querySelectorAll('[data-use]')) {
    on(button, 'click', () => {
      if (!state.uses.delete(button.dataset.use)) state.uses.add(button.dataset.use)
      choicesChanged()
    })
  }

  const entry = el('tagsInput')
  on(entry, 'keydown', (event) => {
    if (composing(event) || event.metaKey || event.ctrlKey || !['Enter', ',', '，'].includes(event.key)) return
    event.preventDefault()
    commitTagEntry()
  })
  on(entry, 'input', (event) => {
    if (!event.isComposing && /[,，\n]/.test(entry.value)) commitTagEntry()
  })
  on(entry, 'blur', (event) => {
    // Picking a suggestion replaces what was half typed.
    if (el('tagSuggestions').contains(event.relatedTarget)) entry.value = ''
    else commitTagEntry()
  })

  on(el('submitBtn'), 'click', () => void submit())
  on(document, 'keydown', (event) => {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || composing(event)) return
    event.preventDefault()
    void submit()
  })

  on(el('pairConnectBtn'), 'click', () => void startPairing())
  on(el('pairCancelBtn'), 'click', cancelPairing)
  on(el('manualCfgToggle'), 'click', () => {
    el('manualCfgFields').hidden = !el('manualCfgFields').hidden
    el('tokenInput').type = 'password'
    renderSettings()
    el('manualCfgToggle').setAttribute('aria-expanded', String(!el('manualCfgFields').hidden))
  })
  on(el('toggleTokenBtn'), 'click', () => {
    el('tokenInput').type = el('tokenInput').type === 'password' ? 'text' : 'password'
    renderSettings()
  })
  on(el('saveCfgBtn'), 'click', async () => {
    state.config = await saveConfig({ endpoint: el('endpointInput').value.trim() || DEFAULT_ENDPOINT, token: el('tokenInput').value.trim() })
    await refreshConnection()
    const reached = state.connection === 'ok' || state.connection === 'readonly'
    el('cfgSaid').textContent = tr(reached ? 'settingsSavedOk' : 'settingsSavedFail')
    el('cfgSaid').toggleAttribute('data-bad', !reached)
  })
  for (const button of document.querySelectorAll('[data-locale]')) {
    on(button, 'click', async () => {
      state.config = await saveConfig({ locale: button.dataset.locale })
      applyLocale()
    })
  }
  on(el('hoverEnableChk'), 'change', async () => {
    state.config = await saveConfig({ hoverSaveEnabled: el('hoverEnableChk').checked })
    renderSettings()
  })
  on(el('hoverMuteCurrentBtn'), 'click', async () => {
    const domain = activePageDomain()
    if (!domain) return
    state.config = await saveConfig({ hoverMutedDomains: toggleMutedDomainRules(state.config.hoverMutedDomains || [], domain) })
    renderSettings()
  })

  on(window, 'pagehide', () => state.pairingSession?.cancel())
}

async function init() {
  bindEvents()
  state.config = await loadConfig()
  applyAppearance((await chrome.storage.local.get({ clipperTheme: 'system' })).clipperTheme)
  state.stage = Object.hasOwn(STAGE_WORDS, state.config.defaultStage) ? state.config.defaultStage : 'spark'
  el('endpointInput').value = state.config.endpoint
  el('tokenInput').value = state.config.token

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  state.activeTab = tab || null
  if (tab) {
    el('pageTitleInput').value = tab.title || ''
    el('pageUrlInput').value = clipSource(tab.url)
  }

  applyLocale()
  switchMode(MODES.includes(state.config.lastMode) ? state.config.lastMode : 'page', { remember: false })

  await Promise.all([refreshConnection(), scanActivePage(), readPagePicture(), checkRecentBackgroundResult()])
}

if (typeof document !== 'undefined') void init()
