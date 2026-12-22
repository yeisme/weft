// MV3 Service Worker for Weft Clipper 2.5.
// Handles right-click context menus, silent Hover Save Overlay image ingest,
// DPR-accurate Region Crop capture, and Page Eyedropper canvas fallback.

import {
  captureThought,
  captureUrl,
  createDesignSystem,
  dataUrlToBlob,
  ingestAssetFile,
  loadConfig,
} from './api.js'
import {
  buildColorSample,
  startCanvasEyedropperInPage,
} from './color-picker.js'
import {
  buildDesignSystemPayload,
  buildSelectionSparkMarkdown,
  cleanDisplayUrl,
  collectPageDesignTokensInPage,
  collectPageSnapshotInPage,
  deriveFilename,
  fetchImageInPage,
  formatClipperError,
  htmlToCleanMarkdown,
  inferImageFilename,
} from './extractor.js'
import { t } from './i18n.js'
import {
  cropImageDataUrl,
  showPageToastInPage,
  startRegionCropInPage,
} from './region-crop.js'

const MENU_IDS = {
  ROOT: 'weft-clipper-root',
  IMAGE: 'weft-save-image',
  SELECTION: 'weft-save-selection',
  MARKDOWN: 'weft-clip-markdown',
  DESIGN: 'weft-extract-design',
  REGION_CROP: 'weft-region-crop',
  PICK_COLOR: 'weft-pick-color',
}

const MAX_IMAGE_BYTES = 20 * 1024 * 1024

function hostnameOf(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '')
  } catch {
    return 'clipper'
  }
}

async function flashBadge(text, color) {
  try {
    await chrome.action.setBadgeText({ text })
    await chrome.action.setBadgeBackgroundColor({ color })
    setTimeout(() => {
      void chrome.action.setBadgeText({ text: '' })
    }, 2600)
  } catch {
    // ignore badge errors in restricted contexts
  }
}

async function recordBackgroundResult(result) {
  try {
    await chrome.storage.local.set({
      lastBackgroundResult: {
        ...result,
        timestamp: Date.now(),
      },
    })
  } catch {
    // non-fatal
  }
}

async function notifyPageToast(tabId, message, isError = false) {
  if (!tabId) return
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: showPageToastInPage,
      args: [message, isError],
    })
  } catch {
    // non-fatal on restricted pages
  }
}

async function registerContextMenus() {
  const cfg = await loadConfig().catch(() => ({ locale: 'zh-CN' }))
  const locale = cfg.locale

  await new Promise((resolve) => {
    chrome.contextMenus.removeAll(() => resolve())
  })

  chrome.contextMenus.create({
    id: MENU_IDS.ROOT,
    title: t(locale, 'ctxParent'),
    contexts: ['page', 'selection', 'image'],
  })
  chrome.contextMenus.create({
    id: MENU_IDS.IMAGE,
    parentId: MENU_IDS.ROOT,
    title: t(locale, 'ctxSaveImage'),
    contexts: ['image'],
  })
  chrome.contextMenus.create({
    id: MENU_IDS.SELECTION,
    parentId: MENU_IDS.ROOT,
    title: t(locale, 'ctxSaveSelection'),
    contexts: ['selection'],
  })
  chrome.contextMenus.create({
    id: MENU_IDS.MARKDOWN,
    parentId: MENU_IDS.ROOT,
    title: t(locale, 'ctxClipMarkdown'),
    contexts: ['page'],
  })
  chrome.contextMenus.create({
    id: MENU_IDS.REGION_CROP,
    parentId: MENU_IDS.ROOT,
    title: t(locale, 'ctxRegionCrop'),
    contexts: ['page', 'image'],
  })
  chrome.contextMenus.create({
    id: MENU_IDS.PICK_COLOR,
    parentId: MENU_IDS.ROOT,
    title: t(locale, 'ctxPickColor'),
    contexts: ['page', 'image'],
  })
  chrome.contextMenus.create({
    id: MENU_IDS.DESIGN,
    parentId: MENU_IDS.ROOT,
    title: t(locale, 'ctxExtractDesign'),
    contexts: ['page'],
  })
}

