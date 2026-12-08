import { useEffect, useState } from 'react'
import { Save, CheckCircle2, PlugZap } from 'lucide-react'
import { api } from '../lib/api'
import type { Settings } from '../types'

const providers = [
  { key: 'openai', name: 'OpenAI', base: '', model: 'gpt-5.6-terra' },
  { key: 'deepseek', name: 'DeepSeek', base: 'https://api.deepseek.com', model: 'deepseek-flash' },
  { key: 'qwen', name: '阿里云百炼 Qwen', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { key: 'moonshot', name: 'Moonshot Kimi', base: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-32k' },
  { key: 'zhipu', name: '智谱 GLM', base: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-plus' },
  { key: 'siliconflow', name: 'SiliconFlow', base: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3' },
  { key: 'custom', name: '自定义', base: '', model: '' },
]

export function SettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [provider, setProvider] = useState('custom')
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [testResult, setTestResult] = useState('')
  const [testing, setTesting] = useState(false)

  async function load() {
    try {
      const data = await api.get<Settings>('/api/settings')
      if (data.openai_base_url) {
        const matched = providers.find((item) => item.base === data.openai_base_url)
        setSettings(data)
        setProvider(matched?.key || 'custom')
      } else {
        setSettings({ ...data, openai_base_url: 'https://api.deepseek.com', openai_model: 'deepseek-flash' })
        setProvider('deepseek')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
    }
  }

  useEffect(() => {
    void load()
  }, [])

  function chooseProvider(key: string) {
    if (!settings) return
    setProvider(key)
    const preset = providers.find((item) => item.key === key)
    if (!preset) return
    setSettings({
      ...settings,
      openai_base_url: preset.base,
      openai_model: preset.model || settings.openai_model,
    })
  }

  async function testConnection() {
    if (!settings) return
    setTesting(true)
    setTestResult('')
    setError('')
    try {
      await api.put('/api/settings', settings)
      const result = await api.post<{ ok: boolean; reply?: string; model?: string }>('/api/settings/test')
      setTestResult(`连接成功：${result.reply || 'OK'}（${result.model || ''}）`)
    } catch (err) {
      setTestResult(err instanceof Error ? `连接失败：${err.message}` : '连接失败')
    } finally {
      setTesting(false)
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!settings) return
    setError('')
    setSaved(false)
    try {
      await api.put('/api/settings', settings)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    }
  }

  if (!settings) return <div className="py-12 text-center text-sm text-slate-500">加载中...</div>

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-2 text-2xl font-semibold">设置</h1>
      <p className="mb-6 text-sm text-slate-500">配置云端大模型、本地语音转写和可选联网搜索。</p>
      <form onSubmit={save} className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <section>
          <h2 className="mb-3 text-base font-semibold">AI 教学与答疑</h2>
          <div className="space-y-4">
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">服务商</span>
              <select
                value={provider}
                onChange={(e) => chooseProvider(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              >
                {providers.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">API Key</span>
              <input
                type="password"
                value={settings.openai_api_key}
                onChange={(e) => setSettings({ ...settings, openai_api_key: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                placeholder="填写所选服务商的 API Key"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Base URL</span>
              <input
                value={settings.openai_base_url}
                onChange={(e) => {
                  setProvider('custom')
                  setSettings({ ...settings, openai_base_url: e.target.value })
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                placeholder="例如：https://api.deepseek.com"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">模型</span>
              <input
                value={settings.openai_model}
                onChange={(e) => {
                  setProvider('custom')
                  setSettings({ ...settings, openai_model: e.target.value })
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                placeholder="例如：deepseek-chat"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">答疑专用模型（可选）</span>
              <input
                value={settings.chat_model}
                onChange={(e) => setSettings({ ...settings, chat_model: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                placeholder="例如：deepseek-v4-pro；留空则与主模型相同"
              />
              <span className="mt-1 block text-xs text-slate-500">仅课程答疑使用该模型；转写翻译与复盘生成仍走主模型，速度不受影响。</span>
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={settings.enable_web_search}
                onChange={(e) => setSettings({ ...settings, enable_web_search: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              需要时允许联网搜索补充讲解
            </label>
          </div>
        </section>

        <section className="border-t border-slate-200 pt-5">
          <h2 className="mb-3 text-base font-semibold">本地语音转写</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Whisper 模型</span>
              <select
                value={settings.whisper_model}
                onChange={(e) => setSettings({ ...settings, whisper_model: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              >
                <option value="tiny">tiny（最快）</option>
                <option value="base">base</option>
                <option value="small">small（推荐）</option>
                <option value="medium">medium</option>
                <option value="large-v3">large-v3（最准）</option>
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">识别语言</span>
              <select
                value={settings.whisper_language}
                onChange={(e) => setSettings({ ...settings, whisper_language: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              >
                <option value="auto">自动检测</option>
                <option value="zh">中文/粤语</option>
                <option value="en">英文</option>
              </select>
            </label>
          </div>
          <label className="mt-4 block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Hugging Face Token（可选，用于说话人区分）</span>
            <input
              type="password"
              value={settings.hf_token}
              onChange={(e) => setSettings({ ...settings, hf_token: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              placeholder="hf_..."
            />
            <span className="mt-1 block text-xs text-slate-500">第一阶段可留空，系统会先按单一说话人处理。</span>
          </label>
        </section>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void testConnection()} disabled={testing} className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50">
            <PlugZap size={16} />
            {testing ? '测试中...' : '测试连接'}
          </button>
          {testResult && <span className="text-xs text-slate-500">{testResult}</span>}
        </div>
        {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        <div className="flex justify-end">
          <button
            type="submit"
            className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            {saved ? <CheckCircle2 size={18} /> : <Save size={18} />}
            {saved ? '已保存' : '保存设置'}
          </button>
        </div>
      </form>
    </div>
  )
}