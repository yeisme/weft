import { AudioLines, BookOpen, Box, Code2, File, FileText, Film, Image, Link2, Presentation, Shapes, Table2, Type, type LucideIcon } from 'lucide-react'
import type { AssetDTO } from '../../../api/types.gen'
import { objectKind, type ObjectKind } from './objectKind'

const MARKS: Partial<Record<ObjectKind, LucideIcon>> = {
  photo: Image, design: Shapes, vector: Shapes, video: Film, motion: Film, audio: AudioLines, font: Type, model: Box, book: BookOpen, slides: Presentation, table: Table2, code: Code2, link: Link2, note: FileText, quote: FileText,
}

/** The sign of a kind, for small places where a thing without a picture would leave a hole. */
export function KindMark({ asset, size }: { asset: AssetDTO; size: number }) {
  const Mark = MARKS[objectKind(asset)] ?? File
  return <Mark size={size} strokeWidth={1.7} />
}
