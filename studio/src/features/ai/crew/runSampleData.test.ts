import { describe, expect, it } from 'vitest'
import { SAMPLE_LENGTH, sampleRun } from './runSampleData'

describe('run sample', () => {
  it('gives the same picture for the same moment', () => {
    expect(sampleRun(6000, false, ['a', 'b'])).toEqual(sampleRun(6000, false, ['a', 'b']))
  })

  it('keeps time moving forward and lets one troubled branch recover independently', () => {
    const held = sampleRun(5000, false)
    const recovered = sampleRun(8000, false)
    expect(recovered.spent).toBeGreaterThan(held.spent)
    expect(held.branches[1]?.state).toBe('retrying')
    expect(held.branches[0]?.state).toBe('running')
    expect(held.branches[2]?.state).toBe('running')
    expect(recovered.branches[1]?.state).toBe('running')
    expect(recovered.branches[1]?.note).toContain('Retried')
  })

  it('derives the footer from the run and leaves an absent token count absent', () => {
    const beforeStart = sampleRun(0, false)
    const done = sampleRun(SAMPLE_LENGTH, false)
    expect(beforeStart.tokens).toBeUndefined()
    expect(beforeStart.sources).toBe(0)
    expect(done.sources).toBe(15)
    expect(done.tokens).toBe(41600)
    expect(done.phase).toBe('done')
  })

  it('marks a stopped sample as stopped', () => {
    expect(sampleRun(9000, false, [], true).phase).toBe('stopped')
  })
})
