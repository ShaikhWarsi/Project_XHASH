import { api } from './client'

export interface BotStatus {
  name: string
  type: 'discord' | 'slack' | 'telegram' | 'sms' | 'email' | 'twitter' | 'tradingview'
  enabled: boolean
  connected: boolean
  last_active?: string
  config: Record<string, unknown>
}

export async function fetchBots(): Promise<{ bots: BotStatus[] }> {
  const { data } = await api.get('/integrations/bots')
  return data
}

export async function toggleBot(name: string, enabled: boolean): Promise<{ success: boolean }> {
  const { data } = await api.post(`/integrations/bots/${name}/toggle`, { enabled })
  return data
}

export async function testBot(name: string): Promise<{ success: boolean; message: string }> {
  const { data } = await api.post(`/integrations/bots/${name}/test`)
  return data
}
