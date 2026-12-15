import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { ArrowUpRight, Check, Copy, Sparkles } from 'lucide-react'
import { synthesizePlaybook } from '../../api/endpoints/playbook'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'

export function SynthesisBriefModal({
  open,
  initialTag,
  onClose,
}: {
  open: boolean
  initialTag?: string
  onClose: () => void
}) {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const navigate = useNavigate()

  const [tag, setTag] = useState(initialTag || 'feature:pricing')
  const [query, setQuery] = useState('')
  const [saveAsBuild, setSaveAsBuild] = useState(true)
  const [copied, setCopied] = useState(false)

  const synthMut = useMutation({
    mutationFn: () =>
      synthesizePlaybook({
        tag: tag.trim() || undefined,
        query: query.trim() || undefined,
        save_as_build: saveAsBuild,
        locale,
      }),
  })

  const result = synthMut.data

  const handleCopy = async () => {
    if (!result?.markdown) return
    await host.copyText(result.markdown).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Modal open={open} onClose={onClose} title={t('pb.synthModalTitle')} widthClass="max-w-2xl">
      <div data-testid="pb-synth-modal" className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {t('pb.synthTagLabel')}
            </label>
            <input
              type="text"
              data-testid="pb-synth-tag-input"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              placeholder="feature:pricing"
              className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--ink)] outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {t('pb.synthQueryLabel')}
            </label>
            <input
              type="text"
              data-testid="pb-synth-query-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="stage:curated"
              className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none"
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--ink-2)]">
          <input
            type="checkbox"
            checked={saveAsBuild}
            onChange={(e) => setSaveAsBuild(e.target.checked)}
            className="accent-[var(--signal)]"
          />
          <span>{t('pb.synthSaveBuild')}</span>
        </label>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {locale === 'zh-CN' ? '关闭' : 'Close'}
          </Button>
          <Button
            variant="primary"
            data-testid="pb-synth-run-btn"
            loading={synthMut.isPending}
            onClick={() => synthMut.mutate()}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t('pb.synthRun')}</span>
          </Button>
        </div>

        {result && (
          <div className="space-y-2.5 border-t border-[var(--line)] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Badge tone="signal">{result.pattern_count} patterns</Badge>
                <Badge tone="neutral">{result.asset_count} assets</Badge>
              </div>
              <div className="flex items-center gap-1.5">
                <Button size="xs" variant="secondary" onClick={handleCopy}>
                  {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copied ? t('proto.copied') : t('proto.copyFile')}</span>
                </Button>
                {result.project_id && (
                  <Button
                    size="xs"
                    variant="primary"
                    data-testid="pb-synth-open-build"
                    onClick={() => {
                      onClose()
                      navigate(`/build/${result.project_id}`)
                    }}
                  >
                    <ArrowUpRight className="h-3 w-3" />
                    <span>{t('pb.openBuild')}</span>
                  </Button>
                )}
              </div>
            </div>
            <pre
              data-testid="pb-synth-output"
              className="max-h-72 overflow-auto whitespace-pre-wrap rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink)]"
            >
              {result.markdown}
            </pre>
          </div>
        )}
      </div>
    </Modal>
  )
}
