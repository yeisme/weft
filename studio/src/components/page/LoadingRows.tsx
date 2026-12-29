import { Skeleton } from '../ui/Skeleton'

/** Match the title, detail and trailing control of the tall list rows that follow. */
export function LoadingRows({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {[72, 54, 64].map((width) => (
        <div key={width} aria-hidden="true" className="weft-line" data-tall="">
          <Skeleton lines={2} h={10} w={`${width}%`} className="flex-1" />
          <Skeleton w={32} h={12} />
        </div>
      ))}
    </div>
  )
}
