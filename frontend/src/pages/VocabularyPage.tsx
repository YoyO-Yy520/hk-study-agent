import { useCallback, useEffect, useState } from 'react'
import { BookOpenCheck, Plus, Search, Star, Pencil, Trash2, Volume2, X } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import type { Course, Lecture, VocabularyWord } from '../types'

const emptyForm = {
  term: '',
  term_type: 'word',
  part_of_speech: '',
  phonetic_us: '',
  phonetic_uk: '',
  meaning_zh: '',
  meaning_en: '',
  example_sentence: '',
  importance: 5,
}

export function VocabularyPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [courses, setCourses] = useState<Course[]>([])
  const [lectures, setLectures] = useState<Lecture[]>([])
  const [words, setWords] = useState<VocabularyWord[]>([])
  const [courseId, setCourseId] = useState(searchParams.get('course') || '')
  const [lectureId, setLectureId] = useState(searchParams.get('lecture') || '')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [favoriteOnly, setFavoriteOnly] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [form, setForm] = useState({ ...emptyForm })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.get<Course[]>('/api/courses').then(setCourses).catch(() => setCourses([]))
  }, [])

  useEffect(() => {
    if (!courseId) {
      setLectures([])
      return
    }
    api.get<Lecture[]>(`/api/courses/${courseId}/lectures`).then(setLectures).catch(() => setLectures([]))
  }, [courseId])

  const loadWords = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      if (courseId) params.set('course_id', courseId)
      if (lectureId) params.set('lecture_id', lectureId)
      if (query.trim()) params.set('q', query.trim())
      if (statusFilter) params.set('status', statusFilter)
      if (favoriteOnly) params.set('favorite', 'true')
      params.set('limit', '1000')
      setWords(await api.get<VocabularyWord[]>(`/api/vocabulary?${params.toString()}`))
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [courseId, lectureId, query, statusFilter, favoriteOnly])

  useEffect(() => {
    void loadWords()
  }, [loadWords])

  useEffect(() => {
    const next = new URLSearchParams()
    if (courseId) next.set('course', courseId)
    if (lectureId) next.set('lecture', lectureId)
    setSearchParams(next, { replace: true })
  }, [courseId, lectureId, setSearchParams])

  function openCreate() {
    setEditingId(null)
    setForm({ ...emptyForm })
    setShowForm(true)
  }

  function openEdit(word: VocabularyWord) {
    setEditingId(word.id)
    setForm({
      term: word.term,
      term_type: word.term_type,
      part_of_speech: word.part_of_speech,
      phonetic_us: word.phonetic_us,
      phonetic_uk: word.phonetic_uk,
      meaning_zh: word.meaning_zh,
      meaning_en: word.meaning_en,
      example_sentence: word.example_sentence,
      importance: word.importance,
    })
    setShowForm(true)
  }

  async function saveWord(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    try {
      if (editingId) {
        await api.patch(`/api/vocabulary/${editingId}`, form)
      } else {
        await api.post('/api/vocabulary', { ...form, source_type: 'manual' })
      }
      setShowForm(false)
      setEditingId(null)
      setForm({ ...emptyForm })
      await loadWords()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    }
  }

  async function toggleFavorite(word: VocabularyWord) {
    await api.patch(`/api/vocabulary/${word.id}`, { favorite: !word.favorite })
    await loadWords()
  }

  async function removeWord(word: VocabularyWord) {
    if (!window.confirm(`确定删除 ${word.term} 吗？`)) return
    await api.delete(`/api/vocabulary/${word.id}`)
    await loadWords()
  }

  function speak(term: string, accent: 'us' | 'uk') {
    if (!('speechSynthesis' in window)) return
    const utterance = new SpeechSynthesisUtterance(term)
    utterance.lang = accent === 'uk' ? 'en-GB' : 'en-US'
    window.speechSynthesis.speak(utterance)
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">词汇库</h1>
          <p className="mt-1 text-sm text-slate-500">当前课次、全部课程词汇、重点词、收藏和掌握记录</p>
        </div>
        <button onClick={openCreate} className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
          <Plus size={17} />
          手动添加
        </button>
      </div>

      {showForm && (
        <div className="mb-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold">{editingId ? '编辑词汇' : '手动添加词汇'}</h2>
            <button onClick={() => setShowForm(false)} className="text-slate-400 hover:text-slate-700" aria-label="关闭">
              <X size={18} />
            </button>
          </div>
          <form onSubmit={saveWord} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">单词/短语</span>
                <input value={form.term} onChange={(e) => setForm({ ...form, term: e.target.value })} required className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500" />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">类型</span>
                <select value={form.term_type} onChange={(e) => setForm({ ...form, term_type: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500">
                  <option value="word">单词</option>
                  <option value="phrase">短语</option>
                  <option value="acronym">缩写</option>
                </select>
              </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">中文释义</span>
                <input value={form.meaning_zh} onChange={(e) => setForm({ ...form, meaning_zh: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500" />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">英文释义</span>
                <input value={form.meaning_en} onChange={(e) => setForm({ ...form, meaning_en: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500" />
              </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">美式音标</span>
                <input value={form.phonetic_us} onChange={(e) => setForm({ ...form, phonetic_us: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500" />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">英式音标</span>
                <input value={form.phonetic_uk} onChange={(e) => setForm({ ...form, phonetic_uk: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500" />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">重要程度</span>
                <select value={form.importance} onChange={(e) => setForm({ ...form, importance: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500">
                  <option value={1}>1 一般</option>
                  <option value={2}>2</option>
                  <option value={3}>3 重点</option>
                  <option value={4}>4 高频</option>
                  <option value={5}>5 核心</option>
                </select>
              </label>
            </div>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">例句</span>
              <input value={form.example_sentence} onChange={(e) => setForm({ ...form, example_sentence: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm">取消</button>
              <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">保存</button>
            </div>
          </form>
        </div>
      )}

      <div className="mb-5 grid gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-[1fr_180px_180px_160px_auto]">
        <label className="relative block">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索单词或短语" className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-500" />
        </label>
        <select value={courseId} onChange={(e) => { setCourseId(e.target.value); setLectureId('') }} className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500">
          <option value="">全部课程</option>
          {courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
        </select>
        <select value={lectureId} onChange={(e) => setLectureId(e.target.value)} disabled={!courseId} className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 disabled:bg-slate-50">
          <option value="">全部课次</option>
          {lectures.map((lecture) => <option key={lecture.id} value={lecture.id}>第{lecture.week_number}周 · {lecture.title}</option>)}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500">
          <option value="">全部状态</option>
          <option value="new">未学习</option>
          <option value="learning">学习中</option>
          <option value="review">需复习</option>
          <option value="mastered">已掌握</option>
        </select>
        <label className="flex items-center gap-2 whitespace-nowrap text-sm text-slate-600">
          <input type="checkbox" checked={favoriteOnly} onChange={(e) => setFavoriteOnly(e.target.checked)} className="h-4 w-4 rounded border-slate-300 text-indigo-600" />
          只看收藏
        </label>
      </div>

      {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {loading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">加载中...</div>
      ) : words.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-12 text-center">
          <BookOpenCheck className="mx-auto mb-3 text-slate-300" size={36} />
          <p className="text-sm text-slate-500">还没有词汇。完成课次转写后会自动提取，也可以手动添加。</p>
        </div>
      ) : (
        <div className="space-y-3">
          {words.map((word) => (
            <div key={word.id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900">{word.term}</h3>
                    <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700">{word.term_type === 'phrase' ? '短语' : word.term_type === 'acronym' ? '缩写' : '单词'}</span>
                    {word.importance >= 4 && <span className="rounded bg-amber-50 px-2 py-0.5 text-xs text-amber-700">重点 {word.importance}</span>}
                    {word.frequency > 1 && <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">出现 {word.frequency} 次</span>}
                    {word.favorite && <Star size={15} className="fill-amber-400 text-amber-400" />}
                  </div>
                  <p className="mt-2 text-sm text-slate-700">{word.meaning_zh || word.meaning_en || '暂无释义'}</p>
                  {word.example_sentence && <p className="mt-1 text-xs italic text-slate-500">{word.example_sentence}</p>}
                  {word.occurrences.length > 0 && (
                    <p className="mt-2 text-xs text-slate-400">来源：{[...new Set(word.occurrences.map((item) => item.source_label).filter(Boolean))].join('；')}</p>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={() => speak(word.term, 'us')} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-indigo-600" title="美式发音"><Volume2 size={16} /></button>
                  <button onClick={() => void toggleFavorite(word)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-amber-500" title="收藏"><Star size={16} /></button>
                  <button onClick={() => openEdit(word)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-indigo-600" title="编辑"><Pencil size={16} /></button>
                  <button onClick={() => void removeWord(word)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-red-500" title="删除"><Trash2 size={16} /></button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-500">
                <span className="rounded bg-slate-100 px-2 py-1">状态：{word.status === 'mastered' ? '已掌握' : word.status === 'review' ? '需复习' : word.status === 'learning' ? '学习中' : '未学习'}</span>
                <span className="rounded bg-slate-100 px-2 py-1">掌握度：{word.mastery_level}%</span>
                <span className="rounded bg-slate-100 px-2 py-1">连续答对：{word.consecutive_correct}/3</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}