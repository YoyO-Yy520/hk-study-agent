import { useMemo, useState } from 'react'
import { CheckCircle2, XCircle, RotateCcw, ChevronRight, BookOpenCheck } from 'lucide-react'
import type { Module } from '../types'

interface QuizQuestion {
  type?: 'choice' | 'qa'
  question_kind?: 'choice' | 'short_answer' | 'case_analysis' | 'essay'
  question?: string
  question_en?: string
  question_zh?: string
  options?: string[]
  options_zh?: string[]
  correct_index?: number
  answer?: string
  answer_en?: string
  answer_zh?: string
  life_examples?: Array<{
    example_en?: string
    example_zh?: string
  }>
  explanation?: string
  explanation_en?: string
  explanation_zh?: string
  source?: string
}

function getQuestionKind(question: QuizQuestion) {
  if (question.type !== 'qa') return 'choice'
  return question.question_kind || 'short_answer'
}

function kindLabel(kind: ReturnType<typeof getQuestionKind>) {
  if (kind === 'choice') return 'Multiple Choice / 选择题'
  if (kind === 'essay') return 'Essay / 论述题'
  if (kind === 'case_analysis') return 'Case Analysis / 案例分析'
  return 'Short Answer / 简答题'
}

function parseQuestions(module: Module): QuizQuestion[] {
  try {
    const data = JSON.parse(module.content)
    const list = Array.isArray(data) ? data : Array.isArray(data?.questions) ? data.questions : []
    return list.filter((item: unknown) => item && typeof item === 'object')
  } catch {
    return []
  }
}

