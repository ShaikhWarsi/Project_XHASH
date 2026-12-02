export interface StreamingIndicatorSnapshot {
  sma20: number | null
  ema20: number | null
  rsi14: number | null
  vwap: number | null
}

export class StreamingIndicatorCalculator {
  private closes: number[] = []
  private ema20Val: number | null = null
  private avgGain = 0
  private avgLoss = 0
  private cumPV = 0
  private cumVol = 0

  update(close: number, volume = 1): StreamingIndicatorSnapshot {
    const prev = this.closes.length > 0 ? this.closes[this.closes.length - 1] : null
    this.closes.push(close)
    if (this.closes.length > 200) {
      this.closes.shift()
    }

    // SMA(20)
    const sma20 =
      this.closes.length >= 20
        ? this.closes.slice(-20).reduce((a, b) => a + b, 0) / 20
        : null

    // EMA(20)
    const k = 2 / (20 + 1)
    this.ema20Val = this.ema20Val === null ? close : close * k + this.ema20Val * (1 - k)

    // Wilder RSI(14)
    let rsi14: number | null = null
    if (prev !== null) {
      const diff = close - prev
      const gain = diff > 0 ? diff : 0
      const loss = diff < 0 ? -diff : 0
      if (this.closes.length <= 15) {
        this.avgGain += gain / 14
        this.avgLoss += loss / 14
      } else {
        this.avgGain = (this.avgGain * 13 + gain) / 14
        this.avgLoss = (this.avgLoss * 13 + loss) / 14
      }
      if (this.closes.length >= 15) {
        if (this.avgLoss === 0) rsi14 = 100
        else {
          const rs = this.avgGain / this.avgLoss
          rsi14 = 100 - 100 / (1 + rs)
        }
      }
    }

    // VWAP
    const v = Math.max(volume, 0)
    if (v > 0) {
      this.cumPV += close * v
      this.cumVol += v
    }
    const vwap = this.cumVol > 0 ? this.cumPV / this.cumVol : null

    return {
      sma20,
      ema20: this.ema20Val,
      rsi14,
      vwap,
    }
  }

  reset(): void {
    this.closes = []
    this.ema20Val = null
    this.avgGain = 0
    this.avgLoss = 0
    this.cumPV = 0
    this.cumVol = 0
  }
}
