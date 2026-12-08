import { useCallback, useEffect, useMemo, useState } from 'react'
import { BookOpenCheck, CheckCircle2, Star, Volume2, XCircle, RefreshCw, WifiOff, Wifi } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import type { VocabularyWord } from '../types'
import { maskExample, normalizeAnswer, speak } from '../lib/spelling'

type DailyData = {
  generated_at: string
  counts: { backlog: number; due_review: number; new_words: number }
  backlog: VocabularyWord[]
  due_review: VocabularyWord[]
  new_words: VocabularyWord[]
}

type ReviewItem = VocabularyWord & { queueId: number }

function shuffle<T>(items: T[]): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

function requeueItem(queue: ReviewItem[], currentIndex: number, item: ReviewItem): ReviewItem[] {
  const nextQueue = queue.filter((queued, index) => index <= currentIndex || queued.id !== item.id)
  const firstLaterIndex = currentIndex + 2
  const canDelay = nextQueue.length > firstLaterIndex
  const insertAt = canDelay
    ? firstLaterIndex + Math.floor(Math.random() * (nextQueue.length - firstLaterIndex))
    : Math.min(firstLaterIndex, nextQueue.length)
  const nextQueueId = Math.max(item.queueId, ...nextQueue.map((queued) => queued.queueId)) + 1

  nextQueue.splice(insertAt, 0, { ...item, queueId: nextQueueId })
  return nextQueue
}

function buildDailyFromWords(words: VocabularyWord[]): DailyData {
  const now = Date.now()
  const dayStart = new Date()
  dayStart.setHours(0, 0, 0, 0)
  const backlog = words.filter((word) => {
    const last = word.last_reviewed_at ? new Date(word.last_reviewed_at).getTime() : 0
    return ['learning', 'review'].includes(word.status) && word.consecutive_correct > 0 && word.consecutive_correct < 3 && last > 0 && last < dayStart.getTime()
  })
  const backlogIds = new Set(backlog.map((word) => word.id))
  const due = words.filter((word) => {
    const next = word.next_review_at ? new Date(word.next_review_at).getTime() : 0
    return ['learning', 'review'].includes(word.status) && next > 0 && next <= now && !backlogIds.has(word.id)
  })
  const dueIds = new Set(due.map((word) => word.id))
  const newWords = words
    .filter((word) => word.status === 'new' && !backlogIds.has(word.id) && !dueIds.has(word.id))
    .sort((a, b) => b.importance - a.importance || b.frequency - a.frequency)
    .slice(0, 100)
  return {
    generated_at: new Date().toISOString(),
    counts: { backlog: backlog.length, due_review: due.length, new_words: newWords.length },
    backlog,
    due_review: due,
    new_words: newWords,
  }
}

async function cloudSnapshot(url: string, anonKey: string, userKey: string): Promise<VocabularyWord[]> {
  const params = new URLSearchParams({ user_key: `eq.${userKey}`, select: 'payload' })
  const response = await fetch(`${url}/rest/v1/vocabulary_snapshots?${params.toString()}`, {
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      'x-user-key': userKey,
    },
  })
  if (!response.ok) throw new Error(`Cloud load failed: ${response.status}`)
  const rows = await response.json()
  return rows?.[0]?.payload?.words || []
}

