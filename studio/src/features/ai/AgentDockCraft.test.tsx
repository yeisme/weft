import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { AgentStarterPrompts } from './AgentStarterPrompts'

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
})

it('uses calm editorial library actions without robotic 01/02/03 numbers and toggles output formats cleanly', () => {
  const onPick = vi.fn()
  const onSelectFormat = vi.fn()
  const renderPrompts = (hasSelection: boolean, activeFormat: 'svg' | 'card' | 'math' | null = null) => (
    <AgentStarterPrompts
      disabled={false}
      pathname="/library"
      hasSelection={hasSelection}
      activeFormat={activeFormat}
      onSelectFormat={onSelectFormat}
      onPick={onPick}
    />
  )
  const { rerender } = render(renderPrompts(false))
  expect(screen.getByTestId('agent-starter-prompts').textContent).not.toMatch(/01|02|03/)
  fireEvent.click(screen.getByTestId('agent-starter-prompt-0'))
  expect(onPick).toHaveBeenLastCalledWith('按主题归纳最近收集的素材')

  rerender(renderPrompts(true, 'svg'))
  fireEvent.click(screen.getByTestId('agent-starter-prompt-0'))
  expect(onPick).toHaveBeenLastCalledWith('提炼当前选中素材的核心灵感与视觉特征')

  expect(screen.getByTestId('agent-visual-preset-svg')).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByTestId('agent-visual-preset-svg'))
  expect(onSelectFormat).toHaveBeenLastCalledWith(null)
  fireEvent.click(screen.getByTestId('agent-visual-preset-card'))
  expect(onSelectFormat).toHaveBeenLastCalledWith('card')
})

it('keeps both work and output shortcuts read-only in English', () => {
  setStudioLocale('en')
  const onPick = vi.fn()
  render(<AgentStarterPrompts disabled pathname="/library" onPick={onPick} />)
  expect(screen.getByRole('heading', { name: 'Organize your library' })).toBeVisible()
  for (const group of ['agent-starter-prompts', 'agent-visual-presets']) {
    const buttons = within(screen.getByTestId(group)).getAllByRole('button')
    expect(buttons).toHaveLength(3)
    for (const button of buttons) {
      expect(button).toBeDisabled()
      fireEvent.click(button)
    }
  }
  expect(onPick).not.toHaveBeenCalled()
})
