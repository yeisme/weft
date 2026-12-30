import { Question } from '../../components/page/Question'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { request } from '../../api/client'
import { openReviews, type Review } from '../../api/endpoints/eval'
import { listResearchWatches } from '../../api/endpoints/research'
import { Part } from '../../components/page/Part'
import { Switch } from '../../components/ui/Switch'
import { useI18n } from '../../i18n'
import './evalSurface.css'
const base = '/api/v1/watch-skills'
type Binding = {
  id: string
  trigger_kind: string
  trigger_ref: string
  delivery_mode: string
  enabled: boolean
  last_run: number
}
export function WatchSkills({ readOnly }: { readOnly: boolean }) {
  const zh = useI18n().locale === 'zh-CN'
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Binding>()
  const add = zh ? '添加监听' : 'Add watch'
  const all = zh ? '全部来源' : 'All sources'
  const qc = useQueryClient()
  const [trigger, select] = useState('folder_ingest')
  const [ref, setRef] = useState('')
  const [delivery, setDelivery] = useState('inbox_suggestion')
  const [preview, setPreview] = useState<{ id: string; body: string }>()
  const names: Record<string, string> = {
    folder_ingest: zh ? '目录监听 · 入库初筛' : 'Folder · Triage imports',
    research_digest: zh ? '调研简报 · 提炼模式' : 'Research · Extract patterns',
    schedule_curation: zh ? '定时巡检 · 知识库体检' : 'Schedule · Library audit',
  }
  const modes: Record<string, string> = {
    inbox_suggestion: zh ? '收件箱' : 'Inbox',
    l1_auto_draft: zh ? 'L1 可撤回草稿' : 'L1 Reversible draft',
    l2_approval: zh ? 'L2 人工审批' : 'L2 Manual review',
  }
  const list = useQuery({ queryKey: ['watch-skills'], queryFn: () => request<{ items: Binding[] }>(base) })
  const folders = useQuery({
    queryKey: ['skill-folders'],
    queryFn: () => request<{ items: { id: string; path: string }[] }>('/api/v1/watch/folders'),
    retry: false,
  })
  const watches = useQuery({ queryKey: ['skill-research'], queryFn: () => listResearchWatches() })
  const sources = (k: string) =>
    k === 'schedule_curation'
      ? [
          { id: 'weekly', name: zh ? '每周' : 'Weekly' },
          { id: 'daily', name: zh ? '每日' : 'Daily' },
        ]
      : k === 'folder_ingest'
        ? (folders.data?.items ?? []).map((f) => ({ id: f.id, name: f.path.split('/').pop() || f.id }))
        : (watches.data?.items ?? [])
  const save = useMutation({
    mutationFn: async ({
      id = '',
      method = 'POST',
      body,
    }: {
      id?: string
      method?: 'POST' | 'PATCH' | 'DELETE'
      body?: unknown
    }) => {
      if (id && method === 'POST') {
        const v = await request<Review>(base + '/' + id + '/dry-run', { method })
        setPreview({ id, body: v.preview.after_text || (zh ? '暂无可用样本' : 'No sample yet') })
        return
      }
      await request(base + (id ? '/' + id : ''), { method, body })
      if (!id) setAdding(false)
      await qc.invalidateQueries({ queryKey: ['watch-skills'] })
    },
  })
  return (
    <Part
      name={zh ? '监听与自动策展' : 'Watch skills'}
      note={zh ? '按监听批次处理，每小时最多 12 次。试跑仅预览。' : 'Up to 12 batches per hour. Dry runs only preview results.'}
      beside={
        <>
          {!readOnly && (
            <button
              className="weft-tool"
              onClick={() => {
                save.reset()
                setAdding(true)
              }}
            >
              {add}
            </button>
          )}
          <button className="weft-tool" onClick={() => openReviews()}>
            {zh ? '自动评审' : 'Reviews'}
          </button>
        </>
      }
    >
      {removing && !readOnly && (
        <Question
          title={zh ? '移除此监听绑定？' : 'Remove watch?'}
          body={names[removing.trigger_kind]}
          yes={zh ? '移除' : 'Remove'}
          onNo={() => setRemoving(undefined)}
          onYes={() => {
            save.mutate({ id: removing.id, method: 'DELETE' })
            setRemoving(undefined)
          }}
        />
      )}
      {!readOnly && adding && (
        <Modal open title={add} onClose={() => setAdding(false)}>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              save.mutate({ body: { trigger_kind: trigger, trigger_ref: ref, delivery_mode: delivery, enabled: true } })
            }}
          >
            <CustomSelect
              variant="compact"
              ariaLabel={zh ? '技能' : 'Skill'}
              value={trigger}
              onChange={(v) => {
                select(v)
                setRef(v === 'schedule_curation' ? 'weekly' : '')
              }}
              options={Object.entries(names).map(([value, label]) => ({ value, label }))}
            />
            <CustomSelect
              className="max-w-full"
              variant="compact"
              ariaLabel={zh ? '触发源' : 'Source'}
              value={ref}
              onChange={setRef}
              options={[
                ...(trigger === 'schedule_curation' ? [] : [{ value: '', label: all }]),
                ...sources(trigger).map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
            <CustomSelect
              variant="compact"
              ariaLabel={zh ? '去向' : 'Destination'}
              value={delivery}
              onChange={setDelivery}
              options={Object.entries(modes).map(([value, label]) => ({ value, label }))}
            />
            {save.isError && <p role="alert">{save.error.message}</p>}
            <Button type="submit" variant="primary" loading={save.isPending}>
              {add}
            </Button>
          </form>
        </Modal>
      )}
      {(list.isError || (save.isError && !adding)) && (
        <p role="alert">{zh ? '操作未完成，请检查权限和来源。' : 'Check permissions and source.'}</p>
      )}
      {list.data?.items?.map((b) => (
        <div key={b.id} className="weft-line flex-wrap" data-tall="" data-off={!b.enabled || undefined}>
          <div className="weft-line-words">
            <b>{names[b.trigger_kind]}</b>
            <small data-wrap="">
              {sources(b.trigger_kind).find((s) => s.id === b.trigger_ref)?.name || b.trigger_ref || all} →{' '}
              {modes[b.delivery_mode]} ·{' '}
              {b.last_run ? new Date(b.last_run * 1000).toLocaleString() : zh ? '尚未触发' : 'Never run'}
            </small>
          </div>
          <div className="weft-line-acts">
            <button className="weft-tool" disabled={save.isPending} onClick={() => save.mutate({ id: b.id })}>
              {zh ? '试跑' : 'Dry run'}
            </button>
            {!readOnly && (
              <button className="weft-tool" disabled={save.isPending} onClick={() => setRemoving(b)}>
                {zh ? '移除' : 'Remove'}
              </button>
            )}
          </div>
          {!readOnly && (
            <Switch
              ariaLabel={names[b.trigger_kind]}
              checked={b.enabled}
              disabled={save.isPending}
              onCheckedChange={(enabled) => save.mutate({ id: b.id, method: 'PATCH', body: { enabled } })}
            />
          )}
          {preview?.id === b.id && (
            <p role="status" className="basis-full whitespace-pre-wrap break-words text-sm text-[var(--ink-2)]">
              {preview.body}
            </p>
          )}
        </div>
      ))}
    </Part>
  )
}
