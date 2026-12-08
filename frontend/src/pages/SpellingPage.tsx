import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, PenLine, RotateCcw, Volume2, XCircle } from 'lucide-react'
import { api } from '../lib/api'
import { maskExample, normalizeAnswer, speak } from '../lib/spelling'
import type { VocabularyWord } from '../types'

type SpellItem = {
  word: VocabularyWord
  queueId: number
  phase: 'normal' | 'detect'
  streak: number
}

const tiers = [
  { key: '5', label: '5★ 核心' },
  { key: '4', label: '4★ 及以上' },
  { key: '3', label: '3★ 及以上' },
  { key: 'all', label: '全部词' },
]

const limitOptions = [10, 20, 30, 50, 0]

function shuffle<T>(items: T[]): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

function tierFilter(key: string) {
  if (key === '5') return (word: VocabularyWord) => word.importance >= 5
  if (key === '4') return (word: VocabularyWord) => word.importance >= 4
  if (key === '3') return (word: VocabularyWord) => word.importance >= 3
  return () => true
}

function requeueItem(queue: SpellItem[], currentIndex: number, item: SpellItem): SpellItem[] {
  const nextQueue = queue.filter((queued, index) => index <= currentIndex || queued.word.id !== item.word.id)
  const firstLaterIndex = currentIndex + 2
  const canDelay = nextQueue.length > firstLaterIndex
  const insertAt = canDelay
    ? firstLaterIndex + Math.floor(Math.random() * (nextQueue.length - firstLaterIndex))
    : Math.min(firstLaterIndex, nextQueue.length)
  const nextQueueId = Math.max(item.queueId, ...nextQueue.map((queued) => queued.queueId)) + 1
  nextQueue.splice(insertAt, 0, { ...item, queueId: nextQueueId })
  return nextQueue
}

