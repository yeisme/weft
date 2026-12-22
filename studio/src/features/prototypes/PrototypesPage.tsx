import { useState } from 'react'
import './prototypesCraft.css'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Layers, Plus, Sparkles } from 'lucide-react'
import {
  createPrototype,
  deletePrototype,
  listDesignSystems,
  listPrototypes,
  prototypeQueryKeys,
} from '../../api/endpoints/prototypes'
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
import { PrototypeCard } from './PrototypeCard'
import { untitledPrototype } from './prototypeCardCopy'

// Pixel steps only: Tailwind cannot order a rem step (`@lg`) against a px one, and the wider rule would lose.
const GRID_CLASS = 'grid grid-cols-1 gap-3.5 @min-[540px]:grid-cols-2 @min-[860px]:grid-cols-3 @min-[1240px]:grid-cols-4'
const FIELD_CLASS = 'weft-field w-full rounded-[var(--radius-control)] text-xs outline-none placeholder:text-[var(--ink-3)]'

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
        title: title.trim() || untitledPrototype(locale),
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
        <div className="@container" aria-busy="true">
          <div className={GRID_CLASS}>
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="at-card flex min-h-[172px] flex-col gap-3 px-4 py-3.5">
                <div className="weft-skeleton h-[22px] w-20 rounded-full" />
                <div className="weft-skeleton h-4 w-3/5 rounded" />
                <div className="weft-skeleton h-3 w-4/5 rounded" />
              </div>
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
          <div className={GRID_CLASS}>
            {prototypes.map((item) => (
              <PrototypeCard key={item.id} item={item} onDelete={() => deleteMut.mutate(item.id)} />
            ))}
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
              className={`${FIELD_CLASS} h-9 px-3`}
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
              className={`${FIELD_CLASS} p-3`}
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
