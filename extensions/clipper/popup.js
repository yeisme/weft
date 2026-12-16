const DEFAULT_ENDPOINT = 'http://127.0.0.1:17788'

const el = (id) => document.getElementById(id)

function setStatus(msg, tone = '') {
  const s = el('status')
  s.textContent = msg
  s.className = tone
}

async function loadSettings() {
  const cfg = await chrome.storage.local.get({ endpoint: DEFAULT_ENDPOINT, token: '' })
  el('endpoint').value = cfg.endpoint || DEFAULT_ENDPOINT
  el('token').value = cfg.token || ''
  return {
    endpoint: (cfg.endpoint || DEFAULT_ENDPOINT).replace(/\/+$/, ''),
    token: (cfg.token || '').trim(),
  }
}

async function checkHealth(endpoint) {
  const dot = el('connDot')
  const txt = el('connText')
  try {
    const res = await fetch(`${endpoint}/api/v1/health`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    dot.className = 'dot ok'
    txt.textContent = 'Connected'
    return true
  } catch {
    dot.className = 'dot err'
    txt.textContent = 'Offline'
    return false
  }
}

async function apiFetch(path, body) {
  const { endpoint, token } = await loadSettings()
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers['X-Weft-Token'] = token
  const res = await fetch(`${endpoint}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const txt = await res.text().catch(() => '')
    throw new Error(txt || `HTTP ${res.status}`)
  }
  return res.json()
}

function samplePageDesignTokens() {
  const bodyStyle = getComputedStyle(document.body)
  const h1 = document.querySelector('h1')
  const h1Style = h1 ? getComputedStyle(h1) : bodyStyle
  const btn = document.querySelector('button, a[class*="btn"], a[class*="button"]')
  const btnStyle = btn ? getComputedStyle(btn) : h1Style
  const toHex = (rgb) => {
    const m = (rgb || '').match(/\d+/g)
    if (!m || m.length < 3) return '#171717'
    return '#' + m.slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('')
  }
  return {
    title: document.title || location.hostname,
    url: location.href,
    bg: toHex(bodyStyle.backgroundColor),
    ink: toHex(bodyStyle.color),
    accent: toHex(btnStyle.backgroundColor),
    bodyFont: bodyStyle.fontFamily,
    headingFont: h1Style.fontFamily,
  }
}

async function init() {
  const { endpoint } = await loadSettings()
  void checkHealth(endpoint)
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (tab) {
    el('title').value = tab.title || ''
    el('url').value = tab.url || ''
  }
}

el('saveCfgBtn').addEventListener('click', async () => {
  const endpoint = (el('endpoint').value || DEFAULT_ENDPOINT).trim().replace(/\/+$/, '')
  const token = (el('token').value || '').trim()
  await chrome.storage.local.set({ endpoint, token })
  const ok = await checkHealth(endpoint)
  setStatus(ok ? 'Connected to local Weft daemon.' : 'Cannot reach Weft daemon — run `weft up --addr 127.0.0.1:17788`.', ok ? 'ok' : 'err')
})

el('saveBtn').addEventListener('click', async () => {
  const url = el('url').value.trim()
  const title = el('title').value.trim()
  const tags = el('tags').value.split(',').map((s) => s.trim()).filter(Boolean)
  const stage = el('stage').value
  if (!url) {
    setStatus('URL is required.', 'err')
    return
  }
  el('saveBtn').disabled = true
  setStatus('Saving to local Weft vault...')
  try {
    await apiFetch('/api/v1/capture/url', { url, title, tags, stage, auto_tag: true })
    setStatus('Saved to Weft Library.', 'ok')
  } catch (err) {
    setStatus(`Save failed: ${err.message}`, 'err')
  } finally {
    el('saveBtn').disabled = false
  }
})

el('extractBtn').addEventListener('click', async () => {
  el('extractBtn').disabled = true
  setStatus('Sampling live DOM design tokens...')
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.id) throw new Error('No active tab')
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: samplePageDesignTokens,
    })
    const tok = result?.result
    if (!tok) throw new Error('Could not read page styles')
    const designMD = [
      `# ${tok.title} — Extracted Design System`,
      '',
      `- Source: ${tok.url}`,
      `- Canvas Background: \`${tok.bg}\``,
      `- Primary Ink: \`${tok.ink}\``,
      `- Accent Color: \`${tok.accent}\``,
      `- Heading Font: \`${tok.headingFont}\``,
      `- Body Font: \`${tok.bodyFont}\``,
    ].join('\n')
    await apiFetch('/api/v1/design-systems', {
      name: `${tok.title.slice(0, 40)} Tokens`,
      design_md: designMD,
    })
    setStatus('Extracted DESIGN.md into Prototype Studio.', 'ok')
  } catch (err) {
    setStatus(`Extract failed: ${err.message}`, 'err')
  } finally {
    el('extractBtn').disabled = false
  }
})

void init()