async function fetchImageBlobWithFallback(srcUrl, tabId) {
  if (srcUrl.startsWith('data:')) {
    const blob = dataUrlToBlob(srcUrl)
    return { blob, mimeType: blob.type || 'image/png', alt: '' }
  }

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 9000)
    const res = await fetch(srcUrl, { mode: 'cors', signal: controller.signal })
    clearTimeout(timer)
    if (res.ok) {
      const mimeType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
      const blob = await res.blob()
      const resolvedMime = blob.type || mimeType || 'image/png'
      if (
        blob.size > 0 &&
        blob.size <= MAX_IMAGE_BYTES &&
        (resolvedMime.startsWith('image/') || resolvedMime === 'application/octet-stream')
      ) {
        return { blob, mimeType: resolvedMime, alt: '' }
      }
    }
  } catch {
    // Fall through to in-page fetch
  }

  if (tabId) {
    try {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId },
        func: fetchImageInPage,
        args: [srcUrl],
      })
      const payload = res?.result
      if (payload?.ok && payload.dataUrl) {
        const blob = dataUrlToBlob(payload.dataUrl)
        return { blob, mimeType: payload.mimeType || blob.type || 'image/png', alt: payload.alt || '' }
      }
      if (payload?.alt) {
        return { blob: null, mimeType: '', alt: payload.alt }
      }
    } catch {
      // Fall through to URL capture fallback
    }
  }

  return { blob: null, mimeType: '', alt: '' }
}

async function handleSaveImage(info, tab, config, extraTags = []) {
  const srcUrl = String(info.srcUrl || '').trim()
  if (!srcUrl) throw new Error('No image URL available')

  const pageUrl = cleanDisplayUrl(info.pageUrl || tab?.url || '')
  const pageTitle = String(info.pageTitle || tab?.title || '').trim()
  const fetched = await fetchImageBlobWithFallback(srcUrl, tab?.id)

  const altText = String(info.alt || fetched.alt || '').trim()
  const title =
    altText ||
    (pageTitle ? `${pageTitle} — Image` : 'Web Image')
  const noteParts = []
  if (pageTitle) noteParts.push(`Page: ${pageTitle}`)
  if (pageUrl) noteParts.push(`Page URL: ${pageUrl}`)
  if (!srcUrl.startsWith('data:')) noteParts.push(`Image URL: ${srcUrl}`)

  const tags = ['clipper', 'web-image', ...extraTags]

  if (fetched.blob) {
    const filename = inferImageFilename(srcUrl, fetched.mimeType, title)
    const res = await ingestAssetFile(config, {
      blob: fetched.blob,
      filename,
      title,
      note: noteParts.join('\n'),
      stage: config.defaultStage || 'spark',
      sourceType: 'web',
      sourceUrl: pageUrl || (srcUrl.startsWith('http') ? srcUrl : ''),
      sourceLabel: hostnameOf(pageUrl || srcUrl),
      tags,
      collectionId: config.defaultFolderId || '',
    })
    await flashBadge('IMG', '#2e6b45')
    await recordBackgroundResult({
      ok: true,
      action: 'image',
      title: res?.asset?.title || title,
    })
    return res
  }

  if (!/^https?:\/\//i.test(srcUrl)) {
    throw new Error('Image blob could not be read from this page')
  }
  const res = await captureUrl(config, {
    url: srcUrl,
    title,
    note: noteParts.join('\n'),
    tags,
    stage: config.defaultStage || 'spark',
    collection_id: config.defaultFolderId || '',
    auto_tag: true,
  })
  await flashBadge('OK', '#2e6b45')
  await recordBackgroundResult({
    ok: true,
    action: 'image',
    title: res?.asset?.title || title,
  })
  return res
}

async function handleSaveSelection(info, tab, config) {
  const selectionText = String(info.selectionText || '').trim()
  if (!selectionText) throw new Error('No text selected')

  const pageUrl = cleanDisplayUrl(info.pageUrl || tab?.url || '')
  const pageTitle = String(tab?.title || '').trim()
  const title = pageTitle
    ? `${pageTitle.slice(0, 56)} — Highlight`
    : selectionText.split(/\r?\n/)[0].slice(0, 56)

  const content = buildSelectionSparkMarkdown({
    selectionText,
    pageTitle,
    pageUrl,
  })

  const res = await captureThought(
    config,
    {
      title,
      content,
      kind: 'thought',
      source_type: 'web',
      tool_name: 'weft-clipper',
      tags: ['clipper', 'highlight'],
      stage: config.defaultStage || 'spark',
      collection_id: config.defaultFolderId || '',
      auto_tag: true,
      auto_summarize: true,
    },
    {
      sourceUrl: pageUrl,
      note: pageTitle,
    },
  )
  await flashBadge('OK', '#2e6b45')
  await recordBackgroundResult({
    ok: true,
    action: 'selection',
    title: res?.asset?.title || title,
  })
}

