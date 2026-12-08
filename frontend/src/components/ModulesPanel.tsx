import { useEffect, useRef, useState } from 'react'
import { Sparkles, Loader2, ExternalLink, Download, FileText, RefreshCw, X } from 'lucide-react'
import { api } from '../lib/api'
import type { Module, ModuleHighlight } from '../types'
import { buildRange, collectTextNodes, normalizeSnippet } from '../lib/textRanges'
import { Markdown } from './Markdown'
import { InteractiveQuiz } from './InteractiveQuiz'

const moduleMeta: Record<string, { title: string; desc: string }> = {
  teacher_explanation: { title: '老师讲解', desc: '普通话讲解，保留术语并解释中文意思' },
  structured_notes: { title: '结构化笔记', desc: '层级清晰、适合复盘' },
  concept_list: { title: '概念清单', desc: '核心概念、术语与例子' },
  review_questions: { title: '复习题', desc: '中英对照，含多道全英论述题和生活例子' },
  exam_points: { title: '考试重点', desc: '重点分级和答题逻辑' },
  mind_map: { title: '思维导图', desc: 'Markdown 结构，可交互查看' },
  interactive_quiz: { title: '互动问答', desc: '中英对照选择题、简答题和多道论述题' },
}

function findHighlightRanges(root: HTMLElement, highlight: ModuleHighlight): Range[] {
  const { nodes, text } = collectTextNodes(root)
  if (!nodes.length || !text) return []
  const quote = highlight.quote.trim()
  if (!quote) return []

  const { start_offset: start, end_offset: end } = highlight
  if (Number.isFinite(start) && Number.isFinite(end) && end > start && start >= 0 && end <= text.length) {
    if (normalizeSnippet(text.slice(start, end)) === normalizeSnippet(quote)) {
      const range = buildRange(nodes, start, end)
      if (range) return [range]
    }
  }

  const matchStart = text.toLowerCase().indexOf(quote.toLowerCase())
  if (matchStart === -1) return []
  const range = buildRange(nodes, matchStart, matchStart + quote.length)
  return range ? [range] : []
}

