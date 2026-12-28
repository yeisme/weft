import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { daemon, renderAt } from '../../test/library'
import { findSettings } from './findSettings'
import { movedSettingsUrl, SETTINGS } from './sections'

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
  useUIStore.setState({ toasts: [], theme: 'light', daemonReadonly: false, authLocked: false, inspectorOpen: false, rightDrawerMode: 'collapsed' })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const open = (at: string) => { daemon(); renderAt(at, <StudioRoutes />, createStudioQueryClient()) }
const place = () => screen.getByTestId('page-title').textContent

describe('the settings', () => {
  it('are one page whose parts stand in the side bar', async () => {
    open('/settings')
    await screen.findByTestId('settings-appearance')
    expect(place()).toBe('外观与语言')
    const rail = within(screen.getByTestId('left-rail'))
    for (const { id, name } of SETTINGS.flatMap((group) => group.sections)) expect(rail.getByTestId(`settings-rail-${id}`)).toHaveTextContent(name.zh)
    expect(rail.getByTestId('settings-rail-appearance')).toHaveAttribute('aria-current', 'page')
    fireEvent.click(rail.getByTestId('settings-rail-shortcuts'))
    await screen.findByTestId('settings-shortcuts')
    expect(place()).toBe('快捷键')
  })

  it('are reached by the key, by the foot of the side bar and by the old addresses', async () => {
    open('/library')
    fireEvent.click(await screen.findByTestId('rail-settings'))
    await screen.findByTestId('settings-appearance')
    cleanup()
    open('/library')
    await screen.findByTestId('rail-settings')
    fireEvent.keyDown(window, { key: ',', metaKey: true })
    await screen.findByTestId('settings-appearance')
    cleanup()
    open('/sync')
    await screen.findByTestId('settings-account')

    expect(movedSettingsUrl('/ai', '')).toBe('/settings/agents')
    expect(movedSettingsUrl('/ai', '?tab=providers')).toBe('/settings/models')
    expect(movedSettingsUrl('/ai', '?tab=mcp&view=connect')).toBe('/settings/connections?view=connect')
    expect(movedSettingsUrl('/ai', '?tab=nonsense')).toBe('/settings/agents')
  })

  it('change the colours at once, by hand and by arrow key', async () => {
    open('/settings/appearance')
    fireEvent.click(await screen.findByTestId('theme-option-sage'))
    expect(useUIStore.getState().theme).toBe('sage')
    expect(document.documentElement.dataset.theme).toBe('sage')
    fireEvent.keyDown(screen.getByTestId('theme-option-sage'), { key: 'ArrowRight' })
    expect(useUIStore.getState().theme).toBe('sand')
    await waitFor(() => expect(screen.getByTestId('theme-option-sand')).toHaveFocus())
    expect(screen.getByTestId('theme-option-sand')).toHaveAttribute('aria-checked', 'true')
  })

  it('are found by the words somebody would use, and searching ends where it leads', async () => {
    expect(findSettings('深色', true)[0]).toMatchObject({ section: 'appearance', name: '颜色主题' })
    expect(findSettings('claude 只读', true)).toEqual([])
    expect(findSettings('undo', false)[0]).toMatchObject({ section: 'skills' })
    open('/settings')
    const field = await screen.findByTestId('settings-search')
    fireEvent.change(field, { target: { value: '密钥' } })
    fireEvent.click((await screen.findAllByTestId('settings-open-models'))[0])
    await screen.findByTestId('settings-models')
    expect(screen.getByTestId('settings-search')).toHaveValue('')
    fireEvent.change(screen.getByTestId('settings-search'), { target: { value: 'qqq' } })
    expect(await screen.findByText(/没有找到「qqq」/)).toBeVisible()
  })
})
