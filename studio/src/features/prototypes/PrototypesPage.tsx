import { useState } from 'react'
import './prototypesCraft.css'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  FileSpreadsheet,
  Layers,
  Monitor,
  Palette,
  Plus,
  Presentation,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  Wrench,
} from 'lucide-react'
import {
  createPrototype,
  deletePrototype,
  listDesignSystems,
  listPrototypes,
  prototypeQueryKeys,
  type PrototypeDTO,
} from '../../api/endpoints/prototypes'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { EmptyState } from '../../components/ui/EmptyState'
import { Modal } from '../../components/ui/Modal'
import { PageFrame } from '../../components/ui/PageFrame'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n, useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'
import { DesignSystemStudio } from './DesignSystemStudio'

const KIND_ICON = {
  prototype: Layers,
  deck: Presentation,
  decision_room: FileSpreadsheet,
  visual_kit: Palette,
  micro_tool: Wrench,
} as const

function DeviceIcon({ device }: { device: string }) {
  if (device === 'mobile') return <Smartphone className="h-3 w-3" />
  if (device === 'tablet') return <Tablet className="h-3 w-3" />
  return <Monitor className="h-3 w-3" />
}

export function PrototypesPage() {
  const t = useProtoPlaybookT()
  const { t: appT } = useI18n()
  const locale = useI18nStore((s) => s.locale)
  const navigate = useNavigate()
  const pushToast = useUIStore((s) => s.pushToast)
  const qc = useQueryClient()

  const [tab, setTab] = useState<'artifacts' | 'design-systems'>('artifacts')
  const [kindFilter, setKindFilter] = useState<string>('')
  const [createOpen, setCreateOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState('prototype')
  const [device, setDevice] = useState('desktop')
  const [dsId, setDsId] = useState('')
  const [brief, setBrief] = useState('')

  const { data: protoRes, isLoading } = useQuery({
    queryKey: prototypeQueryKeys.prototypes(kindFilter),
    queryFn: ({ signal }) => listPrototypes({ artifact_kind: kindFilter || undefined }, signal),
  })
  const { data: dsRes } = useQuery({
    queryKey: prototypeQueryKeys.designSystems,
    queryFn: ({ signal }) => listDesignSystems(signal),
  })

  const prototypes = protoRes?.items ?? []
  const designSystems = dsRes?.items ?? []

  const createMut = useMutation({
    mutationFn: () =>
      createPrototype({
        title: title.trim() || (locale === 'zh-CN' ? '未命名交互原型' : 'Untitled Prototype'),
        summary: brief.trim() || undefined,
        artifact_kind: kind,
        device_type: device,
        design_system_id: dsId || designSystems[0]?.id || undefined,
        prompt: brief.trim() || undefined,
        locale,
      }),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['prototypes'] })
      setCreateOpen(false)
      setTitle('')
      setBrief('')
      navigate(`/prototypes/${created.id}`)
    },
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => deletePrototype(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['prototypes'] })
      pushToast({ tone: 'info', title: locale === 'zh-CN' ? '已删除原型' : 'Prototype deleted' })
    },
  })

  const kindLabel = (k: string) => {
    switch (k) {
      case 'deck':
        return t('proto.kindDeck')
      case 'decision_room':
        return t('proto.kindDecisionRoom')
      case 'visual_kit':
        return t('proto.kindVisualKit')
      case 'micro_tool':
        return t('proto.kindMicroTool')
      default:
        return t('proto.kindPrototype')
    }
  }

  return (
    <PageFrame
      testId="prototypes-page"
      kicker={appT('nav.workspace')}
      title={t('proto.title')}
      subtitle={t('proto.subtitle')}
      actions={
        <Button
          variant="primary"
          size="sm"
          data-testid="proto-new-btn"
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('proto.newBtn')}</span>
        </Button>
      }
      toolbar={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <SegmentedPill
            size="sm"
            value={tab}
            onChange={setTab}
            options={[
              {
                value: 'artifacts',
                label: t('proto.tabArtifacts'),
                count: prototypes.length,
                testId: 'proto-tab-artifacts',
              },
              {
                value: 'design-systems',
                label: t('proto.tabDesignSystems'),
                count: designSystems.length,
                testId: 'proto-tab-ds',
              },
            ]}
          />
          {tab === 'artifacts' && (
            <SegmentedPill
              size="xs"
              value={kindFilter}
              onChange={setKindFilter}
              options={[
                { value: '', label: t('proto.kindAll') },
                { value: 'prototype', label: t('proto.kindPrototype') },
                { value: 'deck', label: t('proto.kindDeck') },
                { value: 'decision_room', label: t('proto.kindDecisionRoom') },
                { value: 'visual_kit', label: t('proto.kindVisualKit') },
                { value: 'micro_tool', label: t('proto.kindMicroTool') },
              ]}
            />
          )}
        </div>
      }
    >
      {tab === 'design-systems' ? (
        <DesignSystemStudio />
      ) : isLoading ? (
        <div className="l8-prototypes-grid @container">
          <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2 @min-[750px]:grid-cols-3">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-36 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
              />
            ))}
          </div>
        </div>
      ) : prototypes.length === 0 ? (
        <EmptyState
          testId="prototypes-empty"
          icon={<Layers className="h-5 w-5" />}
          title={t('proto.emptyTitle')}
          body={t('proto.emptyDesc')}
          action={{ label: t('proto.newBtn'), onClick: () => setCreateOpen(true) }}
        />
      ) : (
        <div className="@container">
          <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2 @min-[750px]:grid-cols-3">
            {prototypes.map((item: PrototypeDTO) => {
              const KindIcon = KIND_ICON[item.artifact_kind as keyof typeof KIND_ICON] ?? Layers
              const screenCount = item.screens?.length ?? Math.max(1, item.flow?.length ?? 1)
              return (
                <div
                  key={item.id}
                  data-testid={`proto-card-${item.id}`}
                  onClick={() => navigate(`/prototypes/${item.id}`)}
                  className="l8-prototype-card weft-card-interactive group flex cursor-pointer flex-col justify-between rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-[var(--line)] bg-[var(--bg-well)] text-[var(--ink-2)]">
                          <KindIcon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="truncate text-xs font-semibold text-[var(--ink)]">{item.title}</h3>
                          <div className="flex items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
                            <DeviceIcon device={item.device_type} />
                            <span>{kindLabel(item.artifact_kind)}</span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label="Delete prototype"
                        onClick={(e) => {
                          e.stopPropagation()
                          deleteMut.mutate(item.id)
                        }}
                        className="rounded p-1 text-[var(--ink-3)] opacity-0 transition-opacity hover:text-[var(--danger)] group-hover:opacity-100 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {item.summary && (
                      <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-2)]">
                        {item.summary}
                      </p>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge tone="neutral">{t('proto.screensCount', { count: screenCount })}</Badge>
                      {(item.tags ?? []).slice(0, 2).map((tag) => (
                        <Badge key={tag} tone="signal">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                    <span className="font-mono text-[10px] text-[var(--ink-3)]">v{item.active_revision || 1}</span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('proto.createModalTitle')}
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {t('proto.fieldTitle')}
            </label>
            <input
              type="text"
              data-testid="proto-create-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={locale === 'zh-CN' ? '例如：SaaS 定价与结账流程原型' : 'e.g. SaaS Pricing & Checkout Flow'}
              className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
                {t('proto.fieldKind')}
              </label>
              <CustomSelect
                dataTestId="proto-create-kind"
                value={kind}
                onChange={setKind}
                className="w-full"
                options={[
                  { value: 'prototype', label: t('proto.kindPrototype') },
                  { value: 'deck', label: t('proto.kindDeck') },
                  { value: 'decision_room', label: t('proto.kindDecisionRoom') },
                  { value: 'visual_kit', label: t('proto.kindVisualKit') },
                  { value: 'micro_tool', label: t('proto.kindMicroTool') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
                {t('proto.fieldDevice')}
              </label>
              <CustomSelect
                dataTestId="proto-create-device"
                value={device}
                onChange={setDevice}
                className="w-full"
                options={[
                  { value: 'desktop', label: t('proto.deviceDesktop') },
                  { value: 'tablet', label: t('proto.deviceTablet') },
                  { value: 'mobile', label: t('proto.deviceMobile') },
                ]}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {t('proto.fieldDesignSystem')}
            </label>
            <CustomSelect
              dataTestId="proto-create-ds"
              value={dsId || designSystems[0]?.id || ''}
              onChange={setDsId}
              className="w-full"
              options={designSystems.map((ds) => ({
                value: ds.id,
                label: ds.name,
                badge: ds.tokens?.color_mode || 'light',
              }))}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {t('proto.fieldBrief')}
            </label>
            <textarea
              rows={3}
              data-testid="proto-create-brief"
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder={
                locale === 'zh-CN'
                  ? '描述核心用户路径、交互重点或希望承接的 Vault 灵感…'
                  : 'Describe key user flow, visual tone, or Vault references…'
              }
              className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              {locale === 'zh-CN' ? '取消' : 'Cancel'}
            </Button>
            <Button
              variant="primary"
              data-testid="proto-create-submit"
              loading={createMut.isPending}
              onClick={() => createMut.mutate()}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t('proto.createSubmit')}</span>
            </Button>
          </div>
        </div>
      </Modal>
    </PageFrame>
  )
}
