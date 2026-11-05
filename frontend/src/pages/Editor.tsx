import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Redo2, Sparkles, Trash2, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { api, type Layout, type Preset, type Project, type Word } from '../api'
import { ExportPanel } from '../components/ExportPanel'
import { Stage, type SafeZone } from '../components/Stage'
import { StylePanel, useFontFaces } from '../components/StylePanel'
import { Timeline } from '../components/Timeline'
import { Transcript } from '../components/Transcript'
import { Button, Choice, Field, Input, Popover, Select, Slider, Switch, cn } from '../components/ui'
import { useHistory, wordAt } from '../words'

function useDebounced<T>(value: T, ms: number) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return debounced
}

export function EditorPage() {
  const { projectId = '' } = useParams()
  const project = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => api.project(projectId),
    refetchInterval: (q) => {
      const data = q.state.data
      if (!data) return false
      if (data.status === 'preparing') return 1200
      return data.jobs.some((j) => j.status === 'queued' || j.status === 'running') ? 1000 : false
    },
  })

  if (project.isLoading) return <p className="p-8 text-ink-mute">Opening the project…</p>
  if (project.error || !project.data)
    return (
      <main className="mx-auto flex max-w-xl flex-col items-start gap-4 p-8">
        <h1 className="display text-[34px]">This project isn't here</h1>
        <p className="text-ink-soft">It may have been deleted.</p>
        <Link to="/">
          <Button variant="ink">Back to projects</Button>
        </Link>
      </main>
    )
  if (project.data.status !== 'ready' || !project.data.words.length) return <Preparing project={project.data} />
  return <Editor key={`${project.data.id}-${project.data.model}-${project.data.language}`} project={project.data} />
}

// ── preparing ────────────────────────────────────────────────────────────────

const STEPS = ['Reading the video', 'Making a preview copy', 'Transcribing', 'Finding faces']

function Preparing({ project }: { project: Project }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const retry = useMutation({
    mutationFn: () => api.retry(project.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['project', project.id] }),
    onError: (e) => toast.error(e.message),
  })
  const failed = project.status === 'failed'
  const current = Math.max(0, STEPS.findIndex((s) => project.stage?.startsWith(s.split(' ')[0])))
  return (
    <main className="mx-auto flex w-full max-w-[1100px] flex-col gap-6 px-4 py-8 sm:px-6">
      <h1 className="display text-[clamp(28px,3.6vw,44px)]">{project.title}</h1>
      <section className={cn('stage rise flex flex-col gap-6 rounded-[22px] p-6 text-white sm:p-10', failed && 'bg-ink')}>
        {failed ? (
          <>
            <div className="flex flex-col gap-2">
              <p className="display text-[26px]">This video couldn't be prepared</p>
              <p className="max-w-2xl text-[16px] leading-relaxed text-white/85">{project.error}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="pop" loading={retry.isPending} onClick={() => retry.mutate()}>
                Try again
              </Button>
              <DeleteProject projectId={project.id} onDeleted={() => navigate('/')} light />
            </div>
          </>
        ) : (
          <>
            <p className="display text-[clamp(24px,3vw,34px)]">{project.stage === 'queued' ? 'Waiting for the video ahead of this one' : `${project.stage}…`}</p>
            <div className="h-2.5 overflow-hidden rounded-full bg-white/20">
              <div className="h-full rounded-full bg-white transition-all duration-700" style={{ width: `${Math.max(3, project.progress * 100)}%` }} />
            </div>
            <ol className="grid gap-2 sm:grid-cols-4">
              {STEPS.map((step, i) => (
                <li key={step} className={cn('rounded-[12px] px-3 py-2.5 text-[14px] font-semibold', i < current ? 'bg-white/20' : i === current ? 'bg-white text-key' : 'bg-white/8 text-white/60')}>
                  {step}
                </li>
              ))}
            </ol>
            <p className="text-[14px] text-white/75">
              Transcription runs on this computer. The first video also downloads the speech model, which can take a few minutes.
            </p>
          </>
        )}
      </section>
    </main>
  )
}

