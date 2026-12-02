import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter } from 'react-router-dom'
import { ThemeProvider } from '../contexts/ThemeContext'
import { EventBusProvider } from '../contexts/EventBusContext'
import { AudioAlertProvider } from '../contexts/AudioAlertContext'
import { LivePricesProvider } from '../contexts/LivePricesContext'
import { WebSocketProvider } from '../contexts/WebSocketProvider'
import Dashboard from '../pages/Dashboard'

vi.mock('../store/portfolio', () => ({
  usePortfolioStore: vi.fn(() => ({
    portfolio: null,
    metrics: null,
    load: vi.fn().mockResolvedValue(undefined),
  })),
}))

vi.mock('../store/signals', () => ({
  useSignalStore: vi.fn(() => ({
    signals: null,
    load: vi.fn().mockResolvedValue(undefined),
  })),
}))

vi.mock('../api/client', () => ({
  api: {
    get: vi.fn().mockResolvedValue({ data: {} }),
    post: vi.fn().mockResolvedValue({ data: {} }),
  },
  getApiKey: vi.fn(() => ''),
  connectDashboardSSE: vi.fn(() => ({
    close: vi.fn(),
  })),
  fetchPortfolioHistory: vi.fn().mockResolvedValue([]),
  fetchTrades: vi.fn().mockResolvedValue([]),
}))

describe('Dashboard', () => {
  it('renders NAV and cash metrics after loading', async () => {
    render(
      <ThemeProvider>
        <BrowserRouter>
          <WebSocketProvider>
          <LivePricesProvider>
          <EventBusProvider>
            <AudioAlertProvider>
              <Dashboard />
            </AudioAlertProvider>
          </EventBusProvider>
          </LivePricesProvider>
          </WebSocketProvider>
        </BrowserRouter>
      </ThemeProvider>,
    )
    await waitFor(() => {
      expect(screen.getByText('NAV')).toBeDefined()
    })
    expect(screen.getByText('CASH')).toBeDefined()
    expect(screen.getByText('POS')).toBeDefined()
  })

  it('renders data rows for all status labels', async () => {
    render(
      <ThemeProvider>
        <BrowserRouter>
          <WebSocketProvider>
          <LivePricesProvider>
          <EventBusProvider>
            <AudioAlertProvider>
              <Dashboard />
            </AudioAlertProvider>
          </EventBusProvider>
          </LivePricesProvider>
          </WebSocketProvider>
        </BrowserRouter>
      </ThemeProvider>,
    )
    await waitFor(() => {
      expect(screen.getByText('P&L')).toBeDefined()
    })
  })
})
