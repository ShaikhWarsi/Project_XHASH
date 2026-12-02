import { api } from './client'

export interface Experiment {
  id: string
  name: string
  status: string
  config: unknown
  results?: unknown
  created_at: string
}

const STORAGE_KEY = 'te-experiments'

function load(): Experiment[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Experiment[]) : []
  } catch {
    return []
  }
}

function save(experiments: Experiment[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(experiments.slice(0, 50)))
}

function upsert(experiment: Experiment): void {
  const experiments = load()
  const index = experiments.findIndex((e) => e.id === experiment.id)
  if (index >= 0) experiments[index] = experiment
  else experiments.unshift(experiment)
  save(experiments)
}

export async function fetchExperiments(): Promise<{ experiments: Experiment[] }> {
  return { experiments: load() }
}

export async function createExperiment(config: unknown): Promise<Experiment> {
  const payload = config as { name?: string; config?: unknown }
  const experiment: Experiment = {
    id: `exp_${Date.now()}`,
    name: payload?.name || 'Untitled experiment',
    status: 'pending',
    config: payload?.config ?? config,
    created_at: new Date().toISOString(),
  }
  upsert(experiment)
  return experiment
}

function normalizePipelineConfig(config: unknown): Record<string, unknown> {
  const cfg = (config && typeof config === 'object' ? config : {}) as Record<string, unknown>
  const tickers = Array.isArray(cfg.tickers) ? cfg.tickers : []
  return {
    ...cfg,
    symbol: (typeof cfg.symbol === 'string' && cfg.symbol) || (typeof tickers[0] === 'string' && tickers[0]) || 'SPY',
    timeframe: (typeof cfg.timeframe === 'string' && cfg.timeframe) || '1d',
    n_trials: typeof cfg.n_trials === 'number' ? cfg.n_trials : 20,
  }
}

export async function runExperiment(id: string): Promise<Experiment> {
  const experiment = load().find((e) => e.id === id)
  if (!experiment) throw new Error(`Experiment ${id} not found`)
  const { data } = await api.post('/experiments/structured-tune', normalizePipelineConfig(experiment.config))
  const updated: Experiment = { ...experiment, status: 'completed', results: data }
  upsert(updated)
  return updated
}

export async function structuredTune(config: unknown): Promise<Experiment> {
  const { data } = await api.post('/experiments/structured-tune', normalizePipelineConfig(config))
  const exp: Experiment = {
    id: `exp_${Date.now()}`,
    name: (config as { name?: string })?.name || 'Structured tune',
    status: 'completed',
    config,
    results: data,
    created_at: new Date().toISOString(),
  }
  upsert(exp)
  return exp
}

export async function aiOptimize(config: unknown): Promise<Experiment> {
  const { data } = await api.post('/experiments/ai-optimize', normalizePipelineConfig(config))
  const exp: Experiment = {
    id: `exp_${Date.now()}`,
    name: (config as { name?: string })?.name || 'AI optimize',
    status: 'completed',
    config,
    results: data,
    created_at: new Date().toISOString(),
  }
  upsert(exp)
  return exp
}
