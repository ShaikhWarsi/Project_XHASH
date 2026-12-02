import { api } from './client'

export interface ApiKey {
  id: string
  key_preview: string
  raw_key?: string
  label: string
  created_at: string
  expires_at: string | null
  last_used: string | null
  is_active: boolean
  order_mode: 'live' | 'paper'
  permissions: string[]
}

export interface LatencyStats {
  avg_latency_ms: number
  p50_ms: number
  p95_ms: number
  p99_ms: number
  min_ms: number
  max_ms: number
  total_requests: number
  by_broker: Record<string, { avg_ms: number; count: number }>
}

export interface LatencyPoint {
  timestamp: string
  avg_ms: number
  p95_ms: number
  p99_ms: number
  endpoint: string
}

export interface TrafficStats {
  total_requests: number
  total_errors: number
  error_rate: number
  avg_response_ms: number
  by_endpoint: Record<string, { count: number; errors: number; avg_ms: number }>
  banned_ips: string[]
}

export interface TrafficLog {
  id: number
  timestamp: string
  method: string
  endpoint: string
  status_code: number
  response_ms: number
  client_ip: string
  user_id: string | null
}

export interface PnLPosition {
  symbol: string
  quantity: number
  avg_entry: number
  current_price: number
  pnl: number
  pnl_percent: number
}

export interface PnLPoint {
  timestamp: string
  pnl: number
  unrealized_pnl: number
  realized_pnl: number
}

export interface PendingOrder {
  id: string
  symbol: string
  side: 'BUY' | 'SELL'
  quantity: number
  price: number
  order_type: string
  strategy: string
  submitted_at: string
  reason: string
}

export interface HealthStatus {
  status: 'healthy' | 'degraded' | 'down'
  uptime_seconds: number
  db_connected: boolean
  broker_connected: boolean
  last_check: string
  checks: Record<string, { status: string; latency_ms: number }>
}

export interface HealthPoint {
  timestamp: string
  status: string
  response_time_ms: number
  db_ok: boolean
  broker_ok: boolean
}

export interface MasterContractStatus {
  exchange: string
  symbol_count: number
  last_download: string | null
  status: 'up_to_date' | 'stale' | 'downloading' | 'not_downloaded'
  next_scheduled: string | null
}

export interface SandboxConfig {
  enabled: boolean
  initial_balance: number
  leverage: number
  allowed_symbols: string[]
  max_position_size: number
  fee_rate: number
  slippage_model: string
}

export interface AnalyzerLog {
  id: number
  timestamp: string
  method: string
  endpoint: string
  status_code: number
  response_ms: number
  request_body: string | null
  response_body: string | null
  error_message: string | null
}

// ── API Key Management ────────────────────────────────

export async function fetchApiKeys(): Promise<ApiKey[]> {
  const { data } = await api.get('/apikey')
  return data.keys
}

export async function generateApiKey(label: string, permissions: string[]): Promise<ApiKey> {
  const { data } = await api.post('/apikey/generate', { user_id: label })
  const raw = data?.data?.api_key || ''
  return {
    id: data?.data?.user_id || label,
    key_preview: raw ? `${raw.slice(0, 8)}...${raw.slice(-4)}` : '',
    raw_key: raw || undefined,
    label,
    created_at: new Date().toISOString(),
    expires_at: null,
    last_used: null,
    is_active: true,
    order_mode: 'paper',
    permissions,
  }
}

export async function revokeApiKey(keyId: string): Promise<void> {
  await api.post('/apikey/revoke', { user_id: keyId })
}

export async function toggleOrderMode(mode: 'live' | 'paper'): Promise<void> {
  const backendMode = mode === 'live' ? 'auto' : 'semi_auto'
  await api.post('/apikey/order_mode', { user_id: 'default', mode: backendMode })
}

// ── Latency ──────────────────────────────────────────

export async function fetchLatencyStats(): Promise<LatencyStats> {
  const { data } = await api.get('/latency/stats')
  return {
    avg_latency_ms: data.avg_total ?? 0,
    p50_ms: data.p50 ?? 0,
    p95_ms: data.p95 ?? 0,
    p99_ms: data.p99 ?? 0,
    min_ms: 0,
    max_ms: 0,
    total_requests: data.total_orders ?? 0,
    by_broker: {},
  }
}

