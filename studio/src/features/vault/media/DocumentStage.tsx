import { FramedPage } from '../look/FramedPage'
import { TextPage, type TextPageProps } from '../look/TextPage'
import { isSandboxedHtmlOrSvg } from './mediaKind'

interface DocumentStageProps extends TextPageProps {
  mediaKind?: string
}

/** A document as large as the stage: pages the browser draws in a frame of their own, writing set to be read. */
export function DocumentStage({ mediaKind, ...text }: DocumentStageProps) {
  const mime = (text.mime ?? '').toLowerCase()
  if (isSandboxedHtmlOrSvg(mime, mediaKind)) return <FramedPage src={text.src} title={text.title} />
  if (mime === 'application/pdf') return <FramedPage src={text.src} title={text.title} pdf />
  return <TextPage {...text} />
}
