import { useEffect, useState, type RefObject } from 'react'

interface UseVirtualGridOptions {
  containerRef: RefObject<HTMLDivElement | null>
  totalCount: number
  rowHeight: number
  minColWidth?: number
  gap?: number
  overscanRows?: number
  fixedColumns?: number
}

export interface VirtualGridWindow {
  columns: number
  totalRows: number
  totalHeight: number
  startRow: number
  endRow: number
  startIndex: number
  endIndex: number
  offsetTop: number
  containerWidth: number
}

export function useVirtualGrid({
  containerRef,
  totalCount,
  rowHeight,
  minColWidth = 220,
  gap = 12,
  overscanRows = 3,
  fixedColumns,
}: UseVirtualGridOptions): VirtualGridWindow {
  const [metrics, setMetrics] = useState({ width: 960, height: 720, scrollTop: 0 })

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const updateSize = () => {
      const w = el.clientWidth || 960
      const h = el.clientHeight || 720
      setMetrics((prev) =>
        prev.width === w && prev.height === h ? prev : { ...prev, width: w, height: h },
      )
    }

    const onScroll = () => {
      const nextTop = el.scrollTop
      setMetrics((prev) => (prev.scrollTop === nextTop ? prev : { ...prev, scrollTop: nextTop }))
    }

    updateSize()
    el.addEventListener('scroll', onScroll, { passive: true })

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => updateSize())
      ro.observe(el)
    }
    window.addEventListener('resize', updateSize)

    return () => {
      el.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', updateSize)
      ro?.disconnect()
    }
  }, [containerRef])

  const columns =
    fixedColumns ?? Math.max(1, Math.floor((metrics.width + gap) / (minColWidth + gap)))
  const totalRows = Math.ceil(totalCount / columns)
  const stride = rowHeight + gap
  const totalHeight = totalRows > 0 ? totalRows * stride - gap : 0

  const visibleStartRow = Math.max(0, Math.floor(metrics.scrollTop / stride) - overscanRows)
  const visibleRowCount = Math.ceil(metrics.height / stride) + overscanRows * 2
  const startRow = visibleStartRow
  const endRow = Math.min(totalRows, startRow + visibleRowCount)
  const startIndex = startRow * columns
  const endIndex = Math.min(totalCount, endRow * columns)
  const offsetTop = startRow * stride

  return {
    columns,
    totalRows,
    totalHeight,
    startRow,
    endRow,
    startIndex,
    endIndex,
    offsetTop,
    containerWidth: metrics.width,
  }
}
