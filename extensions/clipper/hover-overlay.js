// Weft Clipper 2.5 — Shadow DOM isolated Hover Save Overlay for web images >= 160x120.
// Classic MV3 content script (zero external CDNs, strict CSP safe, opt-in via chrome.storage.local).
// Pure helpers are also exported via CommonJS when loaded in Node unit tests.

(function initWeftHoverOverlayModule(globalScope) {
  'use strict'

  const HOVER_MIN_WIDTH = 160
  const HOVER_MIN_HEIGHT = 120
  const HOST_TAG_ID = 'weft-clipper-hover-host'

  function normalizeDomain(raw) {
    const str = String(raw || '').trim().toLowerCase()
    if (!str) return ''
    try {
      const withScheme = /^[a-z]+:\/\//i.test(str) ? str : `https://${str}`
      return new URL(withScheme).hostname.replace(/^www\./, '').replace(/\.$/, '')
    } catch {
      return str.replace(/^www\./, '').split(/[/:?#]/)[0].replace(/\.$/, '')
    }
  }

  function isDomainMuted(hostname, mutedDomains) {
    const host = normalizeDomain(hostname)
    if (!host || !Array.isArray(mutedDomains) || mutedDomains.length === 0) return false
    for (const entry of mutedDomains) {
      const rule = normalizeDomain(entry)
      if (!rule) continue
      if (host === rule || host.endsWith(`.${rule}`)) return true
    }
    return false
  }

  function toggleMutedDomain(mutedDomains, hostname) {
    const host = normalizeDomain(hostname)
    const current = Array.isArray(mutedDomains)
      ? mutedDomains.map(normalizeDomain).filter(Boolean)
      : []
    const unique = [...new Set(current)]
    if (!host) return unique
    if (isDomainMuted(host, unique)) {
      return unique.filter((rule) => !(host === rule || host.endsWith(`.${rule}`)))
    }
    return [...unique, host]
  }

  function isImageEligible(metrics, options = {}) {
    const minW = Number.isFinite(options.minWidth) ? options.minWidth : HOVER_MIN_WIDTH
    const minH = Number.isFinite(options.minHeight) ? options.minHeight : HOVER_MIN_HEIGHT
    if (!metrics || typeof metrics !== 'object') return false

    const src = String(metrics.src || '').trim()
    if (!src) return false
    if (/^data:image\/svg\+xml/i.test(src) && src.length < 300) return false
    if (!/^(https?:\/\/|data:image\/)/i.test(src)) return false

    if (metrics.insideWeftOverlay) return false
    if (metrics.hidden) return false
    if (typeof metrics.opacity === 'number' && metrics.opacity <= 0.05) return false

    const width = Number(metrics.width || 0)
    const height = Number(metrics.height || 0)
    if (width < minW || height < minH) return false

    const natW = Number(metrics.naturalWidth || 0)
    const natH = Number(metrics.naturalHeight || 0)
    if (natW > 0 && natH > 0 && (natW < minW || natH < minH)) return false

    return true
  }

  function resolveHoverImagePayload(imgLike, pageContext = {}) {
    const srcUrl = String(imgLike?.currentSrc || imgLike?.src || '').trim()
    const alt = String(imgLike?.alt || imgLike?.title || '').trim()
    const pageUrl = String(pageContext.pageUrl || '').trim()
    const pageTitle = String(pageContext.pageTitle || '').trim()
    return {
      srcUrl,
      alt,
      pageUrl,
      pageTitle,
      width: Math.round(Number(imgLike?.width || 0)),
      height: Math.round(Number(imgLike?.height || 0)),
    }
  }

  function computeBadgePosition(rect, viewport = { width: 1280, height: 800 }, badgeSize = { width: 86, height: 28 }) {
    const inset = 10
    const vw = Number(viewport.width || 1280)
    const vh = Number(viewport.height || 800)
    const bw = Number(badgeSize.width || 86)
    const bh = Number(badgeSize.height || 28)

    const rawLeft = Number(rect.right || 0) - bw - inset
    const rawTop = Number(rect.top || 0) + inset
    const minLeft = Math.max(6, Number(rect.left || 0) + 6)
    const maxLeft = Math.max(minLeft, vw - bw - 6)
    const minTop = Math.max(6, Number(rect.top || 0) + 6)
    const maxTop = Math.max(minTop, vh - bh - 6)

    return {
      left: Math.round(Math.max(minLeft, Math.min(rawLeft, maxLeft))),
      top: Math.round(Math.max(minTop, Math.min(rawTop, maxTop))),
    }
  }

  function readDomImageMetrics(imgEl) {
    if (!imgEl || imgEl.tagName !== 'IMG') return null
    if (imgEl.closest && imgEl.closest(`#${HOST_TAG_ID}`)) return null
    const rect = imgEl.getBoundingClientRect()
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(imgEl) : null
    const hidden = Boolean(
      style && (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none'),
    )
    const opacity = style ? parseFloat(style.opacity || '1') : 1
    return {
      src: imgEl.currentSrc || imgEl.src || '',
      alt: imgEl.alt || imgEl.title || '',
      width: rect.width,
      height: rect.height,
      naturalWidth: imgEl.naturalWidth || 0,
      naturalHeight: imgEl.naturalHeight || 0,
      hidden,
      opacity: Number.isFinite(opacity) ? opacity : 1,
      rect,
    }
  }

  function createBrowserController() {
    let active = false
    let locale = 'zh-CN'
    let host = null
    let button = null
    let labelSpan = null
    let currentImg = null
    let hideTimer = null
    let saving = false

    const labels = () =>
      String(locale).toLowerCase().startsWith('zh')
        ? { save: '存至 Weft', saving: '保存中…', saved: '已保存', error: '重试' }
        : { save: 'Save', saving: 'Saving…', saved: 'Saved', error: 'Retry' }

    function ensureShadowHost() {
      if (host && host.isConnected) return
      host = document.createElement('div')
      host.id = HOST_TAG_ID
      host.setAttribute('data-weft-overlay', 'hover')
      host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;'
      const shadow = host.attachShadow({ mode: 'open' })

      const style = document.createElement('style')
      style.textContent = `
        .weft-hover-pill {
          position: fixed;
          top: -9999px;
          left: -9999px;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          height: 28px;
          padding: 0 10px 0 8px;
          border-radius: 9999px;
          border: 1px solid rgba(255, 254, 251, 0.2);
          background: rgba(22, 21, 19, 0.88);
          color: #fffefb;
          font: 600 11px/1 -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif;
          letter-spacing: 0.01em;
          box-shadow: 0 4px 14px rgba(22, 21, 19, 0.24);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          cursor: pointer;
          pointer-events: auto;
          opacity: 0;
          transform: translateY(-2px);
          transition: opacity 130ms ease, transform 130ms ease, background-color 140ms ease;
          user-select: none;
        }
        .weft-hover-pill.visible {
          opacity: 1;
          transform: translateY(0);
        }
        .weft-hover-pill:hover {
          background: #161513;
        }
        .weft-hover-pill[data-state="saved"] {
          background: #2e6b45;
          border-color: rgba(255, 254, 251, 0.26);
        }
        .weft-hover-pill[data-state="error"] {
          background: #a91f48;
        }
        .weft-hover-pill svg {
          flex-shrink: 0;
        }
        @media (prefers-reduced-motion: reduce) {
          .weft-hover-pill {
            transition: none;
            transform: none;
          }
        }
      `
      button = document.createElement('button')
      button.type = 'button'
      button.className = 'weft-hover-pill'
      button.setAttribute('data-state', 'idle')
      button.innerHTML =
        '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
        '<path d="M5.5 2.5L4 13.5M12 2.5L10.5 13.5M2.5 5.75H13.5M2 10.25H13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
      labelSpan = document.createElement('span')
      labelSpan.textContent = labels().save
      button.appendChild(labelSpan)

      button.addEventListener('mouseenter', () => {
        clearTimeout(hideTimer)
      })
      button.addEventListener('mouseleave', () => {
        scheduleHide(180)
      })
      button.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        void handleSaveClick()
      })

      shadow.appendChild(style)
      shadow.appendChild(button)
      ;(document.documentElement || document.body).appendChild(host)
    }

    function positionBadgeFor(imgEl) {
      if (!button || !imgEl || !imgEl.isConnected) return
      const rect = imgEl.getBoundingClientRect()
      if (rect.width < HOVER_MIN_WIDTH || rect.height < HOVER_MIN_HEIGHT) {
        hideBadgeNow()
        return
      }
      const badgeRect = button.getBoundingClientRect()
      const pos = computeBadgePosition(
        rect,
        { width: window.innerWidth, height: window.innerHeight },
        { width: badgeRect.width || 88, height: badgeRect.height || 28 },
      )
      button.style.left = `${pos.left}px`
      button.style.top = `${pos.top}px`
    }

    function showBadgeFor(imgEl) {
      clearTimeout(hideTimer)
      ensureShadowHost()
      currentImg = imgEl
      if (!saving) {
        button.setAttribute('data-state', 'idle')
        labelSpan.textContent = labels().save
      }
      positionBadgeFor(imgEl)
      button.classList.add('visible')
    }

    function hideBadgeNow() {
      clearTimeout(hideTimer)
      currentImg = null
      if (button) {
        button.classList.remove('visible')
        button.style.top = '-9999px'
        button.style.left = '-9999px'
      }
    }

    function scheduleHide(delayMs = 220) {
      clearTimeout(hideTimer)
      if (saving) return
      hideTimer = setTimeout(() => {
        hideBadgeNow()
      }, delayMs)
    }

    async function handleSaveClick() {
      if (!currentImg || saving) return
      const metrics = readDomImageMetrics(currentImg)
      if (!metrics || !isImageEligible(metrics)) return
      const payload = resolveHoverImagePayload(
        {
          currentSrc: currentImg.currentSrc,
          src: currentImg.src,
          alt: currentImg.alt,
          title: currentImg.title,
          width: metrics.width,
          height: metrics.height,
        },
        { pageUrl: location.href, pageTitle: document.title },
      )

      saving = true
      button.setAttribute('data-state', 'saving')
      labelSpan.textContent = labels().saving

      try {
        const res = await chrome.runtime.sendMessage({
          type: 'weft:hover-save-image',
          payload,
        })
        if (res?.ok) {
          button.setAttribute('data-state', 'saved')
          labelSpan.textContent = labels().saved
          setTimeout(() => {
            saving = false
            if (button) {
              button.setAttribute('data-state', 'idle')
              labelSpan.textContent = labels().save
            }
          }, 1800)
        } else {
          saving = false
          button.setAttribute('data-state', 'error')
          labelSpan.textContent = labels().error
        }
      } catch {
        saving = false
        button.setAttribute('data-state', 'error')
        labelSpan.textContent = labels().error
      }
    }

    function onMouseOver(ev) {
      if (!active) return
      const target = ev.target
      if (!target || target.tagName !== 'IMG') return
      const metrics = readDomImageMetrics(target)
      if (!metrics || !isImageEligible(metrics)) return
      showBadgeFor(target)
    }

    function onMouseOut(ev) {
      if (!active || !currentImg) return
      if (ev.target === currentImg) {
        scheduleHide(220)
      }
    }

    function onViewportMove() {
      if (!active || !currentImg) return
      positionBadgeFor(currentImg)
    }

    function activate() {
      if (active) return
      active = true
      document.addEventListener('mouseover', onMouseOver, { passive: true, capture: true })
      document.addEventListener('mouseout', onMouseOut, { passive: true, capture: true })
      window.addEventListener('scroll', onViewportMove, { passive: true, capture: true })
      window.addEventListener('resize', onViewportMove, { passive: true })
    }

    function deactivate() {
      if (!active) return
      active = false
      document.removeEventListener('mouseover', onMouseOver, true)
      document.removeEventListener('mouseout', onMouseOut, true)
      window.removeEventListener('scroll', onViewportMove, true)
      window.removeEventListener('resize', onViewportMove)
      hideBadgeNow()
      if (host && host.parentNode) {
        host.parentNode.removeChild(host)
      }
      host = null
      button = null
      labelSpan = null
    }

    function syncFromSettings(settings) {
      if (settings?.locale) locale = settings.locale
      const enabled = Boolean(settings?.hoverSaveEnabled)
      const muted = isDomainMuted(location.hostname, settings?.hoverMutedDomains || [])
      if (enabled && !muted) {
        activate()
      } else {
        deactivate()
      }
    }

    return { syncFromSettings, deactivate }
  }

  const exportedApi = {
    HOVER_MIN_WIDTH,
    HOVER_MIN_HEIGHT,
    HOST_TAG_ID,
    normalizeDomain,
    isDomainMuted,
    toggleMutedDomain,
    isImageEligible,
    resolveHoverImagePayload,
    computeBadgePosition,
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportedApi
  } else {
    globalScope.__WEFT_HOVER_OVERLAY__ = exportedApi
  }

  // Auto-boot only inside real browser page content script context.
  if (
    typeof document !== 'undefined' &&
    typeof location !== 'undefined' &&
    typeof chrome !== 'undefined' &&
    chrome.storage?.local &&
    !globalScope.__WEFT_HOVER_OVERLAY_BOOTED__
  ) {
    globalScope.__WEFT_HOVER_OVERLAY_BOOTED__ = true
    const controller = createBrowserController()
    const defaults = { hoverSaveEnabled: false, hoverMutedDomains: [], locale: 'zh-CN' }
    chrome.storage.local.get(defaults).then((settings) => {
      controller.syncFromSettings(settings)
    }).catch(() => {})

    chrome.storage.onChanged?.addListener?.((changes, area) => {
      if (area !== 'local') return
      if (changes.hoverSaveEnabled || changes.hoverMutedDomains || changes.locale) {
        chrome.storage.local.get(defaults).then((settings) => {
          controller.syncFromSettings(settings)
        }).catch(() => {})
      }
    })
  }
})(typeof globalThis !== 'undefined' ? globalThis : self)
