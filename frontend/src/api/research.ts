import { api } from './client'

export interface TableInfo { name: string; columns: string[] }
export interface QueryResult { columns: string[]; rows: unknown[][] }
export interface DailyReturns { date: string; returns: Record<string, number> }

export async function fetchTables(): Promise<{ tables: TableInfo[] }> {
  const { data } = await api.get('/research/tables')
  return data
}

export async function runQuery(query: string): Promise<QueryResult> {
  const { data } = await api.get('/research/query', { params: { query } })
  return data
}

export async function fetchDailyReturns(): Promise<{ data: DailyReturns[] }> {
  const { data } = await api.get('/research/daily-returns')
  return data
}

export async function fetchCorrelation(assets: string[]): Promise<{ matrix: number[][] }> {
  const { data } = await api.post('/research/correlation', { assets })
  return data
}
