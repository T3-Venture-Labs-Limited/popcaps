import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Download, FileText, Film, Layers } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { api, fileUrl, type Format, type Job } from '../api'
import { Button, Choice, cn, formatBytes, timeAgo } from './ui'

const FORMATS: { value: Format; label: string; detail: string; icon: typeof Film }[] = [
  { value: 'mp4', label: 'Video with captions', detail: 'MP4, ready to post', icon: Film },
  { value: 'mov', label: 'Captions only, transparent', detail: 'ProRes 4444 .mov for Premiere, DaVinci, Final Cut', icon: Layers },
  { value: 'webm', label: 'Captions only, small file', detail: 'Transparent WebM for CapCut and the web', icon: Layers },
  { value: 'srt', label: 'Subtitle file', detail: '.srt for YouTube and players', icon: FileText },
  { value: 'vtt', label: 'Web subtitles', detail: '.vtt for websites', icon: FileText },
  { value: 'ass', label: 'Styled subtitles', detail: '.ass with every animation', icon: FileText },
]

export function ExportPanel({ projectId, jobs, onBeforeExport }: { projectId: string; jobs: Job[]; onBeforeExport: () => Promise<void> }) {
  const queryClient = useQueryClient()
  const [formats, setFormats] = useState<Format[]>(['mp4'])
  const [quality, setQuality] = useState('high')
  const start = useMutation({
    mutationFn: async () => {
      await onBeforeExport()
      return api.exportVideo(projectId, formats, quality)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['project', projectId] }),
    onError: (e) => toast.error(e.message),
  })
  const exports = jobs.filter((j) => j.kind === 'export')
  const toggle = (f: Format) => setFormats((all) => (all.includes(f) ? all.filter((x) => x !== f) : [...all, f]))

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-1">
        {FORMATS.map(({ value, label, detail, icon: Icon }) => {
          const on = formats.includes(value)
          return (
            <li key={value}>
              <label className={cn('flex cursor-pointer items-center gap-3 rounded-[11px] px-2.5 py-2 ring-1 transition-colors', on ? 'bg-key-soft ring-key' : 'ring-transparent hover:bg-mist')}>
                <input type="checkbox" checked={on} onChange={() => toggle(value)} className="h-4 w-4 accent-[var(--color-key)]" />
                <Icon className="h-4 w-4 shrink-0 text-ink-soft" />
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="text-[14px] font-semibold">{label}</span>
                  <span className="text-[12.5px] text-ink-mute">{detail}</span>
                </span>
              </label>
            </li>
          )
        })}
      </ul>
      {(formats.includes('mp4')) && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13.5px] font-semibold">Video quality</span>
          <Choice label="Video quality" value={quality} onChange={setQuality} options={[{ value: 'high', label: 'Best' }, { value: 'balanced', label: 'Balanced' }, { value: 'small', label: 'Small' }]} />
        </div>
      )}
      <Button variant="pop" size="lg" disabled={formats.length === 0} loading={start.isPending} onClick={() => start.mutate()}>
        Export {formats.length > 1 ? `${formats.length} files` : FORMATS.find((f) => f.value === formats[0])?.label.toLowerCase() ?? ''}
      </Button>

      {exports.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-rule pt-3">
          <span className="text-[13px] font-semibold">Exports</span>
          {exports.slice(0, 5).map((job) => (
            <ExportRow key={job.id} job={job} />
          ))}
        </div>
      )}
    </div>
  )
}

function ExportRow({ job }: { job: Job }) {
  if (job.status === 'failed') return <p className="rounded-[10px] bg-pop-soft px-3 py-2 text-[13px] text-pop-deep">Export failed: {job.error}</p>
  if (job.status !== 'done')
    return (
      <div className="flex flex-col gap-1.5 rounded-[10px] bg-mist px-3 py-2.5">
        <span className="flex justify-between text-[13px]">
          {job.status === 'queued' ? 'Waiting…' : `${job.stage ?? 'Rendering'}…`}
          <span className="font-mono">{Math.round(job.progress * 100)}%</span>
        </span>
        <span className="h-1.5 overflow-hidden rounded-full bg-rule">
          <span className="block h-full rounded-full bg-pop transition-all duration-500" style={{ width: `${Math.max(4, job.progress * 100)}%` }} />
        </span>
      </div>
    )
  return (
    <div className="flex flex-col gap-1 rounded-[10px] bg-mist px-2 py-2">
      <span className="px-1 text-[12px] text-ink-mute">{timeAgo(job.created_at)}</span>
      {job.outputs.map((o) => (
        <a key={o.name} href={fileUrl(job, o.name)} download className="flex items-center gap-2 rounded-[8px] px-1.5 py-1.5 text-[13.5px] font-semibold text-key hover:bg-paper">
          <Download className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{o.name}</span>
          <span className="font-mono text-[12px] font-normal text-ink-mute">{formatBytes(o.size)}</span>
        </a>
      ))}
    </div>
  )
}
