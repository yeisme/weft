import { useEffect, useMemo, useRef } from 'react'
import type { AnimationItem } from 'lottie-web'
import { useSeen } from '../../../components/page/useSeen'
import { useUIStore } from '../../../state/ui'
import { useFileText } from '../look/useFileText'
import { documentUrl, isLottieAnimationData } from '../media/mediaKind'
import type { ObjectProps } from './objectMedia'
import { CodeObject } from './texts'

function isAnimation(text: string): boolean {
  try {
    return isLottieAnimationData(JSON.parse(text))
  } catch {
    return false
  }
}

/** Many begin with an empty picture, so a still one shows a moment from further in. */
const rest = (film: AnimationItem | null) => film?.goToAndStop(Math.round(film.totalFrames * 0.4), true)

/** An animation (Lottie) stands still like any picture, and plays while the pointer is over it. Its player is only loaded with the first one in sight. */
export function MotionObject({ asset }: Pick<ObjectProps, 'asset'>) {
  const face = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const film = useRef<AnimationItem | null>(null)
  const still = useUIStore((s) => s.reducedMotion)
  const { data: text, isError } = useFileText(documentUrl(asset), useSeen(face))
  const broken = useMemo(() => isError || (text !== undefined && !isAnimation(text)), [isError, text])
  useEffect(() => {
    const box = stage.current
    if (!text || broken || !box) return
    let gone = false
    void import('lottie-web/build/player/lottie_light').then(({ default: player }) => {
      if (gone) return
      // The player writes into what it is given, so it gets a copy of its own.
      film.current = player.loadAnimation({ container: box, renderer: 'svg', loop: true, autoplay: false, animationData: JSON.parse(text) })
      rest(film.current)
    })
    return () => { gone = true; film.current?.destroy(); film.current = null }
  }, [broken, text])
  if (broken) return <CodeObject asset={asset} />
  return (
    <div ref={face} className="obj-face obj-ground obj-vector" data-testid={`motion-${asset.id}`}
      onPointerEnter={() => { if (!still && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) film.current?.goToAndPlay(0, true) }} onPointerLeave={() => rest(film.current)}>
      <div ref={stage} className="obj-fit" />
    </div>
  )
}
