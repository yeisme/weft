(function () {
  var nonce = window.__WEFT_BRIDGE_NONCE__ || '';
  var inspectOn = false;
  var highlightEl = null;

  function ensureHighlight() {
    if (highlightEl) return highlightEl;
    highlightEl = document.createElement('div');
    highlightEl.setAttribute('data-weft-inspector', '1');
    highlightEl.style.cssText =
      'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #A8482A;' +
      'background:rgba(168,72,42,0.10);border-radius:4px;display:none;transition:all 80ms ease;';
    document.documentElement.appendChild(highlightEl);
    return highlightEl;
  }

  function cssSelectorFor(el) {
    if (!el || el.nodeType !== 1) return 'body';
    if (el.id) return '#' + el.id;
    var parts = [];
    var cur = el;
    var depth = 0;
    while (cur && cur.nodeType === 1 && depth < 4 && cur !== document.documentElement) {
      var tag = cur.tagName.toLowerCase();
      if (cur.getAttribute('data-weft-id')) {
        parts.unshift(tag + '[data-weft-id="' + cur.getAttribute('data-weft-id') + '"]');
        break;
      }
      var cls = (cur.className && typeof cur.className === 'string')
        ? cur.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.')
        : '';
      parts.unshift(cls ? tag + '.' + cls : tag);
      cur = cur.parentElement;
      depth++;
    }
    return parts.join(' > ') || 'body';
  }

  function applyTokens(vars) {
    if (!vars || typeof vars !== 'object') return;
    var root = document.documentElement;
    Object.keys(vars).forEach(function (k) {
      if (k.indexOf('--') === 0 && typeof vars[k] === 'string') {
        root.style.setProperty(k, vars[k]);
      }
    });
  }

  function applyTweak(key, value, cssVar) {
    if (!window.__WEFT_TWEAKS__) window.__WEFT_TWEAKS__ = {};
    window.__WEFT_TWEAKS__[key] = value;
    if (cssVar && cssVar.indexOf('--') === 0) {
      document.documentElement.style.setProperty(cssVar, String(value));
    }
    var targets = document.querySelectorAll('[data-weft-tweak="' + key + '"]');
    targets.forEach(function (node) {
      var prop = node.getAttribute('data-weft-tweak-prop') || 'text';
      if (prop === 'text') node.textContent = String(value);
      else if (prop.indexOf('--') === 0) node.style.setProperty(prop, String(value));
      else node.setAttribute(prop, String(value));
    });
    window.dispatchEvent(new CustomEvent('weft:tweak', { detail: { key: key, value: value } }));
  }

  window.addEventListener('message', function (ev) {
    var data = ev && ev.data;
    if (!data || typeof data !== 'object' || (nonce && data.nonce !== nonce)) return;
    if (data.type === 'weft:host:apply-tokens') {
      applyTokens(data.vars);
      if (data.colorMode === 'dark' || data.colorMode === 'light') {
        document.documentElement.style.colorScheme = data.colorMode;
        document.documentElement.setAttribute('data-color-mode', data.colorMode);
      }
    } else if (data.type === 'weft:host:set-tweak') {
      applyTweak(data.key, data.value, data.cssVar);
    } else if (data.type === 'weft:host:set-state') {
      document.documentElement.setAttribute('data-weft-state', String(data.state || 'default'));
      window.dispatchEvent(new CustomEvent('weft:state', { detail: { state: data.state || 'default' } }));
    } else if (data.type === 'weft:host:inspect') {
      inspectOn = Boolean(data.enabled);
      if (!inspectOn && highlightEl) highlightEl.style.display = 'none';
      document.documentElement.style.cursor = inspectOn ? 'crosshair' : '';
    }
  });

  document.addEventListener('mousemove', function (e) {
    if (!inspectOn) return;
    var el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el.getAttribute('data-weft-inspector') === '1') return;
    var rect = el.getBoundingClientRect();
    var box = ensureHighlight();
    box.style.display = 'block';
    box.style.left = rect.left + 'px';
    box.style.top = rect.top + 'px';
    box.style.width = rect.width + 'px';
    box.style.height = rect.height + 'px';
  }, true);

  document.addEventListener('click', function (e) {
    var target = e.target;
    if (inspectOn && target && target.nodeType === 1) {
      e.preventDefault();
      e.stopPropagation();
      var vw = Math.max(1, window.innerWidth);
      var vh = Math.max(1, window.innerHeight);
      var label = (target.innerText || target.getAttribute('aria-label') || target.tagName || '').trim().slice(0, 64);
      window.parent.postMessage({
        type: 'weft:proto:pin',
        nonce: nonce,
        selector: cssSelectorFor(target),
        label: label || target.tagName.toLowerCase(),
        xPct: Math.round((e.clientX / vw) * 1000) / 10,
        yPct: Math.round((e.clientY / vh) * 1000) / 10
      }, '*');
      return;
    }
    var navEl = target && target.closest ? target.closest('[data-weft-nav], a[href^="#screen:"]') : null;
    if (navEl) {
      var slug = navEl.getAttribute('data-weft-nav') || (navEl.getAttribute('href') || '').replace(/^#screen:/, '');
      if (slug) {
        e.preventDefault();
        window.parent.postMessage({ type: 'weft:proto:navigate', nonce: nonce, targetSlug: slug }, '*');
      }
    }
  }, true);

  window.parent.postMessage({ type: 'weft:proto:ready', nonce: nonce }, '*');
})();
