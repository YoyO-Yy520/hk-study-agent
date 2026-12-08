export interface Course {
  id: number
  name: string
  code: string
  description: string
  created_at: string
  updated_at: string
}

export interface Lecture {
  id: number
  course_id: number
  title: string
  week_number: number
  lecture_date: string
  created_at: string
  updated_at: string
}

export interface Asset {
  id: number
  lecture_id: number
  original_name: string
  mime_type: string
  kind: 'audio' | 'image' | 'document' | 'reference'
  size_bytes: number
  sort_order: number
  status: string
  created_at: string
}

export interface Transcript {
  exists: boolean
  id?: number
  lecture_id?: number
  original_text?: string
  translated_text?: string
  segments?: Array<{ start: number; end: number; speaker: string; text: string }>
  speaker_map?: Record<string, string>
  status?: string
  progress?: number
  error?: string
  updated_at?: string
}

export interface Module {
  id: number
  lecture_id: number
  module_type: string
  title: string
  content: string
  sources: Array<{ type?: string; title?: string; url?: string }>
  status: string
  error: string
  updated_at: string
}

export interface ModuleHighlight {
  id: number
  module_id: number
  quote: string
  color: string
  start_offset: number
  end_offset: number
  created_at: string
}

export interface Annotation {
  id: number
  lecture_id: number
  target_type: string
  quote: string
  note: string
  color: string
  start_offset: number
  end_offset: number
  created_at: string
}

export interface ChatMessage {
  id: number
  course_id: number
  role: 'user' | 'assistant'
  content: string
  sources: Array<{ type?: string; title?: string; url?: string }>
  created_at: string
}

export interface Settings {
  openai_api_key: string
  openai_base_url: string
  openai_model: string
  chat_model: string
  whisper_model: string
  whisper_language: string
  enable_web_search: boolean
  hf_token: string
}

export interface VocabularyOccurrence {
  id: number
  lecture_id: number
  context: string
  source_label: string
}

export interface VocabularyWord {
  id: number
  term: string
  normalized_term: string
  term_type: string
  part_of_speech: string
  phonetic_us: string
  phonetic_uk: string
  meaning_zh: string
  meaning_en: string
  example_sentence: string
  importance: number
  frequency: number
  source_type: string
  status: string
  mastery_level: number
  consecutive_correct: number
  favorite: boolean
  ignored: boolean
  next_review_at?: string | null
  last_reviewed_at?: string | null
  occurrences: VocabularyOccurrence[]
  created_at: string
  updated_at: string
}
