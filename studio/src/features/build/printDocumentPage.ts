// Only the offline page made by workpage is printable. Keep its embedded images
// and print stylesheet, but forbid scripts, forms and network subresources.
const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">`

/** A print request cannot tell whether the user saved, printed or cancelled. */
export function printDocumentPage(html: string, title: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const frame = document.createElement('iframe')
    frame.title = title
    frame.tabIndex = -1
    frame.setAttribute('aria-hidden', 'true')
    frame.setAttribute('sandbox', 'allow-same-origin allow-modals')
    frame.referrerPolicy = 'no-referrer'
    // display:none can produce a blank page in a printing engine.
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:1px;border:0;pointer-events:none'
    let timer: number
    let started = false
    const finish = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      frame.remove()
      if (started) resolve()
      else reject(new Error('Print dialog unavailable'))
    }
    frame.addEventListener('load', () => {
      if (signal.aborted || !frame.isConnected) return
      try {
        const view = frame.contentWindow
        if (!view?.print) return finish()
        // A host may defer beforeprint until the load callback returns. Replace
        // the short unsupported-host timeout as soon as the browser responds.
        let returned = false
        view.addEventListener('beforeprint', () => {
          if (!frame.isConnected) return
          started = true
          clearTimeout(timer)
          timer = window.setTimeout(finish, 90_000)
          if (returned) resolve()
        }, { once: true })
        view.addEventListener('afterprint', () => {
          started = true
          finish()
        }, { once: true })
        clearTimeout(timer)
        timer = window.setTimeout(finish, 2_000)
        view.print()
        returned = true
        if (started) resolve()
      } catch {
        started = false
        finish()
      }
    }, { once: true })
    frame.addEventListener('error', finish, { once: true })
    signal.addEventListener('abort', finish, { once: true })
    timer = window.setTimeout(finish, 30_000)
    try {
      frame.srcdoc = /<head>/i.test(html) ? html.replace(/<head>/i, '$&' + POLICY) : POLICY + html
      document.body.append(frame)
    } catch {
      finish()
    }
  })
}
