const DEFAULT_ENDPOINT = 'http://127.0.0.1:17788'

async function getConfig() {
  const data = await chrome.storage.local.get({ endpoint: DEFAULT_ENDPOINT, token: '' })
  return {
    endpoint: (data.endpoint || DEFAULT_ENDPOINT).replace(/\/+$/, ''),
    token: (data.token || '').trim(),
  }
}

async function flashBadge(text, color) {
  await chrome.action.setBadgeText({ text })
  await chrome.action.setBadgeBackgroundColor({ color })
  setTimeout(() => {
    void chrome.action.setBadgeText({ text: '' })
  }, 2200)
}

async function captureURL({ url, title, tags, stage = 'spark' }) {
  const { endpoint, token } = await getConfig()
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers['X-Weft-Token'] = token
  const res = await fetch(`${endpoint}/api/v1/capture/url`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ url, title, tags, stage, auto_tag: true }),
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`)
  }
  return res.json()
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'weft-save-image',
    title: 'Save image to Weft',
    contexts: ['image'],
  })
  chrome.contextMenus.create({
    id: 'weft-clip-page',
    title: 'Clip page to Weft',
    contexts: ['page'],
  })
})

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    if (info.menuItemId === 'weft-save-image' && info.srcUrl) {
      await captureURL({
        url: info.srcUrl,
        title: tab?.title ? `${tab.title} (image)` : 'Web Image',
        tags: ['clipper', 'web-image'],
      })
      await flashBadge('OK', '#1f7a4c')
    } else if (info.menuItemId === 'weft-clip-page' && (info.pageUrl || tab?.url)) {
      await captureURL({
        url: info.pageUrl || tab.url,
        title: tab?.title || 'Web Page',
        tags: ['clipper'],
      })
      await flashBadge('OK', '#1f7a4c')
    }
  } catch {
    await flashBadge('ERR', '#a91f48')
  }
})