export function SpellingPage() {
  const [words, setWords] = useState<VocabularyWord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tier, setTier] = useState('5')
  const [limit, setLimit] = useState(20)
  const [session, setSession] = useState<SpellItem[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [totalWords, setTotalWords] = useState(0)
  const [answer, setAnswer] = useState('')
  const [feedback, setFeedback] = useState('')
  const [wrongHold, setWrongHold] = useState(false)
  const [finished, setFinished] = useState(false)
  const [passedIds, setPassedIds] = useState<Set<number>>(() => new Set<number>())
  const [firstTryIds, setFirstTryIds] = useState<Set<number>>(() => new Set<number>())
  const [detectIds, setDetectIds] = useState<Set<number>>(() => new Set<number>())

  useEffect(() => {
    let active = true
    api.get<VocabularyWord[]>('/api/vocabulary?limit=1000')
      .then((data) => {
        if (active) setWords(data)
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : '词库加载失败')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const tierCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const item of tiers) counts[item.key] = words.filter(tierFilter(item.key)).length
    return counts
  }, [words])

  const current = session[currentIndex]
  const exampleHint = current ? maskExample(current.word.term, current.word.example_sentence) : null
  const inDetectCount = useMemo(() => {
    let count = 0
    detectIds.forEach((id) => {
      if (!passedIds.has(id)) count += 1
    })
    return count
  }, [detectIds, passedIds])

  function startSpelling() {
    let pool = shuffle(words.filter(tierFilter(tier)))
    if (limit > 0) pool = pool.slice(0, limit)
    if (!pool.length) return
    setSession(pool.map((word, index) => ({ word, queueId: index, phase: 'normal' as const, streak: 0 })))
    setTotalWords(pool.length)
    setCurrentIndex(0)
    setAnswer('')
    setFeedback('')
    setWrongHold(false)
    setFinished(false)
    setPassedIds(new Set<number>())
    setFirstTryIds(new Set<number>())
    setDetectIds(new Set<number>())
  }

  function advanceToNext(queue: SpellItem[]) {
    setAnswer('')
    setFeedback('')
    setWrongHold(false)
    if (currentIndex + 1 >= queue.length) {
      setFinished(true)
    } else {
      setCurrentIndex((value) => value + 1)
    }
  }

  function submitSpelling() {
    if (!current || feedback || wrongHold || !answer.trim()) return
    const word = current.word
    const correct = normalizeAnswer(answer) === normalizeAnswer(word.term)

    if (correct && current.phase === 'normal') {
      setPassedIds((prev) => new Set(prev).add(word.id))
      setFirstTryIds((prev) => new Set(prev).add(word.id))
      setFeedback('拼写正确，一次通过。')
      window.setTimeout(() => advanceToNext(session), 900)
      return
    }

    if (correct && current.phase === 'detect') {
      const streak = current.streak + 1
      if (streak >= 3) {
        setPassedIds((prev) => new Set(prev).add(word.id))
        setFeedback('拼写正确，连续拼对 3 次，检测通过。')
        window.setTimeout(() => advanceToNext(session), 900)
        return
      }
      const next = requeueItem(session, currentIndex, { ...current, streak })
      setSession(next)
      setFeedback(`拼写正确，检测中连续拼对 ${streak}/3，还需 ${3 - streak} 次。`)
      window.setTimeout(() => advanceToNext(next), 900)
      return
    }

    if (!correct && current.phase === 'normal') {
      setDetectIds((prev) => new Set(prev).add(word.id))
      setSession(requeueItem(session, currentIndex, { ...current, phase: 'detect', streak: 0 }))
      setFeedback(`拼写错误，正确答案：${word.term}。该词进入检测流程，需连续拼对 3 次才算通过。`)
    } else {
      setSession(requeueItem(session, currentIndex, { ...current, streak: 0 }))
      setFeedback(`拼写错误，正确答案：${word.term}。检测连续次数已清零，需重新连续拼对 3 次。`)
    }
    setWrongHold(true)
  }

  if (session.length > 0 && !finished && current) {
    return (
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex items-center justify-between text-sm text-slate-500">
          <span>已通过 {passedIds.size} / {totalWords} 词</span>
          <span>检测中 {inDetectCount}</span>
        </div>
        <div className="mb-4 h-2 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full bg-indigo-500 transition-all" style={{ width: `${Math.min(100, (passedIds.size / Math.max(totalWords, 1)) * 100)}%` }} />
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="inline-block rounded bg-indigo-50 px-2 py-1 text-xs text-indigo-700">
              {current.phase === 'normal' ? '首次拼写' : `检测中 已连续拼对 ${current.streak}/3`}
            </span>
            <button onClick={() => setSession([])} className="text-xs text-slate-400 hover:text-slate-600">退出本轮</button>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <h2 className="text-2xl font-semibold text-slate-900">{current.word.meaning_zh || current.word.meaning_en || current.word.term}</h2>
            <button
              type="button"
              onClick={() => speak(current.word.term)}
              className="rounded-full p-2 text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600"
              title="播放发音"
            >
              <Volume2 size={20} />
            </button>
          </div>
          {exampleHint && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm leading-relaxed text-slate-500">{exampleHint}</p>}
          <input
            key={currentIndex}
            autoFocus
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') submitSpelling() }}
            disabled={Boolean(feedback)}
            placeholder="输入完整拼写"
            className="mt-6 w-full rounded-lg border border-slate-300 px-4 py-3 text-base outline-none focus:border-indigo-500"
          />
          {feedback && (
            <div className={`mt-4 flex items-start gap-2 rounded-lg px-4 py-3 text-sm ${feedback.startsWith('拼写正确') ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'}`}>
              {feedback.startsWith('拼写正确') ? <CheckCircle2 size={17} /> : <XCircle size={17} />}
              <span>{feedback}</span>
            </div>
          )}
          {wrongHold ? (
            <button onClick={() => advanceToNext(session)} className="mt-5 w-full rounded-lg bg-slate-800 px-4 py-3 text-sm font-medium text-white hover:bg-slate-900">
              确认，进入下一个
            </button>
          ) : (
            <button onClick={submitSpelling} disabled={Boolean(feedback) || !answer.trim()} className="mt-5 w-full rounded-lg bg-indigo-600 px-4 py-3 text-sm font-medium text-white disabled:opacity-40 hover:bg-indigo-700">
              提交拼写
            </button>
          )}
        </div>
      </div>
    )
  }

  if (finished) {
    const detectPass = passedIds.size - firstTryIds.size
    return (
      <div className="mx-auto max-w-xl rounded-lg border border-slate-200 bg-white p-8 text-center shadow-sm">
        <PenLine className="mx-auto mb-3 text-indigo-600" size={42} />
        <h2 className="text-xl font-semibold">本轮拼写完成</h2>
        <p className="mt-2 text-sm text-slate-500">共 {totalWords} 个词：首次拼对 {firstTryIds.size} 个，检测后通过 {detectPass} 个</p>
        <div className="mt-5 flex justify-center gap-3">
          <button onClick={startSpelling} className="flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-700">
            <RotateCcw size={16} />
            再来一轮
          </button>
          <button onClick={() => setSession([])} className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm text-slate-700 hover:bg-slate-50">
            返回设置
          </button>
        </div>
      </div>
    )
  }

  const roundSize = limit === 0 ? (tierCounts[tier] ?? 0) : Math.min(limit, tierCounts[tier] ?? 0)

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <PenLine size={24} className="text-indigo-600" />
          单词拼写
        </h1>
        <p className="mt-1 text-sm text-slate-500">只考拼写：首次拼对即通过；首次拼错进入检测流程，需连续拼对 3 次才算通过，检测词与正常词穿插出现。结果独立记录，不影响词库掌握数据。</p>
      </div>

      {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {loading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">加载中...</div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-2 text-sm font-medium text-slate-700">选择重要度档位</div>
          <div className="grid gap-3 sm:grid-cols-2">
            {tiers.map((item) => (
              <button
                key={item.key}
                onClick={() => setTier(item.key)}
                className={`rounded-lg border px-4 py-3 text-left text-sm transition ${tier === item.key ? 'border-indigo-400 bg-indigo-50 font-medium text-indigo-800' : 'border-slate-200 hover:border-indigo-200'}`}
              >
                {item.label}
                <span className="ml-2 text-xs text-slate-400">{tierCounts[item.key] ?? 0} 词</span>
              </button>
            ))}
          </div>

          <div className="mb-2 mt-5 text-sm font-medium text-slate-700">本轮词数</div>
          <div className="flex flex-wrap gap-2">
            {limitOptions.map((value) => (
              <button
                key={value}
                onClick={() => setLimit(value)}
                className={`rounded-lg border px-4 py-2 text-sm ${limit === value ? 'border-indigo-400 bg-indigo-50 font-medium text-indigo-800' : 'border-slate-200 text-slate-600 hover:border-indigo-200'}`}
              >
                {value === 0 ? '全部' : `${value} 个`}
              </button>
            ))}
          </div>

          <p className="mt-3 text-xs text-slate-400">本轮实际词数：{roundSize}（从所选档位随机抽词，已掌握的词也会参与）</p>

          <button
            onClick={startSpelling}
            disabled={roundSize === 0}
            className="mt-5 w-full rounded-lg bg-indigo-600 px-4 py-3 text-sm font-medium text-white disabled:opacity-40 hover:bg-indigo-700"
          >
            开始拼写
          </button>
        </div>
      )}
    </div>
  )
}
