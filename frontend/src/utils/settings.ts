export interface ChartDefaultSettings {
  defaultInterval: string
  defaultPeriod: string
  showVolume: boolean
  showGrid: boolean
}

export interface HotkeySettings {
  enabled: boolean
  quickOrderKey: string
}

export interface WidgetRefreshSettings {
  intervalMs: number
}

export interface LocalizationSettings {
  locale: string
  currency: string
  timezone: string
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return { ...fallback, ...(JSON.parse(raw) as Partial<T>) }
  } catch {
    return fallback
  }
}

export function getChartDefaultSettings(): ChartDefaultSettings {
  return readJson<ChartDefaultSettings>('settings_chartDefaults', {
    defaultInterval: '1d',
    defaultPeriod: '1y',
    showVolume: true,
    showGrid: true,
  })
}

export function getHotkeySettings(): HotkeySettings {
  return readJson<HotkeySettings>('settings_hotkeys', {
    enabled: true,
    quickOrderKey: 'Alt+O',
  })
}

export function getWidgetRefreshSettings(): WidgetRefreshSettings {
  return readJson<WidgetRefreshSettings>('settings_widgetRefresh', {
    intervalMs: 30_000,
  })
}

export function getLocalizationSettings(): LocalizationSettings {
  return readJson<LocalizationSettings>('settings_localization', {
    locale: 'en-US',
    currency: 'USD',
    timezone: 'UTC',
  })
}
