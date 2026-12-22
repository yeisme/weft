import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WeftAPIError } from './client'
import { formatActionError } from './errorMessage'
import { setStudioLocale } from '../i18n'
import { ShareExportPanel } from '../features/monetize/ShareExportPanel'
import { useUIStore } from '../state/ui'

const AUDITED_COMPONENTS = [
  'src/features/ai/AiDockPanel.tsx',
  'src/features/ai/AgentManagerPanel.tsx',
  'src/features/ai/AutomationRulesPanel.tsx',
  'src/features/ai/AgentThreadBubble.tsx',
  'src/features/ai/FloatingAgentIslandParts.tsx',
  'src/features/ai/McpPanel.tsx',
  'src/features/ai/AgentQuickTest.tsx',
  'src/features/monetize/MonetizePage.tsx',
  'src/features/monetize/ShareExportPanel.tsx',
  'src/features/monetize/BrandingControlsCard.tsx',
  'src/app/CommandPalette.tsx',
  'src/app/QuickCreateModal.tsx',
  'src/app/AuthUnlockModal.tsx',
] as const

const ZH_FALLBACK = '操作未完成，请重试。'
const EN_FALLBACK = 'That action could not be completed. Please try again.'

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
  useUIStore.getState().clearToasts()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('formatActionError', () => {
  describe('WeftAPIError HTTP status handling', () => {
    it('formats 401 unauthorized in ZH and EN with and without detail', () => {
      const generic401 = new WeftAPIError(401, {
        code: 'UNAUTHORIZED',
        message: 'Request failed with HTTP 401',
      })
      const detail401 = new WeftAPIError(401, {
        code: 'UNAUTHORIZED',
        message: 'Token expired',
      })

      setStudioLocale('zh-CN')
      expect(formatActionError(generic401, ZH_FALLBACK)).toEqual({
        title: ZH_FALLBACK,
        description: '登录凭证失效或未解锁，请重新输入访问令牌。',
      })
      expect(formatActionError(detail401, ZH_FALLBACK).description).toContain('Token expired')

      setStudioLocale('en')
      expect(formatActionError(generic401, EN_FALLBACK).description).toMatch(/Authentication required/i)
      expect(formatActionError(detail401, EN_FALLBACK).description).toBe('Authentication required: Token expired')
    })

    it('formats 403 read-only and forbidden responses cleanly', () => {
      const readonlyErr = new WeftAPIError(403, {
        code: 'READONLY_MODE',
        message: 'daemon is read-only',
      })
      const forbiddenErr = new WeftAPIError(403, {
        code: 'FORBIDDEN_ORIGIN',
        message: 'Origin not allowed',
      })

      setStudioLocale('zh-CN')
      expect(formatActionError(readonlyErr, ZH_FALLBACK).description).toContain('只读模式')
      expect(formatActionError(forbiddenErr, ZH_FALLBACK).description).toContain('Origin not allowed')

      setStudioLocale('en')
      expect(formatActionError(readonlyErr, EN_FALLBACK).description).toMatch(/read-only/i)
      expect(formatActionError(forbiddenErr, EN_FALLBACK).description).toBe('Permission denied: Origin not allowed')
    })

    it('formats 404 not found, 409/412 revision conflict, 400 validation, and 5xx errors', () => {
      const err404 = new WeftAPIError(404, { code: 'NOT_FOUND', message: 'NOT_FOUND' })
      const err409 = new WeftAPIError(409, { code: 'REVISION_CONFLICT', message: 'ETag mismatch' })
      const err412 = new WeftAPIError(412, { code: 'REVISION_CONFLICT', message: '' })
      const err400 = new WeftAPIError(400, { code: 'INVALID_ARGUMENT', message: 'Rule name is required' })
      const err400Generic = new WeftAPIError(400, {
        code: 'INVALID_ARGUMENT',
        message: 'Request failed with HTTP 400',
      })
      const err500 = new WeftAPIError(500, { code: 'INTERNAL', message: 'sqlite busy' })
      const err503 = new WeftAPIError(503, { code: 'HTTP_503', message: 'Request failed with HTTP 503' })

      setStudioLocale('zh-CN')
      expect(formatActionError(err404, ZH_FALLBACK).description).toContain('未找到')
      expect(formatActionError(err409, ZH_FALLBACK).description).toContain('版本冲突')
      expect(formatActionError(err409, ZH_FALLBACK).description).toContain('ETag mismatch')
      expect(formatActionError(err412, ZH_FALLBACK).description).toContain('版本冲突')
      expect(formatActionError(err400, ZH_FALLBACK).description).toBe('Rule name is required')
      expect(formatActionError(err400Generic, ZH_FALLBACK).description).toContain('参数无效')
      expect(formatActionError(err500, ZH_FALLBACK).description).toContain('HTTP 500')
      expect(formatActionError(err500, ZH_FALLBACK).description).toContain('sqlite busy')
      expect(formatActionError(err503, ZH_FALLBACK).description).toContain('HTTP 503')

      setStudioLocale('en')
      expect(formatActionError(err404, EN_FALLBACK).description).toMatch(/not found/i)
      expect(formatActionError(err409, EN_FALLBACK).description).toMatch(/Revision conflict.*ETag mismatch/i)
      expect(formatActionError(err412, EN_FALLBACK).description).toMatch(/revision conflict/i)
      expect(formatActionError(err400, EN_FALLBACK).description).toBe('Rule name is required')
      expect(formatActionError(err400Generic, EN_FALLBACK).description).toMatch(/Invalid input/i)
      expect(formatActionError(err500, EN_FALLBACK).description).toBe('Server error (HTTP 500): sqlite busy')
      expect(formatActionError(err503, EN_FALLBACK).description).toMatch(/HTTP 503/)
    })
  })

  describe('network and offline failures', () => {
    it('surfaces bilingual daemon-offline guidance for TypeError fetch failures', () => {
      const fetchErrors = [
        new TypeError('Failed to fetch'),
        new TypeError('Load failed'),
        new TypeError('NetworkError when attempting to fetch resource.'),
        new Error('fetch failed: connect ECONNREFUSED 127.0.0.1:17788'),
      ]

      setStudioLocale('zh-CN')
      for (const err of fetchErrors) {
        expect(formatActionError(err, ZH_FALLBACK).description).toContain('无法连接本地 Weft 服务')
      }

      setStudioLocale('en')
      for (const err of fetchErrors) {
        expect(formatActionError(err, EN_FALLBACK).description).toMatch(/Unable to reach the Weft daemon/i)
      }
    })

    it('preserves non-network TypeError messages without misclassifying them as offline', () => {
      const bug = new TypeError("Cannot read properties of undefined (reading 'id')")
      expect(formatActionError(bug, EN_FALLBACK, 'en')).toEqual({
        title: EN_FALLBACK,
        description: "Cannot read properties of undefined (reading 'id')",
      })
    })
  })

  describe('MyGo host bridge error codes and plain Error objects', () => {
    it('maps all core MyGo host error codes to bilingual human messages', () => {
      const cases = [
        { code: 'not_found', zh: /未找到目标文件/, en: /could not be found/i },
        { code: 'forbidden', zh: /无权执行/, en: /Permission denied/i },
        { code: 'clipboard_empty', zh: /剪贴板为空/, en: /Clipboard is empty/i },
        { code: 'daemon_unavailable', zh: /服务暂不可用/, en: /daemon is unavailable/i },
        { code: 'path_denied', zh: /安全策略限制/, en: /denied by security policy/i },
      ] as const

      for (const item of cases) {
        setStudioLocale('zh-CN')
        expect(formatActionError(new Error(item.code), ZH_FALLBACK).description).toMatch(item.zh)
        expect(formatActionError(new Error(`Host.Call: ${item.code}`), ZH_FALLBACK).description).toMatch(
          item.zh,
        )

        setStudioLocale('en')
        expect(formatActionError(new Error(item.code), EN_FALLBACK).description).toMatch(item.en)
        expect(formatActionError(item.code, EN_FALLBACK).description).toMatch(item.en)
      }
    })

    it('preserves plain readable Error messages and unwraps JSON error envelopes', () => {
      expect(formatActionError(new Error('Conflict: ETag stale'), ZH_FALLBACK)).toEqual({
        title: ZH_FALLBACK,
        description: 'Conflict: ETag stale',
      })

      const jsonEnvelopeErr = new Error(
        JSON.stringify({ error: { code: 'READONLY_MODE', message: 'read-only' } }),
      )
      setStudioLocale('en')
      expect(formatActionError(jsonEnvelopeErr, EN_FALLBACK).description).toMatch(/read-only/i)

      const legacyJsonErr = new Error(JSON.stringify({ error: 'Project has no eligible assets' }))
      expect(formatActionError(legacyJsonErr, EN_FALLBACK).description).toBe(
        'Project has no eligible assets',
      )
    })
  })

  describe('non-Error rejection values and fallback safety', () => {
    it('handles strings, structured objects, primitives, null/undefined, and circular objects safely', () => {
      expect(formatActionError('Invalid or revoked share code', EN_FALLBACK, 'en')).toEqual({
        title: EN_FALLBACK,
        description: 'Invalid or revoked share code',
      })
      expect(formatActionError({ status: 404, message: 'Asset missing' }, EN_FALLBACK, 'en')).toEqual({
        title: EN_FALLBACK,
        description: 'Not found: Asset missing',
      })
      expect(formatActionError({ message: 'Quota exceeded' }, ZH_FALLBACK, 'zh-CN')).toEqual({
        title: ZH_FALLBACK,
        description: 'Quota exceeded',
      })

      const circular: Record<string, unknown> = {}
      circular.self = circular

      for (const value of [null, undefined, '', '   ', 0, 500, false, {}, circular, new Error('')]) {
        expect(formatActionError(value, ZH_FALLBACK)).toEqual({ title: ZH_FALLBACK })
      }
      expect(formatActionError(new Error(ZH_FALLBACK), ZH_FALLBACK)).toEqual({ title: ZH_FALLBACK })
    })
  })
})

