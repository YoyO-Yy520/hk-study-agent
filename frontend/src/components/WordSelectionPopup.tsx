import { useEffect, useRef, useState } from 'react'
import { BookPlus, CheckCircle2, Highlighter, Loader2, X } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { collectTextNodes, locateOffset } from '../lib/textRanges'
import type { ModuleHighlight, VocabularyWord } from '../types'

type SelectionCue = {
  text: string
  x: number
  y: number
  moduleId?: number
  canAddWord: boolean
}

type CloudSnapshot = {
  words?: VocabularyWord[]
  recent_reviews?: unknown[]
}

function normalizeTerm(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff\s\-']/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function cleanSelection(value: string) {
  return value
    .trim()
    .replace(/^[^A-Za-z]+/, '')
    .replace(/[^A-Za-z0-9)'’.]+$/, '')
    .replace(/\s+/g, ' ')
}

function isEnglishTerm(value: string) {
  return (
    value.length >= 2
    && value.length <= 80
    && /[A-Za-z]/.test(value)
    && /^[A-Za-z][A-Za-z0-9'’\-\s/&.]*$/.test(value)
  )
}

function isInsideEditable(node: Node | null) {
  const element = node instanceof Element ? node : node?.parentElement
  if (!element) return false
  if (element.closest('[data-word-selection-popup]')) return true
  return Boolean(
    element.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'),
  )
}

function findModuleId(node: Node | null) {
  const element = node instanceof Element ? node : node?.parentElement
  const moduleElement = element?.closest<HTMLElement>('[data-module-id]')
  const value = Number(moduleElement?.dataset.moduleId || 0)
  return value || undefined
}

function getSelectionOffsets(moduleId: number): { start: number; end: number } | undefined {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return undefined
  const range = selection.getRangeAt(0)
  const content = document.querySelector<HTMLElement>(`[data-module-content="${moduleId}"]`)
  if (!content) return undefined
  const { nodes } = collectTextNodes(content)
  if (!nodes.length) return undefined
  const start = locateOffset(nodes, range.startContainer, range.startOffset)
  const end = locateOffset(nodes, range.endContainer, range.endOffset)
  if (start === null || end === null) return undefined
  const from = Math.min(start, end)
  const to = Math.max(start, end)
  return to > from ? { start: from, end: to } : undefined
}

async function loadCloudSnapshot(url: string, anonKey: string, userKey: string): Promise<CloudSnapshot> {
  const params = new URLSearchParams({ user_key: `eq.${userKey}`, select: 'payload' })
  const response = await fetch(`${url}/rest/v1/vocabulary_snapshots?${params.toString()}`, {
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      'x-user-key': userKey,
    },
  })
  if (!response.ok) throw new Error(`云端词库读取失败：${response.status}`)
  const rows = await response.json()
  return rows?.[0]?.payload || {}
}

async function saveCloudSnapshot(
  url: string,
  anonKey: string,
  userKey: string,
  snapshot: CloudSnapshot,
) {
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
      payload: {
        version: 1,
        generated_at: new Date().toISOString(),
        words: snapshot.words || [],
        recent_reviews: snapshot.recent_reviews || [],
      },
    }),
  })
  if (!response.ok) throw new Error(`云端词库保存失败：${response.status}`)
}