function ModuleHighlightOverlay({
  moduleId,
  highlights,
  children,
}: {
  moduleId: number
  highlights: ModuleHighlight[]
  children: React.ReactNode
}) {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [boxes, setBoxes] = useState<Array<{ left: number; top: number; width: number; height: number }>>([])

  useEffect(() => {
    const wrapper = wrapperRef.current
    const content = contentRef.current
    if (!wrapper || !content) return

    const update = () => {
      const overlayRect = wrapper.getBoundingClientRect()
      const nextBoxes: Array<{ left: number; top: number; width: number; height: number }> = []
      for (const highlight of highlights) {
        for (const range of findHighlightRanges(content, highlight)) {
          for (const rect of Array.from(range.getClientRects())) {
            if (rect.width <= 0 || rect.height <= 0) continue
            nextBoxes.push({
              left: rect.left - overlayRect.left,
              top: rect.top - overlayRect.top,
              width: rect.width,
              height: rect.height,
            })
          }
        }
      }
      setBoxes(nextBoxes)
    }

    update()
    const observer = new MutationObserver(() => window.requestAnimationFrame(update))
    observer.observe(content, { childList: true, subtree: true, characterData: true })
    const resizeObserver = 'ResizeObserver' in window ? new ResizeObserver(() => update()) : null
    resizeObserver?.observe(content)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      resizeObserver?.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [highlights])

  return (
    <div ref={wrapperRef} className="relative">
      <div ref={contentRef} data-module-content={moduleId} className="relative z-10">
        {children}
      </div>
      <div className="pointer-events-none absolute inset-0 z-0" data-highlight-ignore>
        {boxes.map((box, index) => (
          <span
            key={index}
            className="absolute rounded-sm bg-amber-300/60"
            style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
          />
        ))}
      </div>
    </div>
  )
}

export function ModulesPanel({
  modules,
  onGenerate,
  onCalibrate,
  onRefresh,
}: {
  modules: Module[]
  onGenerate: (type: string, force?: boolean) => Promise<void>
  onCalibrate: () => Promise<void>
  onRefresh: () => Promise<void>
}) {
  const [generating, setGenerating] = useState('')
  const [regenerating, setRegenerating] = useState('')
  const [calibrating, setCalibrating] = useState(false)
  const [activeType, setActiveType] = useState('teacher_explanation')
  const [highlightsByModule, setHighlightsByModule] = useState<Record<number, ModuleHighlight[]>>({})

  useEffect(() => {
    let active = true
    const completed = modules.filter((module) => module.status === 'completed' && module.content)
    Promise.all(
      completed.map(async (module) => {
        const highlights = await api.get<ModuleHighlight[]>(`/api/modules/${module.id}/highlights`)
        return [module.id, highlights] as const
      }),
    )
      .then((entries) => {
        if (!active) return
        setHighlightsByModule(Object.fromEntries(entries))
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [modules])

  useEffect(() => {
    function handleAdded(event: Event) {
      const detail = (event as CustomEvent<{ moduleId: number; highlight: ModuleHighlight }>).detail
      if (!detail?.moduleId || !detail.highlight) return
      setHighlightsByModule((current) => {
        const existing = current[detail.moduleId] || []
        if (existing.some((item) => item.id === detail.highlight.id)) return current
        return { ...current, [detail.moduleId]: [...existing, detail.highlight] }
      })
    }
    window.addEventListener('module-highlight-added', handleAdded)
    return () => window.removeEventListener('module-highlight-added', handleAdded)
  }, [])

  async function removeHighlight(moduleId: number, highlightId: number) {
    await api.delete(`/api/module-highlights/${highlightId}`)
    setHighlightsByModule((current) => ({
      ...current,
      [moduleId]: (current[moduleId] || []).filter((item) => item.id !== highlightId),
    }))
  }

  async function calibrate() {
    const existing = modules.find((item) => item.module_type === 'calibration')
    if (existing?.status === 'completed' || existing?.status === 'running') {
      setActiveType('calibration')
      return
    }
    setCalibrating(true)
    try {
      await onCalibrate()
      await onRefresh()
      setActiveType('calibration')
    } finally {
      setCalibrating(false)
    }
  }

  async function select(type: string) {
    setActiveType(type)
    const module = modules.find((item) => item.module_type === type)
    if (module?.status === 'completed' || module?.status === 'running') return
    setGenerating(type)
    try {
      await onGenerate(type)
      await onRefresh()
    } finally {
      setGenerating('')
    }
  }

  async function regenerate(module: Module) {
    setRegenerating(module.module_type)
    try {
      await onGenerate(module.module_type, true)
      await onRefresh()
    } finally {
      setRegenerating('')
    }
  }

  return (
    <div>
      <button
        onClick={() => void calibrate()}
        disabled={calibrating}
        className="mb-4 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-emerald-300 bg-emerald-50/40 px-4 py-3 text-sm font-medium text-emerald-700 transition hover:bg-emerald-50 disabled:opacity-60"
      >
        <FileText size={16} />
        {calibrating ? '同传校准中...' : '用同声传译文档校准逐字稿'}
      </button>
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Object.entries(moduleMeta).map(([type, meta]) => {
          const module = modules.find((item) => item.module_type === type)
          const busy = generating === type
          return (
            <button
              key={type}
              onClick={() => void select(type)}
              disabled={busy || module?.status === 'running'}
              className={`rounded-lg border bg-white p-4 text-left shadow-sm transition hover:shadow ${activeType === type ? 'border-indigo-400 ring-2 ring-indigo-100' : 'border-slate-200 hover:border-indigo-200'}`}
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                </span>
                {module?.status === 'completed' && <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">已生成</span>}
                {module?.status === 'failed' && <span className="rounded bg-red-50 px-2 py-0.5 text-xs text-red-700">失败</span>}
              </div>
              <h3 className="font-medium text-slate-800">{meta.title}</h3>
              <p className="mt-1 text-xs text-slate-500">{meta.desc}</p>
            </button>
          )
        })}
      </div>

      <div className="space-y-5">
        {[...modules].sort((a, b) => (a.module_type === activeType ? -1 : b.module_type === activeType ? 1 : 0)).filter((module) => module.status === 'completed' && module.content).map((module) => (
          <section key={module.id} data-module-id={module.id} className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <h2 className="font-semibold">{module.title}</h2>
              <div className="flex items-center gap-2">
                {module.sources.length > 0 && (
                  <span className="rounded bg-slate-100 px-2 py-1 text-xs text-slate-500">{module.sources.length} 个来源</span>
                )}
                <button
                  onClick={() => void regenerate(module)}
                  disabled={regenerating === module.module_type}
                  title="内容完整时不会重复生成；缺失或不完整时自动修复"
                  className="flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                >
                  <RefreshCw size={13} className={regenerating === module.module_type ? 'animate-spin' : ''} />
                  检查/修复
                </button>
                <a
                  href={`/api/modules/${module.id}/export?format=docx`}
                  title="只导出本模块内容"
                  className="flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                >
                  <FileText size={13} />
                  Word
                </a>
                <a
                  href={`/api/modules/${module.id}/export?format=pdf`}
                  title="只导出本模块内容"
                  className="flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                >
                  <Download size={13} />
                  PDF
                </a>
              </div>
            </div>
            {(highlightsByModule[module.id] || []).length > 0 && (
              <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2" data-highlight-ignore>
                <span className="text-xs font-medium text-amber-800">已高亮</span>
                {(highlightsByModule[module.id] || []).map((highlight) => (
                  <span key={highlight.id} className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs text-amber-900 shadow-sm">
                    <span className="max-w-44 truncate" title={highlight.quote}>{highlight.quote}</span>
                    <button
                      onClick={() => void removeHighlight(module.id, highlight.id)}
                      className="rounded-full p-0.5 text-amber-600 hover:bg-amber-100 hover:text-amber-900"
                      aria-label={`取消高亮 ${highlight.quote}`}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <ModuleHighlightOverlay moduleId={module.id} highlights={highlightsByModule[module.id] || []}>
              {module.module_type === 'interactive_quiz' ? <InteractiveQuiz module={module} /> : <Markdown>{module.content}</Markdown>}
            </ModuleHighlightOverlay>
            {module.sources.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-3">
                <h3 className="mb-2 text-xs font-semibold text-slate-500">依据</h3>
                <div className="space-y-1">
                  {module.sources.map((source, index) => (
                    <a key={index} href={source.url || '#'} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-indigo-600 hover:underline">
                      <ExternalLink size={12} />
                      {source.title || source.url || '来源'}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </section>
        ))}
        {modules.filter((module) => module.status === 'failed').map((module) => (
          <div key={module.id} className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {module.title} 生成失败：{module.error}
          </div>
        ))}
      </div>
    </div>
  )
}

