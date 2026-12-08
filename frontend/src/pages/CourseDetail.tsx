import { useEffect, useState } from 'react'
import { ArrowLeft, Plus, FileText, Pencil } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import type { Course, Lecture } from '../types'
import { ChatPanel } from '../components/ChatPanel'

export function CourseDetail() {
  const { courseId } = useParams()
  const navigate = useNavigate()
  const [course, setCourse] = useState<Course | null>(null)
  const [lectures, setLectures] = useState<Lecture[]>([])
  const [showForm, setShowForm] = useState(false)
  const [showEdit, setShowEdit] = useState(false)
  const [editName, setEditName] = useState('')
  const [editCode, setEditCode] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [title, setTitle] = useState('')
  const [weekNumber, setWeekNumber] = useState(1)
  const [lectureDate, setLectureDate] = useState('')
  const [error, setError] = useState('')

  async function load() {
    if (!courseId) return
    try {
      const [courseData, lectureData] = await Promise.all([
        api.get<Course>(`/api/courses/${courseId}`),
        api.get<Lecture[]>(`/api/courses/${courseId}/lectures`),
      ])
      setCourse(courseData)
      setLectures(lectureData)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
    }
  }

  useEffect(() => {
    void load()
  }, [courseId])

  function openEdit() {
    if (!course) return
    setEditName(course.name)
    setEditCode(course.code)
    setEditDescription(course.description)
    setShowEdit(true)
  }

  async function saveCourse(e: React.FormEvent) {
    e.preventDefault()
    if (!courseId) return
    setError('')
    try {
      await api.patch(`/api/courses/${courseId}`, {
        name: editName,
        code: editCode,
        description: editDescription,
      })
      setShowEdit(false)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    }
  }

  async function createLecture(e: React.FormEvent) {
    e.preventDefault()
    if (!courseId) return
    setError('')
    try {
      const lecture = await api.post<Lecture>(`/api/courses/${courseId}/lectures`, {
        title,
        week_number: weekNumber,
        lecture_date: lectureDate,
      })
      setTitle('')
      setLectureDate('')
      setWeekNumber((n) => n + 1)
      setShowForm(false)
      await load()
      navigate(`/lectures/${lecture.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建失败')
    }
  }

  if (!course) return <div className="py-12 text-center text-sm text-slate-500">加载中...</div>

  return (
    <div>
      <Link to="/" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-indigo-600">
        <ArrowLeft size={16} />
        返回课程
      </Link>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{course.name}</h1>
          <p className="mt-1 text-sm text-slate-500">{course.code || '未设置课程代码'}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={openEdit}
            className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Pencil size={16} />
            编辑课程
          </button>
          <button
            onClick={() => setShowForm(true)}
            className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <Plus size={18} />
            新建课次
          </button>
        </div>
      </div>

      {showEdit && (
        <div className="mb-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-base font-semibold">编辑课程信息</h2>
          <form onSubmit={saveCourse} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">课程名称</span>
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">课程代码</span>
                <input
                  value={editCode}
                  onChange={(e) => setEditCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </label>
            </div>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">课程说明</span>
              <textarea
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                rows={3}
                className="w-full resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowEdit(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm">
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

      {showForm && (
        <div className="mb-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-base font-semibold">新建课次</h2>
          <form onSubmit={createLecture} className="space-y-4">
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">课次标题</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                placeholder="例如：第一周：研究设计与伦理"
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">周数</span>
                <input
                  type="number"
                  min={1}
                  value={weekNumber}
                  onChange={(e) => setWeekNumber(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">上课日期</span>
                <input
                  type="date"
                  value={lectureDate}
                  onChange={(e) => setLectureDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm">
                取消
              </button>
              <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
                创建
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
        <div>
          {lectures.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-12 text-center">
              <FileText className="mx-auto mb-3 text-slate-300" size={36} />
              <p className="text-sm text-slate-500">还没有课次，先创建第一次课，然后就能上传资料。</p>
              <button onClick={() => setShowForm(true)} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
                <Plus size={18} />
                新建第一课次
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {lectures.map((lecture) => (
                <Link
                  key={lecture.id}
                  to={`/lectures/${lecture.id}`}
                  className="flex items-center gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm transition hover:border-indigo-200 hover:shadow"
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-indigo-50 text-sm font-semibold text-indigo-700">
                    第{lecture.week_number}周
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-medium text-slate-900">{lecture.title}</h3>
                    <p className="mt-1 text-xs text-slate-500">{lecture.lecture_date || '未设置日期'}</p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
        <div className="h-[calc(100vh-11rem)]">
          <ChatPanel courseId={Number(courseId)} />
        </div>
      </div>
    </div>
  )
}
