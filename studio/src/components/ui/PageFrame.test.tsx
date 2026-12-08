import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Layers, Sparkles } from 'lucide-react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as vaultApi from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import {
  CARD_SCALE_STORAGE_KEY,
  loadInitialCardScale,
  useUIStore,
} from '../../state/ui'
import { AssetPreviewCard, AssetRefChip } from '../markdown/AssetRefChip'
import { WeftMarkdown } from '../markdown/WeftMarkdown'
import { PageFrame } from './PageFrame'
import { SegmentedPill } from './SegmentedPill'

beforeEach(() => {
  setStudioLocale('zh-CN')
  localStorage.clear()
  useUIStore.setState({
    cardScale: 'md',
    selectedAssetId: null,
    floatingComposerOpen: false,
    agentContextPrompt: null,
    agentFocusNonce: 0,
  })
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('PageFrame macOS page chrome', () => {
  it('renders header slots, toolbar, and default pb-24 bottom clearance for FloatingAgentBar', () => {
    render(
      <PageFrame
        testId="demo-page"
        title="素材库"
        subtitle="高密度灵感卡片"
        leading={<span data-testid="demo-leading">L</span>}
        actions={<button type="button">新建</button>}
        toolbar={<div data-testid="demo-toolbar-slot">筛选条</div>}
      >
        <div>内容体</div>
      </PageFrame>,
    )

    expect(screen.getByTestId('demo-page')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '素材库' })).toBeInTheDocument()
    expect(screen.getByText('高密度灵感卡片')).toBeInTheDocument()
    expect(screen.getByTestId('demo-leading')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '新建' })).toBeInTheDocument()
    expect(screen.getByTestId('demo-page-toolbar')).toHaveTextContent('筛选条')

    const body = screen.getByTestId('demo-page-body')
    expect(body).toHaveTextContent('内容体')
    expect(body.className).toContain('pb-24')
    expect(body.className).toContain('overflow-y-auto')
    expect(body.className).toContain('px-6')
  })

  it('supports scrollBody=false, noPadding=true, and bottomClearance=false', () => {
    render(
      <PageFrame
        testId="virtual-page"
        title="构建"
        noPadding
        scrollBody={false}
        bottomClearance={false}
      >
        <div>分栏工作区</div>
      </PageFrame>,
    )

    const body = screen.getByTestId('virtual-page-body')
    expect(body.className).toContain('overflow-hidden')
    expect(body.className).not.toContain('pb-24')
    expect(body.className).not.toContain('px-6')
    expect(screen.queryByTestId('virtual-page-toolbar')).toBeNull()
  })
})

describe('SegmentedPill macOS segmented control', () => {
  it('renders options with icons & counts, marks active option, and fires onChange', () => {
    const onChange = vi.fn()
    const { container } = render(
      <SegmentedPill
        value="grid"
        onChange={onChange}
        ariaLabel="视图模式"
        size="xs"
        options={[
          {
            value: 'grid',
            label: '网格',
            icon: <Layers className="h-3 w-3" />,
            count: 12,
            testId: 'seg-grid',
          },
          {
            value: 'spark',
            label: '灵感',
            icon: <Sparkles className="h-3 w-3" />,
            count: 4,
            testId: 'seg-spark',
          },
          {
            value: 'locked',
            label: '归档',
            disabled: true,
            testId: 'seg-locked',
          },
        ]}
      />,
    )

    expect(container.querySelectorAll('select').length).toBe(0)
    const gridBtn = screen.getByTestId('seg-grid')
    const sparkBtn = screen.getByTestId('seg-spark')
    const lockedBtn = screen.getByTestId('seg-locked')

    expect(gridBtn).toHaveAttribute('aria-pressed', 'true')
    expect(gridBtn).toHaveTextContent('12')
    expect(sparkBtn).toHaveAttribute('aria-pressed', 'false')
    expect(lockedBtn).toBeDisabled()

    fireEvent.click(sparkBtn)
    expect(onChange).toHaveBeenCalledWith('spark')

    fireEvent.click(lockedBtn)
    expect(onChange).toHaveBeenCalledTimes(1)
  })
})

