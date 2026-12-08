import { HashRouter, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { CourseDetail } from './pages/CourseDetail'
import { Dashboard } from './pages/Dashboard'
import { LectureDetail } from './pages/LectureDetail'
import { SettingsPage } from './pages/Settings'
import { VocabularyPage } from './pages/VocabularyPage'
import { ReviewPage } from './pages/ReviewPage'
import { SpellingPage } from './pages/SpellingPage'

export default function App() {
  return (
    <HashRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/courses/:courseId" element={<CourseDetail />} />
          <Route path="/lectures/:lectureId" element={<LectureDetail />} />
          <Route path="/vocabulary" element={<VocabularyPage />} />
          <Route path="/review" element={<ReviewPage />} />
          <Route path="/spelling" element={<SpellingPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </Layout>
    </HashRouter>
  )
}
