import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../i18n'
import { useUIStore } from '../state/ui'
import { LeftCapsuleNav } from './LeftCapsuleNav'

const REPOS = [
  { id: 'official', display_label: '官方创意库' },
  { id: 'studio-pro', display_label: '工作室私库' },
]

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
  useUIStore.setState({
    capsuleExpanded: false,
    authLocked: false,
    daemonReadonly: false,
    commandPaletteOpen: false,
    utilityDrawerOpen: false,
  })
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('LeftCapsuleNav floating frosted capsule', () => {
  it('toggles collapsed/expanded states, renders 5 spaces in pure zh-CN, and opens popovers with zero native select', () => {
    const onSelectRepo = vi.fn()
    const { container } = render(
      <MemoryRouter initialEntries={['/drama']}>
        <LeftCapsuleNav
          repos={REPOS}
          activeRepoId="official"
          status={{
            repo_id: 'official',
            display_label: '官方创意库',
            catalog_exists: true,
            solution_count: 19,
            git_dirty: false,
            validation_ok: true,
          }}
          onSelectRepo={onSelectRepo}
        />
      </MemoryRouter>,
    )

    expect(container.querySelectorAll('select').length).toBe(0)

    const capsule = screen.getByTestId('left-capsule-nav')
    expect(capsule).toHaveAttribute('data-expanded', 'false')

    // Expand capsule and verify all 5 Chinese primary space labels
    fireEvent.click(screen.getByTestId('capsule-toggle-btn'))
    expect(capsule).toHaveAttribute('data-expanded', 'true')
    expect(localStorage.getItem('weft-studio-capsule-expanded')).toBe('true')
    expect(screen.getByTestId('capsule-nav-overview')).toHaveTextContent('总览看板')
    expect(screen.getByTestId('capsule-nav-drama')).toHaveTextContent('做剧工坊')
    expect(screen.getByTestId('capsule-nav-templates')).toHaveTextContent('模板中心')
    expect(screen.getByTestId('capsule-nav-vault')).toHaveTextContent('视觉暗房')
    expect(screen.getByTestId('capsule-nav-recipes')).toHaveTextContent('管线编排')
    expect(screen.getByTestId('capsule-nav-drama')).toHaveAttribute('aria-current', 'page')

    // Open Quick Create popover and verify 5 actions
    fireEvent.click(screen.getByTestId('capsule-quick-create-btn'))
    const quickMenu = screen.getByTestId('capsule-quick-create-popover')
    expect(quickMenu).toHaveTextContent('新建剧集项目')
    expect(quickMenu).toHaveTextContent('导入暗房素材')
    expect(quickMenu).toHaveTextContent('新建本地模板')
    expect(quickMenu).toHaveTextContent('添加远程模板源')
    expect(quickMenu).toHaveTextContent('导入 .weftpack')

    // Open Repo popover and switch repo using CustomSelect (zero native select)
    fireEvent.click(screen.getByTestId('capsule-brand-repo-btn'))
    expect(container.querySelectorAll('select').length).toBe(0)
    fireEvent.click(screen.getByTestId('capsule-repo-select'))
    fireEvent.click(screen.getByRole('option', { name: /工作室私库/ }))
    expect(onSelectRepo).toHaveBeenCalledWith('studio-pro')
  })
})