// ── editor ───────────────────────────────────────────────────────────────────

function Editor({ project }: { project: Project }) {
  const navigate = useNavigate()
  const history = useHistory(project.words)
  const { words } = history
  const [presetId, setPresetId] = useState(project.preset_id)
  const [style, setStyle] = useState<Partial<Preset>>(project.style ?? {})
  const [layout, setLayout] = useState<Layout>(project.layout ?? {})
  const [title, setTitle] = useState(project.title)
  const [selected, setSelected] = useState<number | null>(null)
  const [safeZone, setSafeZone] = useState<SafeZone>(null)
  const [busyLine, setBusyLine] = useState<number | null>(null)

  const fonts = useQuery({ queryKey: ['fonts'], queryFn: api.fonts, staleTime: 60_000 })
  const presets = useQuery({ queryKey: ['presets'], queryFn: api.presets, staleTime: 60_000 })
  const peaks = useQuery({ queryKey: ['peaks', project.id], queryFn: () => fetch(`/api/projects/${project.id}/peaks`).then((r) => r.json() as Promise<number[]>), staleTime: Infinity })
  useFontFaces(fonts.data)

  // Live preview: the server compiles the captions with the same code the export uses.
  const input = useDebounced({ words, preset_id: presetId, style, layout }, 120)
  const compiled = useQuery({
    queryKey: ['compile', project.id, input],
    queryFn: () => api.compile(project.id, input),
    placeholderData: keepPreviousData,
  })
  const cards = compiled.data?.cards ?? []

  // Autosave.
  const [saving, setSaving] = useState<'saved' | 'saving' | 'failed'>('saved')
  const pending = useRef<Promise<unknown> | null>(null)
  const saveNow = useCallback(async () => {
    setSaving('saving')
    const run = api.patch(project.id, { words, preset_id: presetId, style, layout, title: title.trim() || project.title })
    pending.current = run
    try {
      await run
      setSaving('saved')
    } catch (e) {
      setSaving('failed')
      throw e
    }
  }, [project.id, project.title, words, presetId, style, layout, title])
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    setSaving('saving')
    const t = setTimeout(() => saveNow().catch(() => toast.error('Changes could not be saved. Is popcaps still running?')), 700)
    return () => clearTimeout(t)
  }, [words, presetId, style, layout, title, saveNow])

  // Playback.
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    let frame = 0
    const tick = () => {
      setTime(video.currentTime)
      if (!video.paused) frame = requestAnimationFrame(tick)
    }
    const onPlay = () => {
      setPlaying(true)
      frame = requestAnimationFrame(tick)
    }
    const onPause = () => {
      setPlaying(false)
      cancelAnimationFrame(frame)
      setTime(video.currentTime)
    }
    const onSeeked = () => setTime(video.currentTime)
    video.addEventListener('play', onPlay)
    video.addEventListener('pause', onPause)
    video.addEventListener('seeked', onSeeked)
    return () => {
      cancelAnimationFrame(frame)
      video.removeEventListener('play', onPlay)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('seeked', onSeeked)
    }
  })
  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) video.play().catch(() => {})
    else video.pause()
  }, [])
  const seek = useCallback((t: number) => {
    const video = videoRef.current
    if (!video) return
    video.currentTime = t
    setTime(t)
  }, [])

  const active = useMemo(() => wordAt(words, time), [words, time])
  const activeCard = cards.findIndex((c) => c.indices.includes(active))

  const selectWord = useCallback(
    (index: number | null) => {
      setSelected(index)
      if (index != null && words[index]) {
        videoRef.current?.pause()
        seek(words[index].start + 0.01)
      }
    },
    [words, seek],
  )

  // Keyboard: space plays, ctrl+z undoes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest('input, textarea, select, [contenteditable="true"]')
      if (typing) return
      if (e.key === ' ' && !(e.target as HTMLElement)?.closest('button')) {
        e.preventDefault()
        togglePlay()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) history.redo()
        else history.undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [togglePlay, history])

  const editLine = useCallback(
    async (start: number, end: number, text: string) => {
      try {
        const result = await api.edit(project.id, start, end, text)
        history.commit(result.words)
      } catch (e) {
        toast.error((e as Error).message)
        throw e
      }
    },
    [project.id, history],
  )
  const resync = useMutation({
    mutationFn: async ({ start, end }: { start: number; end: number }) => {
      setBusyLine(start)
      await saveNow()
      return api.resync(project.id, start, end)
    },
    onSuccess: (r) => {
      history.commit(r.words)
      toast.success('Timing updated from the audio')
    },
    onError: (e) => toast.error(e.message),
    onSettled: () => setBusyLine(null),
  })

  const effective = compiled.data?.preset
  const portrait = (project.height ?? 1) >= (project.width ?? 1)

  return (
    <main className="mx-auto flex w-full max-w-[1500px] flex-col gap-5 px-4 pb-32 pt-5 sm:px-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <TitleField value={title} onChange={setTitle} />
        <div className="ml-auto flex items-center gap-1.5">
          <span className="mr-2 text-[13px] text-ink-mute" aria-live="polite">
            {saving === 'saving' ? 'Saving…' : saving === 'failed' ? 'Not saved' : 'Saved'}
          </span>
          <Button size="sm" variant="ghost" onClick={history.undo} disabled={!history.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)">
            <Undo2 className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="ghost" onClick={history.redo} disabled={!history.canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
            <Redo2 className="h-4 w-4" />
          </Button>
          <DeleteProject projectId={project.id} onDeleted={() => navigate('/')} />
        </div>
      </div>

      <div className={cn('grid grid-cols-1 items-start gap-5', portrait ? 'lg:grid-cols-[auto_minmax(0,1fr)]' : 'xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]')}>
        <div className="lg:sticky lg:top-[72px]">
          <Stage
            projectId={project.id}
            width={project.width ?? 1080}
            height={project.height ?? 1920}
            compiled={compiled.data}
            fonts={fonts.data}
            videoRef={videoRef}
            time={time}
            playing={playing}
            duration={project.duration ?? 0}
            safeZone={safeZone}
            onTogglePlay={togglePlay}
          />
        </div>
        <section className="sheet flex min-h-0 flex-col">
          <div className="flex items-baseline justify-between gap-3 border-b border-rule px-4 py-3">
            <h2 className="display text-[20px]">Captions</h2>
            <span className="text-[13px] text-ink-mute">
              {cards.length} captions · {words.length} words · click a word to change it
            </span>
          </div>
          <div className={cn('overflow-y-auto px-1.5 py-2', portrait ? 'max-h-[60vh] lg:h-[max(calc(100vh-399px),300px)] lg:max-h-none' : 'max-h-[60vh]')}>
            {cards.length === 0 ? (
              <p className="p-4 text-ink-mute">Laying out captions…</p>
            ) : (
              <Transcript
                words={words}
                cards={cards}
                active={active}
                selected={selected}
                playing={playing}
                onSelect={selectWord}
                onSeek={(t) => seek(t)}
                onWords={history.commit}
                onEditLine={editLine}
                onResync={(start, end) => resync.mutate({ start, end })}
                busyLine={busyLine}
              />
            )}
          </div>
        </section>
      </div>

      <Timeline peaks={peaks.data ?? []} words={words} cards={cards} duration={project.duration ?? 0} time={time} playing={playing} activeCard={activeCard} onSeek={seek} />

      <Console>
        <Popover className="w-[min(420px,calc(100vw-20px))]" trigger={(open) => <ConsoleButton open={open} label="Style" value={presets.data?.find((p) => p.id === presetId)?.name ?? presetId} edited={Object.keys(style).length > 0} />}>
          {presets.data && fonts.data ? (
            <StylePanel
              presets={presets.data}
              fonts={fonts.data}
              presetId={presetId}
              style={style}
              effective={effective}
              onPreset={(id) => {
                setPresetId(id)
                setStyle({})
              }}
              onStyle={setStyle}
            />
          ) : (
            <p className="text-ink-mute">Loading styles…</p>
          )}
        </Popover>
        <Popover trigger={(open) => <ConsoleButton open={open} label="Position" value={layout.position != null ? `${Math.round(layout.position * 100)}% down` : 'Automatic'} />}>
          <PositionPanel layout={layout} onLayout={setLayout} compiledPosition={compiled.data?.position} reason={compiled.data?.position_reason} safeZone={safeZone} onSafeZone={setSafeZone} portrait={portrait} />
        </Popover>
        <Popover trigger={(open) => <ConsoleButton open={open} label="Highlights" value={layout.emphasis === 'off' ? 'Off' : layout.emphasis === 'manual' ? 'Your picks' : 'Automatic'} />}>
          <EmphasisPanel projectId={project.id} layout={layout} onLayout={setLayout} words={words} onWords={history.commit} beforeAi={saveNow} />
        </Popover>
        <Popover trigger={(open) => <ConsoleButton open={open} label="Transcript" value={(project.language ?? '').toUpperCase() || 'Auto'} />}>
          <TranscribePanel project={project} layout={layout} />
        </Popover>
        <Popover align="right" className="w-[min(400px,calc(100vw-20px))]" trigger={() => <Button variant="pop" size="lg" className="ml-1">Export</Button>}>
          <ExportPanel projectId={project.id} jobs={project.jobs} onBeforeExport={saveNow} />
        </Popover>
      </Console>
      {resync.isPending && <span className="sr-only">Re-syncing a caption</span>}
    </main>
  )
}

