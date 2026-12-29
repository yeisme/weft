import { useLayoutEffect, useRef } from 'react'

/** One line of words that grows with them. Return goes on instead of breaking the line. */
export function GrowingLine({ value, onChange, ...rest }: { value: string; onChange: (next: string) => void } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'>) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px` }
    fit()
    // Only another width breaks the words anew. It grows in the next frame, because its growing changes the size of what is watched.
    let wide = el.parentElement?.clientWidth
    let next = 0
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      if (el.parentElement?.clientWidth === wide) return
      wide = el.parentElement?.clientWidth
      cancelAnimationFrame(next)
      next = requestAnimationFrame(fit)
    })
    if (el.parentElement) watch?.observe(el.parentElement)
    return () => { watch?.disconnect(); cancelAnimationFrame(next) }
  }, [value])
  return (
    <textarea ref={ref} rows={1} value={value} onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, ' '))}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur() } }} {...rest} />
  )
}
