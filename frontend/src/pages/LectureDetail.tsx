import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookOpenCheck, FileText, Mic, Sparkles, Download, Pencil } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import type { Annotation, Asset, Lecture, Module, Transcript, VocabularyWord } from '../types'
import { ModulesPanel } from '../components/ModulesPanel'
import { TranscriptPanel } from '../components/TranscriptPanel'
import { UploadPanel } from '../components/UploadPanel'

const emptyTranscript: Transcript = { exists: false }

export function LectureDetail() {
  const { lectureId } = useParams()
  const id = Number(lectureId)
  const [lecture, setLecture] = useState<Lecture | null>(null)
  const [assets, setAssets] = useState<Asset[]>([])
  const [transcript, setTranscript] = useState<Transcript>(emptyTranscript)
  const [modules, setModules] = useState<Module[]>([])
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [lectureWords, setLectureWords] = useState<VocabularyWord[]>([])
  const [tab, setTab] = useState<'materials' | 'transcript' | 'modules' | 'vocabulary'>('materials')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showLectureEdit, setShowLectureEdit] = useState(false)
  const [editTitle, setEditTitle] = useState('')
  const [editWeekNumber, setEditWeekNumber] = useState(1)
  const [editLectureDate, setEditLectureDate] = useState('')
  const lastStatusRef = useRef<string>('')

  const loadAll = useCallback(async () => {
    if (!id) return
    try {
      const [lectureData, assetData, transcriptData, moduleData, annotationData, vocabularyData] = await Promise.all([
        api.get<Lecture>(`/api/lectures/${id}`),
        api.get<Asset[]>(`/api/lectures/${id}/assets`),
        api.get<Transcript>(`/api/lectures/${id}/transcript`),
        api.get<Module[]>(`/api/lectures/${id}/modules`),
        api.get<Annotation[]>(`/api/lectures/${id}/annotations`),
        api.get<VocabularyWord[]>(`/api/vocabulary?lecture_id=${id}&limit=1000`),
      ])
      setLecture(lectureData)
      setAssets(assetData)
      setTranscript(transcriptData)
      setModules(moduleData)
      setAnnotations(annotationData)
      setLectureWords(vocabularyData)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
    }
  }, [id])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  useEffect(() => {
    if (!transcript.exists) return
    const active = ['queued', 'running', 'loading_model', 'transcribing', 'translating']
    if (!active.includes(transcript.status || '')) return
    const timer = window.setInterval(async () => {
      try {
        const next = await api.get<Transcript>(`/api/lectures/${id}/transcript`)
        setTranscript(next)
        if (next.status === 'completed' || next.status === 'failed') {
          window.clearInterval(timer)
        }
      } catch {
        window.clearInterval(timer)
      }
    }, 1800)
    return () => window.clearInterval(timer)
  }, [transcript.exists, transcript.status, id])

  useEffect(() => {
    if (!transcript.exists || !transcript.status) return
    const previous = lastStatusRef.current
    lastStatusRef.current = transcript.status
    if (!previous || previous === transcript.status) return
    if (transcript.status === 'completed') {
      setNotice('逐字稿和中文翻译已经生成。')
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('港硕教秘', { body: '逐字稿和中文翻译已经生成。' })
      }
    } else if (transcript.status === 'failed') {
      setNotice('逐字稿转写失败，请重试。')
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('港硕教秘', { body: '逐字稿转写失败，请重试。' })
      }
    } else if (transcript.status === 'cancelled') {
      setNotice('当前转写已终止。')
    }
  }, [transcript.status, transcript.exists])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 8000)
    return () => window.clearTimeout(timer)
  }, [notice])

  function openLectureEdit() {
    if (!lecture) return
    setEditTitle(lecture.title)
    setEditWeekNumber(lecture.week_number)
    setEditLectureDate(lecture.lecture_date)
    setShowLectureEdit(true)
  }

  async function saveLecture(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    try {
      await api.patch(`/api/lectures/${id}`, {
        title: editTitle,
        week_number: editWeekNumber,
        lecture_date: editLectureDate,
      })
      setShowLectureEdit(false)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    }
  }

  async function startTranscription() {
    await api.post(`/api/lectures/${id}/transcribe`)
    const next = await api.get<Transcript>(`/api/lectures/${id}/transcript`)
    setTranscript(next)
  }

  async function translateTranscript() {
    await api.post(`/api/lectures/${id}/translate`)
    const next = await api.get<Transcript>(`/api/lectures/${id}/transcript`)
    setTranscript(next)
  }

  async function cancelTranscription() {
    await api.post(`/api/lectures/${id}/transcribe/cancel`)
    const next = await api.get<Transcript>(`/api/lectures/${id}/transcript`)
    setTranscript(next)
  }

  async function calibrate() {
    await api.post(`/api/lectures/${id}/calibrate`)
    setModules(await api.get<Module[]>(`/api/lectures/${id}/modules`))
  }

  async function generateModule(type: string, force = false) {
    await api.post(`/api/lectures/${id}/modules/${type}/generate`, { force })
  }

  async function addAnnotation(quote: string, note: string) {
    await api.post(`/api/lectures/${id}/annotations`, { quote, note, target_type: 'transcript' })
    setAnnotations(await api.get<Annotation[]>(`/api/lectures/${id}/annotations`))
  }

  async function deleteAnnotation(annotationId: number) {
    await api.delete(`/api/annotations/${annotationId}`)
    setAnnotations(await api.get<Annotation[]>(`/api/lectures/${id}/annotations`))
  }

  async function renameSpeaker(speakerMap: Record<string, string>) {
    await api.patch(`/api/lectures/${id}/transcript`, { speaker_map: speakerMap })
  }

  if (!lecture) return <div className="py-12 text-center text-sm text-slate-500">加载中...</div>

  const tabs = [
    { key: 'materials' as const, label: '资料', icon: FileText },
    { key: 'transcript' as const, label: '逐字稿', icon: Mic },
    { key: 'modules' as const, label: '复盘模块', icon: Sparkles },
    { key: 'vocabulary' as const, label: '本课词汇', icon: BookOpenCheck },
  ]

  return (
    <div>
      <Link to={`/courses/${lecture.course_id}`} className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-indigo-600">
        <ArrowLeft size={16} />
        返回课程
      </Link>
      {notice && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500">第 {lecture.week_number} 周 · {lecture.lecture_date || '未设置日期'}</p>
          <h1 className="mt-1 text-2xl font-semibold">{lecture.title}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={openLectureEdit} className="flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50">
            <Pencil size={16} />
            编辑课次
          </button>
          <a href={`/api/lectures/${id}/export?format=docx`} className="flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50">
            <Download size={16} />
            Word
          </a>
          <a href={`/api/lectures/${id}/export?format=pdf`} className="flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50">
            <Download size={16} />
            PDF
          </a>
        </div>
      </div>

      {showLectureEdit && (
        <div className="mb-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-base font-semibold">编辑课次信息</h2>
          <form onSubmit={saveLecture} className="space-y-4">
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">课次标题</span>
              <input
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">周数</span>
                <input
                  type="number"
                  min={1}
                  value={editWeekNumber}
                  onChange={(e) => setEditWeekNumber(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">上课日期</span>
                <input
                  type="date"
                  value={editLectureDate}
                  onChange={(e) => setEditLectureDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowLectureEdit(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm">
                取消
              </button>
              <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
                保存修改
              </button>
            </div>
          </form>
        </div>
      )}
      {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <div className="mb-5 flex gap-2 border-b border-slate-200">
        {tabs.map((item) => (
          <button
            key={item.key}
            onClick={() => setTab(item.key)}
            className={`flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition ${
              tab === item.key ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <item.icon size={16} />
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'materials' && <UploadPanel lectureId={id} assets={assets} onChanged={loadAll} />}
      {tab === 'transcript' && (
        <TranscriptPanel
          transcript={transcript}
          annotations={annotations}
          onRefresh={loadAll}
          onAddAnnotation={addAnnotation}
          onDeleteAnnotation={deleteAnnotation}
          onRenameSpeaker={renameSpeaker}
          onTranscribe={startTranscription}
          onTranslate={translateTranscript}
          onCancel={cancelTranscription}
        />
      )}
      {tab === 'modules' && <ModulesPanel modules={modules} onGenerate={generateModule} onCalibrate={calibrate} onRefresh={loadAll} />}
      {tab === 'vocabulary' && (
        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-800">本课词汇</h2>
              <p className="mt-1 text-sm text-slate-500">共 {lectureWords.length} 个单词、短语和术语</p>
            </div>
            <div className="flex gap-2">
              <Link to={`/vocabulary?lecture=${id}`} className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50">
                管理词汇
              </Link>
              <Link to={`/review?lecture=${id}`} className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700">
                <BookOpenCheck size={16} />
                开始复习
              </Link>
            </div>
          </div>
          {lectureWords.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">
              本课还没有词汇。完成转写后会自动提取。
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {lectureWords.map((word) => (
                <div key={word.id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-slate-900">{word.term}</h3>
                      <p className="mt-1 text-sm text-slate-600">{word.meaning_zh || word.meaning_en || '暂无释义'}</p>
                    </div>
                    <span className="rounded bg-slate-100 px-2 py-1 text-xs text-slate-500">重点 {word.importance}</span>
                  </div>
                  {word.frequency > 1 && <p className="mt-2 text-xs text-emerald-600">重复出现 {word.frequency} 次</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

