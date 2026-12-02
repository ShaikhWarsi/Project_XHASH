import { api } from './client'

export interface MarketHoliday {
  date: string
  day: string
  description: string
  exchange: string
}

export interface MarketHolidaysResponse {
  status: string
  year: number
  holidays: MarketHoliday[]
}

export async function fetchMarketHolidays(year?: number): Promise<MarketHolidaysResponse> {
  const { data } = await api.post('/openalgo/market-holidays/', { year: year || new Date().getFullYear() }, { baseURL: '' })
  return data
}
