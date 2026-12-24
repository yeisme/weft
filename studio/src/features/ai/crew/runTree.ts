/** What one request to several agents looks like while it runs and afterwards. The engine fills this in batch 2. */
export type BranchState = 'waiting' | 'running' | 'retrying' | 'done' | 'failed' | 'stopped'
export type StepKind = 'search' | 'read' | 'look' | 'think'

export interface RunStep {
  kind: StepKind
  text: string
  /** Assets the step looked at. */
  assets?: string[]
}

export interface RunBranch {
  id: string
  title: string
  agent: string
  state: BranchState
  /** Milliseconds this branch has worked. */
  spent: number
  steps: RunStep[]
  /** Shown while something is wrong, or quietly after it has been put right. */
  note?: string
  /** One sentence, once it is done. */
  result?: string
}

export type RunPhase = 'splitting' | 'running' | 'merging' | 'done' | 'stopped'

export interface RunTree {
  question: string
  phase: RunPhase
  spent: number
  branches: RunBranch[]
  /** The answer so far. A part that rests on a branch carries its number. */
  answer: { text: string; ref?: number }[]
  sources: number
  /** Missing when an agent does not report it. Never an estimate. */
  tokens?: number
}

export const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