export function WordSelectionPopup() {
  const [searchParams] = useSearchParams()
  const [cue, setCue] = useState<SelectionCue | null>(null)
  const [open, setOpen] = useState(false)
  const [term, setTerm] = useState('')
  const [meaningZh, setMeaningZh] = useState('')
  const [meaningEn, setMeaningEn] = useState('')
  const [saving, setSaving] = useState(false)
  const [highlighting, setHighlighting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const selectionTimer = useRef<number | null>(null)

  const cloudUrl = import.meta.env.VITE_SUPABASE_URL || ''
  const cloudAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || ''
  const cloudKey = searchParams.get('key') || localStorage.getItem('vocab_cloud_key') || ''
  const cloudConfigured = Boolean(cloudUrl && cloudAnonKey && cloudKey)
  const preferCloud = !['localhost', '127.0.0.1'].includes(window.location.hostname)

  useEffect(() => {
    function scheduleSelectionCheck() {
      if (selectionTimer.current) window.clearTimeout(selectionTimer.current)
      selectionTimer.current = window.setTimeout(() => {
        const selection = window.getSelection()
        if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
          if (!open) setCue(null)
          return
        }
        if (isInsideEditable(selection.anchorNode) || isInsideEditable(selection.focusNode)) {
          if (!open) setCue(null)
          return
        }

        const rawText = selection.toString().trim().replace(/\s+/g, ' ')
        const cleanedText = cleanSelection(rawText)
        const canAddWord = isEnglishTerm(cleanedText)
        const moduleId = findModuleId(selection.anchorNode) || findModuleId(selection.focusNode)
        if (!moduleId && !canAddWord) {
          if (!open) setCue(null)
          return
        }
        if (!rawText || rawText.length > 300) {
          if (!open) setCue(null)
          return
        }

        const rect = selection.getRangeAt(0).getBoundingClientRect()
        if (!rect.width && !rect.height) return
        setCue({
          text: moduleId ? rawText : cleanedText,
          moduleId,
          canAddWord,
          x: Math.min(window.innerWidth - 72, Math.max(72, rect.left + rect.width / 2)),
          y: Math.max(56, rect.top - 44),
        })
      }, 0)
    }

    function clearCue() {
      if (!open) setCue(null)
    }

    document.addEventListener('mouseup', scheduleSelectionCheck)
    document.addEventListener('keyup', scheduleSelectionCheck)
    document.addEventListener('touchend', scheduleSelectionCheck)
    document.addEventListener('selectionchange', scheduleSelectionCheck)
    window.addEventListener('scroll', clearCue, true)
    return () => {
      if (selectionTimer.current) window.clearTimeout(selectionTimer.current)
      document.removeEventListener('mouseup', scheduleSelectionCheck)
      document.removeEventListener('keyup', scheduleSelectionCheck)
      document.removeEventListener('touchend', scheduleSelectionCheck)
      document.removeEventListener('selectionchange', scheduleSelectionCheck)
      window.removeEventListener('scroll', clearCue, true)
    }
  }, [open])

  async function highlightSelection() {
    if (!cue?.moduleId || highlighting) return
    setHighlighting(true)
    try {
      const offsets = getSelectionOffsets(cue.moduleId)
      const highlight = await api.post<ModuleHighlight>(`/api/modules/${cue.moduleId}/highlights`, {
        quote: cue.text,
        color: 'yellow',
        start_offset: offsets?.start ?? 0,
        end_offset: offsets?.end ?? 0,
      })
      window.dispatchEvent(new CustomEvent('module-highlight-added', {
        detail: { moduleId: cue.moduleId, highlight },
      }))
      window.getSelection()?.removeAllRanges()
      setCue(null)
    } catch (err) {
      console.error(err)
    } finally {
      setHighlighting(false)
    }
  }

  function openDialog() {
    if (!cue) return
    setTerm(cue.text)
    setMeaningZh('')
    setMeaningEn('')
    setMessage('')
    setError('')
    setOpen(true)
    setCue(null)
    window.getSelection()?.removeAllRanges()
  }

  function closeDialog() {
    if (saving) return
    setOpen(false)
    setMessage('')
    setError('')
  }

  async function addToLocalWordbook(cleanedTerm: string) {
    const created = await api.post<VocabularyWord>('/api/vocabulary', {
      term: cleanedTerm,
      term_type: cleanedTerm.includes(' ') ? 'phrase' : 'word',
      meaning_zh: meaningZh.trim(),
      meaning_en: meaningEn.trim(),
      source_type: 'manual',
      importance: 5,
    })
    const updates: Record<string, string | boolean> = { favorite: true }
    if (meaningZh.trim()) updates.meaning_zh = meaningZh.trim()
    if (meaningEn.trim()) updates.meaning_en = meaningEn.trim()
    await api.patch(`/api/vocabulary/${created.id}`, updates)
    void api.post('/api/cloud-sync/push').catch(() => undefined)
  }

  async function addToCloudWordbook(cleanedTerm: string) {
    const snapshot = await loadCloudSnapshot(cloudUrl, cloudAnonKey, cloudKey)
    const words = snapshot.words || []
    const normalized = normalizeTerm(cleanedTerm)
    const now = new Date().toISOString()
    const existing = words.find((word) => word.normalized_term === normalized)

    const nextWords = existing
      ? words.map((word) => (
        word.id === existing.id
          ? {
            ...word,
            meaning_zh: meaningZh.trim() || word.meaning_zh,
            meaning_en: meaningEn.trim() || word.meaning_en,
            favorite: true,
            updated_at: now,
          }
          : word
      ))
      : [
        ...words,
        {
          id: Math.max(0, ...words.map((word) => word.id)) + 1,
          term: cleanedTerm,
          normalized_term: normalized,
          term_type: cleanedTerm.includes(' ') ? 'phrase' : 'word',
          part_of_speech: '',
          phonetic_us: '',
          phonetic_uk: '',
          meaning_zh: meaningZh.trim(),
          meaning_en: meaningEn.trim(),
          example_sentence: '',
          importance: 5,
          frequency: 1,
          source_type: 'manual',
          status: 'new',
          mastery_level: 0,
          consecutive_correct: 0,
          favorite: true,
          ignored: false,
          next_review_at: null,
          last_reviewed_at: null,
          occurrences: [],
          created_at: now,
          updated_at: now,
        } satisfies VocabularyWord,
      ]

    await saveCloudSnapshot(cloudUrl, cloudAnonKey, cloudKey, { ...snapshot, words: nextWords })
  }

  async function addWord() {
    const cleanedTerm = cleanSelection(term)
    if (!isEnglishTerm(cleanedTerm)) {
      setError('请选择或输入一个英文单词或短语。')
      return
    }

    setSaving(true)
    setError('')
    try {
      if (preferCloud && cloudConfigured) {
        await addToCloudWordbook(cleanedTerm)
      } else {
        try {
          await addToLocalWordbook(cleanedTerm)
        } catch (localError) {
          if (!cloudConfigured) throw localError
          await addToCloudWordbook(cleanedTerm)
        }
      }

      setMessage('已加入词库')
      window.setTimeout(() => {
        setOpen(false)
        setMessage('')
        setTerm('')
        setMeaningZh('')
        setMeaningEn('')
      }, 700)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加入词库失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {cue && !open && (
        <div
          data-word-selection-popup
          onMouseDown={(event) => event.preventDefault()}
          style={{ left: cue.x, top: cue.y }}
          className="fixed z-[70] flex -translate-x-1/2 items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
        >
          {cue.moduleId && (
            <button
              onClick={() => void highlightSelection()}
              disabled={highlighting}
              className="flex items-center gap-1.5 rounded-md bg-amber-100 px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-200 disabled:opacity-40"
            >
              <Highlighter size={14} />
              {highlighting ? '高亮中...' : '高亮'}
            </button>
          )}
          {cue.canAddWord && (
            <button
              onClick={openDialog}
              className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
            >
              <BookPlus size={14} />
              加入词库
            </button>
          )}
        </div>
      )}

      {open && (
        <div data-word-selection-popup className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/45 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">加入词库</h2>
                <p className="mt-1 text-xs text-slate-500">可补充释义，也可以直接保存</p>
              </div>
              <button onClick={closeDialog} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="关闭">
                <X size={18} />
              </button>
            </div>

            <div className="mt-5 space-y-3">
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">单词或短语</span>
                <input
                  value={term}
                  onChange={(event) => setTerm(event.target.value)}
                  autoFocus
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">中文释义</span>
                <input
                  value={meaningZh}
                  onChange={(event) => setMeaningZh(event.target.value)}
                  placeholder="可选"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">英文释义</span>
                <input
                  value={meaningEn}
                  onChange={(event) => setMeaningEn(event.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </label>
            </div>

            {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
            {message && (
              <p className="mt-3 flex items-center gap-2 text-sm text-emerald-700">
                <CheckCircle2 size={16} />
                {message}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button onClick={closeDialog} disabled={saving} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-40">取消</button>
              <button onClick={() => void addWord()} disabled={saving || !term.trim()} className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-40">
                {saving && <Loader2 size={15} className="animate-spin" />}
                {saving ? '加入中...' : '加入词库'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
