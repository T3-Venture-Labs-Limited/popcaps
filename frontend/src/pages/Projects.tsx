import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Link2, Upload } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { api, type Project, type ProjectSummary } from '../api'
import { Button, Input, cn, formatTime, timeAgo } from '../components/ui'

const ACCEPT = '.mp4,.mov,.m4v,.mkv,.webm,.avi,.mts,.3gp,video/*'

export function useProjects() {
  return useQuery({
    queryKey: ['projects'],
    queryFn: api.projects,
    refetchInterval: (q) => (q.state.data?.some((p) => p.status === 'preparing') ? 1500 : 15000),
  })
}

/** Upload with progress (fetch can't report upload progress). */
function uploadVideo(file: File, onProgress: (fraction: number) => void): Promise<Project> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const form = new FormData()
    form.append('file', file)
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total)
    xhr.onload = () => {
      try {
        const body = JSON.parse(xhr.responseText)
        if (xhr.status >= 200 && xhr.status < 300) resolve(body)
        else reject(new Error(typeof body.detail === 'string' ? body.detail : `Upload failed (${xhr.status})`))
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`))
      }
    }
    xhr.onerror = () => reject(new Error('The upload was interrupted. Is popcaps still running?'))
    xhr.open('POST', '/api/projects')
    xhr.send(form)
  })
}

export function ProjectsPage() {
  const projects = useProjects()
  const count = projects.data?.length ?? 0
  return (
    <main className="mx-auto flex w-full max-w-[1500px] flex-col gap-10 px-4 py-6 sm:px-6 sm:py-8">
      <DropZone big={!projects.isLoading && count === 0} />
      {count > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className="display text-[26px]">Your videos</h2>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {projects.data!.map((p, i) => (
              <ProjectCard key={p.id} project={p} index={i} />
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}

function DropZone({ big }: { big: boolean }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [link, setLink] = useState('')

  const open = (project: Project) => {
    queryClient.invalidateQueries({ queryKey: ['projects'] })
    navigate(`/p/${project.id}`)
  }
  const upload = useMutation({
    mutationFn: (file: File) => uploadVideo(file, setProgress),
    onSuccess: open,
    onError: (e) => toast.error(e.message),
    onSettled: () => setProgress(null),
  })
  const fromLink = useMutation({ mutationFn: () => api.link(link.trim()), onSuccess: open, onError: (e) => toast.error(e.message) })

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('video/') || /\.(mp4|mov|m4v|mkv|webm|avi|mts|3gp)$/i.test(f.name))
    if (file) upload.mutate(file)
    else toast.error('Drop a video file: MP4, MOV, WebM or MKV')
  }

  return (
    <section
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cn(
        'stage rise relative flex flex-col justify-center gap-6 overflow-hidden rounded-[22px] px-6 text-white transition-all duration-200 sm:px-10',
        big ? 'min-h-[min(68vh,620px)] py-12' : 'py-8',
        over && 'scale-[1.01] ring-4 ring-white ring-offset-4 ring-offset-mist',
      )}
    >
      <div className="flex max-w-3xl flex-col gap-3">
        <h1 className={cn('display', big ? 'text-[clamp(40px,6vw,76px)]' : 'text-[clamp(28px,3.4vw,40px)]')}>
          {over ? 'Drop it here' : 'Drop a video to caption it'}
        </h1>
        <p className={cn('max-w-xl leading-relaxed text-white/85', big ? 'text-[18px]' : 'text-[15.5px]')}>
          Animated, word-by-word captions for TikTok, Reels and Shorts. Your video stays on this computer.
        </p>
      </div>

      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) upload.mutate(file)
        }}
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Button variant="pop" size="lg" loading={upload.isPending} onClick={() => input.current?.click()}>
          {!upload.isPending && <Upload className="h-[18px] w-[18px]" />}
          {progress != null ? `Uploading ${Math.round(progress * 100)}%` : 'Choose a video'}
        </Button>
        <form
          className="flex min-w-0 flex-1 items-center gap-2 sm:max-w-[520px]"
          onSubmit={(e) => {
            e.preventDefault()
            if (link.trim()) fromLink.mutate()
          }}
        >
          <div className="relative min-w-0 flex-1">
            <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/70" />
            <Input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="Or paste a link: YouTube, TikTok, Instagram…"
              aria-label="Video link"
              className="h-12 bg-white/10 pl-9 text-white ring-white/30 placeholder:text-white/65 focus:bg-white/15 focus:ring-white"
            />
          </div>
          <Button type="submit" variant="ink" size="lg" loading={fromLink.isPending} disabled={!link.trim()}>
            Add
          </Button>
        </form>
      </div>
      {big && <p className="text-[13.5px] text-white/70">MP4, MOV, WebM or MKV, from a phone or a camera, any length.</p>}
    </section>
  )
}

function ProjectCard({ project, index }: { project: ProjectSummary; index: number }) {
  const portrait = (project.height ?? 16) >= (project.width ?? 9)
  return (
    <li className="rise" style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }}>
      <Link to={`/p/${project.id}`} className="group flex flex-col gap-2.5 rounded-[16px] p-1.5 transition-colors hover:bg-paper">
        <div className={cn('relative overflow-hidden rounded-[12px] bg-ink', portrait ? 'aspect-[9/16]' : 'aspect-video')}>
          {project.status === 'ready' ? (
            <img src={`/api/projects/${project.id}/poster`} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
          ) : project.status === 'failed' ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-[13px] text-white/80">
              <AlertTriangle className="h-5 w-5 text-pop" />
              Couldn't prepare this video
            </div>
          ) : (
            <div className="stage flex h-full flex-col items-center justify-center gap-3 p-4 text-center text-white">
              <span className="text-[13.5px] font-semibold">{project.stage === 'queued' ? 'Waiting…' : `${project.stage}…`}</span>
              <span className="h-1.5 w-3/4 overflow-hidden rounded-full bg-white/25">
                <span className="block h-full rounded-full bg-white transition-all duration-500" style={{ width: `${Math.round(project.progress * 100)}%` }} />
              </span>
            </div>
          )}
          {project.duration != null && (
            <span className="absolute bottom-2 right-2 rounded-[6px] bg-ink/75 px-1.5 py-0.5 font-mono text-[11.5px] text-white">
              {formatTime(project.duration)}
            </span>
          )}
        </div>
        <div className="flex flex-col gap-0.5 px-1">
          <span className="line-clamp-2 text-[14.5px] font-semibold leading-snug">{project.title}</span>
          <span className="text-[12.5px] text-ink-mute">{timeAgo(project.created_at)}</span>
        </div>
      </Link>
    </li>
  )
}
