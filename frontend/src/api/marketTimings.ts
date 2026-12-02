import { api } from './client'

export interface ExchangeTiming {
  open: string
  close: string
  status: 'open' | 'closed'
  description: string
}

export interface MarketTimingsResponse {
  status: string
  date: string
  day: string
  is_weekend: boolean
  market_status: 'open' | 'closed'
  timings: Record<string, ExchangeTiming>
}

export async function fetchMarketTimings(date?: string): Promise<MarketTimingsResponse> {
  const { data } = await api.post('/openalgo/market-timings/', { date: date || '' }, { baseURL: '' })
  return data
}
