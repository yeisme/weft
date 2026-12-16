(function () {
  var nonce = window.__WEFT_BRIDGE_NONCE__ || '';
  var inspectOn = false;
  var highlightEl = null;
  var observeTimer = null;
  var highlightClearTimer = null;

  function highlightSelector(sel) {
    if (highlightClearTimer) {
      clearTimeout(highlightClearTimer);
      highlightClearTimer = null;
    }
    var box = ensureHighlight();
    if (!sel || typeof sel !== 'string') {
      box.style.display = 'none';
      return;
    }
    var el = null;
    try {
      el = document.querySelector(sel);
    } catch (_) {
      el = null;
    }
    if (!el) {
      box.style.display = 'none';
      return;
    }
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    } catch (_) {}
    var paint = function () {
      var rect = el.getBoundingClientRect();
      box.style.display = 'block';
      box.style.left = rect.left + 'px';
      box.style.top = rect.top + 'px';
      box.style.width = Math.max(8, rect.width) + 'px';
      box.style.height = Math.max(8, rect.height) + 'px';
    };
    paint();
    setTimeout(paint, 220);
    highlightClearTimer = setTimeout(function () {
      if (!inspectOn && highlightEl) highlightEl.style.display = 'none';
    }, 4000);
  }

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

  function parseRGBA(str) {
    if (!str) return null;
    var m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(str);
    if (!m) return null;
    return {
      r: Math.min(255, Math.max(0, Number(m[1]))),
      g: Math.min(255, Math.max(0, Number(m[2]))),
      b: Math.min(255, Math.max(0, Number(m[3]))),
      a: m[4] === undefined ? 1 : Number(m[4]),
    };
  }

  function effectiveBg(el) {
    var cur = el;
    while (cur && cur.nodeType === 1) {
      var cs = window.getComputedStyle(cur);
      var parsed = parseRGBA(cs.backgroundColor);
      if (parsed && parsed.a > 0.12) {
        return { raw: cs.backgroundColor, rgba: parsed };
      }
      cur = cur.parentElement;
    }
    return { raw: 'rgb(255, 255, 255)', rgba: { r: 255, g: 255, b: 255, a: 1 } };
  }

  function relLum(c) {
    function ch(v) {
      var s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
  }

  function contrastRatio(fg, bg) {
    var l1 = relLum(fg);
    var l2 = relLum(bg);
    var hi = Math.max(l1, l2);
    var lo = Math.min(l1, l2);
    return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
  }

  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.getAttribute('data-weft-inspector') === '1') return false;
    var cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function collectObservation() {
    var vw = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
    var vh = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
    var sw = Math.max(vw, (document.documentElement && document.documentElement.scrollWidth) || vw);
    var sh = Math.max(vh, (document.documentElement && document.documentElement.scrollHeight) || vh);
    var horizontalOverflow = sw > vw + 2;

    var overflowSelectors = [];
    if (horizontalOverflow) {
      var all = document.body ? document.body.querySelectorAll('*') : [];
      var seenOv = {};
      for (var i = 0; i < all.length && overflowSelectors.length < 8; i++) {
        var el = all[i];
        if (!isVisible(el)) continue;
        var rect = el.getBoundingClientRect();
        if (rect.right > vw + 2 && rect.width > 0) {
          var sel = cssSelectorFor(el);
          if (!seenOv[sel]) {
            seenOv[sel] = true;
            overflowSelectors.push(sel);
          }
        }
      }
    }

    var brokenImages = [];
    var imgs = document.querySelectorAll('img');
    for (var j = 0; j < imgs.length && brokenImages.length < 10; j++) {
      var img = imgs[j];
      if (img.complete && img.naturalWidth === 0) {
        brokenImages.push({
          selector: cssSelectorFor(img),
          label: (img.getAttribute('alt') || img.getAttribute('src') || 'img').slice(0, 80),
          detail: 'naturalWidth=0 (' + String(img.getAttribute('src') || 'empty src').slice(0, 100) + ')',
        });
      }
    }

    var unlabeledControls = [];
    var interactive = document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea');
    for (var k = 0; k < interactive.length && unlabeledControls.length < 10; k++) {
      var ctrl = interactive[k];
      if (!isVisible(ctrl)) continue;
      var txt = (ctrl.innerText || ctrl.textContent || '').trim();
      var aria = (ctrl.getAttribute('aria-label') || ctrl.getAttribute('aria-labelledby') || ctrl.getAttribute('title') || ctrl.getAttribute('placeholder') || '').trim();
      var hasForLabel = false;
      if (ctrl.id) {
        try {
          hasForLabel = Boolean(document.querySelector('label[for="' + ctrl.id.replace(/"/g, '\\"') + '"]'));
        } catch (_) {}
      }
      if (!txt && !aria && !hasForLabel) {
        unlabeledControls.push({
          selector: cssSelectorFor(ctrl),
          label: ctrl.tagName.toLowerCase(),
          detail: 'Interactive control has no accessible text or aria-label',
        });
      }
    }

    var contrastSamples = [];
    var textEls = document.querySelectorAll('h1, h2, h3, p, button, a, .btn, [role="button"]');
    var seenContrast = {};
    for (var m = 0; m < textEls.length && contrastSamples.length < 12; m++) {
      var tel = textEls[m];
      if (!isVisible(tel)) continue;
      var sampleText = (tel.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 48);
      if (!sampleText) continue;
      var cs = window.getComputedStyle(tel);
      var fg = parseRGBA(cs.color);
      if (!fg) continue;
      var bgInfo = effectiveBg(tel);
      var ratio = contrastRatio(fg, bgInfo.rgba);
      var fontSize = parseFloat(cs.fontSize) || 14;
      var fontWeight = parseInt(cs.fontWeight, 10) || 400;
      var isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
      var passesAA = ratio >= (isLarge ? 3.0 : 4.5);
      var cSel = cssSelectorFor(tel);
      if (seenContrast[cSel]) continue;
      seenContrast[cSel] = true;
      contrastSamples.push({
        selector: cSel,
        text: sampleText,
        foreground: cs.color,
        background: bgInfo.raw,
        ratio: ratio,
        passes_aa: passesAA,
      });
    }

    var navTargets = [];
    var navSeen = {};
    var navEls = document.querySelectorAll('[data-weft-nav], a[href^="#screen:"]');
    for (var n = 0; n < navEls.length; n++) {
      var slug = (navEls[n].getAttribute('data-weft-nav') || (navEls[n].getAttribute('href') || '').replace(/^#screen:/, '')).trim();
      if (slug && !navSeen[slug]) {
        navSeen[slug] = true;
        navTargets.push(slug);
      }
    }

    var headings = [];
    var hEls = document.querySelectorAll('h1, h2, h3');
    for (var h = 0; h < hEls.length && headings.length < 12; h++) {
      var ht = (hEls[h].innerText || hEls[h].textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80);
      if (ht) headings.push(hEls[h].tagName.toLowerCase() + ': ' + ht);
    }

    var bodyText = ((document.body && document.body.innerText) || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    var errs = Array.isArray(window.__WEFT_ERRS__) ? window.__WEFT_ERRS__.slice(0, 15) : [];

    return {
      preview_state: document.documentElement.getAttribute('data-weft-state') || 'default',
      viewport_width: vw,
      viewport_height: vh,
      scroll_width: sw,
      scroll_height: sh,
      horizontal_overflow: horizontalOverflow,
      overflow_selectors: overflowSelectors,
      runtime_errors: errs,
      broken_images: brokenImages,
      unlabeled_controls: unlabeledControls,
      contrast_samples: contrastSamples,
      nav_targets: navTargets,
      headings: headings,
      interactive_count: interactive.length,
      visible_text_sample: bodyText,
    };
  }

  function postObservation() {
    try {
      window.parent.postMessage({
        type: 'weft:proto:observation',
        nonce: nonce,
        observation: collectObservation(),
      }, '*');
    } catch (_) {}
  }

  function scheduleObservation(delayMs) {
    if (observeTimer) clearTimeout(observeTimer);
    observeTimer = setTimeout(function () {
      observeTimer = null;
      if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(function () { postObservation(); });
      } else {
        postObservation();
      }
    }, delayMs || 180);
  }

  window.addEventListener('error', function () { scheduleObservation(80); });
  window.addEventListener('unhandledrejection', function () { scheduleObservation(80); });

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
      scheduleObservation(160);
    } else if (data.type === 'weft:host:set-tweak') {
      applyTweak(data.key, data.value, data.cssVar);
      scheduleObservation(180);
    } else if (data.type === 'weft:host:set-state') {
      document.documentElement.setAttribute('data-weft-state', String(data.state || 'default'));
      window.dispatchEvent(new CustomEvent('weft:state', { detail: { state: data.state || 'default' } }));
      scheduleObservation(160);
    } else if (data.type === 'weft:host:inspect') {
      inspectOn = Boolean(data.enabled);
      if (!inspectOn && highlightEl) highlightEl.style.display = 'none';
      document.documentElement.style.cursor = inspectOn ? 'crosshair' : '';
    } else if (data.type === 'weft:host:observe') {
      postObservation();
    } else if (data.type === 'weft:host:highlight-selector') {
      highlightSelector(data.selector);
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
      var cs = window.getComputedStyle(target);
      var rect = target.getBoundingClientRect();
      window.parent.postMessage({
        type: 'weft:proto:pin',
        nonce: nonce,
        selector: cssSelectorFor(target),
        label: label || target.tagName.toLowerCase(),
        xPct: Math.round((e.clientX / vw) * 1000) / 10,
        yPct: Math.round((e.clientY / vh) * 1000) / 10,
        outerHTML: String(target.outerHTML || '').replace(/\s+/g, ' ').slice(0, 240),
        styles: {
          fontSize: cs.fontSize,
          color: cs.color,
          backgroundColor: cs.backgroundColor,
          width: Math.round(rect.width) + 'px',
          height: Math.round(rect.height) + 'px'
        }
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
  if (document.readyState === 'complete') {
    scheduleObservation(220);
  } else {
    window.addEventListener('load', function () { scheduleObservation(220); });
  }
})();