export function InteractiveQuiz({ module }: { module: Module }) {
  const questions = useMemo(() => parseQuestions(module), [module])
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [textAnswer, setTextAnswer] = useState('')
  const [revealed, setRevealed] = useState(false)
  const [score, setScore] = useState(0)
  const [answerLog, setAnswerLog] = useState<Record<number, boolean>>({})
  const [finished, setFinished] = useState(false)

  if (!questions.length) {
    return <div className="rounded-lg bg-slate-50 p-5 text-sm text-slate-500">互动问答内容格式不正确，请重新生成。</div>
  }

  const question = questions[index]
  const isChoice = question.type !== 'qa'
  const questionKind = getQuestionKind(question)
  const questionEn = question.question_en || question.question || 'Question not provided'
  const questionZh = question.question_zh || ''
  const answerEn = question.answer_en || question.answer || ''
  const answerZh = question.answer_zh || ''
  const explanationEn = question.explanation_en || question.explanation || ''
  const explanationZh = question.explanation_zh || ''
  const answered = revealed
  const isCorrect = answerLog[index] === true

  function submitChoice() {
    if (selected === null || answered) return
    const correct = selected === (question.correct_index ?? -1)
    setAnswerLog((prev) => ({ ...prev, [index]: correct }))
    if (correct) setScore((value) => value + 1)
    setRevealed(true)
  }

  function revealQa() {
    if (answered) return
    setRevealed(true)
  }

  function markQa(correct: boolean) {
    if (!answered || answerLog[index] !== undefined) return
    setAnswerLog((prev) => ({ ...prev, [index]: correct }))
    if (correct) setScore((value) => value + 1)
  }

  function next() {
    if (index + 1 >= questions.length) {
      setFinished(true)
      return
    }
    setIndex((value) => value + 1)
    setSelected(null)
    setTextAnswer('')
    setRevealed(false)
  }

  function restart() {
    setIndex(0)
    setSelected(null)
    setTextAnswer('')
    setRevealed(false)
    setScore(0)
    setAnswerLog({})
    setFinished(false)
  }

  if (finished) {
    return (
      <div className="rounded-lg bg-slate-50 p-6 text-center">
        <BookOpenCheck className="mx-auto mb-3 text-indigo-600" size={36} />
        <h3 className="text-lg font-semibold">练习完成</h3>
        <p className="mt-2 text-sm text-slate-600">
          已掌握 {score}/{questions.length} 题
        </p>
        <div className="mx-auto mt-4 h-2 max-w-sm overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full bg-indigo-500 transition-all"
            style={{ width: `${Math.round((score / Math.max(questions.length, 1)) * 100)}%` }}
          />
        </div>
        <button onClick={restart} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
          <RotateCcw size={15} />
          重新练习
        </button>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between text-sm text-slate-500">
        <span>
          第 {index + 1} / {questions.length} 题
        </span>
        <span>{score} 分</span>
      </div>
      <div className="mb-5 h-2 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full bg-indigo-500 transition-all" style={{ width: `${((index + (answered ? 1 : 0)) / questions.length) * 100}%` }} />
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <span className="mb-2 inline-block rounded bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
          {kindLabel(questionKind)}
        </span>
        <h3 className="text-base font-semibold leading-7 text-slate-900">{questionEn}</h3>
        {questionZh && <p className="mt-2 text-sm leading-6 text-slate-500">{questionZh}</p>}

        {isChoice ? (
          <div className="mt-4 space-y-2">
            {(question.options || []).map((option, optionIndex) => {
              const isSelected = selected === optionIndex
              let stateClass = 'border-slate-200 hover:border-indigo-300'
              if (answered) {
                if (optionIndex === question.correct_index) stateClass = 'border-emerald-400 bg-emerald-50'
                else if (isSelected) stateClass = 'border-red-300 bg-red-50'
                else stateClass = 'border-slate-200 opacity-60'
              } else if (isSelected) {
                stateClass = 'border-indigo-400 bg-indigo-50'
              }
              return (
                <button
                  key={optionIndex}
                  disabled={answered}
                  onClick={() => setSelected(optionIndex)}
                  className={`flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-left text-sm text-slate-700 transition disabled:cursor-default ${stateClass}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block">{option}</span>
                    {question.options_zh?.[optionIndex] && (
                      <span className="mt-1 block text-xs text-slate-500">{question.options_zh[optionIndex]}</span>
                    )}
                  </span>
                  {answered && optionIndex === question.correct_index && <CheckCircle2 size={16} className="ml-auto text-emerald-600" />}
                  {answered && optionIndex === selected && optionIndex !== question.correct_index && <XCircle size={16} className="ml-auto text-red-500" />}
                </button>
              )
            })}
          </div>
        ) : (
          <textarea
            value={textAnswer}
            onChange={(e) => setTextAnswer(e.target.value)}
            rows={questionKind === 'essay' ? 8 : 5}
            placeholder={questionKind === 'essay' ? 'Write your essay answer in English' : 'Write your answer in English'}
            disabled={answered}
            className="mt-4 w-full resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
        )}
        {!isChoice && (
          <p className="mt-2 text-xs text-slate-500">
            Exam answer language: English
            {questionKind === 'essay' && ' · Use simple everyday English, short sentences, and concrete real-life examples.'}
          </p>
        )}

        {!answered && isChoice && (
          <button
            onClick={submitChoice}
            disabled={selected === null}
            className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40 hover:bg-indigo-700"
          >
            提交答案
          </button>
        )}
        {!answered && !isChoice && (
          <button
            onClick={revealQa}
            disabled={!textAnswer.trim()}
            className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40 hover:bg-indigo-700"
          >
            查看参考答案
          </button>
        )}

        {answered && (
          <div className="mt-4 space-y-3">
            {isChoice && (
              <p className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${isCorrect ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'}`}>
                {isCorrect ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> : <XCircle size={16} className="mt-0.5 shrink-0" />}
                {isCorrect
                  ? 'Correct / 回答正确'
                  : `Correct answer / 正确答案：${String.fromCharCode(65 + (question.correct_index ?? 0))}. ${question.options?.[question.correct_index ?? 0] || ''}`}
              </p>
            )}
            {!isChoice && (
              <div className="flex items-center gap-2">
                <button onClick={() => markQa(true)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700">
                  我答对了
                </button>
                <button onClick={() => markQa(false)} className="rounded-lg bg-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-300">
                  我答错了
                </button>
              </div>
            )}
            {!isChoice && answerEn && (
              <div className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-700">
                <p className="font-medium text-slate-900">Reference Answer (English)</p>
                <p className="mt-2 whitespace-pre-wrap leading-6">{answerEn}</p>
                <p className="mt-4 font-medium text-slate-900">参考答案中文翻译</p>
                <p className="mt-2 whitespace-pre-wrap leading-6 text-slate-600">
                  {answerZh || '中文翻译缺失，请点击模块顶部的“检查/修复”重新生成。'}
                </p>
              </div>
            )}
            {(question.life_examples || []).length > 0 && (
              <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900">
                <p className="font-medium">Real-life Examples / 生活例子</p>
                {(question.life_examples || []).map((example, exampleIndex) => (
                  <div key={exampleIndex} className="rounded-md bg-white/70 px-3 py-2">
                    <p className="leading-6">{example.example_en}</p>
                    {example.example_zh && <p className="mt-1 leading-6 text-amber-800/80">{example.example_zh}</p>}
                  </div>
                ))}
              </div>
            )}
            {explanationEn && <p className="whitespace-pre-wrap text-sm leading-6 text-slate-600">{explanationEn}</p>}
            {explanationZh && <p className="whitespace-pre-wrap text-sm leading-6 text-slate-500">{explanationZh}</p>}
            {question.source && <p className="text-xs text-slate-400">依据：{question.source}</p>}
            <button onClick={next} className="flex items-center gap-1 rounded-lg bg-slate-100 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200">
              下一题
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
