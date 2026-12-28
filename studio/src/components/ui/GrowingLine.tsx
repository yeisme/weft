import { useLayoutEffect, useRef } from 'react'

/** One line of words that grows with them. Return goes on instead of breaking the line. */
export function GrowingLine({ value, onChange, ...rest }: { value: string; onChange: (next: string) => void } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'>) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px` }
    fit()
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit)
    if (el.parentElement) watch?.observe(el.parentElement)
    return () => watch?.disconnect()
  }, [value])
  return (
    <textarea ref={ref} rows={1} value={value} onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, ' '))}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur() } }} {...rest} />
  )
}