export async function fetchLatencyHistory(minutes = 60): Promise<LatencyPoint[]> {
  const hours = Math.max(1, Math.ceil(minutes / 60))
  const { data } = await api.get('/latency/timeseries', { params: { hours } })
  const timestamps: string[] = data.timestamps || []
  const values: number[] = data.values || []
  return timestamps.map((timestamp, i) => ({
    timestamp,
    avg_ms: values[i] ?? 0,
    p95_ms: values[i] ?? 0,
    p99_ms: values[i] ?? 0,
    endpoint: 'all',
  }))
}

// ── Traffic ──────────────────────────────────────────

export async function fetchTrafficStats(): Promise<TrafficStats> {
  const [{ data }, { data: bans }] = await Promise.all([
    api.get('/traffic/stats'),
    api.get('/traffic/bans').catch(() => ({ data: { data: [] } })),
  ])
  return {
    total_requests: data.total_requests ?? 0,
    total_errors: data.error_requests ?? 0,
    error_rate: data.error_rate ?? 0,
    avg_response_ms: data.avg_duration_ms ?? 0,
    by_endpoint: Object.fromEntries(
      (data.top_endpoints || []).map((e: { path: string; count: number }) => [e.path, { count: e.count, errors: 0, avg_ms: 0 }]),
    ),
    banned_ips: (bans.data || []).map((b: { ip_address: string }) => b.ip_address),
  }
}

export async function fetchTrafficLogs(limit = 100, offset = 0): Promise<TrafficLog[]> {
  const { data } = await api.get('/traffic/logs', { params: { limit, offset } })
  return data.logs || []
}

export async function banIp(ip: string): Promise<void> {
  await api.post('/traffic/ban', { ip_address: ip, reason: 'Manual ban' })
}

export async function unbanIp(ip: string): Promise<void> {
  await api.post('/traffic/unban', { ip_address: ip })
}

// ── PnL Tracker ──────────────────────────────────────

export async function fetchPnLPositions(): Promise<PnLPosition[]> {
  try {
    const { data } = await api.get('/pnltracker/data')
    return data.positions || []
  } catch {
    return []
  }
}

export async function fetchPnLHistory(): Promise<PnLPoint[]> {
  try {
    const { data } = await api.get('/pnltracker/data')
    return data.history || []
  } catch {
    return []
  }
}

// ── Action Center ────────────────────────────────────

export async function fetchPendingOrders(): Promise<PendingOrder[]> {
  const { data } = await api.get('/action-center/pending', { params: { status: 'pending' } })
  return (data.data || []).map((o: any) => {
    const od = o.order_data || {}
    return {
      id: String(o.id),
      symbol: od.symbol || od.tradingsymbol || '',
      side: (od.action || od.side || 'BUY').toUpperCase(),
      quantity: Number(od.quantity ?? 0),
      price: Number(od.price ?? 0),
      order_type: od.pricetype || od.order_type || 'MARKET',
      strategy: o.api_type || '',
      submitted_at: o.created_at_ist || '',
      reason: od.strategy || '',
    }
  })
}

export async function approveOrder(orderId: string, userId = 'default'): Promise<void> {
  await api.post(`/action-center/approve/${orderId}`, { user_id: userId, approved_by: 'admin' })
}

export async function rejectOrder(orderId: string, reason?: string, userId = 'default'): Promise<void> {
  await api.post(`/action-center/reject/${orderId}`, { user_id: userId, rejected_by: 'admin', reason })
}

// ── Health ───────────────────────────────────────────

export async function fetchHealthStatus(): Promise<HealthStatus> {
  const { data } = await api.get('/health/detailed')
  const issues: Array<{ service: string }> = data.issues || []
  const providers = data.dependencies?.llm_providers || {}
  const status =
    data.status === 'healthy'
      ? 'healthy'
      : data.status === 'warning' || data.status === 'degraded'
        ? 'degraded'
        : 'down'
  return {
    status,
    uptime_seconds: data.uptime_seconds ?? 0,
    db_connected: !issues.some((i) => i.service === 'database'),
    broker_connected: data.dependencies?.brokers?.alpaca?.status === 'configured',
    last_check: new Date().toISOString(),
    checks: Object.fromEntries(
      Object.entries(providers).map(([name, info]: [string, any]) => [
        name,
        { status: info.status === 'configured' ? 'healthy' : 'degraded', latency_ms: 0 },
      ]),
    ),
  }
}

