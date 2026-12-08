import { useEffect, useRef, useState } from 'react'
import { Send, ExternalLink, Loader2, X } from 'lucide-react'
import { api } from '../lib/api'
import type { ChatMessage } from '../types'
import { Markdown } from './Markdown'

export function ChatPanel({ courseId, onClose, headerRight }: { courseId: number; onClose?: () => void; headerRight?: React.ReactNode }) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)

  async function load() {
    try {
      setMessages(await api.get<ChatMessage[]>(`/api/courses/${courseId}/chat`))
    } catch {
      setMessages([])
    }
  }

  useEffect(() => {
    void load()
  }, [courseId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    const question = input.trim()
    if (!question || sending) return
    setInput('')
    setSending(true)
    setError('')
    try {
      const answer = await api.post<ChatMessage>(`/api/courses/${courseId}/chat`, { content: question })
      setMessages((prev) => [...prev, answer])
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送失败，请检查设置中的 API Key')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex h-full flex-col rounded-lg border border-slate-200 bg-white shadow-sm">
      <div className="flex items-start justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <div>
          <h2 className="font-semibold">课程答疑</h2>
          <p className="text-xs text-slate-500">跨整个课程资料检索，并给出依据</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {headerRight}
          {onClose && (
            <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="收起">
              <X size={16} />
            </button>
          )}
        </div>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 && (
          <div className="rounded-lg bg-slate-50 p-6 text-center text-sm text-slate-500">
            向我提问，例如：老师这节课重点讲了什么？
          </div>
        )}
        {messages.map((message) => (
          <div key={message.id} className={message.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
            <div
              className={`max-w-[85%] rounded-lg px-4 py-3 text-sm ${
                message.role === 'user' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-800'
              }`}
            >
              {message.role === 'assistant' ? <Markdown>{message.content}</Markdown> : <p>{message.content}</p>}
              {message.sources?.length > 0 && (
                <div className="mt-3 space-y-1 border-t border-slate-300/60 pt-2">
                  <div className="text-xs font-medium text-slate-600">依据</div>
                  {message.sources.map((source, index) => (
                    <a
                      key={index}
                      href={source.url || '#'}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 text-xs text-indigo-600 hover:underline"
                    >
                      <ExternalLink size={12} />
                      {source.title || source.url || '来源'}
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      {error && <div className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">{error}</div>}
      <form onSubmit={send} className="flex gap-2 border-t border-slate-200 p-3">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="输入你的问题..."
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-600 text-white disabled:opacity-50"
          aria-label="发送"
        >
          {sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
        </button>
      </form>
    </div>
  )
}
