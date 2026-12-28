import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { issueScreenPreviewCap, type PrototypeScreenDTO } from '../../api/endpoints/prototypes'
import { useSeen } from '../../components/page/useSeen'

const SIZES: Record<string, [number, number]> = { desktop: [1280, 800], tablet: [820, 1100], mobile: [390, 844] }

/** A screen as it is, made small. It is a picture here: nothing in it runs and nothing in it can be pressed. */
export function ScreenPicture({ prototypeId, screen, device }: { prototypeId: string; screen: PrototypeScreenDTO; device: string }) {
  const box = useRef<HTMLDivElement>(null)
  const seen = useSeen(box)
  const [width, height] = SIZES[device] ?? SIZES.desktop
  // Drawn as large as it is made for and then scaled, so its lines break where they really do.
  useLayoutEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const fit = () => el.style.setProperty('--k', String(el.clientWidth / width))
    const watch = new ResizeObserver(fit)
    watch.observe(el)
    fit()
    return () => watch.disconnect()
  }, [width])
  // An address is good for one visit only, so it is asked for again when the screen has changed and not before.
  const cap = useQuery({
    queryKey: ['prototypes', 'picture', prototypeId, screen.id, screen.html_blob_sha256 ?? screen.revision],
    queryFn: () => issueScreenPreviewCap(prototypeId, screen.id),
    enabled: seen, staleTime: Infinity, retry: false,
  })
  return (
    <div ref={box} className="weft-screen" data-device={device in SIZES ? device : 'desktop'} style={{ '--w': width, '--h': height } as CSSProperties}>
      {cap.data && <iframe src={cap.data.url} sandbox="" loading="lazy" tabIndex={-1} aria-hidden="true" title="" width={width} height={height} />}
    </div>
  )
}
