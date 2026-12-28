import type { CSSProperties } from 'react'
import type { AssetDTO } from '../../../api/types.gen'
import { objectKind, objectRatio } from './objectKind'
import { ObjectThing } from './ObjectThing'

/** One thing as it looks in the library, as wide as there is room and no higher than asked. */
export function ObjectLook({ asset, room, tallest, className }: { asset: AssetDTO; room: number; tallest: number; className?: string }) {
  const kind = objectKind(asset)
  const height = Math.round(Math.min(tallest, room / objectRatio(asset, kind)))
  return <div className={className} style={{ height, '--h': `${height}px` } as CSSProperties}><ObjectThing asset={asset} kind={kind} height={height} /></div>
}
