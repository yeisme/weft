import { Kinds } from '../../components/page/PageBar'
import { Question } from '../../components/page/Question'
import { useIsMobile } from '../../app/useIsMobile'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  capture,
  instantiate,
  removeTemplate,
  undoInstance,
  useTemplates,
  type Instance,
  type TemplateKind,
  type WorkspaceTemplate,
} from '../../api/endpoints/templates'
import { listCanvasBoards } from '../../api/endpoints/canvas'
import { listTopics } from '../../api/endpoints/topics'
import { listProjects } from '../../api/endpoints/projects'
import { PageFrame } from '../../components/ui/PageFrame'
import { Modal } from '../../components/ui/Modal'
import { Input } from '../../components/ui/Input'
import { Button } from '../../components/ui/Button'
import { useUIStore } from '../../state/ui'
import { useI18n } from '../../i18n'
import { PlaybookBar } from './CardParts'
import './templates.css'

function Sketch({ payload: p }: WorkspaceTemplate) {
  const zh = useI18n().locale === 'zh-CN'
  const nodes = p.nodes ?? []
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const left = Math.min(...nodes.map((n) => n.x)),
    top = Math.min(...nodes.map((n) => n.y))
  const width = Math.max(...nodes.map((n) => n.x + n.w)) - left
  const height = Math.max(...nodes.map((n) => n.y + n.h)) - top
  const periods = zh
    ? { manual: '手动', '6h': '每六小时', daily: '每日', weekly: '每周' }
    : { manual: 'Manual', '6h': 'Every six hours', daily: 'Daily', weekly: 'Weekly' }
  const lines =
    p.folder_tree?.map((name) => '└  ' + name) ??
    (p.seed_urls
      ? [
          periods[p.schedule ?? 'manual'],
          ...p.seed_urls.slice(0, 2).map((url) => {
            try {
              return new URL(url).hostname
            } catch {
              return ''
            }
          }),
          p.extract_prompt,
        ]
      : (p.markdown_doc
          ?.split('\n')
          .filter((x) => /^(##+ |[-*] \[)/.test(x))
          .map((x) => x.replace(/^##+ /, '').replace(/^[-*] \[ \]/, '□')) ?? []))
  return (
    <div className="weft-template-sketch" aria-hidden="true">
      {nodes.length ? (
        <svg viewBox={[left - 3, top - 3, width + 6, height + 6].join(' ')}>
          {p.edges?.map((edge, i) => {
            const a = byId.get(edge.source_node_id),
              b = byId.get(edge.target_node_id)
            return a && b && <line key={i} x1={a.x + a.w / 2} y1={a.y + a.h / 2} x2={b.x + b.w / 2} y2={b.y + b.h / 2} />
          })}
          {nodes.map((n, i) => (
            <g key={n.id ?? i}>
              <rect x={n.x} y={n.y} width={n.w} height={n.h} rx="12" />
              <text
                x={n.x + n.w / 2}
                y={n.y + n.h / 2}
                fontSize={Math.min(n.w / 7, n.h / 3)}
                textAnchor="middle"
                dominantBaseline="middle"
              >
                {Array.from(n.title ?? '')
                  .slice(0, 7)
                  .join('')}
              </text>
            </g>
          ))}
        </svg>
      ) : (
        lines
          .filter(Boolean)
          .slice(0, 4)
          .map((x, i) => <span key={i}>{x}</span>)
      )}
    </div>
  )
}
function openPath(v: Instance) {
  if (v.project_id) return '/build/' + encodeURIComponent(v.project_id)
  if (v.board_id) return '/tasks?board=' + encodeURIComponent(v.board_id)
  if (v.topic_id) return '/topics?topic=' + encodeURIComponent(v.topic_id)
  return '/library?folder=' + encodeURIComponent(v.collection_id ?? '')
}
export function TemplatesPage() {
  const zh = useI18n().locale === 'zh-CN'
  const mobile = useIsMobile()
  const [removing, setRemoving] = useState(false)
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const qc = useQueryClient()
  const [filter, setFilter] = useState('')
  const [choice, choose] = useState<WorkspaceTemplate | 'save'>()
  const [title, setTitle] = useState('')
  const [source, setSource] = useState('')
  const [created, setCreated] = useState<Instance>()
  const library = useTemplates()
  const items = (library.data?.items ?? []).filter((t) => !filter || t.kind === filter)
  const sources = useQuery({
    queryKey: ['template-sources', zh],
    enabled: choice === 'save',
    queryFn: async () => {
      const [docs, boards, topics] = await Promise.all([listProjects(), listCanvasBoards(), listTopics()])
      return [
        ...docs.items.map((d) => ({ value: 'project_id:' + d.id, name: (zh ? '文档 · ' : 'Document · ') + d.title })),
        ...boards.boards.map((b) => ({ value: 'board_id:' + b.board_id, name: (zh ? '画布 · ' : 'Board · ') + b.board_id })),
        ...topics.items.map((t) => ({ value: 'topic_id:' + t.id, name: (zh ? '调研 · ' : 'Research · ') + t.name })),
      ]
    },
  })
  const write = useMutation({
    mutationFn: async (action: 'save' | 'use' | 'remove' | 'undo') => {
      if (action === 'undo' && created?.change_id) {
        await undoInstance(created.change_id)
        setCreated(undefined)
      } else if (choice === 'save') {
        const key = source.split(':')[0]
        await capture({ [key]: source.slice(key.length + 1), title })
      } else if (choice) {
        if (action === 'remove') await removeTemplate(choice.id)
        else setCreated(await instantiate(choice.id, title))
      }
    },
    onSuccess: () => {
      choose(undefined)
      void qc.invalidateQueries()
      void library.refetch()
    },
  })
  const show = (t: WorkspaceTemplate | 'save') => {
    write.reset()
    choose(t)
    setSource('')
    setTitle(t === 'save' ? '' : t.title)
  }
  const kinds: Record<TemplateKind | '', string> = zh
    ? { '': '全部', document: '文档', board: '画布', research: '调研', inspiration: '灵感' }
    : { '': 'All', document: 'Documents', board: 'Boards', research: 'Research', inspiration: 'Inspiration' }
  const filters = (
    <Kinds
      label={zh ? '模板分类' : 'Template type'}
      value={filter}
      onChange={setFilter}
      options={Object.entries(kinds).map(([value, label]) => ({ value, label }))}
    />
  )
  const save = zh ? '存为模板' : 'Save as template'
  const problem = write.isError && <p role="alert">{write.error.message}</p>
  return (
    <PageFrame
      testId="playbook-page"
      title={zh ? '模板' : 'Templates'}
      count={items.length}
      toolbar={<PlaybookBar>{filters}</PlaybookBar>}
      main={readOnly ? undefined : { label: save, onClick: () => show('save') }}
    >
      {mobile && filters}
      {created && (
        <div role="status" className="weft-template-actions">
          {!zh
            ? created.topic_id
              ? 'Topic created. Check sources before enabling research.'
              : 'Created'
            : created.topic_id
              ? '已新建话题，核对来源后可启用调研'
              : '已创建'}
          <Link className="weft-tool" to={openPath(created)}>
            {zh ? '打开' : 'Open'}
          </Link>
          {created.change_id && (
            <button disabled={write.isPending} className="weft-tool" onClick={() => write.mutate('undo')}>
              {zh ? '撤销' : 'Undo'}
            </button>
          )}
        </div>
      )}
      {!choice && problem}
      {library.isError && (
        <button className="weft-tool" onClick={() => void library.refetch()}>
          {zh ? '重新加载模板' : 'Reload templates'}
        </button>
      )}
      <div className="weft-template-gallery">
        {items.map((t) => (
          <button key={t.id} disabled={readOnly} onClick={() => show(t)}>
            <Sketch {...t} />
            <strong>{t.title}</strong>
            <small>
              {kinds[t.kind]} ·{' '}
              {t.source === 'user' ? (zh ? '我的' : 'Mine') : t.source === 'builtin' ? (zh ? '内置' : 'Built-in') : t.source}
            </small>
            <p>{t.summary}</p>
          </button>
        ))}
      </div>
      {removing && choice && choice !== 'save' && (
        <Question
          title={zh ? '删除此模板？' : 'Delete template?'}
          body={choice.title}
          yes={zh ? '删除' : 'Delete'}
          onNo={() => setRemoving(false)}
          onYes={() => {
            setRemoving(false)
            write.mutate('remove')
          }}
        />
      )}
      {choice && !removing && (
        <Modal open title={choice === 'save' ? save : choice.title} onClose={() => choose(undefined)}>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              write.mutate(choice === 'save' ? 'save' : 'use')
            }}
          >
            {choice === 'save' ? (
              <CustomSelect
                ariaLabel={zh ? '来源' : 'Source'}
                placeholder={zh ? '选择文档、画布或调研话题' : 'Choose a document, board or research topic'}
                value={source}
                onChange={setSource}
                options={(sources.data ?? []).map((x) => ({ value: x.value, label: x.name }))}
              />
            ) : (
              <Sketch {...choice} />
            )}
            {choice === 'save' && sources.isError && <p role="alert">{sources.error.message}</p>}
            <Input
              autoFocus
              aria-label={zh ? '名称' : 'Name'}
              placeholder={zh ? '名称' : 'Name'}
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            {problem}
            <div className="flex justify-end gap-3">
              {choice !== 'save' && choice.source === 'user' && (
                <Button disabled={write.isPending} onClick={() => setRemoving(true)}>
                  {zh ? '删除模板' : 'Delete template'}
                </Button>
              )}
              <Button type="submit" variant="primary" disabled={choice === 'save' && !source} loading={write.isPending}>
                {choice === 'save' ? save : zh ? '使用此模板' : 'Use template'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </PageFrame>
  )
}
