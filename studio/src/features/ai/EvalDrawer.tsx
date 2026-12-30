import { CustomSelect } from '../../components/ui/CustomSelect'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { compressDiff, diffLines } from '../build/revisionDiff'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { X } from 'lucide-react'
import { summary, reviews, decide, inspect, openReviews, type Review } from '../../api/endpoints/eval'
import { DiffRows } from '../../components/page/DiffRows'
import { useFocusTrap } from '../../components/ui/useFocusTrap'
import { takeModalEscape } from '../../components/ui/useModalLayer'
import { useUIStore } from '../../state/ui'
import { useI18n } from '../../i18n'
import './evalSurface.css'

const labels: Record<string, string> = {
  pending: '待拍板',
  completed: '检查完成',
  applied: '已采用',
  rejected: '保留原版',
  rolled_back: '已撤回',
}
const englishLabels: Record<string, string> = {
  pending: 'Pending',
  completed: 'Checked',
  applied: 'Applied',
  rejected: 'Original kept',
  rolled_back: 'Undone',
}
function ReviewDiff({ before, after }: { before: string; after: string }) {
  const [full, setFull] = useState(false)
  const zh = useI18n().locale === 'zh-CN'
  const diff = useMemo(() => diffLines(before, after), [before, after])
  const kinds = { added: 'add', removed: 'del', unchanged: 'same', context: 'gap' } as const
  const compact = compressDiff(diff.lines, 1)
  const lines = full ? diff.lines : compact
  return (
    <>
      {diff.truncated ? (
        <details>
          <summary>{zh ? '查看完整原文和新版' : 'Show both versions'}</summary>
          <pre className="whitespace-pre-wrap">{before}</pre>
          <hr />
          <pre className="whitespace-pre-wrap">{after}</pre>
        </details>
      ) : (
        <div className={full ? '' : 'ev-preview'}>
          <DiffRows
            prose
            label={zh ? '修改前后' : 'Changes'}
            rows={lines.map((line) => ({ kind: kinds[line.kind], text: line.text }))}
          />
        </div>
      )}
      {!diff.truncated && (compact.length < diff.lines.length || diff.lines.length > 6 || before.length + after.length > 360) && (
        <button className="weft-tool" aria-expanded={full} onClick={() => setFull(!full)}>
          {full ? (zh ? '收起全文' : 'Collapse') : zh ? '查看完整差异' : 'Show full diff'}
        </button>
      )}
    </>
  )
}