async function handleClipPageMarkdown(info, tab, config) {
  const pageUrl = cleanDisplayUrl(info.pageUrl || tab?.url || '')
  const fallbackTitle = String(tab?.title || hostnameOf(pageUrl) || 'Web Page').trim()

  let snapshot = null
  if (tab?.id) {
    try {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: collectPageSnapshotInPage,
      })
      snapshot = res?.result || null
    } catch {
      snapshot = null
    }
  }

  if (snapshot?.html) {
    const title = snapshot.title || fallbackTitle
    const url = cleanDisplayUrl(snapshot.url || pageUrl)
    const markdown = htmlToCleanMarkdown(snapshot.html, {
      baseUrl: url,
      title,
      includeHeader: true,
    })
    if (markdown) {
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
      const res = await ingestAssetFile(config, {
        blob,
        filename: deriveFilename(title, 'md', 'web-clip'),
        title,
        summary: snapshot.description || '',
        language: 'markdown',
        stage: config.defaultStage || 'spark',
        sourceType: 'web',
        sourceUrl: url,
        sourceLabel: hostnameOf(url),
        tags: ['clipper', 'markdown'],
        collectionId: config.defaultFolderId || '',
      })
      await flashBadge('MD', '#2e6b45')
      await recordBackgroundResult({
        ok: true,
        action: 'markdown',
        title: res?.asset?.title || title,
      })
      return
    }
  }

  if (!pageUrl) throw new Error('No active page URL')
  const res = await captureUrl(config, {
    url: pageUrl,
    title: fallbackTitle,
    tags: ['clipper'],
    stage: config.defaultStage || 'spark',
    collection_id: config.defaultFolderId || '',
    auto_tag: true,
  })
  await flashBadge('OK', '#2e6b45')
  await recordBackgroundResult({
    ok: true,
    action: 'url',
    title: res?.asset?.title || fallbackTitle,
  })
}

async function handleExtractDesign(tab, config) {
  if (!tab?.id) throw new Error('No active tab')
  const [res] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: collectPageDesignTokensInPage,
  })
  const sample = res?.result
  if (!sample) throw new Error('Could not read computed styles from this page')

  const payload = buildDesignSystemPayload(sample)
  const created = await createDesignSystem(config, payload)
  await flashBadge('DS', '#2e6b45')
  await recordBackgroundResult({
    ok: true,
    action: 'design',
    title: created?.name || payload.name,
  })
}

async function launchRegionCropOnTab(tabId, locale) {
  if (!tabId) throw new Error('No active tab')
  await chrome.scripting.executeScript({
    target: { tabId },
    func: startRegionCropInPage,
    args: [{ hint: t(locale, 'shotRegionHint') }],
  })
}

async function launchCanvasEyedropperOnTab(tab, locale) {
  if (!tab?.id) throw new Error('No active tab')
  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' })
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: startCanvasEyedropperInPage,
    args: [dataUrl, { hint: t(locale, 'pickColorHint') }],
  })
}

async function handleRegionCropSelected(payload, senderTab) {
  const config = await loadConfig()
  const locale = config.locale
  try {
    const windowId = senderTab?.windowId
    const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' })
    const cropped = await cropImageDataUrl(
      dataUrl,
      payload.rect,
      payload.dpr || 1,
      payload.viewport || null,
    )
    const pageUrl = cleanDisplayUrl(payload.pageUrl || senderTab?.url || '')
    const pageTitle = String(payload.pageTitle || senderTab?.title || 'Region Crop').trim()
    const title = `${pageTitle.slice(0, 52)} — Region (${cropped.width}×${cropped.height})`

    const res = await ingestAssetFile(config, {
      blob: cropped.blob,
      filename: deriveFilename(pageTitle, 'png', 'weft-region'),
      title,
      note: pageUrl ? `Captured region ${cropped.width}×${cropped.height} from ${pageUrl}` : '',
      stage: config.defaultStage || 'spark',
      sourceType: 'web',
      sourceUrl: pageUrl,
      sourceLabel: hostnameOf(pageUrl),
      tags: ['clipper', 'region-crop', 'screenshot'],
      collectionId: config.defaultFolderId || '',
    })

    await flashBadge('CROP', '#2e6b45')
    await recordBackgroundResult({
      ok: true,
      action: 'region-crop',
      title: res?.asset?.title || title,
    })
    await notifyPageToast(senderTab?.id, `${t(locale, 'savedRegionCrop')} (${cropped.width}×${cropped.height})`)
    return { ok: true, asset: res?.asset }
  } catch (err) {
    const formatted = formatClipperError(err, locale, { endpoint: config.endpoint })
    await flashBadge('ERR', '#a91f48')
    await recordBackgroundResult({
      ok: false,
      action: 'region-crop',
      title: formatted.title,
      detail: formatted.detail,
    })
    await notifyPageToast(senderTab?.id, `${formatted.title}`, true)
    return { ok: false, error: formatted }
  }
}