describe('ui.ts cardScale persistence & sendAssetToAgent helper', () => {
  it('defaults to md, persists cardScale under weft-card-scale, and validates stored values', () => {
    expect(useUIStore.getState().cardScale).toBe('md')
    expect(loadInitialCardScale()).toBe('md')

    useUIStore.getState().setCardScale('lg')
    expect(useUIStore.getState().cardScale).toBe('lg')
    expect(localStorage.getItem(CARD_SCALE_STORAGE_KEY)).toBe('lg')
    expect(loadInitialCardScale()).toBe('lg')

    useUIStore.getState().setCardScale('sm')
    expect(localStorage.getItem(CARD_SCALE_STORAGE_KEY)).toBe('sm')
    expect(loadInitialCardScale()).toBe('sm')

    localStorage.setItem(CARD_SCALE_STORAGE_KEY, 'invalid-size')
    expect(loadInitialCardScale()).toBe('md')
  })

  it('sendAssetToAgent selects asset, opens FloatingAgentBar, stores prompt, and bumps focus nonce', () => {
    useUIStore.getState().sendAssetToAgent('ast_01M9TEST123456', '提炼核心标签')
    const s1 = useUIStore.getState()
    expect(s1.selectedAssetId).toBe('ast_01M9TEST123456')
    expect(s1.floatingComposerOpen).toBe(true)
    expect(s1.agentContextPrompt).toBe('提炼核心标签')
    expect(s1.agentFocusNonce).toBe(1)

    useUIStore.getState().sendAssetToAgent('ast_01M9TEST999999')
    const s2 = useUIStore.getState()
    expect(s2.selectedAssetId).toBe('ast_01M9TEST999999')
    expect(s2.floatingComposerOpen).toBe(true)
    expect(s2.agentFocusNonce).toBe(2)

    useUIStore.getState().setAgentContextPrompt(null)
    expect(useUIStore.getState().agentContextPrompt).toBeNull()
  })
})

describe('AssetRefChip live resolution & WeftMarkdown meta strip hiding', () => {
  const MOCK_ASSET: AssetDTO = {
    id: 'ast_01M9A3EG000000001',
    blob_sha256: 'abc123',
    title: '瑞士暖纸网格排版规范',
    stage: 'curated',
    rating: 5,
    source_type: 'local',
    rights: 'internal',
    sensitivity: 'normal',
    qa_status: 'approved',
    tags: [{ ns: 'tag', value: '排版' }],
    blob: {
      sha256: 'abc123',
      size: 2048,
      mime: 'image/png',
      media_kind: 'image',
      created_at: '2026-12-08T00:00:00Z',
    },
    thumb_url: '/api/v1/vault/assets/ast_01M9A3EG000000001/content?variant=thumb256',
    revision: 1,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  }

  it('auto-resolves real asset title in AssetRefChip and AssetPreviewCard when title is omitted', async () => {
    const getAssetSpy = vi.spyOn(vaultApi, 'getAsset').mockResolvedValue(MOCK_ASSET)
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <QueryClientProvider client={qc}>
        <AssetRefChip assetId={MOCK_ASSET.id} />
        <AssetPreviewCard assetId={MOCK_ASSET.id} />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId(`weft-asset-chip-${MOCK_ASSET.id}`)).toHaveTextContent(
        '瑞士暖纸网格排版规范',
      )
      expect(screen.getByTestId(`weft-asset-card-${MOCK_ASSET.id}`)).toHaveTextContent(
        '瑞士暖纸网格排版规范',
      )
    })
    expect(screen.getByTestId(`weft-asset-card-${MOCK_ASSET.id}`)).toHaveTextContent('#排版')
    expect(getAssetSpy).toHaveBeenCalledTimes(1)
  })

  it('hides WeftMarkdown editorial meta strip when showMeta=false or hideMeta is set', () => {
    const { rerender } = render(
      <WeftMarkdown content="这是一条简洁的 Agent 回复" compact showToolbar={false} showMeta={false} />,
    )
    expect(screen.queryByTestId('weft-md-meta-strip')).toBeNull()
    expect(screen.getByText('这是一条简洁的 Agent 回复')).toBeInTheDocument()

    rerender(
      <WeftMarkdown content="另一条 Agent 回复" compact showToolbar={false} hideMeta />,
    )
    expect(screen.queryByTestId('weft-md-meta-strip')).toBeNull()
    expect(screen.getByText('另一条 Agent 回复')).toBeInTheDocument()
  })
})
