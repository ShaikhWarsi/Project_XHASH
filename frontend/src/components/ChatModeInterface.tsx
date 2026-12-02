import { useState, useRef, useEffect, useCallback } from 'react'
import { Send, Terminal, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useInterfaceMode } from '../contexts/InterfaceModeContext'
import { streamPost } from '../api/client'

interface Message {
  role: 'user' | 'assistant'
  content: string
  timestamp: Date
}

const INITIAL_MESSAGES: Message[] = [
  { role: 'assistant', content: 'Terminal chat mode active. Ask me anything about markets, strategies, or data.', timestamp: new Date() },
]

export default function ChatModeInterface() {
  const [messages, setMessages] = useState<Message[]>(INITIAL_MESSAGES)
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const navigate = useNavigate()
  const { toggleMode } = useInterfaceMode()

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleToolCalls = useCallback((content: string) => {
    const toolPatterns: Record<string, (args: Record<string, string>) => void> = {
      RUN_BACKTEST: (args) => {
        const symbol = args.symbol || ''
        navigate(`/strategy/backtest?symbol=${symbol}`)
      },
      RUN_SCREENER: () => navigate('/markets/screener'),
      SHOW_CHART: (args) => {
        const symbol = args.symbol || ''
        navigate(`/markets/chart?symbol=${symbol}`)
      },
    }
    for (const [prefix, handler] of Object.entries(toolPatterns)) {
      const regex = new RegExp(`${prefix}:({[^}]+})`)
      const match = content.match(regex)
      if (match) {
        try {
          const args = JSON.parse(match[1])
          handler(args)
        } catch {
          handler({})
        }
      }
    }
  }, [navigate])

  const handleSend = async () => {
    if (!input.trim() || loading) return
    const userMsg: Message = { role: 'user', content: input.trim(), timestamp: new Date() }
    setMessages((prev) => [...prev, userMsg])
    setInput('')
    setLoading(true)

    abortRef.current = new AbortController()
    try {
      const prompt = [...messages, userMsg].map((m) => `${m.role}: ${m.content}`).join('\n')
      const resp = await streamPost('/llm/stream', { model: 'gpt-4o-mini', prompt }, abortRef.current.signal)
      if (!resp.body) throw new Error('No response body')
      const reader = resp.body.getReader()
      const decoder = new TextDecoder()
      let replyContent = ''
      const assistantMsg: Message = { role: 'assistant', content: '', timestamp: new Date() }
      setMessages((prev) => [...prev, assistantMsg])

      let buffer = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const event = JSON.parse(line.slice(6))
            if (event.token) replyContent += event.token
            if (event.error) replyContent += `Error: ${event.error}`
          } catch {
            // ignore malformed SSE frames
          }
        }
        setMessages((prev) => {
          const next = [...prev]
          next[next.length - 1] = { ...next[next.length - 1], content: replyContent }
          return next
        })
      }
      handleToolCalls(replyContent)
    } catch (err: unknown) {
      const e = err as { name?: string; message?: string }
      if (e.name === 'AbortError') return
      const fallback: Message = { role: 'assistant', content: `Error: ${e.message || 'Request failed'}`, timestamp: new Date() }
      setMessages((prev) => [...prev, fallback])
    } finally {
      setLoading(false)
      abortRef.current = null
    }
  }

  const clearChat = () => {
    setMessages(INITIAL_MESSAGES)
  }

  return (
    <div
      className="flex-1 flex flex-col"
      style={{
        background: 'var(--bg-primary)',
        fontFamily: "'JetBrains Mono', monospace",
      }}
    >
      <div
        className="flex items-center justify-between shrink-0"
        style={{
          height: 'var(--menubar-height)',
          padding: '0 12px',
          borderBottom: '1px solid var(--border-color)',
          background: 'var(--bg-secondary)',
        }}
      >
        <div className="flex items-center gap-2">
          <Terminal size={11} style={{ color: 'var(--accent-green)' }} />
          <span style={{ color: 'var(--accent-green)', fontSize: 10, fontWeight: 600 }}>CHAT MODE</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={clearChat}
            style={{
              background: 'none',
              border: '1px solid var(--border-color)',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '2px 6px',
              fontSize: 9,
              fontFamily: "'JetBrains Mono', monospace",
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              borderRadius: 2,
            }}
          >
            <Trash2 size={9} /> Clear
          </button>
          <button
            onClick={toggleMode}
            style={{
              background: 'none',
              border: '1px solid var(--border-color)',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '2px 6px',
              fontSize: 9,
              fontFamily: "'JetBrains Mono', monospace",
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              borderRadius: 2,
            }}
          >
            <Terminal size={9} /> Terminal
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto" style={{ padding: 12 }}>
        {messages.map((msg, i) => (
          <div key={i} className="flex items-start gap-3 mb-4" style={{ animation: 'fade-in 0.2s ease' }}>
            <div
              style={{
                width: 20,
                height: 20,
                borderRadius: '50%',
                background: msg.role === 'user' ? 'var(--accent-blue)' : 'var(--accent-green)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 8,
                fontWeight: 700,
                color: '#000',
                flexShrink: 0,
                marginTop: 2,
              }}
            >
              {msg.role === 'user' ? 'U' : 'A'}
            </div>
            <div className="flex-1">
              <div
                style={{
                  fontSize: 9,
                  color: 'var(--text-muted)',
                  marginBottom: 2,
                }}
              >
                {msg.role === 'user' ? 'You' : 'Assistant'} · {msg.timestamp.toLocaleTimeString()}
              </div>
              <div
                style={{
                  fontSize: 11,
                  color: 'var(--text-primary)',
                  lineHeight: 1.6,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {msg.content}
              </div>
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex items-center gap-2" style={{ color: 'var(--text-muted)', fontSize: 10, padding: '4px 0' }}>
            <span style={{ animation: 'cursor-blink 1s step-end infinite' }}>▌</span>
            Processing...
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div
        className="flex items-center gap-2 shrink-0"
        style={{
          padding: '8px 12px',
          borderTop: '1px solid var(--border-color)',
          background: 'var(--bg-secondary)',
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend() } }}
          placeholder="Type a command or question..."
          style={{
            flex: 1,
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            color: 'var(--text-primary)',
            padding: '6px 10px',
            fontSize: 11,
            fontFamily: "'JetBrains Mono', monospace",
            outline: 'none',
            borderRadius: 2,
          }}
        />
        <button
          onClick={handleSend}
          disabled={!input.trim() || loading}
          style={{
            background: 'var(--accent-green)',
            border: 'none',
            color: '#000',
            cursor: input.trim() && !loading ? 'pointer' : 'not-allowed',
            padding: '6px 10px',
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            fontSize: 10,
            fontFamily: "'JetBrains Mono', monospace",
            fontWeight: 600,
            opacity: input.trim() && !loading ? 1 : 0.4,
            borderRadius: 2,
          }}
        >
          <Send size={11} /> Send
        </button>
      </div>
    </div>
  )
}