function Approval({ card: c, expanded, toggle }: { card: Review; expanded: boolean; toggle: () => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const [remember, setRemember] = useState(false)
  const [text, setText] = useState('')
  const [kind, setKind] = useState('avoid')
  const [scope, setScope] = useState(c.blast_radius.scope)
  const qc = useQueryClient()
  const readonly = useUIStore((s) => s.daemonReadonly)
  const decision = useMutation({
    mutationFn: (act: string) => decide(c, act, remember ? text.trim() : '', kind, scope),
    onSuccess: () => {
      setRemember(false)
      void qc.invalidateQueries()
    },
  })
  const pending = c.status === 'pending'
  const { before_text: before = '', after_text: after = '' } = c.preview
  const action = c.can_rollback ? 'rollback' : 'reject'
  return (
    <section>
      <button className="ev-title" aria-expanded={expanded} onClick={toggle}>
        <b>{c.title}</b>
        <span>
          {c.tier} · {(zh ? labels : englishLabels)[c.status]}
        </span>
      </button>
      <small>
        {c.judge.fast_passed ? (zh ? '快评通过' : 'Fast check passed') : c.judge.reason} ·{' '}
        {zh ? '第 ' + c.judge.fast_attempts + ' 轮' : 'Pass ' + c.judge.fast_attempts}
        {c.tier === 'L2' &&
          c.judge.fast_passed &&
          (c.judge.slow_status === 'completed'
            ? (zh ? ' · 慢评 ' : ' · Score ') + (c.judge.slow_score ?? 0)
            : c.judge.slow_status === 'running'
              ? zh
                ? ' · 慢评中'
                : ' · Reviewing'
              : c.judge.slow_status === 'timeout'
                ? zh
                  ? ' · 慢评超时'
                  : ' · Review timed out'
                : c.judge.slow_status === 'cancelled'
                  ? ''
                  : zh
                    ? ' · 慢评不可用，请直接预览'
                    : ' · Review unavailable')}
      </small>
      {expanded && (
        <>
          {c.judge.notes?.length ? (
            <div className="ev-notes">
              {c.judge.notes.map((note, i) => (
                <p key={i}>{note}</p>
              ))}
            </div>
          ) : null}
          {c.tier !== 'L0' && <ReviewDiff before={before} after={after} />}
          {!readonly && (pending || c.can_rollback) && (
            <>
              {remember && (
                <div className="ev-actions">
                  <CustomSelect
                    variant="compact"
                    ariaLabel={zh ? '规则类型' : 'Rule type'}
                    value={kind}
                    onChange={setKind}
                    options={Object.entries(
                      !zh
                        ? { avoid: 'Avoid', prefer: 'Prefer', craft: 'Craft' }
                        : { avoid: '避免', prefer: '偏好', craft: '制作规范' },
                    ).map(([value, label]) => ({
                      value,
                      label,
                    }))}
                  />
                  <CustomSelect
                    variant="compact"
                    ariaLabel={zh ? '适用范围' : 'Scope'}
                    value={scope}
                    onChange={setScope}
                    options={Object.entries(
                      !zh
                        ? { global: 'Global', docs: 'Docs', library: 'Library', canvas: 'Canvas', playbook: 'Playbook' }
                        : { global: '全局', docs: '文档', library: '素材', canvas: '画布', playbook: '沉淀库' },
                    ).map(([value, label]) => ({ value, label }))}
                  />
                  <Input
                    aria-label={zh ? '偏好' : 'Preference'}
                    className="w-full"
                    placeholder={zh ? '输入要避免的词或希望保留的做法' : 'Words to avoid or practices to keep'}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                </div>
              )}
              <div className="ev-actions">
                {pending && !remember && (
                  <Button variant="primary" disabled={decision.isPending} onClick={() => decision.mutate('approve')}>
                    {zh ? '采用' : 'Apply'}
                  </Button>
                )}
                <button
                  className="weft-tool"
                  disabled={decision.isPending || (remember && !text.trim())}
                  onClick={() => decision.mutate(action)}
                >
                  {!zh
                    ? remember
                      ? 'Confirm and remember'
                      : pending
                        ? 'Keep original'
                        : 'Undo'
                    : remember
                      ? '确认并记住'
                      : pending
                        ? '保留原版'
                        : '一键撤回'}
                </button>
                <button className="weft-tool" onClick={() => setRemember(!remember)}>
                  {!zh
                    ? remember
                      ? 'Cancel'
                      : pending
                        ? 'Reject and remember'
                        : 'Undo and remember'
                    : remember
                      ? '取消'
                      : pending
                        ? '拒绝并记住偏好'
                        : '撤回并记住偏好'}
                </button>
              </div>
            </>
          )}
          {decision.isError && (
            <p role="alert">{zh ? '内容或权限已变化，请刷新后核对。' : 'Refresh to check the latest content and permissions.'}</p>
          )}
          <p>
            {new Date(c.created_at).toLocaleString()} · {zh ? '本地 · 1 项' : 'Local · 1 item'}
          </p>
        </>
      )}
    </section>
  )
}
function Drawer({ focus, close }: { focus: string; close: () => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const [active, setActive] = useState<string>()
  const ref = useRef<HTMLDivElement>(null)
  useFocusTrap(true, ref)
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (takeModalEscape(e, ref.current)) close()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [close])
  const query = useQuery({
    queryKey: ['eval-runs'],
    queryFn: reviews,
    staleTime: 0,
    refetchInterval: (q) =>
      q.state.data?.items.some((c) => c.status === 'pending' && c.judge.slow_status === 'running') ? 1500 : false,
  })
  const cards = query.data?.items ?? []
  const target = location.pathname.match(/\/build\/([^/]+)/)?.[1]
  const check = useMutation({ mutationFn: inspect, onSuccess: () => void query.refetch() })
  return createPortal(
    <div
      className="ev-shade"
      onMouseDown={(e) => {
        if (e.currentTarget === e.target) close()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={zh ? '自动评审' : 'Automatic review'}
        data-ev-theme="weft"
        ref={ref}
      >
        <header>
          <h2>{zh ? '自动评审' : 'Automatic review'}</h2>
          <button aria-label={zh ? '关闭' : 'Close'} className="weft-icon-btn" onClick={close}>
            <X size={16} />
          </button>
        </header>
        {target && (
          <button className="weft-tool" disabled={check.isPending} onClick={() => check.mutate(target)}>
            {zh ? '检查当前文档' : 'Check current document'}
          </button>
        )}
        {check.isError && <p role="alert">{check.error.message}</p>}
        {query.isError ? (
          <button className="weft-tool" onClick={() => void query.refetch()}>
            {zh ? '重新加载' : 'Reload'}
          </button>
        ) : query.isPending ? (
          <p>{zh ? '正在读取评审…' : 'Loading reviews…'}</p>
        ) : !cards.length ? (
          <p>
            {zh
              ? '还没有评审。Agent 的文档修改和自动策展草稿会显示在这里。'
              : 'Document edits and curation drafts will appear here.'}
          </p>
        ) : null}
        {[...cards]
          .sort(
            (a, b) =>
              Number(b.id === focus) - Number(a.id === focus) || Number(b.status === 'pending') - Number(a.status === 'pending'),
          )
          .map((c, i) => (
            <Approval
              key={c.id + c.status}
              card={c}
              expanded={active === undefined ? i === 0 : active === c.id}
              toggle={() => setActive((active === undefined ? i === 0 : active === c.id) ? '' : c.id)}
            />
          ))}
      </div>
    </div>,
    document.body,
  )
}
export function EvalSurface() {
  const [focus, setFocus] = useState<string>()
  const last = useRef<{ latest: string; pending: number } | undefined>(undefined)
  const zh = useI18n().locale === 'zh-CN'
  const qc = useQueryClient()
  const state = useQuery({ queryKey: ['eval-summary'], queryFn: summary, refetchInterval: 5000, retry: false })
  useEffect(() => {
    const show = (e: Event) => setFocus((e as CustomEvent<string>).detail ?? '')
    window.addEventListener('weft:reviews', show)
    return () => window.removeEventListener('weft:reviews', show)
  }, [])
  useEffect(() => {
    const latest = state.data?.latest
    const pending = state.data?.pending ?? 0
    if (latest === undefined || (latest === last.current?.latest && pending === last.current.pending)) return
    const first = last.current === undefined
    const newPending = pending > (last.current?.pending ?? 0)
    const sameLatest = latest === last.current?.latest
    last.current = { latest, pending }
    if (sameLatest && !newPending) {
      void qc.invalidateQueries({ queryKey: ['eval-runs'] })
      return
    }
    if (!latest || (first && !state.data?.pending)) return
    void qc
      .fetchQuery({ queryKey: ['eval-runs'], queryFn: reviews, staleTime: 0 })
      .then(({ items }) => {
        const c = first || newPending ? items.find((v) => v.status === 'pending') : items.find((v) => v.id === latest)
        if (!c) return
        const toast = useUIStore.getState().pushToast
        if (c.can_rollback) {
          void qc.invalidateQueries({ predicate: (q) => !String(q.queryKey[0]).startsWith('eval-') })
          toast(
            {
              tone: 'info',
              title: (zh ? '快评通过 · ' : 'Reviewed · ') + c.title,
              action: {
                label: zh ? '一键撤回' : 'Undo',
                run: () =>
                  void decide(c, 'rollback')
                    .then(() => qc.invalidateQueries())
                    .catch(() =>
                      toast({
                        tone: 'error',
                        title: zh ? '撤回失败，请核对当前版本' : 'Undo failed. Check the current version.',
                      }),
                    ),
              },
            },
            12000,
          )
        } else if (c.status === 'pending')
          toast(
            { tone: 'info', title: c.title, action: { label: zh ? '查看评审' : 'Review', run: () => openReviews(c.id) } },
            12000,
          )
      })
      .catch(() => undefined)
  }, [state.data, qc, zh])
  return focus === undefined ? null : <Drawer key={focus} focus={focus} close={() => setFocus(undefined)} />
}
