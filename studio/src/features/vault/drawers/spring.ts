import { useEffect, useLayoutEffect, useState } from 'react'

const STIFFNESS = 210
const DAMPING = 27

/**
 * One number that follows another like a thing with weight. `draw` gets every value on the way and writes styles itself,
 * so nothing renders while it moves.
 */
export class Spring {
  at = 0
  target = 0
  private speed = 0
  private frame = 0
  private time = 0
  private still = false
  private draw: (value: number) => void = () => {}

  /** `still`: arrive at once, for people who asked for less motion. */
  use(draw: (value: number) => void, still: boolean) {
    this.draw = draw
    this.still = still
  }

  jump(value: number) {
    this.stop()
    this.at = this.target = value
    this.draw(value)
  }

  go(value: number) {
    if (this.still) return this.jump(value)
    this.target = value
    if (this.frame) return
    this.time = performance.now()
    this.frame = requestAnimationFrame(this.step)
  }

  stop() {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.speed = 0
  }

  private step = (now: number) => {
    // A long pause between two frames must not throw the value past its goal.
    const dt = Math.min(32, Math.max(1, now - this.time)) / 1000
    this.time = now
    this.speed += ((this.target - this.at) * STIFFNESS - this.speed * DAMPING) * dt
    this.at += this.speed * dt
    if (Math.abs(this.target - this.at) < 0.0012 && Math.abs(this.speed) < 0.012) return this.jump(this.target)
    this.frame = requestAnimationFrame(this.step)
    this.draw(this.at)
  }
}

export function useSpring(draw: (value: number) => void, still: boolean): Spring {
  const [spring] = useState(() => new Spring())
  useLayoutEffect(() => spring.use(draw, still), [draw, spring, still])
  useEffect(() => () => spring.stop(), [spring])
  return spring
}
