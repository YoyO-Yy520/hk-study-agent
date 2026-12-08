import { useEffect, useState } from 'react'
import { BookOpen, BookOpenCheck, Brain, ChevronDown, ChevronRight, GraduationCap, PenLine, Settings } from 'lucide-react'
import { NavLink, useLocation } from 'react-router-dom'
import { api } from '../lib/api'
import type { Course, Lecture } from '../types'
import { WordSelectionPopup } from './WordSelectionPopup'
import { ChatDock } from './ChatDock'

const navItems = [
  { to: '/', label: '课程总览', icon: BookOpen, end: true },
  { to: '/vocabulary', label: '词汇库', icon: BookOpenCheck, end: false },
  { to: '/review', label: '单词复习', icon: Brain, end: false },
  { to: '/spelling', label: '单词拼写', icon: PenLine, end: false },
  { to: '/settings', label: '设置', icon: Settings, end: false },
]

export function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation()
  const [courses, setCourses] = useState<Course[]>([])
  const [lecturesByCourse, setLecturesByCourse] = useState<Record<number, Lecture[]>>({})
  const [expanded, setExpanded] = useState<Record<number, boolean>>({})

  useEffect(() => {
    let active = true
    async function loadSidebar() {
      try {
        const courseData = await api.get<Course[]>('/api/courses')
        if (!active) return
        setCourses(courseData)

        const pairs = await Promise.all(
          courseData.map(async (course) => {
            const lectures = await api.get<Lecture[]>(`/api/courses/${course.id}/lectures`)
            return { courseId: course.id, lectures }
          }),
        )
        if (!active) return

        const map: Record<number, Lecture[]> = {}
        for (const pair of pairs) map[pair.courseId] = pair.lectures
        setLecturesByCourse(map)

        let activeCourseId: number | undefined
        const courseMatch = location.pathname.match(/\/courses\/(\d+)/)
        if (courseMatch) {
          activeCourseId = Number(courseMatch[1])
        } else {
          const lectureMatch = location.pathname.match(/\/lectures\/(\d+)/)
          if (lectureMatch) {
            const lectureId = Number(lectureMatch[1])
            for (const pair of pairs) {
              if (pair.lectures.some((lecture) => lecture.id === lectureId)) {
                activeCourseId = pair.courseId
                break
              }
            }
          }
        }

        if (activeCourseId) {
          setExpanded((prev) => ({ ...prev, [activeCourseId as number]: true }))
        }
      } catch {
        if (active) {
          setCourses([])
          setLecturesByCourse({})
        }
      }
    }
    void loadSidebar()
    return () => {
      active = false
    }
  }, [location.key, location.pathname])

  function toggleCourse(courseId: number) {
    setExpanded((prev) => ({ ...prev, [courseId]: !prev[courseId] }))
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="flex h-16 items-center gap-3 border-b border-slate-200 px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <GraduationCap size={20} />
          </div>
          <div>
            <div className="text-sm font-semibold">港硕教秘</div>
            <div className="text-xs text-slate-500">香港硕士学习助手</div>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto p-3">
          <div className="space-y-1">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                    isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'
                  }`
                }
              >
                <item.icon size={18} />
                {item.label}
              </NavLink>
            ))}
          </div>

          <div className="mb-2 mt-5 flex items-center justify-between px-3">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">课程目录</span>
            <span className="text-xs text-slate-400">{courses.length}</span>
          </div>

          {courses.length === 0 ? (
            <p className="px-3 py-2 text-xs text-slate-400">暂无课程</p>
          ) : (
            <div className="space-y-1">
              {courses.map((course) => {
                const lectures = lecturesByCourse[course.id] || []
                const isExpanded = expanded[course.id] || false
                return (
                  <div key={course.id}>
                    <div className="group flex items-center gap-1 rounded-lg pr-1 hover:bg-slate-100">
                      <NavLink
                        to={`/courses/${course.id}`}
                        className={({ isActive }) =>
                          `min-w-0 flex-1 truncate rounded-lg px-3 py-2 text-sm transition ${
                            isActive ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-slate-600'
                          }`
                        }
                        title={course.name}
                      >
                        {course.name}
                      </NavLink>
                      <button
                        onClick={() => toggleCourse(course.id)}
                        className="flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                        aria-label={isExpanded ? '收起课次' : '展开课次'}
                      >
                        {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      </button>
                    </div>
                    {isExpanded && (
                      <div className="ml-4 border-l border-slate-200 pl-3">
                        {lectures.length === 0 ? (
                          <p className="py-2 text-xs text-slate-400">暂无课次</p>
                        ) : (
                          <div className="space-y-0.5">
                            {lectures.map((lecture) => (
                              <NavLink
                                key={lecture.id}
                                to={`/lectures/${lecture.id}`}
                                className={({ isActive }) =>
                                  `block truncate rounded-lg px-3 py-2 text-xs transition ${
                                    isActive ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-slate-500 hover:bg-slate-100'
                                  }`
                                }
                                title={`第 ${lecture.week_number} 周 · ${lecture.title}`}
                              >
                                第{lecture.week_number}周 · {lecture.title}
                              </NavLink>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </nav>
      </aside>

      <div className="md:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white/90 px-5 backdrop-blur md:hidden">
          <div className="flex items-center gap-2">
            <GraduationCap className="text-indigo-600" size={22} />
            <span className="font-semibold">港硕教秘</span>
          </div>
          <nav className="flex gap-2">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-2 text-sm ${isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600'}`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 lg:px-8">{children}</main>
      </div>
      <WordSelectionPopup />
      <ChatDock />
    </div>
  )
}
