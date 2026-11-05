import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Card, Word } from '../api'
import { formatTime } from './ui'

const MIN_PX_PER_SECOND = 70

/** Waveform, caption blocks and the playhead. Click anywhere to jump there. */
export function Timeline({
  peaks,
  words,
  cards,
  duration,
  time,
  playing,
  activeCard,
  onSeek,
}: {
  peaks: number[]
  words: Word[]
  cards: Card[]
  duration: number
  time: number
  playing: boolean
  activeCard: number
  onSeek: (time: number) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [viewport, setViewport] = useState(800)
  const pxPerSecond = Math.max(MIN_PX_PER_SECOND, viewport / Math.max(duration, 1))
  const width = Math.ceil(duration * pxPerSecond)
  const height = 92

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const observer = new ResizeObserver(() => setViewport(el.clientWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const ratio = window.devicePixelRatio || 1
    el.width = Math.min(width * ratio, 32000)
    el.height = height * ratio
    const ctx = el.getContext('2d')
    if (!ctx) return
    ctx.setTransform(el.width / width, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, width, height)
    // Waveform: 50 peaks per second, mirrored around the middle of the lower band.
    const mid = 62
    ctx.fillStyle = '#c9ccd8'
    const step = pxPerSecond / 50
    for (let i = 0; i < peaks.length; i += Math.max(1, Math.floor(1 / step))) {
      const h = Math.max(1, peaks[i] * 26)
      ctx.fillRect(i * step, mid - h, Math.max(1, step * 0.8), h * 2)
    }
  }, [peaks, width, pxPerSecond])

  // Follow the playhead while playing.
  useEffect(() => {
    const el = scroller.current
    if (!el || !playing) return
    const x = time * pxPerSecond
    if (x < el.scrollLeft + 40 || x > el.scrollLeft + el.clientWidth - 80) el.scrollLeft = x - el.clientWidth * 0.25
  }, [time, playing, pxPerSecond])

  const ticks = Math.max(1, Math.round(120 / pxPerSecond))
  return (
    <div
      ref={scroller}
      className="relative overflow-x-auto overflow-y-hidden rounded-[14px] bg-paper ring-1 ring-rule [scrollbar-width:thin]"
      role="slider"
      aria-label="Timeline"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(time)}
      aria-valuetext={formatTime(time)}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') onSeek(Math.min(duration, time + 1))
        if (e.key === 'ArrowLeft') onSeek(Math.max(0, time - 1))
      }}
    >
      <div
        className="relative cursor-pointer"
        style={{ width, height }}
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          onSeek(Math.max(0, Math.min(duration, (e.clientX - rect.left) / pxPerSecond)))
        }}
      >
        {Array.from({ length: Math.floor(duration / ticks) + 1 }, (_, i) => (
          <span key={i} className="absolute top-1 font-mono text-[10.5px] text-ink-mute" style={{ left: i * ticks * pxPerSecond + 3 }}>
            {formatTime(i * ticks)}
          </span>
        ))}
        <canvas ref={canvas} className="absolute inset-0" style={{ width, height }} />
        {cards.map((card, n) => (
          <span
            key={`${card.start}-${n}`}
            className={`absolute top-[20px] flex h-[22px] items-center overflow-hidden whitespace-nowrap rounded-[6px] px-1.5 text-[11.5px] font-semibold ${n === activeCard ? 'bg-pop text-white' : 'bg-key-soft text-key-deep'}`}
            style={{ left: card.start * pxPerSecond, width: Math.max(4, (card.end - card.start) * pxPerSecond - 2) }}
            title={card.indices.map((i) => words[i]?.text).join(' ')}
          >
            {card.indices.map((i) => words[i]?.text).join(' ')}
          </span>
        ))}
        <span className="pointer-events-none absolute inset-y-0 w-[2px] bg-ink" style={{ left: time * pxPerSecond }}>
          <span className="absolute -left-[5px] top-0 h-3 w-3 rounded-full bg-ink" />
        </span>
      </div>
    </div>
  )
}
