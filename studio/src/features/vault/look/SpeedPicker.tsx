import { useI18n } from '../../../i18n'

const SPEEDS = [0.5, 1, 1.5, 2] as const

export function SpeedPicker({ value, onChange, testId }: { value: number; onChange: (speed: number) => void; testId?: string }) {
  const zh = useI18n().locale === 'zh-CN'
  return (
    <div className="weft-seg" role="group" aria-label={zh ? '播放速度' : 'Speed'}>
      {SPEEDS.map((speed) => <button key={speed} type="button" data-testid={testId && `${testId}-${speed}`} aria-pressed={value === speed} onClick={() => onChange(speed)}>{speed}×</button>)}
    </div>
  )
}
