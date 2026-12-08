import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { MessageCircle, X } from 'lucide-react'
import { api } from '../lib/api'
import type { Course, Lecture } from '../types'
import { ChatPanel } from './ChatPanel'

const STORAGE_KEY = 'chat-course-id'

export function ChatDock() {
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [courses, setCourses] = useState<Course[]>([])
  const [courseId, setCourseId] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    function applyCourse(id: number) {
      setCourseId(id)
      localStorage.setItem(STORAGE_KEY, String(id))
    }
    const courseMatch = location.pathname.match(/\/courses\/(\d+)/)
    const lectureMatch = location.pathname.match(/\/lectures\/(\d+)/)
    if (courseMatch) {
      applyCourse(Number(courseMatch[1]))
    } else if (lectureMatch) {
      api.get<Lecture>(`/api/lectures/${lectureMatch[1]}`)
        .then((lecture) => {
          if (active) applyCourse(lecture.course_id)
        })
        .catch(() => {})
    } else {
      const stored = Number(localStorage.getItem(STORAGE_KEY))
      if (stored) setCourseId(stored)
    }
    return () => {
      active = false
    }
  }, [location.pathname])

  useEffect(() => {
    api.get<Course[]>('/api/courses')
      .then(setCourses)
      .catch(() => setCourses([]))
  }, [])

  useEffect(() => {
    if (courseId == null && courses.length > 0) {
      const stored = Number(localStorage.getItem(STORAGE_KEY))
      const valid = stored && courses.some((course) => course.id === stored)
      setCourseId(valid ? stored : courses[0].id)
    }
  }, [courses, courseId])

  function selectCourse(id: number) {
    setCourseId(id)
    localStorage.setItem(STORAGE_KEY, String(id))
  }

  return (
    <>
      {open && courseId != null && (
        <div className="fixed bottom-20 right-4 z-40 flex h-[65vh] w-[26rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
          <ChatPanel
            courseId={courseId}
            onClose={() => setOpen(false)}
            headerRight={
              courses.length > 1 ? (
                <select
                  value={courseId}
                  onChange={(e) => selectCourse(Number(e.target.value))}
                  className="max-w-[10rem] truncate rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600 outline-none focus:border-indigo-500"
                  aria-label="切换答疑课程"
                >
                  {courses.map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.name}
                    </option>
                  ))}
                </select>
              ) : undefined
            }
          />
        </div>
      )}
      <button
        onClick={() => setOpen((value) => !value)}
        className="fixed bottom-5 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg transition hover:bg-indigo-700"
        aria-label={open ? '收起课程答疑' : '打开课程答疑'}
      >
        {open ? <X size={20} /> : <MessageCircle size={20} />}
      </button>
    </>
  )
}
