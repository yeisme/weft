export type PictureTone = 'original' | 'paper' | 'bw' | 'contrast'

/** Three rows for red, green and blue: how much of each goes in, and what is added. */
type Matrix = readonly number[]

const scale = (by: number, add = 0): Matrix => [by, 0, 0, add, 0, by, 0, add, 0, 0, by, add]
const contrast = (by: number) => scale(by, 127.5 * (1 - by))
const saturate = (by: number): Matrix => {
  const grey = [0.213, 0.715, 0.072].map((part) => part * (1 - by))
  return [0, 1, 2].flatMap((row) => [...grey.map((part, i) => part + (i === row ? by : 0)), 0])
}
const sepia = (by: number): Matrix =>
  [0.393, 0.769, 0.189, 0, 0.349, 0.686, 0.168, 0, 0.272, 0.534, 0.131, 0].map((part, i) => part * by + (i % 5 === 0 ? 1 - by : 0))

/** One after the other, as a single one. */
const then = (steps: readonly Matrix[]): Matrix => steps.reduce((a, b) =>
  [0, 1, 2].flatMap((row) => [0, 1, 2, 3].map((col) => [0, 1, 2].reduce((sum, k) => sum + b[row * 4 + k] * a[k * 4 + col], col === 3 ? b[row * 4 + 3] : 0))))

const TONES: Record<Exclude<PictureTone, 'original'>, Matrix> = {
  paper: then([sepia(0.28), contrast(1.04), saturate(0.9), scale(1.03)]),
  bw: then([saturate(0), contrast(1.12)]),
  contrast: then([contrast(1.32), saturate(1.12)]),
}

/** Changes the colours in place. Worked out here because the canvas of Safari, and with it the Mac app, knows no filters. */
export function applyTone(pixels: Uint8ClampedArray, tone: PictureTone): void {
  if (tone === 'original') return
  const m = TONES[tone]
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i]
    const g = pixels[i + 1]
    const b = pixels[i + 2]
    pixels[i] = m[0] * r + m[1] * g + m[2] * b + m[3]
    pixels[i + 1] = m[4] * r + m[5] * g + m[6] * b + m[7]
    pixels[i + 2] = m[8] * r + m[9] * g + m[10] * b + m[11]
  }
}
