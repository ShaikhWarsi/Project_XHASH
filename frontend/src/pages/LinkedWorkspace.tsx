import { useEffect, useState } from 'react'
import { api, fetchOHLCV, placeOrder } from '../api/client'
import { LINK_GROUP_COLORS, useSymbolLink, type LinkGroup } from '../contexts/SymbolLinkContext'
import Card from '../components/ui/Card'
import { useToastStore } from '../store/toast'

const GROUPS: LinkGroup[] = ['A', 'B', 'C', 'D']

export default function LinkedWorkspace() {
  const [activeGroup, setActiveGroup] = useState<LinkGroup>('A')
  const { symbol, setSymbol } = useSymbolLink(activeGroup)
  const [inputSym, setInputSym] = useState(symbol)
  const [bars, setBars] = useState<any[]>([])
  const [filings, setFilings] = useState<any[]>([])
  const [fred, setFred] = useState<any[]>([])
  const [qty, setQty] = useState(10)
  const addToast = useToastStore((s) => s.addToast)

  useEffect(() => { setInputSym(symbol) }, [symbol])

  useEffect(() => {
    let cancelled = false
    fetchOHLCV(symbol, '1d', '3mo').then((d) => { if (!cancelled) setBars(d) }).catch(() => { if (!cancelled) setBars([]) })
    api.get(`/analytics/edgar/filings/${encodeURIComponent(symbol)}`).then((r) => { if (!cancelled) setFilings(r.data?.filings || []) }).catch(() => { if (!cancelled) setFilings([]) })
    return () => { cancelled = true }
  }, [symbol])

  useEffect(() => {
    api.get('/analytics/macro/fred', { params: { series: 'DGS10', limit: 10 } }).then((r) => setFred(r.data?.observations || [])).catch(() => {})
  }, [])

  const lastBar = bars[bars.length - 1]
  const prevBar = bars[bars.length - 2]
  const chgPct = lastBar && prevBar && prevBar.close > 0 ? ((lastBar.close - prevBar.close) / prevBar.close) * 100 : 0

  const submitQuick = async (side: 'BUY' | 'SELL') => {
    try {
      await placeOrder({ symbol, side, quantity: qty, orderType: 'MARKET' })
      addToast(`${side} ${qty} ${symbol} submitted`, 'success')
    } catch (e: any) {
      addToast(e?.message || 'Order failed', 'error')
    }
  }

  return (
    <div className="flex flex-col gap-2 h-full font-mono-data text-[11px]">
      <div className="flex items-center gap-2 bg-card border border-default px-2 py-1.5">
        <span className="font-bold text-primary">LINKED WORKSPACE</span>
        <div className="flex items-center gap-1 ml-2">
          {GROUPS.map((g) => (
            <button
              key={g}
              onClick={() => setActiveGroup(g)}
              className="px-2 py-0.5 text-[10px] rounded-sm cursor-pointer border"
              style={{
                borderColor: activeGroup === g ? LINK_GROUP_COLORS[g] : 'var(--border-color)',
                color: LINK_GROUP_COLORS[g],
                background: activeGroup === g ? 'rgba(255,255,255,0.06)' : 'transparent',
              }}
            >
              Group {g}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => { e.preventDefault(); setSymbol(inputSym) }}
          className="flex items-center gap-1 ml-auto"
        >
          <input
            value={inputSym}
            onChange={(e) => setInputSym(e.target.value.toUpperCase())}
            className="bg-input border border-default px-2 py-0.5 text-[11px] text-primary w-28"
            placeholder="Symbol"
          />
          <button type="submit" className="px-2 py-0.5 bg-[var(--accent-blue)] text-white border-0 cursor-pointer text-[10px]">
            SYNC
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 flex-1 min-h-0">
        <Card title={`PRICE & OHLCV — ${symbol} (Group ${activeGroup})`}>
          {lastBar ? (
            <div className="space-y-2">
              <div className="flex items-baseline gap-3">
                <span className="text-lg font-bold text-primary">${Number(lastBar.close).toFixed(2)}</span>
                <span className={chgPct >= 0 ? 'text-up' : 'text-down'}>
                  {chgPct >= 0 ? '+' : ''}{chgPct.toFixed(2)}%
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2 text-[10px] text-muted">
                <div>O: <span className="text-primary">{Number(lastBar.open).toFixed(2)}</span></div>
                <div>H: <span className="text-primary">{Number(lastBar.high).toFixed(2)}</span></div>
                <div>L: <span className="text-primary">{Number(lastBar.low).toFixed(2)}</span></div>
                <div>V: <span className="text-primary">{Number(lastBar.volume || 0).toLocaleString()}</span></div>
              </div>
            </div>
          ) : (
            <div className="text-muted text-[10px]">No bar data for {symbol}</div>
          )}
        </Card>

        <Card title={`QUICK TICKET — ${symbol}`}>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              value={qty}
              onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
              className="bg-input border border-default px-2 py-1 w-24 text-primary"
            />
            <button onClick={() => submitQuick('BUY')} className="px-3 py-1 bg-green-600 text-white border-0 cursor-pointer rounded-sm">
              BUY {symbol}
            </button>
            <button onClick={() => submitQuick('SELL')} className="px-3 py-1 bg-red-600 text-white border-0 cursor-pointer rounded-sm">
              SELL {symbol}
            </button>
          </div>
        </Card>

        <Card title={`SEC EDGAR FILINGS — ${symbol}`}>
          {filings.length > 0 ? (
            <div className="space-y-1 max-h-48 overflow-auto">
              {filings.slice(0, 8).map((f, i) => (
                <div key={i} className="flex justify-between text-[10px] border-b border-default pb-0.5">
                  <span className="text-accent-blue font-semibold">{f.form}</span>
                  <span className="text-muted">{f.filingDate}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-muted text-[10px]">No SEC EDGAR filings available for {symbol}</div>
          )}
        </Card>

        <Card title="MACRO — FRED 10Y TREASURY (DGS10)">
          {fred.length > 0 ? (
            <div className="space-y-1 max-h-48 overflow-auto">
              {fred.slice(-6).reverse().map((o, i) => (
                <div key={i} className="flex justify-between text-[10px] border-b border-default pb-0.5">
                  <span className="text-muted">{o.date}</span>
                  <span className="text-primary">{o.value}%</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-muted text-[10px]">FRED series unavailable</div>
          )}
        </Card>
      </div>
    </div>
  )
}