export async function fetchHealthHistory(): Promise<HealthPoint[]> {
  const { data } = await api.get('/health/metrics', { params: { hours: 24 } })
  return (data.metrics || []).map((m: any) => ({
    timestamp: m.timestamp || '',
    status: m.overall_status || 'unknown',
    response_time_ms: m.memory_rss_mb ?? 0,
    db_ok: true,
    broker_ok: true,
  }))
}

// ── Master Contract ──────────────────────────────────

export async function fetchMasterContractStatus(): Promise<MasterContractStatus[]> {
  const { data } = await api.get('/master-contract/status')
  return (data.data || []).map((s: any) => {
    const statusMap: Record<string, MasterContractStatus['status']> = {
      success: 'up_to_date',
      pending: 'downloading',
      error: 'stale',
    }
    return {
      exchange: s.broker,
      symbol_count: Number(s.total_symbols || 0),
      last_download: s.last_download_time || s.last_updated || null,
      status: statusMap[s.status] || 'not_downloaded',
      next_scheduled: null,
    }
  })
}

export async function triggerMasterContractDownload(exchange: string): Promise<void> {
  await api.post('/master-contract/retry', { broker: exchange, status: 'pending' })
}

// ── Sandbox ──────────────────────────────────────────

export async function fetchSandboxConfig(): Promise<SandboxConfig> {
  const { data } = await api.get('/sandbox/config')
  const raw: Record<string, { value: string }> = data.data || {}
  const get = <T>(key: string, fallback: T): T => {
    const value = raw[key]?.value
    if (value == null) return fallback
    if (typeof fallback === 'boolean') return (value === 'true') as unknown as T
    if (typeof fallback === 'number') return Number(value) as unknown as T
    if (Array.isArray(fallback)) {
      try { return JSON.parse(value) as T } catch { return value.split(',').filter(Boolean) as unknown as T }
    }
    return value as unknown as T
  }
  return {
    enabled: get('enabled', true),
    initial_balance: get('initial_balance', 100000),
    leverage: get('leverage', 1),
    allowed_symbols: get('allowed_symbols', [] as string[]),
    max_position_size: get('max_position_size', 0),
    fee_rate: get('fee_rate', 0),
    slippage_model: get('slippage_model', 'fixed'),
  }
}

export async function updateSandboxConfig(config: Partial<SandboxConfig>): Promise<void> {
  await Promise.all(
    Object.entries(config).map(([config_key, value]) =>
      api.post('/sandbox/config/update', {
        config_key,
        config_value: Array.isArray(value) ? JSON.stringify(value) : String(value),
      }),
    ),
  )
}

// ── Analyzer ─────────────────────────────────────────

function mapAnalyzerLog(row: any): AnalyzerLog {
  const ok = String(row.status || '').toUpperCase() !== 'FAILED'
  return {
    id: row.id,
    timestamp: row.timestamp || '',
    method: row.order_type || 'ORDER',
    endpoint: row.symbol || row.order_id || '',
    status_code: ok ? 200 : 500,
    response_ms: row.total_latency_ms ?? row.rtt_ms ?? 0,
    request_body: null,
    response_body: null,
    error_message: row.error || null,
  }
}

export async function fetchAnalyzerLogs(limit = 100, offset = 0): Promise<AnalyzerLog[]> {
  const { data } = await api.get('/analyzer/logs', { params: { limit, offset } })
  return (data.data || []).map(mapAnalyzerLog)
}

export async function fetchAnalyzerLogDetail(logId: number): Promise<AnalyzerLog> {
  const logs = await fetchAnalyzerLogs(1000, 0)
  const found = logs.find((l) => l.id === logId)
  if (!found) throw new Error(`Analyzer log ${logId} not found`)
  return found
}


// ── Security Dashboard ──────────────────────────────

export interface SecuritySettings {
  auto_ban_enabled: boolean
  '404_threshold': number
  '404_ban_duration': number
  api_threshold: number
  api_ban_duration: number
  repeat_offender_limit: number
}

export interface SecurityStats {
  total_bans: number
  permanent_bans: number
  temporary_bans: number
  suspicious_ips: number
  near_threshold: number
}

