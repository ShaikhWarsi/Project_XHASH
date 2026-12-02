import { api } from './client'

export interface BrinsonAttribution {
  sector: string
  allocation_effect: number
  selection_effect: number
  interaction_effect: number
  total_effect: number
}

export interface FixedIncomeMetrics {
  yield: number
  duration: number
  convexity: number
  credit_spread: number
  ytm: number
}

export interface DerivativeGreeks {
  delta: number
  gamma: number
  theta: number
  vega: number
  rho: number
}

export async function fetchAttribution(portfolioId: string): Promise<{ attribution: BrinsonAttribution[] }> {
  const { data } = await api.get(`/analytics/attribution/${portfolioId}`)
  return data
}

export async function fetchFixedIncome(portfolioId: string): Promise<FixedIncomeMetrics> {
  const { data } = await api.get(`/analytics/fixed-income/${portfolioId}`)
  return data
}

export async function fetchDerivatives(portfolioId: string): Promise<{ positions: { symbol: string; greeks: DerivativeGreeks }[] }> {
  const { data } = await api.get(`/analytics/derivatives/${portfolioId}`)
  return data
}

export async function fetchGeopoliticalImpact(): Promise<{ events: { event: string; impact: number; description: string }[] }> {
  const { data } = await api.get('/analytics/geopolitical')
  return data
}

export async function runSqlQuery(query: string): Promise<{ columns: string[]; rows: unknown[][] }> {
  const { data } = await api.post('/analytics/sql', { query })
  return data
}

export async function fetchFastAnalysis(market: string, horizon: string): Promise<{ summary: string; metrics: Record<string, number> }> {
  const { data } = await api.get('/analytics/fast', { params: { market, horizon } })
  return data
}
