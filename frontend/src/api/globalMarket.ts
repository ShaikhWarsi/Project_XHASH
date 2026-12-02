import { api } from './client'

export interface MarketIndex {
  symbol: string
  price: number
  change: number
  change_pct: number
}

export interface MarketHeatmap {
  sector: string
  change: number
  volume: number
  market_cap: number
}

export interface MarketSentiment {
  source: string
  score: number
  articles: number
  summary: string
}

export interface MarketNews {
  headline: string
  summary: string
  url: string
  source: string
  datetime: number
  sentiment: number
}

function heatmapSymbols(data: Record<string, number>): Array<[string, number]> {
  return Object.entries(data || {})
}

export async function fetchMarketOverview(): Promise<{ indices: MarketIndex[] }> {
  const { data } = await api.get('/global-market/heatmap', { params: { category: 'indices' } })
  const indices = heatmapSymbols(data.indices).map(([symbol, change]) => ({
    symbol,
    price: 0,
    change,
    change_pct: change,
  }))
  return { indices }
}

export async function fetchMarketHeatmap(): Promise<{ sectors: MarketHeatmap[] }> {
  const { data } = await api.get('/global-market/heatmap', { params: { category: 'sectors' } })
  const sectors = heatmapSymbols(data.sectors).map(([sector, change]) => ({
    sector,
    change,
    volume: 0,
    market_cap: 0,
  }))
  return { sectors }
}

export async function fetchMarketSentiment(): Promise<{ sentiment: MarketSentiment[] }> {
  const { data } = await api.get('/global-market/sentiment')
  const sentiment: MarketSentiment[] = []
  if (typeof data.vix === 'number') {
    sentiment.push({
      source: 'VIX',
      score: data.vix,
      articles: 0,
      summary: `Volatility index ${data.vix} (${data.vix_change_pct ?? 0}% change)`,
    })
  }
  if (typeof data.dxy === 'number') {
    sentiment.push({ source: 'DXY', score: data.dxy, articles: 0, summary: `Dollar index ${data.dxy}` })
  }
  if (data.error) sentiment.push({ source: 'error', score: 0, articles: 0, summary: String(data.error) })
  return { sentiment }
}

export async function fetchMarketNews(): Promise<{ news: MarketNews[] }> {
  const { data } = await api.get('/global-market/news')
  const rows = Array.isArray(data) ? data : []
  return {
    news: rows.map((item: any) => ({
      headline: item.title || '',
      summary: item.summary || '',
      url: item.link || '',
      source: item.publisher || '',
      datetime: item.timestamp || 0,
      sentiment: 0,
    })),
  }
}
