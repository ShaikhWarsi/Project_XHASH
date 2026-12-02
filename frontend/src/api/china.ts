import { api } from './client'

export interface ChinaMarketData {
  symbol: string
  name: string
  exchange: 'SH' | 'SZ' | 'HK'
  price: number
  change: number
  volume: number
  timestamp: string
}

export async function fetchChinaStocks(): Promise<{ stocks: ChinaMarketData[] }> {
  const { data } = await api.get('/china/stocks')
  return data
}

export async function fetchChinaIndices(): Promise<{ indices: ChinaMarketData[] }> {
  const { data } = await api.get('/china/indices')
  return data
}
