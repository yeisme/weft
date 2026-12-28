import { describe, expect, it } from 'vitest'
import type { PromptAgentSessionResponse } from '../../api/endpoints/acp'
import { createStudioQueryClient } from '../../state/queryClient'
import { acceptPrompt, readStream } from './agentStream'

const answer = (over: Partial<PromptAgentSessionResponse>) => ({ session: { id: 's', status: 'running' }, queued: true, ...over }) as PromptAgentSessionResponse

function after(...answers: PromptAgentSessionResponse[]) {
  const qc = createStudioQueryClient()
  for (const res of answers) acceptPrompt(qc, 's', res, readStream(qc, 's'))
  return readStream(qc, 's').queued
}

describe('messages that wait for the running one', () => {
  it('counts a message that got a turn of its own', () => {
    expect(after(answer({ turn_id: 't1' }), answer({ turn_id: 't2' }))).toBe(2)
  })

  it('takes the number the service gives', () => {
    expect(after(answer({ turn_id: 't1', queued_count: 3 }))).toBe(3)
  })

  it('does not count words that went straight into a running research', () => {
    expect(after(answer({ run_id: 'rrn_1' }))).toBe(0)
    expect(after(answer({ turn_id: 't1' }), answer({ run_id: 'rrn_1' }))).toBe(1)
  })
})
