import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookMarked,
  FileCode2,
  FileText,
  GitBranch,
  Layers,
  MapPin,
  Monitor,
  MoreHorizontal,
  Play,
  SlidersHorizontal,
  Smartphone,
  Square,
  Tablet,
} from 'lucide-react'
import type { DesignSystemDTO, PrototypeDTO, PrototypeScreenDTO } from '../../api/endpoints/prototypes'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { prototypeCardCopy } from './prototypeCardCopy'
import type { PrototypeEngineInfo } from './PrototypeBlockKit'

/**
 * The header is a leaf `@container`: its labels follow the width the workbench actually has (window
 * minus the left rail and the right drawer), not the window. Tiers, by what each element needs
 * (natural widths measured in a real browser; zh-CN / en because en labels are longer):
 *   toggles, source link, More   labelled from 1240 / 1440 (whole header in one row with every label)
 *   run / handoff / engine       labelled when they fit beside the left group: from 765 / 805 in the
 *                                two-row layout, and in the one-row layout from 1120 / 1280
 *   preview controls (device, state, design system)  own row below 1120 (one row needs ~1115 zh-CN)
 *   narrow (< 760)               smaller title and screen picker so the picker row fits
 * Hidden labels use `sr-only` so the accessible names survive.
 */
export interface PrototypeWorkbenchHeaderProps {
  locale: string
  proto: PrototypeDTO
  device: 'desktop' | 'tablet' | 'mobile'
  previewState: 'default' | 'loading' | 'empty' | 'error'
  activeDs?: DesignSystemDTO
  designSystems: DesignSystemDTO[]
  engine: PrototypeEngineInfo
  screensOpen: boolean
  inspectorOpen: boolean
  pinMode: boolean
  playMode: boolean
  syncPending: boolean
  distillPending: boolean
  /** Screens for the compact picker shown when the rail is collapsed (medium and narrow workbench). */
  screens?: PrototypeScreenDTO[]
  activeScreenId?: string
  showScreenPicker?: boolean
  onSelectScreen?: (screenId: string) => void
  onBack: () => void
  onOpenProject: (projectId: string) => void
  onOpenAiSettings: () => void
  onToggleScreens: () => void
  onToggleInspector: () => void
  onChangeDevice: (v: 'desktop' | 'tablet' | 'mobile') => void
  onChangePreviewState: (v: 'default' | 'loading' | 'empty' | 'error') => void
  onSwitchDesignSystem: (id: string) => void
  onTogglePinMode: () => void
  onTogglePlayMode: () => void
  onSyncCanvas: () => void
  onDistill: () => void
  onOpenHandoff: () => void
}

