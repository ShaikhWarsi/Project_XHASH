import { api } from './client'

export interface IntegrationStatus {
  name: string
  enabled: boolean
  connected: boolean
  last_active: string | null
  config: Record<string, unknown>
}

export async function fetchIntegrations(): Promise<{ integrations: IntegrationStatus[] }> {
  const { data } = await api.get('/integrations/bots')
  return {
    integrations: (data.bots || []).map((bot: any) => ({
      name: bot.name,
      enabled: Boolean(bot.enabled),
      connected: Boolean(bot.connected),
      last_active: bot.last_active || null,
      config: bot.config || {},
    })),
  }
}

export async function toggleIntegration(
  name: string,
  enabled: boolean,
  config?: Record<string, unknown>,
): Promise<{ success: boolean }> {
  const { data } = await api.post(`/integrations/bots/${name}/toggle`, { enabled })
  if (config && Object.keys(config).length > 0) {
    await api.put(`/integrations/bots/${name}/config`, { config })
  }
  return { success: Boolean(data.success) }
}

export async function testIntegration(name: string): Promise<{ success: boolean; message: string }> {
  const { data } = await api.post(`/integrations/bots/${name}/test`)
  return { success: Boolean(data.success), message: data.message || '' }
}
