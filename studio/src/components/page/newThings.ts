import { useCallback, type ComponentType } from 'react'
import { CheckSquare, FileText, FolderSearch, Globe, LayoutGrid, Upload } from 'lucide-react'
import { useUIStore, type QuickCreateActionId } from '../../state/ui'

export type NewThingId = 'local' | 'smart_folder' | Exclude<QuickCreateActionId, 'menu'>

export interface NewThing {
  id: NewThingId
  name: { zh: string; en: string }
  /** What comes of it, in one sentence. */
  about: { zh: string; en: string }
  Icon: ComponentType<{ size?: number; strokeWidth?: number }>
  /** The keys that do the same on any page. */
  keys?: readonly string[]
}

/** Everything that can be made from anywhere, by one name wherever it is offered. */
export const NEW_THINGS: readonly NewThing[] = [
  { id: 'local', name: { zh: '采集', en: 'Capture' }, about: { zh: '拖文件进来，或者贴上链接和文字。', en: 'Drop files, or paste a link or some text.' }, Icon: Upload, keys: ['mod', 'N'] },
  { id: 'url', name: { zh: '存一个网页', en: 'Save a web page' }, about: { zh: '收进素材库，也可以隔几天回去看看有没有更新。', en: 'Goes into the library. Weft can look at it again every few days.' }, Icon: Globe, keys: ['alt', 'shift', 'U'] },
  { id: 'task', name: { zh: '新建任务', en: 'New task' }, about: { zh: '写下一件要做的事。', en: 'Write down something to do.' }, Icon: CheckSquare, keys: ['alt', 'shift', 'T'] },
  { id: 'topic', name: { zh: '新建话题', en: 'New topic' }, about: { zh: '把围绕一件事的素材和任务放到一起。', en: 'Keeps the assets and tasks about one thing together.' }, Icon: LayoutGrid, keys: ['alt', 'shift', 'P'] },
  { id: 'project', name: { zh: '新建文档', en: 'New document' }, about: { zh: '起个名字就能开始写。', en: 'Give it a name and start writing.' }, Icon: FileText, keys: ['alt', 'shift', 'B'] },
  { id: 'smart_folder', name: { zh: '新建智能文件夹', en: 'New smart folder' }, about: { zh: '说好条件，符合的素材自己进来。', en: 'Say what belongs in it, and whatever matches comes in.' }, Icon: FolderSearch },
]

/** Opens the dialog that makes it. */
export function useMakeNew(): (id: NewThingId) => void {
  const capture = useUIStore((s) => s.openCaptureModal)
  const quick = useUIStore((s) => s.openQuickCreate)
  const rules = useUIStore((s) => s.openSmartFolderModal)
  return useCallback((id) => {
    if (id === 'local') capture('local')
    else if (id === 'smart_folder') rules()
    else quick(id)
  }, [capture, quick, rules])
}
