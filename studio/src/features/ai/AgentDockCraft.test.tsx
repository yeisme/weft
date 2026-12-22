import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { AgentStarterPrompts } from './AgentStarterPrompts'
import { OutputFormatPicker } from './OutputFormatChips'

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
})

it('uses calm editorial library actions without robotic 01/02/03 numbers and toggles output formats cleanly', () => {
  const onPick = vi.fn()
  const renderPrompts = (hasSelection: boolean) => (
    <AgentStarterPrompts
      disabled={false}
      pathname="/library"
      hasSelection={hasSelection}
      onPick={onPick}
    />
  )
  const { rerender } = render(renderPrompts(false))
  expect(screen.getByTestId('agent-starter-prompts').textContent).not.toMatch(/01|02|03/)
  fireEvent.click(screen.getByTestId('agent-starter-prompt-0'))
  expect(onPick).toHaveBeenLastCalledWith('按主题归纳最近收集的素材')

  rerender(renderPrompts(true))
  fireEvent.click(screen.getByTestId('agent-starter-prompt-0'))
  expect(onPick).toHaveBeenLastCalledWith('提炼当前选中素材的核心灵感与视觉特征')

  expect(screen.queryByTestId('agent-visual-presets')).toBeNull()
  const onChange = vi.fn()
  render(<OutputFormatPicker value="svg" onChange={onChange} testIdPrefix="drawer" />)
  fireEvent.click(screen.getByTestId('drawer-format-btn'))
  expect(screen.getByTestId('drawer-format-option-svg')).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByTestId('drawer-format-option-svg')).toHaveTextContent('SVG 图解')
  expect(screen.getByTestId('drawer-format-option-math')).toHaveTextContent('LaTeX 公式')
  fireEvent.click(screen.getByTestId('drawer-format-option-svg'))
  expect(onChange).toHaveBeenLastCalledWith(null)
  fireEvent.click(screen.getByTestId('drawer-format-btn'))
  fireEvent.click(screen.getByTestId('drawer-format-option-card'))
  expect(onChange).toHaveBeenLastCalledWith('card')
})

it('keeps work shortcuts read-only in English', () => {
  setStudioLocale('en')
  const onPick = vi.fn()
  render(<AgentStarterPrompts disabled pathname="/library" onPick={onPick} />)
  expect(screen.getByRole('heading', { name: 'Organize your library' })).toBeVisible()
  const buttons = within(screen.getByTestId('agent-starter-prompts')).getAllByRole('button')
  expect(buttons).toHaveLength(3)
  for (const button of buttons) {
    expect(button).toBeDisabled()
    fireEvent.click(button)
  }
  expect(onPick).not.toHaveBeenCalled()
})
