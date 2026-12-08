import { useRef, useState } from 'react'
import { UploadCloud, FolderUp, FileAudio, FileText, Image as ImageIcon, Trash2 } from 'lucide-react'
import { api, uploadAssets } from '../lib/api'
import type { Asset } from '../types'

function isReferenceFile(name: string) {
  return /逐字稿|翻译|同传/.test(name)
}

async function filesFromDataTransfer(dataTransfer: DataTransfer): Promise<File[]> {
  const items = Array.from(dataTransfer.items || [])
  if (!items.length) return Array.from(dataTransfer.files)

  const files: File[] = []
  const walk = async (entry: any, base = ''): Promise<void> => {
    if (!entry) return
    if (entry.isFile) {
      const file: File = await new Promise((resolve) => entry.file(resolve))
      const relative = base ? `${base}/${file.name}` : file.name
      Object.defineProperty(file, 'webkitRelativePath', { value: relative, configurable: true })
      files.push(file)
      return
    }
    if (entry.isDirectory) {
      const reader = entry.createReader()
      const entries: any[] = await new Promise((resolve) => reader.readEntries(resolve))
      const nextBase = base ? `${base}/${entry.name}` : entry.name
      for (const child of entries) {
        await walk(child, nextBase)
      }
    }
  }

  await Promise.all(
    items.map(async (item) => {
      const entry = (item as any).webkitGetAsEntry?.()
      if (entry) {
        await walk(entry)
      } else {
        const file = item.getAsFile()
        if (file) files.push(file)
      }
    }),
  )
  return files
}

export function UploadPanel({
  lectureId,
  assets,
  onChanged,
}: {
  lectureId: number
  assets: Asset[]
  onChanged: () => Promise<void>
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const referenceInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)

  async function uploadFileList(list: File[]) {
    if (!list.length) return
    const referenceFiles = list.filter((file) => isReferenceFile(file.name))
    const normalFiles = list.filter((file) => !isReferenceFile(file.name))
    const total = Math.max(referenceFiles.length + normalFiles.length, 1)
    setUploading(true)
    setProgress(0)
    setError('')
    let completed = 0
    try {
      if (normalFiles.length) {
        await uploadAssets(lectureId, normalFiles, (part) => {
          setProgress(Math.round(((completed + normalFiles.length * (part / 100)) / total) * 100))
        }, 'normal')
        completed += normalFiles.length
        setProgress(Math.round((completed / total) * 100))
      }
      if (referenceFiles.length) {
        await uploadAssets(lectureId, referenceFiles, (part) => {
          setProgress(Math.round(((completed + referenceFiles.length * (part / 100)) / total) * 100))
        }, 'reference')
        completed += referenceFiles.length
        setProgress(Math.round((completed / total) * 100))
      }
      await onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传失败')
    } finally {
      setUploading(false)
      setProgress(0)
    }
  }

  async function upload(files: FileList | File[], role?: 'normal' | 'reference') {
    const list = Array.from(files)
    if (role === 'reference') {
      await uploadFileList(list.filter(() => true).map((file) => file))
    } else {
      await uploadFileList(list)
    }
  }

  async function remove(assetId: number) {
    if (!window.confirm('确定删除这份资料吗？')) return
    try {
      await api.delete(`/api/assets/${assetId}`)
      await onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败')
    }
  }

  function iconFor(kind: Asset['kind']) {
    if (kind === 'audio') return <FileAudio size={18} className="text-indigo-500" />
    if (kind === 'image') return <ImageIcon size={18} className="text-emerald-500" />
    if (kind === 'reference') return <FileText size={18} className="text-emerald-600" />
    return <FileText size={18} className="text-amber-500" />
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={async (e) => {
        e.preventDefault()
        setDragging(false)
        const files = await filesFromDataTransfer(e.dataTransfer)
        await uploadFileList(files)
      }}
      className={dragging ? 'rounded-lg ring-2 ring-indigo-400 ring-offset-2' : ''}
    >
      <div className={`rounded-lg border border-dashed px-4 py-7 text-center transition ${dragging ? 'border-indigo-400 bg-indigo-50' : 'border-slate-300 bg-white'}`}>
        <UploadCloud size={24} className="mx-auto mb-2 text-slate-400" />
        <p className="text-sm font-medium text-slate-600">把资料拖到这里，或使用下面的上传方式</p>
        <p className="mt-1 text-xs text-slate-400">支持音频、Word、PPT、PDF、图片；同传稿文件名含“逐字稿/翻译/同传”会自动归为同传文档</p>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <button
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60"
        >
          <UploadCloud size={16} />
          上传文件
        </button>
        <button
          onClick={() => folderInputRef.current?.click()}
          disabled={uploading}
          className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60"
        >
          <FolderUp size={16} />
          上传文件夹
        </button>
        <button
          onClick={() => referenceInputRef.current?.click()}
          disabled={uploading}
          className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-emerald-300 bg-emerald-50/40 px-4 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-60"
        >
          <FileText size={16} />
          上传同传文档
        </button>
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        accept="audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg,.wma,.amr,.pdf,.doc,.docx,.ppt,.pptx,.txt,.md,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff"
        onChange={(e) => {
          if (e.target.files) void upload(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...{ webkitdirectory: '', directory: '' }}
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void upload(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        ref={referenceInputRef}
        type="file"
        multiple
        className="hidden"
        accept=".pdf,.doc,.docx,.txt,.md"
        onChange={(e) => {
          if (e.target.files) {
            const list = Array.from(e.target.files)
            void uploadAssets(lectureId, list, setProgress, 'reference').then(onChanged).catch((err) => setError(err instanceof Error ? err.message : '上传失败'))
          }
          e.target.value = ''
        }}
      />

      {uploading && (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full bg-indigo-500 transition-all" style={{ width: `${progress}%` }} />
          <div className="mt-1 text-xs text-slate-500">{progress}%</div>
        </div>
      )}
      {error && <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>}
      {assets.length > 0 && (
        <div className="mt-4 space-y-2">
          {assets.map((asset) => (
            <div key={asset.id} className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
              {iconFor(asset.kind)}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-700">{asset.original_name}</p>
                <p className="text-xs text-slate-400">
                  {asset.kind === 'audio' ? '音频' : asset.kind === 'image' ? '图片' : asset.kind === 'reference' ? '同传文档' : '文档'} ·{' '}
                  {(asset.size_bytes / 1024 / 1024).toFixed(1)} MB · 顺序 {asset.sort_order}
                </p>
              </div>
              <button onClick={() => void remove(asset.id)} className="text-slate-400 hover:text-red-500" aria-label="删除">
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}