async function saveCloudSnapshot(url: string, anonKey: string, userKey: string, words: VocabularyWord[]): Promise<void> {
  const response = await fetch(`${url}/rest/v1/vocabulary_snapshots?on_conflict=user_key`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      'x-user-key': userKey,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({
      user_key: userKey,
      payload: { version: 1, generated_at: new Date().toISOString(), words, recent_reviews: [] },
    }),
  })
  if (!response.ok) throw new Error(`Cloud save failed: ${response.status}`)
}
export function ReviewPage() {
  const [searchParams] = useSearchParams()
  const lectureId = searchParams.get('lecture') || ''
  const cloudUrl = import.meta.env.VITE_SUPABASE_URL || ''
  const cloudAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || ''
  const cloudKey = searchParams.get('key') || localStorage.getItem('vocab_cloud_key') || ''
  const cloudMode = Boolean(cloudKey && cloudUrl && cloudAnonKey)
  const [view, setView] = useState<'today' | 'current' | 'all' | 'favorites' | 'wrong'>('today')
  const [daily, setDaily] = useState<DailyData | null>(null)
  const [words, setWords] = useState<VocabularyWord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [offlineMode, setOfflineMode] = useState(() => localStorage.getItem('vocab_offline_mode') === 'true')
  const [session, setSession] = useState<ReviewItem[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [selected, setSelected] = useState('')
  const [answer, setAnswer] = useState('')
  const [feedback, setFeedback] = useState('')
  const [totalWords, setTotalWords] = useState(0)
  const [completedWords, setCompletedWords] = useState<Set<number>>(() => new Set<number>())
  const [correctCount, setCorrectCount] = useState(0)
  const [wrongHold, setWrongHold] = useState(false)
  const [finished, setFinished] = useState(false)

  useEffect(() => {
    if (cloudKey) localStorage.setItem('vocab_cloud_key', cloudKey)
  }, [cloudKey])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      if (cloudMode) {
        const cloudWords = await cloudSnapshot(cloudUrl, cloudAnonKey, cloudKey)
        setWords(cloudWords)
        setDaily(buildDailyFromWords(cloudWords))
      } else if (view === 'today') {
        const data = await api.get<DailyData>('/api/vocabulary/daily?new_limit=100')
        setDaily(data)
        if (offlineMode) localStorage.setItem('vocab_daily_cache', JSON.stringify(data))
      } else {
        const params = new URLSearchParams()
        params.set('limit', '1000')
        if (view === 'current' && lectureId) params.set('lecture_id', lectureId)
        if (view === 'favorites') params.set('favorite', 'true')
        if (view === 'wrong') params.set('status', 'review')
        setWords(await api.get<VocabularyWord[]>(`/api/vocabulary?${params.toString()}`))
      }
    } catch (err) {
      if (offlineMode && view === 'today') {
        const cached = localStorage.getItem('vocab_daily_cache')
        if (cached) {
          setDaily(JSON.parse(cached))
          return
        }
      }
      setError(err instanceof Error ? err.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [view, lectureId, offlineMode, cloudMode, cloudUrl, cloudAnonKey, cloudKey])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    localStorage.setItem('vocab_offline_mode', offlineMode ? 'true' : 'false')
  }, [offlineMode])

  const sourceWords = useMemo(() => {
    if (view === 'today') {
      return daily ? [...daily.backlog, ...daily.due_review, ...daily.new_words] : []
    }
    return words
  }, [view, daily, words])

  const current = session[currentIndex]

  const meaningChoices = useMemo(() => {
    if (!current) return []
    const correct = current.meaning_zh || current.meaning_en || current.term
    const candidates = sourceWords
      .filter((word) => word.id !== current.id)
      .map((word) => word.meaning_zh || word.meaning_en)
      .filter(Boolean)
    return shuffle([correct, ...shuffle(candidates).slice(0, 3)])
  }, [current, sourceWords])

  const termChoices = useMemo(() => {
    if (!current) return []
    const candidates = Array.from(new Set(
      sourceWords
        .filter((word) => word.id !== current.id)
        .map((word) => word.term)
        .filter((term) => term && term !== current.term),
    ))
    return shuffle([current.term, ...shuffle(candidates).slice(0, 3)])
  }, [current, sourceWords])

  function questionType(word: VocabularyWord) {
    if (word.consecutive_correct >= 2) return 'spelling'
    if (word.consecutive_correct >= 1) return 'recall'
    return 'choice'
  }

  function startReview() {
    const list = shuffle(
      sourceWords.map((word, index) => ({ ...word, queueId: index })),
    )
    setSession(list)
    setTotalWords(new Set(sourceWords.map((word) => word.id)).size)
    setCompletedWords(new Set<number>())
    setCurrentIndex(0)
    setSelected('')
    setAnswer('')
    setFeedback('')
    setCorrectCount(0)
    setWrongHold(false)
    setFinished(false)
  }

  async function submitAnswer() {
    if (!current) return
    const type = questionType(current)
    const expected = type === 'choice' ? current.meaning_zh || current.meaning_en || '' : current.term
    const actual = type === 'spelling' ? answer : selected
    if (!actual.trim()) return
    const correct = type === 'spelling'
      ? normalizeAnswer(actual) === normalizeAnswer(current.term)
      : actual === expected

    try {
      let updated: VocabularyWord
      if (cloudMode) {
        updated = {
          ...current,
          consecutive_correct: correct ? current.consecutive_correct + 1 : 0,
          mastery_level: correct ? Math.min(100, current.mastery_level + 10) : Math.max(0, current.mastery_level - 15),
          status: correct && current.consecutive_correct + 1 >= 3 ? 'mastered' : correct ? 'learning' : 'review',
          last_reviewed_at: new Date().toISOString(),
          next_review_at: new Date(Date.now() + (correct ? 24 : 6) * 60 * 60 * 1000).toISOString(),
        }
        const nextWords = (view === 'today' ? sourceWords : words).map((word) => word.id === current.id ? updated : word)
        await saveCloudSnapshot(cloudUrl, cloudAnonKey, cloudKey, nextWords)
        setWords(nextWords)
        if (view === 'today') setDaily(buildDailyFromWords(nextWords))
      } else {
        updated = await api.post<VocabularyWord>(`/api/vocabulary/${current.id}/reviews`, {
          correct,
          question_type: type,
          response_ms: 0,
        })
      }
      if (correct) setCorrectCount((value) => value + 1)
      if (correct && updated.consecutive_correct >= 3) {
        const finishedId = current.id
        setCompletedWords((prev) => {
          const next = new Set(prev)
          next.add(finishedId)
          return next
        })
      }

      let nextSession = session
      if (!correct || updated.consecutive_correct < 3) {
        nextSession = requeueItem(session, currentIndex, { ...updated, queueId: current.queueId })
        setSession(nextSession)
      }

      if (!correct) {
        setFeedback(`答错了。正确答案：${expected}。这个词会随机再次出现。`)
      } else if (updated.consecutive_correct < 3) {
        setFeedback(`答对了，连续答对 ${updated.consecutive_correct}/3，还需 ${3 - updated.consecutive_correct} 次。`)
      } else {
        setFeedback('回答正确，已连续答对 3 次，完成该词。')
      }

      if (offlineMode) {
        const pending = JSON.parse(localStorage.getItem('vocab_pending_reviews') || '[]')
        pending.push({ word_id: current.id, correct, question_type: type })
        localStorage.setItem('vocab_pending_reviews', JSON.stringify(pending))
      }

      if (correct) {
        window.setTimeout(() => {
          setSelected('')
          setAnswer('')
          setFeedback('')
          if (currentIndex + 1 >= nextSession.length) {
            setFinished(true)
          } else {
            setCurrentIndex((value) => value + 1)
          }
        }, 900)
      } else {
        setWrongHold(true)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交失败')
    }
  }

  function advanceToNext() {
    setSelected('')
    setAnswer('')
    setFeedback('')
    setWrongHold(false)
    if (currentIndex + 1 >= session.length) {
      setFinished(true)
    } else {
      setCurrentIndex((value) => value + 1)
    }
  }

  async function syncPending() {
    const pending = JSON.parse(localStorage.getItem('vocab_pending_reviews') || '[]')
    for (const item of pending) {
      await api.post(`/api/vocabulary/${item.word_id}/reviews`, item)
    }
    localStorage.removeItem('vocab_pending_reviews')
    await load()
  }

  const tabs = [
    { key: 'today' as const, label: '今日任务' },
    { key: 'current' as const, label: '当前课次' },
    { key: 'all' as const, label: '全部词汇' },
    { key: 'favorites' as const, label: '收藏' },
    { key: 'wrong' as const, label: '错题' },
  ]

  if (session.length > 0 && !finished) {
    const type = questionType(current)
    const spellingExample = type === 'spelling' ? maskExample(current.term, current.example_sentence) : null
    return (
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex items-center justify-between text-sm text-slate-500">
          <span>已完成 {completedWords.size} / {totalWords} 词</span>
          <span>答对 {correctCount}</span>
        </div>
        <div className="mb-4 h-2 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full bg-indigo-500 transition-all" style={{ width: `${Math.min(100, (completedWords.size / Math.max(totalWords, 1)) * 100)}%` }} />
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <span className="inline-block rounded bg-indigo-50 px-2 py-1 text-xs text-indigo-700">
            {type === 'choice' ? '看英文选中文' : type === 'recall' ? '看中文选英文' : '看中文拼写'}
          </span>
          <div className="mt-4 flex items-center gap-2">
            <h2 className="text-2xl font-semibold text-slate-900">
              {type === 'choice' ? current.term : current.meaning_zh || current.meaning_en || current.term}
            </h2>
            {type === 'spelling' && (
              <button
                type="button"
                onClick={() => speak(current.term)}
                className="rounded-full p-2 text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600"
                title="播放发音"
              >
                <Volume2 size={20} />
              </button>
            )}
          </div>
          {type === 'choice' && current.phonetic_us && <p className="mt-1 text-sm text-slate-400">{current.phonetic_us}</p>}
          {spellingExample && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm leading-relaxed text-slate-500">{spellingExample}</p>}

          {type === 'spelling' ? (
            <input
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void submitAnswer() }}
              disabled={Boolean(feedback)}
              placeholder="输入完整拼写"
              className="mt-6 w-full rounded-lg border border-slate-300 px-4 py-3 text-base outline-none focus:border-indigo-500"
            />
          ) : (
            <div className="mt-6 space-y-2">
              {(type === 'choice' ? meaningChoices : termChoices).map((option) => (
                <button
                  key={option}
                  onClick={() => setSelected(option)}
                  disabled={Boolean(feedback)}
                  className={`w-full rounded-lg border px-4 py-3 text-left text-sm transition ${selected === option ? 'border-indigo-400 bg-indigo-50 text-indigo-900' : 'border-slate-200 hover:border-indigo-300'}`}
                >
                  {option}
                </button>
              ))}
            </div>
          )}

          {feedback && (
            <div className={`mt-4 flex items-start gap-2 rounded-lg px-4 py-3 text-sm ${feedback.startsWith('回答正确') || feedback.startsWith('答对了') ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'}`}>
              {feedback.startsWith('回答正确') || feedback.startsWith('答对了') ? <CheckCircle2 size={17} /> : <XCircle size={17} />}
              <span>{feedback}</span>
            </div>
          )}

          {wrongHold ? (
            <button onClick={advanceToNext} className="mt-5 w-full rounded-lg bg-slate-800 px-4 py-3 text-sm font-medium text-white hover:bg-slate-900">
              确认，进入下一个
            </button>
          ) : (
            <button onClick={() => void submitAnswer()} disabled={Boolean(feedback) || (type === 'spelling' ? !answer.trim() : !selected)} className="mt-5 w-full rounded-lg bg-indigo-600 px-4 py-3 text-sm font-medium text-white disabled:opacity-40 hover:bg-indigo-700">
              提交答案
            </button>
          )}
        </div>
      </div>
    )
  }

  if (finished) {
    return (
      <div className="mx-auto max-w-xl rounded-lg border border-slate-200 bg-white p-8 text-center shadow-sm">
        <BookOpenCheck className="mx-auto mb-3 text-indigo-600" size={42} />
        <h2 className="text-xl font-semibold">今日复习完成</h2>
        <p className="mt-2 text-sm text-slate-500">完成 {completedWords.size} 个单词，答对 {correctCount} 次</p>
        <button onClick={() => setSession([])} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-700">
          <RefreshCw size={16} />
          返回任务列表
        </button>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">单词复习</h1>
          <p className="mt-1 text-sm text-slate-500">按掌握程度自动切换练习方式</p>
        </div>
        <button onClick={() => setOfflineMode((value) => !value)} className={`flex items-center gap-1 rounded-lg border px-3 py-2 text-xs ${offlineMode ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-slate-300 text-slate-600'}`}>
          {offlineMode ? <WifiOff size={14} /> : <Wifi size={14} />}
          {offlineMode ? '离线模式' : '在线模式'}
        </button>
      </div>

      <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
        {tabs.map((item) => (
          <button key={item.key} onClick={() => { setView(item.key); setSession([]); setFinished(false) }} className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm ${view === item.key ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 border border-slate-200'}`}>
            {item.label}
          </button>
        ))}
      </div>

      {offlineMode && localStorage.getItem('vocab_pending_reviews') && (
        <button onClick={() => void syncPending()} className="mb-4 flex items-center gap-2 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-800">
          <RefreshCw size={15} />
          同步离线复习记录
        </button>
      )}

      {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {loading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">加载中...</div>
      ) : view === 'today' && daily ? (
        <div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-white p-5 text-center shadow-sm"><div className="text-2xl font-semibold text-indigo-600">{daily.counts.new_words}</div><div className="mt-1 text-xs text-slate-500">今日新词</div></div>
            <div className="rounded-lg border border-slate-200 bg-white p-5 text-center shadow-sm"><div className="text-2xl font-semibold text-amber-600">{daily.counts.backlog}</div><div className="mt-1 text-xs text-slate-500">待补欠账</div></div>
            <div className="rounded-lg border border-slate-200 bg-white p-5 text-center shadow-sm"><div className="text-2xl font-semibold text-emerald-600">{daily.counts.due_review}</div><div className="mt-1 text-xs text-slate-500">到期复习</div></div>
          </div>
          <button onClick={startReview} disabled={sourceWords.length === 0} className="mt-5 w-full rounded-lg bg-indigo-600 px-4 py-3 text-sm font-medium text-white disabled:opacity-40 hover:bg-indigo-700">
            开始今日复习
          </button>
        </div>
      ) : sourceWords.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">当前分类还没有单词。</div>
      ) : (
        <div>
          <p className="mb-4 text-sm text-slate-500">共 {sourceWords.length} 个词</p>
          <div className="space-y-3">
            {sourceWords.slice(0, 100).map((word) => (
              <div key={`${word.id}-${word.normalized_term}`} className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold">{word.term}</h3>
                      {word.favorite && <Star size={14} className="fill-amber-400 text-amber-400" />}
                    </div>
                    <p className="mt-1 text-sm text-slate-600">{word.meaning_zh || word.meaning_en}</p>
                  </div>
                  <span className="rounded bg-slate-100 px-2 py-1 text-xs text-slate-500">掌握 {word.mastery_level}%</span>
                </div>
              </div>
            ))}
          </div>
          <button onClick={startReview} className="mt-5 w-full rounded-lg bg-indigo-600 px-4 py-3 text-sm font-medium text-white hover:bg-indigo-700">开始复习</button>
        </div>
      )}
    </div>
  )
}