export function PrototypeWorkbenchHeader({
  locale,
  proto,
  device,
  previewState,
  activeDs,
  designSystems,
  engine,
  screensOpen,
  inspectorOpen,
  pinMode,
  playMode,
  syncPending,
  distillPending,
  screens = [],
  activeScreenId = '',
  showScreenPicker = false,
  onSelectScreen,
  onBack,
  onOpenProject,
  onOpenAiSettings,
  onToggleScreens,
  onToggleInspector,
  onChangeDevice,
  onChangePreviewState,
  onSwitchDesignSystem,
  onTogglePinMode,
  onTogglePlayMode,
  onSyncCanvas,
  onDistill,
  onOpenHandoff,
}: PrototypeWorkbenchHeaderProps) {
  const t = useProtoPlaybookT()
  const isZh = locale === 'zh-CN'
  const { title } = prototypeCardCopy(proto, isZh ? 'zh-CN' : 'en')
  const [moreOpen, setMoreOpen] = useState(false)
  const moreRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!moreOpen) return
    const onPointer = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false)
    }
    window.addEventListener('mousedown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [moreOpen])

  const pillToggleCls = (active: boolean) =>
    `inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[6px] border px-2 text-[10.5px] font-medium transition-colors cursor-pointer ${
      active
        ? 'border-[var(--line-strong)] bg-[var(--bg-active)] text-[var(--ink)]'
        : 'border-transparent text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
    }`

  // Labels shrink to icons below the header width at which the whole header, with every label,
  // still fits one row. Measured natural widths: zh-CN ~1225px, en ~1430px (en labels are longer).
  // Full class names (not interpolated) so Tailwind sees both. See the tier table above the props.
  const labelCls = isZh ? '@max-[1239px]:sr-only' : '@max-[1439px]:sr-only'
  const compactLabelCls = isZh
    ? '@max-[764px]:sr-only'
    : '@max-[804px]:sr-only @min-[1120px]:@max-[1279px]:sr-only'

  const roots = screens.filter((s) => !s.parent_screen_id)
  const screenOptions: CustomSelectOption[] = roots.flatMap((root, idx) => [
    { value: root.id, label: `${idx + 1} · ${root.title}`, badge: `v${root.revision}` },
    ...screens
      .filter((s) => s.parent_screen_id === root.id)
      .map((variant) => ({ value: variant.id, label: `↳ ${variant.title}`, badge: `v${variant.revision}` })),
  ])

  return (
    <header
      data-testid="proto-workbench-header"
      className="@container shrink-0 border-b border-[var(--line)] bg-[var(--bg-canvas)]"
    >
      <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2.5 py-1">
        <div className="flex min-w-0 flex-auto flex-wrap items-center gap-x-1.5 gap-y-1 max-md:basis-full max-md:flex-nowrap max-md:gap-x-0.5">
          <Button size="xs" variant="ghost" onClick={onBack} title={t('proto.backToList')} className="shrink-0">
            <ArrowLeft className="h-3.5 w-3.5" />
          </Button>

          <span
            title={title}
            className="min-w-0 max-w-[160px] truncate text-xs font-semibold text-[var(--ink)] @max-[759px]:max-w-[96px] max-md:flex-1"
          >
            {title}
          </span>

          {proto.project_id && (
            <button
              type="button"
              data-testid="proto-source-project-link"
              title={isZh ? '源文档' : 'Source Doc'}
              onClick={() => onOpenProject(proto.project_id!)}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--signal)] cursor-pointer"
            >
              <FileText className="h-2.5 w-2.5" />
              <span className={labelCls}>{isZh ? '源文档' : 'Source Doc'}</span>
            </button>
          )}

          <div className="ml-0.5 flex shrink-0 items-center gap-1 border-l border-[var(--line)] pl-1.5">
            <button
              type="button"
              data-testid="proto-toggle-screens-btn"
              aria-label={isZh ? '切换画板目录' : 'Toggle screens rail'}
              aria-pressed={screensOpen && !playMode}
              title={isZh ? '显示/隐藏画板目录' : 'Toggle screens rail'}
              onClick={onToggleScreens}
              className={pillToggleCls(screensOpen && !playMode)}
            >
              <Layers className="h-3 w-3" />
              <span className={labelCls}>{isZh ? '画板' : 'Screens'}</span>
            </button>
            <button
              type="button"
              data-testid="proto-toggle-inspector-btn"
              aria-label={isZh ? '切换属性微调' : 'Toggle inspector rail'}
              aria-pressed={inspectorOpen && !playMode}
              title={isZh ? '显示/隐藏属性微调面板' : 'Toggle inspector rail'}
              onClick={onToggleInspector}
              className={pillToggleCls(inspectorOpen && !playMode)}
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span className={labelCls}>{isZh ? '微调' : 'Tweaks'}</span>
            </button>
          </div>

          {showScreenPicker && screenOptions.length > 0 && (
            <CustomSelect
              dataTestId="proto-screen-picker"
              ariaLabel={isZh ? '切换屏幕' : 'Switch screen'}
              variant="compact"
              value={activeScreenId}
              onChange={(id) => onSelectScreen?.(id)}
              className="w-36 shrink-0 @max-[759px]:w-28 max-md:max-w-[30%]"
              options={screenOptions}
            />
          )}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-1.5 @max-[1119px]:order-last @max-[1119px]:basis-full max-md:contents">
          <SegmentedPill
            size="xs"
            value={device}
            ariaLabel={isZh ? '预览设备' : 'Device'}
            className="max-md:order-last max-md:[&_button>span:last-child]:sr-only"
            onChange={onChangeDevice}
            options={[
              { value: 'desktop', label: isZh ? '桌面' : 'Desktop', icon: <Monitor className="h-3 w-3" /> },
              { value: 'tablet', label: isZh ? '平板' : 'Tablet', icon: <Tablet className="h-3 w-3" /> },
              { value: 'mobile', label: isZh ? '手机' : 'Mobile', icon: <Smartphone className="h-3 w-3" /> },
            ]}
          />

          <SegmentedPill
            size="xs"
            value={previewState}
            ariaLabel={isZh ? '预览状态' : 'Preview state'}
            className="max-md:order-last max-md:[&_button]:px-1"
            onChange={onChangePreviewState}
            options={[
              { value: 'default', label: isZh ? '默认' : 'Default' },
              { value: 'loading', label: isZh ? '加载' : 'Load' },
              { value: 'empty', label: isZh ? '空' : 'Empty' },
              { value: 'error', label: isZh ? '错误' : 'Error' },
            ]}
          />

          <CustomSelect
            dataTestId="proto-workbench-ds-select"
            ariaLabel={isZh ? '设计系统' : 'Design system'}
            variant="compact"
            value={activeDs?.id ?? ''}
            onChange={onSwitchDesignSystem}
            className="w-36 shrink-0 max-md:min-w-24 max-md:flex-1"
            options={designSystems.map((ds) => ({
              value: ds.id,
              label: ds.name,
              badge: ds.tokens?.color_mode,
            }))}
          />
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            data-testid="proto-engine-pill"
            onClick={onOpenAiSettings}
            title={isZh ? '点击管理原型 AI 模型与连接' : 'Manage AI engine & providers'}
            className={`inline-flex h-7 max-w-[180px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
              engine.isLive
                ? 'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok)]'
                : 'border-[var(--line)] bg-[var(--bg-well)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                engine.isLive ? 'bg-[var(--ok)]' : 'bg-[var(--signal)]'
              }`}
            />
            <span className={`truncate ${compactLabelCls}`}>
              {engine.isLive
                ? `Live AI · ${engine.label}`
                : isZh
                  ? '本地引擎 · 配置 AI'
                  : 'Local Engine · Setup AI'}
            </span>
          </button>

          <Button
            size="xs"
            variant={playMode ? 'primary' : 'secondary'}
            data-testid="proto-play-mode-btn"
            title={playMode ? t('proto.exitPlay') : t('proto.playMode')}
            className="shrink-0 whitespace-nowrap"
            onClick={onTogglePlayMode}
          >
            {playMode ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            <span className={compactLabelCls}>{playMode ? t('proto.exitPlay') : t('proto.playMode')}</span>
          </Button>

          <Button
            size="xs"
            variant="primary"
            data-testid="proto-handoff-btn"
            title={t('proto.handoff')}
            className="shrink-0 whitespace-nowrap"
            onClick={onOpenHandoff}
          >
            <FileCode2 className="h-3 w-3" />
            <span className={compactLabelCls}>{t('proto.handoff')}</span>
          </Button>

          <div ref={moreRef} className="relative shrink-0">
            <Button
              size="xs"
              variant={pinMode || moreOpen ? 'primary' : 'secondary'}
              data-testid="proto-more-menu-btn"
              aria-label={isZh ? '更多操作' : 'More actions'}
              title={isZh ? '更多操作' : 'More actions'}
              aria-expanded={moreOpen}
              className="shrink-0 whitespace-nowrap"
              onClick={() => setMoreOpen((v) => !v)}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
              <span className={labelCls}>{isZh ? '更多' : 'More'}</span>
            </Button>

            {moreOpen && (
              <div
                role="menu"
                data-testid="proto-more-menu"
                className="absolute right-0 top-full z-40 mt-1.5 w-48 weft-popover rounded-[var(--radius-card)] p-1"
              >
                <button
                  type="button"
                  role="menuitem"
                  data-testid="proto-pin-mode-btn"
                  onClick={() => {
                    onTogglePinMode()
                    setMoreOpen(false)
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                    pinMode
                      ? 'bg-[var(--signal-bg)] font-medium text-[var(--signal)]'
                      : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <MapPin className="h-3.5 w-3.5" />
                    <span>{t('proto.pinMode')}</span>
                  </span>
                  {pinMode && <span className="text-[10px] font-semibold">ON</span>}
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={syncPending}
                  data-testid="proto-sync-canvas-btn"
                  onClick={() => {
                    onSyncCanvas()
                    setMoreOpen(false)
                  }}
                  className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-xs text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-50 cursor-pointer"
                >
                  <GitBranch className="h-3.5 w-3.5" />
                  <span>{t('proto.syncCanvas')}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={distillPending}
                  data-testid="proto-distill-btn"
                  onClick={() => {
                    onDistill()
                    setMoreOpen(false)
                  }}
                  className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-xs text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-50 cursor-pointer"
                >
                  <BookMarked className="h-3.5 w-3.5" />
                  <span>{t('proto.distill')}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}
