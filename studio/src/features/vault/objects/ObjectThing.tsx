import type { ComponentType } from 'react'
import type { ObjectKind } from './objectKind'
import type { ObjectProps } from './objectMedia'
import { CardObject, ClippingObject, CodeObject, LedgerObject, SheetObject } from './papers'
import { AcetateObject, DrawingObject, FilmObject, PrintObject } from './pictures'
import { BookletObject, BoxObject, SleeveObject, SlidesObject, SpecimenObject, TurntableObject } from './things'
import './objects.css'

const THINGS: Record<ObjectKind, ComponentType<ObjectProps>> = {
  print: PrintObject, drawing: DrawingObject, acetate: AcetateObject, film: FilmObject, sleeve: SleeveObject,
  specimen: SpecimenObject, turntable: TurntableObject, booklet: BookletObject, slides: SlidesObject, ledger: LedgerObject,
  card: CardObject, sheet: SheetObject, code: CodeObject, clipping: ClippingObject, box: BoxObject,
}

/** The thing a file is, without anything around it. Its parent sets the size and `--h`. */
export function ObjectThing({ kind, ...props }: ObjectProps & { kind: ObjectKind }) {
  const Thing = THINGS[kind]
  return <Thing {...props} />
}
