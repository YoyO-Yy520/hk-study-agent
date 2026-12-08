export function normalizeAnswer(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff\s-]/g, '').replace(/\s+/g, ' ')
}

export function speak(term: string) {
  if (!('speechSynthesis' in window)) return
  const utterance = new SpeechSynthesisUtterance(term)
  utterance.lang = 'en-US'
  window.speechSynthesis.speak(utterance)
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function maskExample(term: string, example: string): string | null {
  const sentence = example.trim()
  if (!sentence || !term.trim()) return null
  const words = term.trim().split(/\s+/).map(escapeRegExp)
  const full = new RegExp(`\\b${words.join('[a-z]*\\s+')}[a-z]*`, 'gi')
  const fullMasked = sentence.replace(full, '____')
  if (fullMasked !== sentence) return fullMasked
  const last = new RegExp(`\\b${words[words.length - 1]}[a-z]*`, 'gi')
  const lastMasked = sentence.replace(last, '____')
  if (lastMasked !== sentence) return lastMasked
  return null
}
