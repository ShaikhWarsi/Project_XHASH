import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

export type LinkGroup = 'A' | 'B' | 'C' | 'D'

export const LINK_GROUP_COLORS: Record<LinkGroup, string> = {
  A: '#f59e0b',
  B: '#3b82f6',
  C: '#22c55e',
  D: '#a855f7',
}

interface SymbolLinkContextValue {
  symbols: Record<LinkGroup, string>
  setGroupSymbol: (group: LinkGroup, symbol: string) => void
  getGroupSymbol: (group: LinkGroup) => string
}

const DEFAULT_SYMBOLS: Record<LinkGroup, string> = {
  A: 'AAPL',
  B: 'NVDA',
  C: 'SPY',
  D: 'BTC-USD',
}

const SymbolLinkContext = createContext<SymbolLinkContextValue | null>(null)

export function SymbolLinkProvider({ children }: { children: ReactNode }) {
  const [symbols, setSymbols] = useState<Record<LinkGroup, string>>(DEFAULT_SYMBOLS)

  const setGroupSymbol = useCallback((group: LinkGroup, symbol: string) => {
    const clean = symbol.trim().toUpperCase()
    if (!clean) return
    setSymbols((prev) => ({ ...prev, [group]: clean }))
  }, [])

  const getGroupSymbol = useCallback((group: LinkGroup) => symbols[group], [symbols])

  return (
    <SymbolLinkContext.Provider value={{ symbols, setGroupSymbol, getGroupSymbol }}>
      {children}
    </SymbolLinkContext.Provider>
  )
}

export function useSymbolLink(group: LinkGroup = 'A') {
  const ctx = useContext(SymbolLinkContext)
  if (!ctx) {
    return {
      symbol: DEFAULT_SYMBOLS[group],
      setSymbol: () => {},
      allSymbols: DEFAULT_SYMBOLS,
    }
  }
  return {
    symbol: ctx.getGroupSymbol(group),
    setSymbol: (sym: string) => ctx.setGroupSymbol(group, sym),
    allSymbols: ctx.symbols,
  }
}
