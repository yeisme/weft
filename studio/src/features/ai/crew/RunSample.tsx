import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Pause, Play } from 'lucide-react'
import { useI18nStore } from '../../../i18n'
import { cachedAssets } from '../../../state/assetLists'
import { pictureUrl } from '../../vault/media/mediaKind'
import { RunTreeCard } from './RunTreeCard'
import { SAMPLE_LENGTH, sampleRun } from './runSampleData'
import { clock } from './runTree'

/** The run card with a script behind it: no agent works here, and it says so. Pictures are the newest in the library. */
export function RunSample() {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const client = useQueryClient()
  const [at, setAt] = useState(0)
  const [state, setState] = useState<'playing' | 'paused' | 'stopped'>('playing')
  const pictures = useMemo(() => cachedAssets(client).filter((a) => a.blob?.media_kind === 'image' && pictureUrl(a)).slice(0, 4).map((a) => a.id), [client])

  const playing = state === 'playing' && at < SAMPLE_LENGTH

  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      setAt((t) => Math.min(SAMPLE_LENGTH, t + now - last))
      last = now
    }, 80)
    return () => clearInterval(timer)
  }, [playing])
  const play = () => { if (at >= SAMPLE_LENGTH) setAt(0); setState('playing') }
  return (
    <div className="run-room" data-testid="run-sample">
      <p className="run-banner">{zh ? '示例数据，没有真的运行 Agent。真正的多 Agent 在第 2 批接上。' : 'Sample data. No agent is running. The real thing arrives with batch 2.'}</p>
      <RunTreeCard run={sampleRun(at, zh, pictures, state === 'stopped')} onStop={() => setState('stopped')} onAgain={() => { setAt(0); setState('playing') }} />
      <div className="run-scrub">
        <button type="button" onClick={() => (playing ? setState('paused') : play())} aria-label={playing ? (zh ? '暂停示例' : 'Pause the sample') : zh ? '播放示例' : 'Play the sample'}>
          {playing ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 translate-x-px fill-current" />}
        </button>
        <input type="range" min={0} max={SAMPLE_LENGTH} step={100} value={at} aria-label={zh ? '拖到任意时刻' : 'Any moment of the sample'}
          onInput={(e) => { setState('paused'); setAt(Number(e.currentTarget.value)) }} />
        <span>{clock(at)} / {clock(SAMPLE_LENGTH)}</span>
      </div>
    </div>
  )
}