async function handleColorPicked(payload, senderTab) {
  const config = await loadConfig()
  const sample = buildColorSample(payload?.hex || '')
  if (!sample) return { ok: false }

  const record = {
    ...sample,
    pageUrl: cleanDisplayUrl(payload?.pageUrl || senderTab?.url || ''),
    pageTitle: String(payload?.pageTitle || senderTab?.title || '').trim(),
    timestamp: Date.now(),
  }
  await chrome.storage.local.set({ lastPickedColor: record })
  await flashBadge('CLR', '#a8482a')
  await recordBackgroundResult({
    ok: true,
    action: 'color',
    title: `${sample.hex} · ${sample.oklchCss}`,
  })
  await notifyPageToast(senderTab?.id, `${sample.hex} · ${sample.oklchCss}`)
  return { ok: true, sample: record }
}

chrome.runtime.onInstalled.addListener(() => {
  void registerContextMenus()
})

chrome.runtime.onStartup.addListener(() => {
  void registerContextMenus()
})

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.locale) {
    void registerContextMenus()
  }
})

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const config = await loadConfig()
  try {
    if (info.menuItemId === MENU_IDS.IMAGE) {
      await handleSaveImage(info, tab, config)
    } else if (info.menuItemId === MENU_IDS.SELECTION) {
      await handleSaveSelection(info, tab, config)
    } else if (info.menuItemId === MENU_IDS.MARKDOWN) {
      await handleClipPageMarkdown(info, tab, config)
    } else if (info.menuItemId === MENU_IDS.DESIGN) {
      await handleExtractDesign(tab, config)
    } else if (info.menuItemId === MENU_IDS.REGION_CROP) {
      await launchRegionCropOnTab(tab?.id, config.locale)
    } else if (info.menuItemId === MENU_IDS.PICK_COLOR) {
      await launchCanvasEyedropperOnTab(tab, config.locale)
    }
  } catch (err) {
    const formatted = formatClipperError(err, config.locale, { endpoint: config.endpoint })
    await flashBadge('ERR', '#a91f48')
    await recordBackgroundResult({
      ok: false,
      action: String(info.menuItemId || ''),
      title: formatted.title,
      detail: formatted.detail,
    })
  }
})

chrome.commands?.onCommand?.addListener(async (command) => {
  const config = await loadConfig()
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) return
  try {
    if (command === 'region-crop') {
      await launchRegionCropOnTab(tab.id, config.locale)
    } else if (command === 'pick-color') {
      await launchCanvasEyedropperOnTab(tab, config.locale)
    }
  } catch (err) {
    const formatted = formatClipperError(err, config.locale, { endpoint: config.endpoint })
    await flashBadge('ERR', '#a91f48')
    await recordBackgroundResult({
      ok: false,
      action: command,
      title: formatted.title,
      detail: formatted.detail,
    })
  }
})

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false

  if (message.type === 'weft:hover-save-image') {
    void (async () => {
      const config = await loadConfig()
      try {
        const res = await handleSaveImage(message.payload || {}, sender.tab, config, ['hover-save'])
        sendResponse({ ok: true, asset: res?.asset || null })
      } catch (err) {
        const formatted = formatClipperError(err, config.locale, { endpoint: config.endpoint })
        await flashBadge('ERR', '#a91f48')
        sendResponse({ ok: false, error: formatted })
      }
    })()
    return true
  }

  if (message.type === 'weft:start-region-crop') {
    void (async () => {
      const config = await loadConfig()
      try {
        await launchRegionCropOnTab(message.tabId || sender.tab?.id, config.locale)
        sendResponse({ ok: true })
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Failed to launch region crop' })
      }
    })()
    return true
  }

  if (message.type === 'weft:region-crop-selected') {
    void handleRegionCropSelected(message.payload || {}, sender.tab).then(sendResponse)
    return true
  }

  if (message.type === 'weft:start-canvas-eyedropper') {
    void (async () => {
      const config = await loadConfig()
      try {
        const tab = message.tab || sender.tab
        await launchCanvasEyedropperOnTab(tab, config.locale)
        sendResponse({ ok: true })
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Failed to launch eyedropper' })
      }
    })()
    return true
  }

  if (message.type === 'weft:color-picked') {
    void handleColorPicked(message.payload || {}, sender.tab).then(sendResponse)
    return true
  }

  return false
})