export interface BannedIP {
  ip_address: string
  ban_reason: string
  banned_at: string
  expires_at: string
  is_permanent: boolean
  ban_count: number
  created_by: string
}

export interface SuspiciousIP {
  ip_address: string
  error_count: number
  first_error_at: string
  last_error_at: string
  paths_attempted: string
}

export interface APIAbuseIP {
  ip_address: string
  attempt_count: number
  first_attempt_at: string
  last_attempt_at: string
  api_keys_tried: string
}

export interface LoginAttemptEntry {
  username: string
  ip_address: string | null
  device_info: string | null
  status: string
  login_type: string | null
  broker: string | null
  failure_reason: string | null
  timestamp: string | null
}

export async function fetchSecuritySettings(): Promise<SecuritySettings> {
  const { data } = await api.get('/openalgo/security/settings')
  return data
}

export async function updateSecuritySettings(settings: Partial<SecuritySettings>): Promise<void> {
  await api.post('/openalgo/security/settings', settings)
}

export async function fetchSecurityStats(): Promise<SecurityStats> {
  const { data } = await api.get('/openalgo/security/stats')
  return data
}

export async function fetchSecurityData(): Promise<{
  banned_ips: BannedIP[]
  suspicious_ips: SuspiciousIP[]
  api_abuse_ips: APIAbuseIP[]
  security_settings: SecuritySettings
}> {
  const { data } = await api.get('/openalgo/security/data')
  return data
}

export async function banIpSecurity(ip: string, reason?: string, durationHours?: number): Promise<void> {
  await api.post('/openalgo/security/ban-ip', { ip, reason, duration_hours: durationHours })
}

export async function unbanIpSecurity(ip: string): Promise<void> {
  await api.post('/openalgo/security/unban-ip', { ip })
}

export async function clearSuspiciousIP(ip: string): Promise<void> {
  await api.post('/openalgo/security/clear-suspicious', { ip })
}

export async function clearAPIAbuseIP(ip: string): Promise<void> {
  await api.post('/openalgo/security/clear-api-abuse', { ip })
}

export async function fetchLoginActivity(): Promise<LoginAttemptEntry[]> {
  const { data } = await api.get('/openalgo/security/login-activity')
  return data.attempts
}

export async function clearLoginHistory(): Promise<void> {
  await api.post('/openalgo/security/login-activity/clear')
}

// ── GTT Orders ──

export interface GTTTrigger {
  gtt_id: string
  status: string
  trigger_type: string
  symbol: string
  exchange: string
  action: string
  product: string
  quantity: number
  pricetype: string
  price: number
  trigger_price: number
  triggerprice_sl: number
  triggerprice_tg: number
  stoploss: number | null
  target: number | null
  strategy: string
  expires_at: string | null
  created_at: string
  updated_at: string
}

export interface GTTPlaceRequest {
  strategy: string
  trigger_type: 'SINGLE' | 'OCO'
  exchange: string
  symbol: string
  action: 'BUY' | 'SELL'
  product: 'CNC' | 'NRML'
  quantity: number
  pricetype?: 'LIMIT' | 'MARKET'
  price: number
  triggerprice_sl?: number
  triggerprice_tg?: number
  stoploss?: number
  target?: number
  expires_at?: string
}

export interface GTTModifyRequest extends GTTPlaceRequest {
  trigger_id: string
}

export interface GTTCancelRequest {
  strategy: string
  trigger_id: string
}

export async function placeGTT(data: GTTPlaceRequest): Promise<{ status: string; trigger_id: string }> {
  const { data: res } = await api.post('/openalgo/gtt/place', data)
  return res
}

export async function modifyGTT(data: GTTModifyRequest): Promise<{ status: string; trigger_id: string }> {
  const { data: res } = await api.post('/openalgo/gtt/modify', data)
  return res
}

export async function cancelGTT(trigger_id: string): Promise<{ status: string; trigger_id: string }> {
  const { data: res } = await api.post('/openalgo/gtt/cancel', { trigger_id })
  return res
}

export async function fetchGTTOrderbook(): Promise<{ status: string; data: GTTTrigger[] }> {
  const { data } = await api.post('/openalgo/gtt/orderbook')
  return data
}
