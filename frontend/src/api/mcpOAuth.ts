import { api } from './client'

export async function fetchMCPOAuthClients(): Promise<unknown[]> {
  const { data } = await api.get('/mcp/oauth/clients')
  return data.clients ?? []
}

export async function registerMCPClient(name: string, redirectUris: string[]): Promise<unknown> {
  const { data } = await api.post('/mcp/oauth/register', { client_name: name, redirect_uris: redirectUris })
  return data
}

export async function fetchMCPDiscovery(): Promise<unknown> {
  const { data } = await api.get('/.well-known/oauth-authorization-server', { baseURL: '' })
  return data
}
