import { api, streamPost } from './client'

const LLM_TIMEOUT = 30_000

export interface LLMModel {
  id: string
  name: string
  provider: string
  capabilities: string[]
  enabled: boolean
}

export interface LLMCompletion {
  model: string
  content: string
  usage: { prompt_tokens: number; completion_tokens: number }
  reasoning?: string
}

export async function fetchLLMModels(): Promise<{ models: LLMModel[] }> {
  const { data } = await api.get('/llm/models', { timeout: LLM_TIMEOUT })
  return data
}

export async function llmComplete(
  model: string,
  prompt: string,
  options?: { temperature?: number; max_tokens?: number; reasoning?: boolean },
): Promise<LLMCompletion> {
  const { data } = await api.post('/llm/complete', { model, prompt, ...options }, { timeout: LLM_TIMEOUT })
  return data
}

export async function llmCompleteStream(
  model: string,
  prompt: string,
  onToken: (token: string) => void,
  options?: { temperature?: number; max_tokens?: number },
): Promise<void> {
  const res = await streamPost('/llm/complete-stream', {
    model,
    prompt,
    temperature: options?.temperature ?? 0.7,
    max_tokens: options?.max_tokens ?? 4096,
  })

  const reader = res.body?.getReader()
  if (!reader) throw new Error('No response body reader')

  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        try {
          const parsed = JSON.parse(line.slice(6))
          if (parsed.done) return
          if (parsed.token) onToken(parsed.token)
        } catch {
          /* skip malformed */
        }
      }
    }
  }
}

export async function briefingGet(): Promise<{ briefing: string; generated_at: string; data_summary: unknown }> {
  const { data } = await api.get('/ai/briefing', { timeout: LLM_TIMEOUT })
  return data
}

export async function coMovementGet(
  headline: string,
  tickers: string[],
  priceChanges: Record<string, number>,
): Promise<{ co_movements: unknown[]; source: string }> {
  const { data } = await api.post(
    '/ai/co-movement',
    { headline, tickers, price_changes: priceChanges },
    { timeout: LLM_TIMEOUT },
  )
  return data
}

export async function earningsSummaryGet(
  symbol: string,
  transcriptText: string,
): Promise<{ symbol: string; summary: string; generated_at: string }> {
  const { data } = await api.post(
    '/ai/earnings-summary',
    { symbol, transcript_text: transcriptText },
    { timeout: LLM_TIMEOUT },
  )
  return data
}

export async function generateStrategy(
  description: string,
  symbol?: string,
): Promise<{ code: string; explanation: string; symbol: string; warnings: string[] }> {
  const { data } = await api.post('/ai/generate-strategy', { description, symbol }, { timeout: LLM_TIMEOUT })
  return data
}

export async function evaluateStrategy(
  code: string,
  symbol?: string,
  start?: string,
  end?: string,
): Promise<{ symbol: string; signals: unknown[]; plots: unknown; trades: unknown[]; metrics: unknown }> {
  const { data } = await api.post(
    '/ai/evaluate-strategy',
    { code, symbol: symbol || 'AAPL', start: start || '2024-01-01', end: end || '2024-12-31' },
    { timeout: LLM_TIMEOUT },
  )
  return data
}

export async function generateIndicator(
  description: string,
): Promise<{ code: string; name: string; id: string; warnings: string[] }> {
  const { data } = await api.post('/ai/generate-indicator', { description }, { timeout: LLM_TIMEOUT })
  return data
}

export async function inspectPattern(
  symbol: string,
  pattern: unknown,
  priceDataSummary?: string,
  recentSignals?: unknown[],
): Promise<Response> {
  const res = await api.post(
    '/ai/inspect-pattern',
    { symbol, pattern, price_data_summary: priceDataSummary || '', recent_signals: recentSignals || [] },
    { timeout: LLM_TIMEOUT },
  )
  return new Response(JSON.stringify(res.data), {
    status: res.status,
    headers: { 'content-type': 'application/json' },
  })
}

export async function strategyHealthCheck(
  strategyName: string,
  strategyCode: string,
  recentPerformance: unknown[],
  currentRegime: string,
): Promise<unknown> {
  const { data } = await api.post(
    '/ai/strategy-health',
    {
      strategy_name: strategyName,
      strategy_code: strategyCode,
      recent_performance: recentPerformance,
      current_regime: currentRegime,
    },
    { timeout: LLM_TIMEOUT },
  )
  return data
}

export async function autoTagTrades(trades: unknown[]): Promise<{ tagged_trades: unknown[] }> {
  const { data } = await api.post('/ai/auto-tag-trades', { trades }, { timeout: LLM_TIMEOUT })
  return data
}

export async function explainPnL(
  period: string,
  trades: unknown[],
  portfolioValueHistory: unknown[],
  marketRegime: string,
  topPerformers: string[],
  worstPerformers: string[],
): Promise<unknown> {
  const { data } = await api.post(
    '/ai/explain-pnl',
    {
      period,
      trades,
      portfolio_value_history: portfolioValueHistory,
      market_regime: marketRegime,
      top_performers: topPerformers,
      worst_performers: worstPerformers,
    },
    { timeout: LLM_TIMEOUT },
  )
  return data
}

export async function listPrompts(): Promise<{ prompts: unknown[]; total: number }> {
  const { data } = await api.get('/ai/prompts', { timeout: LLM_TIMEOUT })
  return data
}

export async function createPrompt(payload: unknown): Promise<unknown> {
  const { data } = await api.post('/ai/prompts', payload, { timeout: LLM_TIMEOUT })
  return data
}

export async function updatePrompt(id: string, payload: unknown): Promise<unknown> {
  const { data } = await api.put(`/ai/prompts/${id}`, payload, { timeout: LLM_TIMEOUT })
  return data
}

export async function deletePrompt(id: string): Promise<void> {
  await api.delete(`/ai/prompts/${id}`, { timeout: LLM_TIMEOUT })
}

export async function clonePrompt(id: string): Promise<unknown> {
  const { data } = await api.post(`/ai/prompts/${id}/clone`, undefined, { timeout: LLM_TIMEOUT })
  return data
}

export async function compareLeaderboard(
  aiTrades: unknown[],
  humanTrades: unknown[],
  period: string,
): Promise<unknown> {
  const { data } = await api.post(
    '/ai/leaderboard/compare',
    { ai_trades: aiTrades, human_trades: humanTrades, period },
    { timeout: LLM_TIMEOUT },
  )
  return data
}

export async function explainStop(payload: unknown): Promise<unknown> {
  const { data } = await api.post('/ai/explain-stop', payload, { timeout: LLM_TIMEOUT })
  return data
}

export async function tradeCoach(trade: unknown, recentTrades: unknown[]): Promise<unknown> {
  const { data } = await api.post('/ai/trade-coach', { trade, recent_trades: recentTrades }, { timeout: LLM_TIMEOUT })
  return data
}

export async function generateRiskReport(
  email: string | null,
  period: string,
  portfolioData: unknown,
  trades: unknown[],
  marketRegime: string,
): Promise<unknown> {
  const { data } = await api.post(
    '/ai/risk-report',
    { email, period, portfolio_data: portfolioData, trades, market_regime: marketRegime },
    { timeout: LLM_TIMEOUT },
  )
  return data
}

export async function llmQuery(
  query: string,
  messageHistory?: { role: string; content: string }[],
): Promise<{ response: string; context_used: string[] }> {
  const { data } = await api.post(
    '/llm/query',
    { query, message_history: messageHistory || [] },
    { timeout: LLM_TIMEOUT },
  )
  return data
}
