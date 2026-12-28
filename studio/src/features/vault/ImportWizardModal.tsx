import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Bookmark, BookOpen, Check, FolderArchive, FolderTree, type LucideIcon } from 'lucide-react'
import { runVaultImport, type ImportSource, type VaultImportResponse, type VaultImportSampleItem } from '../../api/endpoints/import'
import { listCollections } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { CollectionDTO } from '../../api/types.gen'
import { buildLibraryUrl } from '../../app/router'
import { Say } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Field, Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { buildFolderPathOptions } from './folderTree'
import './moveIn.css'

export interface ImportWizardModalProps {
  open: boolean
  onClose: () => void
  folders?: CollectionDTO[]
  defaultCollectionId?: string
  onImported?: (result: VaultImportResponse) => void
}

const SOURCES: readonly { id: ImportSource; Icon: LucideIcon; name: [string, string]; about: [string, string]; where: string }[] = [
  { id: 'eagle', Icon: FolderArchive, name: ['Eagle', 'Eagle'], about: ['标签、评分、备注和文件夹都跟着来', 'Tags, ratings, notes and folders come along'], where: '~/Pictures/Design.library' },
  { id: 'obsidian', Icon: BookOpen, name: ['Obsidian', 'Obsidian'], about: ['笔记、标签和附件', 'Notes, tags and attachments'], where: '~/Documents/MyVault' },
  { id: 'bookmarks', Icon: Bookmark, name: ['浏览器书签', 'Browser bookmarks'], about: ['Chrome、Arc 或 Raindrop 导出的 HTML 文件', 'The HTML file that Chrome, Arc or Raindrop exports'], where: '~/Downloads/bookmarks.html' },
  { id: 'dir', Icon: FolderTree, name: ['一个文件夹', 'A folder'], about: ['里面的图片、影音、文档和代码，连同子文件夹', 'Pictures, sound, film, documents and code in it, with the folders inside'], where: '~/Pictures/References' },
]

const TOUCHED = [queryKeys.vaultAssetsAll, queryKeys.vaultFacets, queryKeys.vaultCollectionsAll, queryKeys.tags, queryKeys.insights]

/** What will come in, or what came in: the numbers in one line, and a few names to recognise it by. */
function Account({ data, done }: { data: VaultImportResponse; done: boolean }) {
  const zh = useI18n().locale === 'zh-CN'
  const samples: VaultImportSampleItem[] = data.samples?.length ? data.samples : (data.sample_titles ?? []).map((title) => ({ title }))
  const more = data.scanned - samples.length
  const numbers = ([
    [data.imported, zh ? (done ? '新收' : '会新收') : done ? 'came in' : 'will come in'], [data.deduplicated, zh ? '已经有了' : 'are here already'],
    [data.folders_count, zh ? '文件夹' : 'folders'], [data.tags_count, zh ? '标签' : 'tags'], [data.skipped, zh ? '跳过' : 'left out'],
  ] as const).filter(([n], i) => n > 0 || i === 0).map(([n, word]) => (zh ? `${word} ${n.toLocaleString()}` : `${n.toLocaleString()} ${word}`))
  const left = Object.entries(data.skipped_types ?? {}).map(([type, n]) => `${type} × ${n}`)
  return (
    <section className="weft-movein-account" data-testid={done ? 'import-wizard-result' : 'import-wizard-preview'} role="status">
      <h3>{done ? (zh ? '迁好了' : 'It is all here') : zh ? '会是这样' : 'What will happen'}</h3>
      <p>{numbers.join(' · ')}</p>
      {done && data.collection_name && <p>{zh ? `放进了「${data.collection_name}」。` : `They are in “${data.collection_name}”.`}</p>}
      {samples.length > 0 ? (
        <ul data-testid="import-wizard-sample-list">
          {samples.map((item, i) => <li key={`${item.title}-${i}`}><span>{item.title}</span><small>{[item.folder, item.duplicate && (zh ? '已经有了' : 'here already')].filter(Boolean).join(' · ')}</small></li>)}
          {more > 0 && <li><small>{zh ? `还有 ${more.toLocaleString()} 个` : `${more.toLocaleString()} more`}</small></li>}
        </ul>
      ) : <p>{zh ? '这里没有能收的文件。' : 'There is nothing here that can come in.'}</p>}
      {left.length > 0 && <p>{zh ? `没有收的种类：${left.join('、')}` : `Kinds left out: ${left.join(', ')}`}</p>}
      {Boolean(data.errors?.length) && <Say tone="warn">{zh ? `有 ${data.errors!.length} 个没能收进来。` : `${data.errors!.length} could not be brought in.`}</Say>}
    </section>
  )
}