/** The title wraps like a heading and edits like a field, re-fitting when the width or font changes. */
function TitleField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      el.style.height = '0px'
      el.style.height = `${el.scrollHeight}px`
    }
    fit()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit)
    observer?.observe(el.parentElement ?? el)
    document.fonts?.ready.then(fit)
    return () => observer?.disconnect()
  }, [value])
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))}
      aria-label="Project title"
      className="display block min-w-0 flex-1 basis-full resize-none overflow-hidden rounded-[8px] bg-transparent px-1 py-1 text-[clamp(22px,2.6vw,32px)] outline-none hover:bg-paper focus:bg-paper focus:ring-2 focus:ring-key sm:basis-0"
    />
  )
}

function Console({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-3">
      <div className="pointer-events-auto flex max-w-full items-center gap-1 rounded-[18px] bg-ink p-1.5 pl-2 text-white shadow-[0_18px_40px_-12px_rgba(14,14,20,0.6)]">
        <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto [mask-image:linear-gradient(90deg,#000_calc(100%-20px),transparent)] [scrollbar-width:none] sm:[mask-image:none]">
          {Array.isArray(children) ? children.slice(0, -1) : null}
        </div>
        {Array.isArray(children) ? children[children.length - 1] : children}
      </div>
    </div>
  )
}

function ConsoleButton({ label, value, open, edited }: { label: string; value: string; open: boolean; edited?: boolean }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      className={cn('flex h-12 cursor-pointer flex-col items-start justify-center rounded-[12px] px-3 text-left transition-colors', open ? 'bg-white/15' : 'hover:bg-white/10')}
    >
      <span className="flex items-center gap-1 text-[11.5px] leading-none text-white/60">
        {label}
        <ChevronDown className={cn('h-3 w-3 transition-transform', open && 'rotate-180')} />
      </span>
      <span className="mt-1 flex items-center gap-1.5 whitespace-nowrap text-[14px] font-semibold leading-tight">
        {value}
        {edited && <span className="h-1.5 w-1.5 rounded-full bg-pop" title="Changed" />}
      </span>
    </button>
  )
}

function PositionPanel({
  layout,
  onLayout,
  compiledPosition,
  reason,
  safeZone,
  onSafeZone,
  portrait,
}: {
  layout: Layout
  onLayout: (l: Layout) => void
  compiledPosition?: number
  reason?: string
  safeZone: SafeZone
  onSafeZone: (z: SafeZone) => void
  portrait: boolean
}) {
  const automatic = layout.position == null
  return (
    <div className="flex flex-col gap-4">
      <Switch
        checked={automatic}
        onChange={(on) => onLayout({ ...layout, position: on ? null : (compiledPosition ?? 0.68) })}
        label={<span className="flex flex-col"><span className="font-semibold">Automatic</span><span className="text-[12.5px] text-ink-mute">The style's spot, moved off the speaker's face</span></span>}
      />
      {automatic ? (
        <p className="rounded-[10px] bg-mist px-3 py-2 text-[13.5px]">
          Captions sit {Math.round((compiledPosition ?? 0) * 100)}% down the frame: {reason === 'preset' ? "the style's usual spot" : reason}.
        </p>
      ) : (
        <Slider label="Height" value={layout.position ?? 0.68} min={0.08} max={0.92} step={0.01} onChange={(v) => onLayout({ ...layout, position: v })} format={(v) => `${Math.round(v * 100)}% down`} />
      )}
      {portrait && (
        <Field label="Show where the app buttons go" group>
          <Choice
            label="Safe zone"
            value={safeZone ?? 'none'}
            onChange={(v) => onSafeZone(v === 'none' ? null : (v as SafeZone))}
            options={[{ value: 'none', label: 'Off' }, { value: 'tiktok', label: 'TikTok' }, { value: 'reels', label: 'Reels' }, { value: 'shorts', label: 'Shorts' }]}
          />
        </Field>
      )}
    </div>
  )
}

function EmphasisPanel({
  projectId,
  layout,
  onLayout,
  words,
  onWords,
  beforeAi,
}: {
  projectId: string
  layout: Layout
  onLayout: (l: Layout) => void
  words: Word[]
  onWords: (w: Word[]) => void
  beforeAi: () => Promise<void>
}) {
  const [emoji, setEmoji] = useState(true)
  const health = useQuery({ queryKey: ['health'], queryFn: api.health })
  const hasAi = health.data?.checks.find((c) => c.name === 'ai')?.ok
  const navigate = useNavigate()
  const ai = useMutation({
    mutationFn: async () => {
      await beforeAi()
      return api.ai(projectId, emoji)
    },
    onSuccess: (r) => {
      onWords(r.words)
      onLayout({ ...layout, emphasis: 'auto' })
      const picked = r.words.filter((w) => w.emph).length
      const emojiCount = r.words.filter((w) => w.emoji).length
      toast.success(`Highlighted ${picked} words${emoji ? ` and added ${emojiCount} emoji` : ''}. Undo with Ctrl+Z.`)
    },
    onError: (e) => toast.error(e.message),
  })
  const marked = words.filter((w) => w.emph !== null || w.emoji).length
  return (
    <div className="flex flex-col gap-4">
      <Field label="Highlight key words" hint="Highlighted words use the style's highlight colour and grow a little." group>
        <Choice
          label="Highlights"
          value={layout.emphasis ?? 'auto'}
          onChange={(v) => onLayout({ ...layout, emphasis: v })}
          className="w-full"
          options={[{ value: 'auto', label: 'Automatic' }, { value: 'manual', label: 'Only my picks' }, { value: 'off', label: 'Off' }]}
        />
      </Field>
      <div className="flex flex-col gap-2.5 rounded-[12px] bg-mist p-3">
        <span className="text-[13.5px] font-semibold">Let AI choose</span>
        <span className="text-[13px] leading-relaxed text-ink-soft">Your AI model reads the captions and highlights the words that matter. Every choice shows in the captions list, where you can change it.</span>
        <Switch checked={emoji} onChange={setEmoji} label="Add a few emoji too" />
        {hasAi ? (
          <Button variant="key" loading={ai.isPending} onClick={() => ai.mutate()}>
            {!ai.isPending && <Sparkles className="h-4 w-4" />} Choose highlights
          </Button>
        ) : (
          <Button variant="line" onClick={() => navigate('/settings#ai')}>
            Add an OpenRouter key to use AI
          </Button>
        )}
      </div>
      {marked > 0 && (
        <button type="button" onClick={() => onWords(words.map((w) => ({ ...w, emph: null, emoji: null })))} className="w-fit cursor-pointer text-[13px] text-key hover:underline">
          Clear {marked} highlight and emoji choices
        </button>
      )}
    </div>
  )
}

function TranscribePanel({ project, layout }: { project: Project; layout: Layout }) {
  const queryClient = useQueryClient()
  const [vocabulary, setVocabulary] = useState((layout.vocabulary ?? []).join(', '))
  const [language, setLanguage] = useState(layout.language ?? '')
  const [model, setModel] = useState(project.model?.includes('turbo') ? 'turbo' : (project.model ?? 'turbo'))
  const [confirming, setConfirming] = useState(false)
  const again = useMutation({
    mutationFn: () =>
      api.transcribe(project.id, {
        model,
        language,
        vocabulary: vocabulary.split(',').map((v) => v.trim()).filter(Boolean),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', project.id] })
      toast.success('Transcribing again')
    },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13.5px] leading-relaxed text-ink-soft">
        Transcribed in {(project.language ?? 'unknown').toUpperCase()} with the {project.model?.includes('turbo') ? 'turbo' : project.model} model. If names or brand words come out wrong, list them and transcribe again.
      </p>
      <Field label="Names and words to spell right" hint="Separate with commas, e.g. Acme, OpenRouter, Dr. Patel">
        <Input value={vocabulary} onChange={(e) => setVocabulary(e.target.value)} placeholder="Names, brands, jargon" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Language">
          <Input value={language} onChange={(e) => setLanguage(e.target.value)} placeholder="Detect" maxLength={8} />
        </Field>
        <Field label="Accuracy">
          <Select value={model} onChange={(e) => setModel(e.target.value)}>
            <option value="small">Fast</option>
            <option value="turbo">Accurate</option>
            <option value="large">Most accurate</option>
          </Select>
        </Field>
      </div>
      {confirming ? (
        <div className="flex flex-col gap-2 rounded-[12px] bg-pop-soft p-3">
          <span className="text-[13.5px]">This replaces the captions and your edits to them. Your style stays.</span>
          <div className="flex gap-2">
            <Button variant="pop" loading={again.isPending} onClick={() => again.mutate()}>
              Replace captions
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Keep them
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="line" onClick={() => setConfirming(true)}>
          Transcribe again
        </Button>
      )}
    </div>
  )
}

function DeleteProject({ projectId, onDeleted, light }: { projectId: string; onDeleted: () => void; light?: boolean }) {
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState(false)
  const remove = useMutation({
    mutationFn: () => api.remove(projectId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      onDeleted()
    },
    onError: (e) => toast.error(e.message),
  })
  useEffect(() => {
    if (!asking) return
    const t = setTimeout(() => setAsking(false), 5000)
    return () => clearTimeout(t)
  }, [asking])
  if (asking)
    return (
      <span className="pop-in flex items-center gap-1">
        <Button size="sm" variant="ghost" className={light ? 'text-white hover:bg-white/10 hover:text-white' : undefined} onClick={() => setAsking(false)}>
          Keep
        </Button>
        <Button size="sm" variant="pop" loading={remove.isPending} onClick={() => remove.mutate()}>
          <Trash2 className="h-3.5 w-3.5" /> Delete video and captions
        </Button>
      </span>
    )
  return (
    <Button size="sm" variant={light ? 'ink' : 'ghost'} aria-label="Delete project" title="Delete project" onClick={() => setAsking(true)}>
      <Trash2 className="h-4 w-4" />
    </Button>
  )
}