describe('Audited component error-UX contract', () => {
  it('ensures none of the 13 audited components emit bare actionFailed errors without formatActionError', () => {
    const bareToastRe =
      /pushToast\(\s*\{\s*tone:\s*['"]error['"]\s*,\s*title:\s*(?:t|translate)\(\s*['"]common\.actionFailed['"]\s*\)\s*,?\s*\}\s*\)/
    const violations: string[] = []

    for (const relPath of AUDITED_COMPONENTS) {
      const source = readFileSync(relPath, 'utf8')
      const lineCount = source.split('\n').length
      if (lineCount > 400) violations.push(`${relPath}: exceeds 400 lines (${lineCount})`)
      if (!source.includes('formatActionError')) {
        violations.push(`${relPath}: missing formatActionError usage`)
      }
      if (bareToastRe.test(source)) {
        violations.push(`${relPath}: contains bare error toast with common.actionFailed`)
      }
    }

    const mcpSource = readFileSync('src/features/ai/McpPanel.tsx', 'utf8')
    expect(mcpSource).not.toMatch(/setRpcOutput\(\s*t\(\s*['"]common\.actionFailed['"]\s*\)\s*\)/)

    const quickTestSource = readFileSync('src/features/ai/AgentQuickTest.tsx', 'utf8')
    expect(quickTestSource).not.toMatch(/\berror:\s*t\(\s*['"]common\.actionFailed['"]\s*\)/)

    expect(violations).toEqual([])
  })

  it('surfaces real export errors and renders exported pack summary in ShareExportPanel', async () => {
    setStudioLocale('en')
    const project = { id: 'prj_1', slug: 'launch-kit', title: 'Launch Kit' } as never
    let shouldFailExport = true

    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:share-pack')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const path = String(input)
      if (path === '/api/v1/shares:audit') {
        return Response.json({
          ready: true,
          eligible_count: 3,
          excluded_count: 0,
          total_bytes: 2048,
          has_summary: true,
          warnings: [],
        })
      }
      if (path === '/api/v1/shares') {
        return Response.json({ items: [] })
      }
      if (path === '/api/v1/shares:export') {
        if (shouldFailExport) {
          return new Response(
            JSON.stringify({ error: { code: 'READONLY_MODE', message: 'daemon is read-only' } }),
            { status: 403, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(new Blob(['PK\x03\x04pack-bytes']), {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            'X-Weft-Share-Series': 'shs_1',
            'X-Weft-Share-Version': '3',
            'X-Weft-Share-SHA256': 'abcdef0123456789fedcba',
          },
        })
      }
      if (path === '/api/v1/shares/shs_1/codes') {
        return Response.json({ items: [] })
      }
      if (path === '/api/v1/shares/shs_1/versions') {
        return Response.json({ items: [] })
      }
      return Response.json({ items: [] })
    })

    render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        createElement(ShareExportPanel, { projects: [project], readOnly: false }),
      ),
    )

    const exportBtn = screen.getByRole('button', { name: 'Export' })
    await waitFor(() => expect(exportBtn).not.toBeDisabled())

    // First click fails with 403 READONLY_MODE JSON envelope -> toast carries real actionable description
    fireEvent.click(exportBtn)
    await waitFor(() => {
      const latest = useUIStore.getState().toasts.at(-1)
      expect(latest?.tone).toBe('error')
      expect(latest?.description).toMatch(/read-only/i)
    })

    // Second click succeeds -> renders exported pack summary with file name, version & checksum
    shouldFailExport = false
    fireEvent.click(exportBtn)
    const summary = await screen.findByTestId('share-export-summary')
    expect(summary).toHaveTextContent('launch-kit-share-v3.weftpack')
    expect(summary).toHaveTextContent('v3')
    expect(summary).toHaveTextContent('SHA-256 abcdef012345')

    createObjectURL.mockRestore()
    revokeObjectURL.mockRestore()
  })
})
