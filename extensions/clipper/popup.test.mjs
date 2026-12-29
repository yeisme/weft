import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { clipPageFormat, clipSource, nextFolder } from './popup.js'
import { MESSAGES } from './i18n.js'

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')

test('only web addresses are attached and login data is left off the saved source', () => {
  assert.equal(clipSource('https://reader:example@example.test/p?q=text&access_token=example&utm_source=mail#key=example'), 'https://example.test/p?q=text')
  assert.equal(clipSource('https://example.test/p?API_KEY=test&signature=test&ok=1#part'), 'https://example.test/p?ok=1#part')
  for (const url of ['', 'about:blank', 'chrome://settings', 'file:///not-a-web-page', 'data:text/html,test']) {
    assert.equal(clipSource(url), '')
  }
})

test('a link, an edited address or a navigated tab never includes the tab snapshot', () => {
  const url = 'https://example.test/article'
  const changed = url + '/new'
  assert.ok(clipPageFormat('markdown', url, url, { url }, 'text'))
  assert.equal(clipPageFormat('url', url, url, { url }, 'text'), false)
  assert.equal(clipPageFormat('markdown', changed, url, { url }, 'text'), false)
  assert.equal(clipPageFormat('markdown', url, url, { url: changed }, 'text'), false)
  assert.equal(clipPageFormat('markdown', url, url, null, ''), false)
  assert.doesNotMatch(read('popup.js'), /html_snapshot\s*:/)
})

test('the folder combobox has a labelled list and bounds keyboard navigation to its choices', () => {
  const html = read('popup.html')
  assert.doesNotMatch(html, /<select\b/)
  assert.match(html, /role="combobox"[^>]+aria-controls="folderOptions"/)
  assert.match(html, /id="folderOptions" role="listbox" aria-labelledby="folderLabel"/)
  assert.equal(nextFolder('ArrowDown', 1, 3), 2)
  assert.equal(nextFolder('ArrowDown', 2, 3), 2)
  assert.equal(nextFolder('ArrowUp', 0, 3), 0)
  assert.equal(nextFolder('Home', 2, 3), 0)
  assert.equal(nextFolder('End', 1, 3), 2)
  assert.equal(nextFolder('Escape', 0, 3), null)
})

test('all popup labels and hints are translated and theme colours follow Studio', () => {
  const html = read('popup.html')
  assert.deepEqual(Object.keys(MESSAGES.en).sort(), Object.keys(MESSAGES['zh-CN']).sort())
  for (const [, key] of html.matchAll(/data-(?:i18n(?:-[a-z]+)?|hint)="([^"]+)"/g)) {
    for (const dictionary of Object.values(MESSAGES)) assert.ok(dictionary[key]?.trim(), key)
  }
  const css = read('styles.css')
  const tokens = read('../../studio/src/styles/paperTokens.css')
  for (const theme of ['light', 'dark', 'sage', 'sand', 'midnight']) {
    assert.ok(html.includes('data-look="' + theme + '"'))
    const lookup = '[data-theme="' + theme + '"] {'
    const values = tokens.split(lookup)[1].split('}')[0]
    const rules = css.split(theme === 'light' ? ':root {' : lookup)[theme === 'light' ? 2 : 1].split('}')[0]
    for (const [, name, value] of rules.matchAll(/--([\w-]+): ([^;]+);/g)) {
      const token = ({ bg: 'bg-canvas', focus: 'focus-ring' })[name] || name
      assert.ok(values.includes('--' + token + ': ' + value + ';'), theme + ' ' + name)
    }
  }
})

test('keeps the mobile touch gap between controls in separate rows and below the fixed tabs', () => {
  const mobile = read('styles.css').replace(/\/\*.*?\*\//gs, '').split('@media (max-width: 767px)')[1].split('\n}')[0]
  const rules = [...mobile.matchAll(/([^{}]+)\{([^{}]+)\}/g)]
  for (const target of ['#content', '.about', '.address', '.title.small', '.plates', '#manualCfgToggle']) {
    assert.ok(rules.some(([, names, props]) => names.trim().split(/,\s*/).includes(target) && props.includes('margin-top: 8px;')), target)
  }
  assert.match(mobile, /#moreToggle \{[^}]*margin-block: 4px;/)
})
