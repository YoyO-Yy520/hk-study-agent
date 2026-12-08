import { useState } from 'react'
import { FileText, Languages, Play, RefreshCw, Square, StickyNote } from 'lucide-react'
import type { Annotation, Transcript } from '../types'

function formatTime(seconds: number) {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return [h, m, sec].map((n) => String(n).padStart(2, '0')).join(':')
}

export function TranscriptPanel({
  transcript,
  annotations,
  onRefresh,
  onAddAnnotation,
  onDeleteAnnotation,
  onRenameSpeaker,
  onTranscribe,
  onTranslate,
  onCancel,
}: {
  transcript: Transcript
  annotations: Annotation[]
  onRefresh: () => Promise<void>
  onAddAnnotation: (quote: string, note: string) => Promise<void>
  onDeleteAnnotation: (id: number) => Promise<void>
  onRenameSpeaker: (speakerMap: Record<string, string>) => Promise<void>
  onTranscribe: () => Promise<void>
  onTranslate: () => Promise<void>
  onCancel: () => Promise<void>
}) {
  const [noteDraft, setNoteDraft] = useState('')
  const [activeSegment, setActiveSegment] = useState<number | null>(null)
  const [speakerMap, setSpeakerMap] = useState<Record<string, string>>(transcript.speaker_map || {})
  const [transcribing, setTranscribing] = useState(false)
  const [translating, setTranslating] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [translationError, setTranslationError] = useState('')
  const [cancellationError, setCancellationError] = useState('')

  async function startTranscription() {
    setTranscribing(true)
    try {
      await onTranscribe()
      await onRefresh()
    } finally {
      setTranscribing(false)
    }
  }

  async function startTranslation() {
    setTranslating(true)
    setTranslationError('')
    try {
      await onTranslate()
      await onRefresh()
    } catch (err) {
      setTranslationError(err instanceof Error ? err.message : '翻译失败')
    } finally {
      setTranslating(false)
    }
  }

  async function stopTranscription() {
    setCancelling(true)
    setCancellationError('')
    try {
      await onCancel()
      await onRefresh()
    } catch (err) {
      setCancellationError(err instanceof Error ? err.message : '终止失败')
    } finally {
      setCancelling(false)
    }
  }

  async function saveSpeakerNames() {
    await onRenameSpeaker(speakerMap)
    await onRefresh()
  }

  if (!transcript.exists) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 bg-white p-12 text-center">
        <FileText className="mx-auto mb-3 text-slate-300" size={36} />
        <p className="text-sm text-slate-500">还没有逐字稿。上传音频后开始转写。</p>
        <button
          onClick={() => void startTranscription()}
          disabled={transcribing}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {transcribing ? <RefreshCw size={16} className="animate-spin" /> : <Play size={16} />}
          开始转写
        </button>
      </div>
    )
  }

  if (transcript.status === 'queued' || transcript.status === 'running' || transcript.status === 'loading_model' || transcript.status === 'transcribing' || transcript.status === 'translating') {
    const isTranslating = transcript.status === 'translating'
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <RefreshCw size={18} className="animate-spin text-indigo-600" />
            <div>
              <p className="font-medium">正在处理：{isTranslating ? '中文翻译' : transcript.status === 'loading_model' ? '加载本地模型' : '语音转写'}</p>
              <p className="text-sm text-slate-500">{Math.round((transcript.progress || 0) * 100)}%</p>
            </div>
          </div>
          <button
            onClick={() => void stopTranscription()}
            disabled={cancelling}
            className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:cursor-wait disabled:opacity-60"
          >
            {cancelling ? <RefreshCw size={15} className="animate-spin" /> : <Square size={15} fill="currentColor" />}
            {cancelling ? '正在终止...' : isTranslating ? '终止翻译' : '终止当前转写'}
          </button>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full bg-indigo-500 transition-all" style={{ width: `${Math.round((transcript.progress || 0) * 100)}%` }} />
        </div>
        {cancellationError && <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{cancellationError}</div>}
      </div>
    )
  }

  if (transcript.status === 'cancelled') {
    return (
      <div className="rounded-lg border border-slate-300 bg-slate-50 p-8 text-sm text-slate-700">
        <p className="font-medium">当前转写已终止</p>
        <p className="mt-2 text-xs text-slate-500">本次未完成的转写不会保存；之前已生成的逐字稿仍保留在本地。</p>
        <button
          onClick={() => void startTranscription()}
          disabled={transcribing}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {transcribing ? <RefreshCw size={16} className="animate-spin" /> : <Play size={16} />}
          重新转写
        </button>
      </div>
    )
  }

  if (transcript.status === 'failed') {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-8 text-sm text-red-700">
        <p className="font-medium">转写失败</p>
        <p className="mt-2 text-xs">{transcript.error}</p>
        <button onClick={() => void startTranscription()} className="mt-4 rounded-lg bg-white px-4 py-2 text-sm text-red-700">
          重试
        </button>
      </div>
    )
  }

  const segments = transcript.segments || []
  const translatedParagraphs = transcript.translated_text ? transcript.translated_text.split(/\n\n+/) : []
  const missingTranslation = translatedParagraphs.length < segments.length

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-800">逐字稿与中文翻译</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => void startTranslation()}
              disabled={translating}
              className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              <Languages size={13} />
              {translating ? '翻译中...' : transcript.translated_text ? '刷新中文翻译' : '生成中文翻译'}
            </button>
            <button onClick={() => void startTranscription()} className="flex items-center gap-1 text-sm text-slate-500 hover:text-indigo-600">
              <RefreshCw size={14} />
              重新转写
            </button>
          </div>
        </div>

        {translationError && <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{translationError}</div>}
        {missingTranslation && (
          <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            中文翻译不完整，点击“刷新中文翻译”补齐后半部分。
          </div>
        )}

        {segments.length > 0 ? (
          <div className="space-y-2">
            {segments.map((segment, index) => (
              <div key={index} className="group relative rounded-lg border border-slate-200 bg-white p-3 transition hover:border-indigo-200">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">{segment.speaker}</span>
                    <span className="text-xs text-slate-400">
                      {formatTime(segment.start)} - {formatTime(segment.end || segment.start)}
                    </span>
                  </div>
                  <button
                    onClick={() => setActiveSegment(index)}
                    className="flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-400 opacity-0 transition hover:bg-slate-100 hover:text-slate-700 group-hover:opacity-100"
                  >
                    <StickyNote size={13} />
                    笔记
                  </button>
                </div>
                <p className="whitespace-pre-wrap text-sm leading-6 text-slate-700">{segment.text}</p>
                {translatedParagraphs[index] && (
                  <p className="mt-2 whitespace-pre-wrap rounded-lg bg-indigo-50/70 p-2 text-sm leading-6 text-indigo-950">{translatedParagraphs[index]}</p>
                )}
                {activeSegment === index && (
                  <div className="mt-2 flex gap-2">
                    <input
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="写下你的笔记或疑问"
                      className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs outline-none focus:border-indigo-500"
                    />
                    <button
                      onClick={async () => {
                        await onAddAnnotation(segment.text, noteDraft)
                        setNoteDraft('')
                        setActiveSegment(null)
                      }}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs text-white"
                    >
                      保存
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-white p-5 text-sm text-slate-500">暂无内容</div>
        )}
      </div>

      <aside className="space-y-5">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="mb-3 text-sm font-semibold">说话人名称</h3>
          <div className="space-y-2">
            {Object.keys(speakerMap).map((speaker) => (
              <label key={speaker} className="flex items-center gap-2 text-xs">
                <span className="w-20 truncate text-slate-500">{speaker}</span>
                <input
                  value={speakerMap[speaker] || speaker}
                  onChange={(e) => setSpeakerMap({ ...speakerMap, [speaker]: e.target.value })}
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5 outline-none focus:border-indigo-500"
                />
              </label>
            ))}
          </div>
          <button onClick={() => void saveSpeakerNames()} className="mt-3 w-full rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700">
            保存名称
          </button>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="mb-3 text-sm font-semibold">我的标注与笔记</h3>
          {annotations.length === 0 ? (
            <p className="text-xs text-slate-400">暂无笔记。点击逐字稿段落的“笔记”即可添加。</p>
          ) : (
            <div className="space-y-3">
              {annotations.map((annotation) => (
                <div key={annotation.id} className="rounded-lg bg-slate-50 p-3">
                  <p className="line-clamp-3 text-xs text-slate-600">{annotation.quote}</p>
                  <p className="mt-2 text-sm text-slate-800">{annotation.note}</p>
                  <button onClick={() => void onDeleteAnnotation(annotation.id)} className="mt-2 text-xs text-red-500 hover:underline">
                    删除
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}