function MoveIn({ onClose, folders, defaultCollectionId, onImported }: Omit<ImportWizardModalProps, 'open'>) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const at = zh ? 0 : 1
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [source, setSource] = useState<ImportSource>('eagle')
  const [path, setPath] = useState('')
  const [into, setInto] = useState(defaultCollectionId ?? '')
  const [busy, setBusy] = useState<'look' | 'move' | null>(null)
  const [look, setLook] = useState<VaultImportResponse | null>(null)
  const [result, setResult] = useState<VaultImportResponse | null>(null)
  const [trouble, setTrouble] = useState<{ title: string; description?: string } | null>(null)
  const own = useQuery({ queryKey: queryKeys.vaultCollections('folder'), queryFn: ({ signal }) => listCollections({ kind: 'folder' }, signal), enabled: !folders, staleTime: 20_000, retry: false })
  const places = useMemo(() => [
    { value: '', label: zh ? '不放进文件夹' : 'No folder' },
    ...buildFolderPathOptions(folders ?? own.data?.items ?? []).map(({ value, label }) => ({ value, label })),
  ], [folders, own.data?.items, zh])
  const chosen = SOURCES.find((item) => item.id === source)!
  const again = () => { setLook(null); setTrouble(null) }

  const go = async (dry: boolean) => {
    if (busy) return
    if (!path.trim()) return setTrouble({ title: zh ? '先写下它在哪里。' : 'Say where it is first.' })
    setBusy(dry ? 'look' : 'move')
    setTrouble(null)
    try {
      const res = await runVaultImport({ source, path: path.trim(), dry_run: dry, collection_id: into || undefined, recursive: true })
      if (dry) return setLook(res)
      setResult(res)
      for (const queryKey of TOUCHED) void qc.invalidateQueries({ queryKey })
      onImported?.(res)
    } catch (err) {
      setTrouble(formatActionError(err, zh ? '没能迁进来' : 'It could not be moved in'))
    } finally { setBusy(null) }
  }
  const target = result?.collection_id || into

  return (
    <Modal open onClose={onClose} title={zh ? '从别处迁入' : 'Move in from elsewhere'} subtitle={zh ? '原来的文件不会动，收进来的是一份拷贝。' : 'Your files stay as they are. What comes in is a copy.'} widthClass="max-w-[560px]">
      <div className="weft-movein" data-testid="import-wizard-modal">
        {!result && (
          <>
            <div role="radiogroup" aria-label={zh ? '从哪里来' : 'Where from'}>
              {SOURCES.map(({ id, Icon, name, about }) => (
                <div key={id} className="weft-line" data-tall="">
                  <span className="weft-line-sign"><Icon size={18} strokeWidth={1.7} aria-hidden="true" /></span>
                  <div className="weft-line-words"><button type="button" role="radio" aria-checked={id === source} className="weft-line-reach" data-testid={`import-source-${id}`} disabled={busy !== null} onClick={() => { setSource(id); again() }}>{name[at]}</button><small data-wrap="">{about[at]}</small></div>
                  {id === source && <Check size={17} strokeWidth={2.2} aria-hidden="true" />}
                </div>
              ))}
            </div>
            <Field label={zh ? '它在哪里' : 'Where it is'} htmlFor="import-wizard-path">
              <Input id="import-wizard-path" data-testid="import-wizard-path-input" mono spellCheck={false} value={path} disabled={busy !== null} placeholder={chosen.where} onChange={(e) => { setPath(e.target.value); again() }} />
            </Field>
            <Field label={zh ? '收进来放在' : 'Put them in'} as="div">
              <CustomSelect value={into} onChange={(value) => { setInto(value); again() }} disabled={busy !== null} className="w-full" ariaLabel={zh ? '收进来放在' : 'Put them in'} dataTestId="import-wizard-folder-select" options={places} />
            </Field>
          </>
        )}
        {trouble && <Say tone="bad" role="alert" testId="import-wizard-error"><span>{[trouble.title, trouble.description].filter(Boolean).join(zh ? '：' : ': ')}</span></Say>}
        {(result ?? look) && <Account data={(result ?? look)!} done={Boolean(result)} />}
        <footer>
          {result ? (
            <>
              {target && <Button variant="secondary" data-testid="import-wizard-jump-folder-btn" onClick={() => { onClose(); navigate(buildLibraryUrl({ folder: target })) }}>{zh ? '去看看' : 'Have a look'}</Button>}
              <Button variant="primary" data-testid="import-wizard-done-btn" onClick={onClose}>{zh ? '完成' : 'Done'}</Button>
            </>
          ) : (
            <>
              <Button onClick={onClose}>{t('common.cancel')}</Button>
              <span className="flex-1" />
              <Button variant="secondary" data-testid="import-wizard-preview-btn" loading={busy === 'look'} disabled={busy !== null} onClick={() => void go(true)}>{zh ? '先看看' : 'Look first'}</Button>
              <Button variant="primary" data-testid="import-wizard-confirm-btn" loading={busy === 'move'} disabled={busy !== null} onClick={() => void go(false)}>{look?.imported ? (zh ? `迁入 ${look.imported.toLocaleString()} 个` : `Move in ${look.imported.toLocaleString()}`) : zh ? '迁入' : 'Move in'}</Button>
            </>
          )}
        </footer>
      </div>
    </Modal>
  )
}

/** Brings a library from another program, a folder or a list of bookmarks into this one. It can be looked at before anything is written. */
export function ImportWizardModal({ open, ...props }: ImportWizardModalProps) {
  return open ? <MoveIn key={props.defaultCollectionId ?? ''} {...props} /> : null
}
