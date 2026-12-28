import '@testing-library/jest-dom/vitest'
import { configure, fireEvent } from '@testing-library/react'
import { options } from 'preact'
import '../app/preactGaps'

// A page is fetched the first time it is shown, all of it. With the whole suite running beside it that takes longer than the
// second a test waits by default, and what is slow then is the computer and not the page.
configure({ asyncUtilTimeout: 3000 })

/**
 * Studio runs on Preact, which listens to the events of the browser where React has its own. The testing library speaks to
 * React, so what a hand does is put here the way a browser tells it.
 */
const { change, click } = fireEvent

// Whoever types sends `input` with every letter. `change` comes at the end, and nobody waits for that.
const typed = (el: unknown) => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !/^(checkbox|radio|file)$/.test(el.type))
fireEvent.change = (el, init) => (typed(el) ? fireEvent.input(el, init) : change(el, init))

// A press on something that is switched off reaches nobody.
fireEvent.click = (el, init) => (el instanceof Element && el.closest(':disabled') ? false : click(el, init))

// The pointer comes to a thing through everything that thing lies in, and leaves it the same way.
for (const kind of ['mouseEnter', 'mouseLeave', 'pointerEnter', 'pointerLeave'] as const) {
  const send = fireEvent[kind]
  fireEvent[kind] = (el, init) => {
    const other = (init as MouseEventInit | undefined)?.relatedTarget
    const way: Element[] = []
    for (let at = el instanceof Element ? el : null; at && !(other instanceof Node && at.contains(other)); at = at.parentElement) way.push(at)
    if (way.length === 0) return send(el, init)
    if (kind.endsWith('Enter')) way.reverse()
    return way.map((at) => send(at, init)).every(Boolean)
  }
}

// Effects run after the next frame, when stores are subscribed to as well. Between two things a person does there is always
// one. A test goes faster than that, so the frame comes at once. (`act` puts a queue of its own here while it runs.)
const soon = setTimeout
options.requestAnimationFrame = (flush) => { soon(flush, 0) }
