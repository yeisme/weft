import type { ComponentType } from 'react'
import { MotionObject } from './motion'
import type { ObjectKind } from './objectKind'
import type { ObjectProps } from './objectMedia'
import { BookObject, DesignObject, ModelObject, PhotoObject, SlidesObject, VectorObject, VideoObject } from './pictures'
import { AudioObject, FontObject } from './sounds'
import { CodeObject, FileObject, LinkObject, NoteObject, QuoteObject, TableObject } from './texts'
import './objects.css'

const THINGS: Record<ObjectKind, ComponentType<ObjectProps>> = {
  photo: PhotoObject, vector: VectorObject, motion: MotionObject, design: DesignObject, video: VideoObject, audio: AudioObject,
  font: FontObject, model: ModelObject, book: BookObject, slides: SlidesObject, table: TableObject,
  quote: QuoteObject, note: NoteObject, code: CodeObject, link: LinkObject, file: FileObject,
}

/** What a file looks like, without anything around it. Its parent sets the size and `--h`. */
export function ObjectThing({ kind, ...props }: ObjectProps & { kind: ObjectKind }) {
  const Thing = THINGS[kind]
  return <Thing {...props} />
}
