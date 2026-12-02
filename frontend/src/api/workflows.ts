import { api } from './client'

export interface WorkflowDefinition {
  id: string
  name: string
  description: string
  steps: WorkflowStep[]
  enabled: boolean
  created_at: string
  updated_at: string
}

export interface WorkflowStep {
  id: string
  type: 'signal' | 'trade' | 'analysis' | 'alert' | 'custom'
  config: Record<string, unknown>
}

export interface WorkflowRun {
  id: string
  workflow_id: string
  status: 'running' | 'completed' | 'failed'
  started_at: string
  completed_at?: string
  result?: unknown
}

export async function fetchWorkflows(): Promise<{ workflows: WorkflowDefinition[] }> {
  const { data } = await api.get('/workflows/list')
  return data
}

export async function fetchWorkflow(id: string): Promise<WorkflowDefinition> {
  const { data } = await api.get(`/workflows/${id}`)
  return data
}

export async function runWorkflow(_id: string, params?: Record<string, unknown>): Promise<WorkflowRun> {
  const symbol = (params?.symbol as string) || 'AAPL'
  const { data } = await api.post(`/workflows/run?symbol=${encodeURIComponent(symbol)}`)
  return data
}

export async function fetchWorkflowRuns(id: string): Promise<{ runs: WorkflowRun[] }> {
  return { runs: [{ id, workflow_id: id, status: 'completed' as const, started_at: new Date().toISOString() }] }
}

export async function fetchProviders(): Promise<{ providers: { name: string; type: string; enabled: boolean; status: string }[] }> {
  const { data } = await api.get('/providers')
  return data
}

export async function fetchMcpTools(): Promise<{ tools: { name: string; description: string; parameters: Record<string, unknown> }[] }> {
  const { data } = await api.get('/mcp/tools')
  return data
}
