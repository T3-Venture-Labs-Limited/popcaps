import JASSUB from 'jassub'
import { Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Compiled, FontInfo } from '../api'
import { cn, formatTime } from './ui'

/**
 * The caption preview: libass (via JASSUB, compiled to WebAssembly) draws the exact ASS the
 * export burns in with ffmpeg, so what you see here is what you get.
 */
function useCaptions(video: HTMLVideoElement | null, ass: string | undefined, fonts: FontInfo[] | undefined) {
  const instance = useRef<JASSUB | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const fontKey = fonts?.map((f) => f.url).join('|')

  useEffect(() => {
    if (!video || !fonts || !ass) return
    let cancelled = false
    try {
      const available: Record<string, string> = {}
      for (const f of fonts) {
        const url = new URL(f.url, window.location.origin).href
        available[f.name.toLowerCase()] = url
        available[f.family.toLowerCase()] ??= url
      }
      // Load every font up front (they are local and small): fonts fetched lazily on a
      // style change would not repaint a paused frame.
      const all = [...new Set(Object.values(available))]
      const created = new JASSUB({
        video,
        subContent: ass,
        availableFonts: available,
        fonts: all,
        defaultFont: 'montserrat black',
        queryFonts: false,
      })
      instance.current = created
      created.ready.catch((e: unknown) => !cancelled && setFailed(String(e)))
    } catch (e) {
      setFailed(String(e))
    }
    return () => {
      cancelled = true
      instance.current?.destroy()
      instance.current = null
    }
    // Recreate only when the video element or the font list changes; track updates below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video, fontKey, !!ass])

  useEffect(() => {
    const current = instance.current
    if (!current || !ass) return
    let stale = false
    current.ready
      .then(async () => {
        if (stale) return
        await current.renderer.setTrack(ass)
        if (!stale) await current.resize(true)
      })
      .catch(() => {})
    return () => {
      stale = true
    }
  }, [ass])

  return failed
}

const SAFE_ZONES = {
  tiktok: { label: 'TikTok', bottom: 0.2, right: 0.15, top: 0.1 },
  reels: { label: 'Reels', bottom: 0.18, right: 0.13, top: 0.12 },
  shorts: { label: 'Shorts', bottom: 0.2, right: 0.14, top: 0.08 },
} as const
export type SafeZone = keyof typeof SAFE_ZONES | null

export function Stage({
  projectId,
  width,
  height,
  compiled,
  fonts,
  videoRef,
  time,
  playing,
  duration,
  safeZone,
  onTogglePlay,
}: {
  projectId: string
  width: number
  height: number
  compiled: Compiled | undefined
  fonts: FontInfo[] | undefined
  videoRef: RefObject<HTMLVideoElement | null>
  time: number
  playing: boolean
  duration: number
  safeZone: SafeZone
  onTogglePlay: () => void
}) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)
  const [muted, setMuted] = useState(false)
  const failed = useCaptions(video, compiled?.ass, fonts)
  const portrait = height >= width
  const zone = safeZone && portrait ? SAFE_ZONES[safeZone] : null

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="stage flex min-h-0 items-center justify-center rounded-[20px] p-4 sm:p-6 lg:px-10">
        <div
          className="relative overflow-hidden rounded-[10px] bg-black shadow-[0_24px_50px_-20px_rgba(0,0,30,0.7)]"
          style={{
            aspectRatio: `${width} / ${height}`,
            // Leaves room for the controls, the timeline and the floating console below.
            height: portrait ? 'calc(100vh - 450px)' : undefined,
            width: portrait ? undefined : '100%',
            maxWidth: '100%',
            minHeight: portrait ? 300 : undefined,
          }}
        >
          <video
            ref={(el) => {
              videoRef.current = el
              setVideo(el)
            }}
            src={`/api/projects/${projectId}/preview`}
            className="absolute inset-0 h-full w-full cursor-pointer object-contain"
            playsInline
            preload="auto"
            muted={muted}
            crossOrigin="anonymous"
            onClick={onTogglePlay}
          />
          {compiled?.emoji.map((e, i) =>
            time >= e.start && time < e.end ? (
              <img
                key={`${i}-${e.start}`}
                src={e.url}
                alt={e.emoji}
                className="pop-in pointer-events-none absolute z-[3] -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${(e.x / width) * 100}%`, top: `${(e.y / height) * 100}%`, width: `${(e.size / width) * 100}%` }}
              />
            ) : null,
          )}
          {zone && (
            <div className="pointer-events-none absolute inset-0 z-[4]" aria-hidden>
              <div className="absolute inset-x-0 top-0 bg-pop/25" style={{ height: `${zone.top * 100}%` }} />
              <div className="absolute inset-x-0 bottom-0 bg-pop/25" style={{ height: `${zone.bottom * 100}%` }} />
              <div className="absolute right-0 bg-pop/25" style={{ top: `${zone.top * 100}%`, bottom: `${zone.bottom * 100}%`, width: `${zone.right * 100}%` }} />
              <span className="absolute left-2 top-2 rounded-[6px] bg-pop px-1.5 py-0.5 text-[11px] font-bold text-white">{zone.label} buttons cover the pink areas</span>
            </div>
          )}
          {!playing && time === 0 && (
            <button
              type="button"
              aria-label="Play"
              onClick={onTogglePlay}
              className="absolute left-1/2 top-1/2 z-[5] flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/90 text-ink shadow-xl transition-transform hover:scale-105"
            >
              <Play className="ml-1 h-7 w-7 fill-current" />
            </button>
          )}
        </div>
      </div>
      <div className="flex items-center gap-3 px-1">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={playing ? 'Pause' : 'Play'}
          className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-ink text-white transition-transform hover:scale-105"
        >
          {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
        </button>
        <span className="font-mono text-[13.5px] tabular-nums text-ink-soft">
          {formatTime(time, true)} <span className="text-ink-mute">/ {formatTime(duration)}</span>
        </span>
        <button
          type="button"
          onClick={() => setMuted(!muted)}
          aria-label={muted ? 'Unmute' : 'Mute'}
          className="ml-auto flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-ink-soft hover:bg-paper hover:text-ink"
        >
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
      </div>
      {failed && <p className={cn('rounded-[10px] bg-pop-soft px-3 py-2 text-[13px] text-pop-deep')}>The caption preview couldn't start: {failed}. Exports still work.</p>}
    </div>
  )
}
