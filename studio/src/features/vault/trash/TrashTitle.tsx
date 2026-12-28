import { ChevronRight } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { FolderGlyph, SmartFolderGlyph } from '../../../components/icons/places'
import { useI18n } from '../../../i18n'
import { trashUrl } from './trashWords'
import { useTrashPages } from './useTrashPages'

/** The trash as the title of the window, or the way down to the folder in it that is shown. */
export function TrashTitle() {
  const zh = useI18n().locale === 'zh-CN'
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { about } = useTrashPages(params.get('in') ?? undefined)
  const name = zh ? '回收站' : 'Trash'
  const here = about?.folder
  if (!params.get('in') || !here) return <h1 className="weft-place"><span className="weft-place-name">{name}</span></h1>
  const step = (label: string, id?: string) => (
    <span key={id ?? 'trash'} className="weft-place-step">
      <button type="button" onClick={() => navigate(trashUrl(id))}>{label}</button>
      <ChevronRight size={12} strokeWidth={2.2} aria-hidden="true" />
    </span>
  )
  return (
    <h1 className="weft-place" data-testid="trash-title">
      <span className="weft-place-way">{step(name)}{about.trail?.map((folder) => step(folder.name, folder.id))}</span>
      <span className="weft-place-here" data-still="">{here.kind === 'smart' ? <SmartFolderGlyph size={18} color={here.color} /> : <FolderGlyph size={18} color={here.color} open />}<span className="weft-place-name">{here.name}</span></span>
    </h1>
  )
}
