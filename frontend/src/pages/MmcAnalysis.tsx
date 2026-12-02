import { useState, useRef, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import Card from '../components/ui/Card'
import Badge from '../components/ui/Badge'
import { fetchOHLCV, api } from '../api/client'
import type { BarData } from '../api/types'

const QUICK_TICKERS = ['BTC-USD', 'ETH-USD', 'SOL-USD', 'NVDA', 'AAPL', 'SPY', 'TSLA']
const INTERVALS = ['1m', '5m', '15m', '30m', '1h', '4h', '1d']
const PERIODS = ['1d', '5d', '1mo', '3mo', '6mo', '1y']

const inputStyle: React.CSSProperties = {
  background: 'var(--bg-hover, #182230)',
  border: '1px solid var(--border-color, #243247)',
  borderRadius: '4px',
  padding: '5px 10px',
  fontSize: '11px',
  color: 'var(--text-primary, #ffffff)',
  outline: 'none',
  fontFamily: 'monospace',
}

export default function MmcAnalysis() {
  const navigate = useNavigate()
  const [symbol, setSymbol] = useState(() => localStorage.getItem('mmc_symbol') || 'BTC-USD')
  const [period, setPeriod] = useState(() => localStorage.getItem('mmc_period') || '1mo')
  const [interval_, setInterval_] = useState(() => localStorage.getItem('mmc_interval') || '15m')
  const [data, setData] = useState<Record<string, unknown> | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'smc' | 'mtf' | 'prob' | 'levels' | 'presets'>('smc')
  const [chartKey, setChartKey] = useState(0)
  const [chartLoading, setChartLoading] = useState(true)
  const [mtfRibbon, setMtfRibbon] = useState<{ tf: string; close: number; chgPct: number }[]>([])
  const [presets, setPresets] = useState<{ name: string; symbol: string; period: string; interval: string }[]>(() => {
    try { return JSON.parse(localStorage.getItem('mmc_presets') || '[]') } catch { return [] }
  })

  const generateChart = useCallback(async (sym = symbol, per = period, intv = interval_) => {
    setLoading(true)
    setError('')
    setChartLoading(true)
    try {
      localStorage.setItem('mmc_symbol', sym)
      localStorage.setItem('mmc_period', per)
      localStorage.setItem('mmc_interval', intv)

      const { data: result } = await api.get('/mmc/analyze', {
        params: { symbol: sym, period: per, interval: intv },
      })
      setData(result as Record<string, unknown>)
      setChartKey((k) => k + 1)
    } catch (e: unknown) {
      setError((e as Error).message || 'Failed to load MMC analysis')
    } finally {
      setLoading(false)
      setChartLoading(false)
    }
  }, [symbol, period, interval_])

  // Run on initial mount
  useEffect(() => {
    generateChart()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Multi-Timeframe Ribbon concurrent fetch
  useEffect(() => {
    if (tab !== 'mtf') return
    let cancelled = false
    const timeframes = ['1m', '5m', '15m', '1h', '4h', '1d']
    Promise.all(timeframes.map(async (tf) => {
      try {
        const bars = await fetchOHLCV(symbol, tf, period)
        if (!bars || bars.length === 0) return null
        const last = bars[bars.length - 1]
        return {
          tf,
          close: last.close,
          chgPct: last.open !== 0 ? ((last.close - last.open) / last.open) * 100 : 0,
        }
      } catch {
        return null
      }
    })).then((rows) => {
      if (!cancelled) {
        setMtfRibbon(rows.filter((r): r is { tf: string; close: number; chgPct: number } => r !== null))
      }
    })
    return () => { cancelled = true }
  }, [tab, symbol, period])

  const handleQuickTicker = (s: string) => {
    setSymbol(s)
    generateChart(s, period, interval_)
  }

  const handleIntervalChange = (newIntv: string) => {
    setInterval_(newIntv)
    generateChart(symbol, period, newIntv)
  }

  const handlePeriodChange = (newPeriod: string) => {
    setPeriod(newPeriod)
    generateChart(symbol, newPeriod, interval_)
  }

  const savePreset = () => {
    const name = prompt('Preset name:')
    if (!name) return
    const next = [...presets, { name, symbol, period, interval: interval_ }]
    setPresets(next)
    localStorage.setItem('mmc_presets', JSON.stringify(next))
  }

  const loadPreset = (p: { name: string; symbol: string; period: string; interval: string }) => {
    setSymbol(p.symbol)
    setPeriod(p.period)
    setInterval_(p.interval)
    generateChart(p.symbol, p.period, p.interval)
  }

  const deletePreset = (i: number) => {
    const next = presets.filter((_, idx) => idx !== i)
    setPresets(next)
    localStorage.setItem('mmc_presets', JSON.stringify(next))
  }

  const handleQuickTrade = (actionSide: string) => {
    const side = actionSide === 'SELL' ? 'SELL' : 'BUY'
    navigate(`/trading/paper-trading?symbol=${encodeURIComponent(symbol)}&side=${side}`)
  }

  const action = String(data?.action || 'WAIT')
  const confidence = Number(data?.confidence) || 0
  const actionReason = String(data?.action_reason || '')
  const upsideProb = Number(data?.upside_prob) || 0
  const downsideProb = Number(data?.downside_prob) || 0
  const bias = String(data?.bias || 'NEUTRAL')
  const eqhCount = Number(data?.eqh_count) || 0
  const eqlCount = Number(data?.eql_count) || 0
  const orderBlocks = Array.isArray(data?.order_blocks) ? (data.order_blocks as any[]) : []
  const bosLevels = Array.isArray(data?.bos_choch_levels) ? (data.bos_choch_levels as any[]) : []

  const chartUrl = `/api/mmc/chart?symbol=${encodeURIComponent(symbol)}&period=${encodeURIComponent(period)}&interval=${encodeURIComponent(interval_)}&_k=${chartKey}`

  const getActionColor = (act: string) => {
    switch (act) {
      case 'BUY': return '#00E676'
      case 'SELL': return '#FF5252'
      case 'HOLD': return '#FFB300'
      default: return '#90A4AE'
    }
  }

  return (
    <div className="space-y-4 font-mono-data">
      {/* Bloomberg Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-card border border-default rounded-md">
        <div className="flex items-center gap-3">
          <span className="text-accent-cyan font-bold tracking-wider text-sm flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-accent-green animate-pulse" />
            MMC TERMINAL &lt;GO&gt;
          </span>
          <span className="text-muted text-xs">|</span>
          <span className="text-primary font-bold text-base tracking-tight">{symbol}</span>
          <span className="text-xs text-muted">[{interval_} · {period}]</span>
          <Badge
            label={bias}
            variant={bias === 'BULLISH' ? 'success' : bias === 'BEARISH' ? 'error' : 'default'}
          />
        </div>

        {/* Quick Ticker Chips */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] text-muted mr-1">WATCH:</span>
          {QUICK_TICKERS.map((t) => (
            <button
              key={t}
              onClick={() => handleQuickTicker(t)}
              className="text-[10px] px-2 py-0.5 rounded cursor-pointer transition-colors"
              style={{
                background: symbol === t ? 'var(--accent-blue, #2563eb)' : 'var(--bg-hover, #1e293b)',
                color: symbol === t ? '#ffffff' : 'var(--text-secondary, #94a3b8)',
                border: 'none',
              }}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Control & Command Deck */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-2.5 bg-card border border-default rounded-md">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1">
            <span className="text-muted text-[10px]">SYM:</span>
            <input
              value={symbol}
              onChange={(e) => setSymbol(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === 'Enter' && generateChart(symbol, period, interval_)}
              style={{ ...inputStyle, width: 90 }}
              placeholder="SYMBOL"
            />
          </div>

          <div className="flex items-center gap-1">
            <span className="text-muted text-[10px]">TF:</span>
            <div className="flex rounded overflow-hidden border border-default">
              {INTERVALS.map((intv) => (
                <button
                  key={intv}
                  onClick={() => handleIntervalChange(intv)}
                  className="px-2 py-0.5 text-[10px] cursor-pointer"
                  style={{
                    background: interval_ === intv ? 'var(--accent-blue, #2563eb)' : 'var(--bg-card, #0f172a)',
                    color: interval_ === intv ? '#ffffff' : 'var(--text-muted, #64748b)',
                    border: 'none',
                  }}
                >
                  {intv}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1">
            <span className="text-muted text-[10px]">PER:</span>
            <select
              value={period}
              onChange={(e) => handlePeriodChange(e.target.value)}
              style={inputStyle}
            >
              {PERIODS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>

          <button
            onClick={() => generateChart(symbol, period, interval_)}
            disabled={loading}
            className="px-3 py-1 rounded text-xs font-bold cursor-pointer transition-opacity"
            style={{
              background: 'var(--accent-blue, #2563eb)',
              color: '#ffffff',
              border: 'none',
              opacity: loading ? 0.6 : 1,
            }}
          >
            {loading ? 'CALCULATING...' : 'EXECUTE <GO>'}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={savePreset}
            className="px-2.5 py-1 rounded text-[11px] cursor-pointer border border-default bg-hover text-secondary"
          >
            Save Preset
          </button>
          {action !== 'WAIT' && (
            <button
              onClick={() => handleQuickTrade(action)}
              className="px-3 py-1 rounded text-xs font-bold cursor-pointer transition-transform active:scale-95 shadow"
              style={{
                background: action === 'BUY' ? '#00E676' : action === 'SELL' ? '#FF5252' : '#FFB300',
                color: '#000000',
                border: 'none',
              }}
            >
              ORDER TICKET: {action}
            </button>
          )}
        </div>
      </div>

      {/* Hero Signal & Confluence HUD */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        {/* Signal Pillar */}
        <div
          className="p-3 rounded-md border flex flex-col justify-between"
          style={{
            background: 'color-mix(in srgb, var(--bg-card, #0f172a) 90%, black)',
            borderColor: getActionColor(action),
          }}
        >
          <div>
            <div className="text-[10px] text-muted tracking-wider uppercase mb-1">MMC Strategy Signal</div>
            <div
              className="text-2xl font-black tracking-tight"
              style={{ color: getActionColor(action) }}
            >
              {action}
            </div>
          </div>
          <div className="mt-2">
            <div className="flex justify-between text-[10px] text-secondary mb-0.5">
              <span>Confidence</span>
              <span>{(confidence * 100).toFixed(0)}%</span>
            </div>
            <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--border-color, #1e293b)' }}>
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${Math.min(confidence * 100, 100)}%`,
                  background: getActionColor(action),
                }}
              />
            </div>
          </div>
        </div>

        {/* Probability Dual Meter */}
        <div className="p-3 bg-card border border-default rounded-md flex flex-col justify-between">
          <div className="text-[10px] text-muted tracking-wider uppercase mb-1">Probability Imbalance</div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-accent-green font-bold">▲ {upsideProb.toFixed(1)}%</span>
            <span className="text-muted text-[10px]">vs</span>
            <span className="text-accent-red font-bold">▼ {downsideProb.toFixed(1)}%</span>
          </div>
          <div className="w-full h-2 rounded overflow-hidden flex bg-hover">
            <div
              style={{
                width: `${Math.max(5, Math.min(upsideProb, 95))}%`,
                background: '#00E676',
              }}
            />
            <div
              style={{
                width: `${Math.max(5, Math.min(downsideProb, 95))}%`,
                background: '#FF5252',
              }}
            />
          </div>
          <div className="text-[9px] text-muted mt-1.5 flex justify-between">
            <span>Upside Edge</span>
            <span>Downside Risk</span>
          </div>
        </div>

        {/* SMC Microstructure Stats */}
        <div className="p-3 bg-card border border-default rounded-md flex flex-col justify-between">
          <div className="text-[10px] text-muted tracking-wider uppercase mb-1">Liquidity & Order Blocks</div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <div className="text-[10px] text-muted">Equal Highs (EQH)</div>
              <div className="text-primary font-bold text-sm">{eqhCount} sweeps</div>
            </div>
            <div>
              <div className="text-[10px] text-muted">Equal Lows (EQL)</div>
              <div className="text-primary font-bold text-sm">{eqlCount} sweeps</div>
            </div>
            <div>
              <div className="text-[10px] text-muted">Order Blocks</div>
              <div className="text-accent-cyan font-bold">{orderBlocks.length} detected</div>
            </div>
            <div>
              <div className="text-[10px] text-muted">BOS Breaks</div>
              <div className="text-accent-yellow font-bold">{bosLevels.length} levels</div>
            </div>
          </div>
        </div>

        {/* Trade Thesis / Driver Pillar */}
        <div className="p-3 bg-card border border-default rounded-md flex flex-col justify-between">
          <div className="text-[10px] text-muted tracking-wider uppercase mb-1">Actionable Thesis</div>
          <p className="text-[11px] text-secondary leading-relaxed line-clamp-3">
            {actionReason || 'Analyzing market microstructure and order flow dynamics...'}
          </p>
          <div className="flex items-center justify-between text-[10px] text-muted pt-1 border-t border-default mt-1">
            <span>Algorithm: MMC v2.4</span>
            <span className="text-accent-green">✓ Validated</span>
          </div>
        </div>
      </div>

      {/* Main Bloomberg Visualization Terminal */}
      <div className="bg-card border border-default rounded-md overflow-hidden">
        {/* Sub-tab navigation */}
        <div className="flex items-center justify-between px-3 py-1.5 border-b border-default bg-hover flex-wrap gap-2">
          <div className="flex items-center gap-1">
            <span className="text-[10px] text-muted mr-1">VIEW:</span>
            {(['smc', 'mtf', 'prob', 'levels', 'presets'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className="text-[10px] px-3 py-1 rounded cursor-pointer transition-colors"
                style={{
                  background: tab === t ? 'var(--accent-blue, #2563eb)' : 'transparent',
                  color: tab === t ? '#ffffff' : 'var(--text-muted, #94a3b8)',
                  border: 'none',
                }}
              >
                {t === 'smc' ? 'SMC STRUCTURE CHART'
                  : t === 'mtf' ? 'MULTI-TIMEFRAME MATRIX'
                  : t === 'prob' ? 'PROBABILITY BREAKDOWN'
                  : t === 'levels' ? 'SMC ORDER BLOCKS & BOS'
                  : 'PRESETS'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-[10px] text-muted">
            {tab === 'smc' && (
              <button
                onClick={() => setChartKey((k) => k + 1)}
                className="hover:text-primary cursor-pointer border-none bg-transparent"
                title="Reload Chart"
              >
                ↻ Reload Chart
              </button>
            )}
            <span>TIME: {new Date().toLocaleTimeString()}</span>
          </div>
        </div>

        {/* Tab 1: Real SMC Structure Chart */}
        {tab === 'smc' && (
          <div className="relative w-full" style={{ height: 580 }}>
            {chartLoading && (
              <div className="absolute inset-0 flex items-center justify-center bg-card bg-opacity-80 z-10">
                <span className="text-xs text-muted animate-pulse">Rendering SMC Lightweight Chart...</span>
              </div>
            )}
            <iframe
              key={chartKey}
              src={chartUrl}
              title={`MMC Chart ${symbol}`}
              onLoad={() => setChartLoading(false)}
              className="w-full h-full border-0"
              style={{ display: 'block', background: '#0E1117' }}
            />
          </div>
        )}

        {/* Tab 2: Multi-Timeframe Ribbon Matrix */}
        {tab === 'mtf' && (
          <div className="p-4 space-y-4">
            <div className="flex justify-between items-center">
              <span className="text-xs text-secondary font-bold">CROSS-TIMEFRAME MOMENTUM CONFLUENCE</span>
              <span className="text-[10px] text-muted">{symbol} cross-timeframe alignment</span>
            </div>

            {mtfRibbon.length > 0 ? (
              <div className="flex flex-col gap-2 font-mono-data text-xs">
                {mtfRibbon.map((row) => (
                  <div key={row.tf} className="flex items-center gap-3 p-2 bg-hover rounded border border-default">
                    <span className="text-accent-cyan font-bold w-12">{row.tf}</span>
                    <div className="flex-1 h-4 relative rounded overflow-hidden" style={{ background: 'var(--border-color, #1e293b)' }}>
                      <div
                        className="h-full transition-all duration-300"
                        style={{
                          width: `${Math.min(Math.abs(row.chgPct) * 15, 100)}%`,
                          background: row.chgPct >= 0 ? '#00E676' : '#FF5252',
                          opacity: 0.8,
                        }}
                      />
                    </div>
                    <span className="text-primary w-24 text-right">${row.close.toFixed(2)}</span>
                    <span
                      className="w-16 text-right font-bold"
                      style={{ color: row.chgPct >= 0 ? '#00E676' : '#FF5252' }}
                    >
                      {row.chgPct >= 0 ? '+' : ''}{row.chgPct.toFixed(2)}%
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-10 text-xs text-muted animate-pulse">
                Fetching multi-timeframe bar data from market feed...
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Microstructure Probability Breakdown */}
        {tab === 'prob' && (
          <div className="p-4 space-y-4">
            <div className="space-y-3">
              {[
                { label: 'Upside Probability Edge', value: upsideProb, color: '#00E676' },
                { label: 'Downside Probability Risk', value: downsideProb, color: '#FF5252' },
              ].map((row) => (
                <div key={row.label}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-secondary">{row.label}</span>
                    <span className="text-primary font-bold">{row.value.toFixed(1)}%</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full overflow-hidden bg-hover">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${Math.min(row.value, 100)}%`, background: row.color }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {data && typeof data.probabilities === 'object' && data.probabilities !== null ? (
              <div className="pt-2">
                <div className="text-[10px] text-muted tracking-wider uppercase mb-2">Sub-Engine Coefficients</div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
                  {Object.entries(data.probabilities as Record<string, unknown>).map(([k, v]) => (
                    <div key={k} className="p-2.5 rounded bg-hover border border-default">
                      <div className="text-[10px] text-muted capitalize">{k.replace(/_/g, ' ')}</div>
                      <div className="text-primary font-bold mt-0.5">
                        {typeof v === 'number' ? v.toFixed(4) : String(v)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* Tab 4: SMC Order Blocks & Structure Levels */}
        {tab === 'levels' && (
          <div className="p-4 space-y-4">
            <div>
              <div className="text-xs font-bold text-secondary mb-2">DETECTED ORDER BLOCKS</div>
              {orderBlocks.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] text-left">
                    <thead>
                      <tr className="border-b border-default text-muted">
                        <th className="py-1.5 px-2">Type</th>
                        <th className="py-1.5 px-2">Top Level</th>
                        <th className="py-1.5 px-2">Bottom Level</th>
                        <th className="py-1.5 px-2">Start Time</th>
                        <th className="py-1.5 px-2">End Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orderBlocks.map((ob, idx) => {
                        const obType = String(ob.type || '').toLowerCase()
                        const isBull = obType === 'bullish'
                        return (
                        <tr key={idx} className="border-b border-default hover:bg-hover">
                          <td className="py-1.5 px-2 font-bold" style={{ color: isBull ? '#00E676' : '#FF5252' }}>
                            {String(ob.type || '').toUpperCase()}
                          </td>
                          <td className="py-1.5 px-2 text-primary">${Number(ob.top || 0).toFixed(2)}</td>
                          <td className="py-1.5 px-2 text-primary">${Number(ob.bottom || 0).toFixed(2)}</td>
                          <td className="py-1.5 px-2 text-muted">{String(ob.start_time ?? ob.start ?? '-')}</td>
                          <td className="py-1.5 px-2 text-muted">{String(ob.end_time ?? ob.end ?? '-')}</td>
                        </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-muted text-xs py-4 text-center">No active order blocks in the selected window.</div>
              )}
            </div>

            {bosLevels.length > 0 && (
              <div className="pt-2 border-t border-default">
                <div className="text-xs font-bold text-secondary mb-2">BREAK OF STRUCTURE (BOS / CHOCH)</div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {bosLevels.map((bos, i) => {
                    const isBull = bos.is_bull !== undefined ? Boolean(bos.is_bull) : String(bos.direction || '').toLowerCase() === 'bullish'
                    return (
                    <div key={i} className="p-2 bg-hover rounded border border-default text-xs">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-muted">Level #{i + 1}</span>
                        <span style={{ color: isBull ? '#00E676' : '#FF5252' }}>
                          {isBull ? 'BULL' : 'BEAR'}
                        </span>
                      </div>
                      <div className="text-primary font-bold mt-1">${Number(bos.level || 0).toFixed(2)}</div>
                    </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 5: Saved Presets */}
        {tab === 'presets' && (
          <div className="p-4 space-y-2">
            <div className="text-xs text-secondary font-bold mb-2">CONFIGURED WORKSPACE PRESETS</div>
            {presets.length > 0 ? (
              <div className="space-y-1.5">
                {presets.map((p, i) => (
                  <div key={i} className="flex items-center justify-between p-2 rounded bg-hover border border-default text-xs">
                    <div>
                      <span className="text-accent-cyan font-bold">{p.name}</span>
                      <span className="text-muted ml-3">[{p.symbol} · {p.period} · {p.interval}]</span>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => loadPreset(p)}
                        className="px-2.5 py-1 rounded text-[10px] font-bold cursor-pointer bg-primary text-white border-none"
                      >
                        Load
                      </button>
                      <button
                        onClick={() => deletePreset(i)}
                        className="px-2 py-1 rounded text-[10px] cursor-pointer text-accent-red border border-default bg-transparent"
                      >
                        Del
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-muted py-6 text-center">
                No saved presets yet. Click "Save Preset" in the control bar to preserve current configuration.
              </div>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 rounded bg-red-950/40 border border-red-500/30 text-xs text-red-400">
          ⚠️ {error}
        </div>
      )}
    </div>
  )
}
