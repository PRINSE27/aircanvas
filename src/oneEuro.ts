// One Euro Filter: heavy smoothing when slow, light smoothing when fast
export class OneEuroFilter {
  private value: number | null = null
  private speed = 0
  private time = 0
  private minCutoff: number
  private beta: number

  constructor(minCutoff = 1, beta = 0.01) {
    this.minCutoff = minCutoff // lower = smoother when still
    this.beta = beta // higher = less lag when moving fast
  }

  filter(x: number, time: number) {
    if (this.value === null) {
      this.value = x
      this.time = time
      return x
    }
    const dt = Math.max((time - this.time) / 1000, 0.001)
    this.time = time

    const alpha = (cutoff: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt))
    this.speed += alpha(1) * ((x - this.value) / dt - this.speed)
    const cutoff = this.minCutoff + this.beta * Math.abs(this.speed)
    this.value += alpha(cutoff) * (x - this.value)
    return this.value
  }

  reset() {
    this.value = null
    this.speed = 0
  }
}