import { useEffect, useState } from 'react'
import { Plus, BookOpen, CalendarDays } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import type { Course } from '../types'

export function Dashboard() {
  const [courses, setCourses] = useState<Course[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')

  async function load() {
    try {
      setCourses(await api.get<Course[]>('/api/courses'))
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  async function createCourse(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    try {
      await api.post('/api/courses', { name, code, description })
      setName('')
      setCode('')
      setDescription('')
      setShowForm(false)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建失败')
    }
  }

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">我的课程</h1>
          <p className="mt-1 text-sm text-slate-500">按课程整理课堂录音、课件、逐字稿与复习材料</p>
        </div>
        <button
          onClick={() => setShowForm(true)}
          className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700"
        >
          <Plus size={18} />
          新建课程
        </button>
      </div>

      {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {showForm && (
        <div className="mb-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-base font-semibold">新建课程</h2>
          <form onSubmit={createCourse} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">课程名称</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  placeholder="例如：应用心理学研究方法"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">课程代码</span>
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  placeholder="例如：PSY501"
                />
              </label>
            </div>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">课程说明</span>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                className="w-full resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                placeholder="可选"
              />
            </label>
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

      {loading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">加载中...</div>
      ) : courses.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-12 text-center">
          <BookOpen className="mx-auto mb-3 text-slate-300" size={36} />
          <p className="text-sm text-slate-500">还没有课程，先新建一门课开始整理吧。</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {courses.map((course) => (
            <Link
              key={course.id}
              to={`/courses/${course.id}`}
              className="group rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-200 hover:shadow"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-slate-900 group-hover:text-indigo-700">{course.name}</h2>
                  <p className="mt-1 text-xs text-slate-500">{course.code || '未设置课程代码'}</p>
                </div>
                <CalendarDays className="text-slate-300 group-hover:text-indigo-500" size={20} />
              </div>
              <p className="mt-4 line-clamp-2 text-sm text-slate-500">{course.description || '暂无课程说明'}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
