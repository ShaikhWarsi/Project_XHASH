export interface TickBar {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export class TickEngine {
  private readonly intervalSec: number
  private currentBar: TickBar | null = null
  private completedBars: TickBar[] = []
  private readonly maxBars: number
  private onBarClose?: (bar: TickBar) => void

  constructor(intervalSec = 60, maxBars = 500, onBarClose?: (bar: TickBar) => void) {
    this.intervalSec = Math.max(1, intervalSec)
    this.maxBars = maxBars
    this.onBarClose = onBarClose
  }

  addTick(price: number, volume = 0, timestampMs = Date.now()): TickBar {
    const bucket = Math.floor(timestampMs / 1000 / this.intervalSec) * this.intervalSec
    if (!this.currentBar) {
      this.currentBar = { time: bucket, open: price, high: price, low: price, close: price, volume }
      return this.currentBar
    }

    if (bucket > this.currentBar.time) {
      const closed = { ...this.currentBar }
      this.completedBars.push(closed)
      if (this.completedBars.length > this.maxBars) {
        this.completedBars.shift()
      }
      this.onBarClose?.(closed)
      this.currentBar = { time: bucket, open: price, high: price, low: price, close: price, volume }
    } else {
      this.currentBar.high = Math.max(this.currentBar.high, price)
      this.currentBar.low = Math.min(this.currentBar.low, price)
      this.currentBar.close = price
      this.currentBar.volume += volume
    }
    return this.currentBar
  }

  getCurrentBar(): TickBar | null {
    return this.currentBar ? { ...this.currentBar } : null
  }

  getBars(): TickBar[] {
    return this.currentBar ? [...this.completedBars, { ...this.currentBar }] : [...this.completedBars]
  }

  reset(): void {
    this.currentBar = null
    this.completedBars = []
  }
}
