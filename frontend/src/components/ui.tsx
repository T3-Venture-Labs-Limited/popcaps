import { clsx, type ClassValue } from 'clsx'
import { Loader2 } from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { createPortal } from 'react-dom'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

type Variant = 'pop' | 'ink' | 'line' | 'ghost' | 'danger' | 'key'

const variants: Record<Variant, string> = {
  // Pop pink: the one action a screen is for.
  pop: 'bg-pop text-white shadow-[0_3px_0_var(--color-pop-deep)] hover:-translate-y-px hover:shadow-[0_4px_0_var(--color-pop-deep)] active:translate-y-0.5 active:shadow-[0_1px_0_var(--color-pop-deep)]',
  ink: 'bg-ink text-white hover:bg-ink-soft',
  key: 'bg-key text-white shadow-[0_3px_0_var(--color-key-deep)] hover:-translate-y-px active:translate-y-0.5 active:shadow-[0_1px_0_var(--color-key-deep)]',
  line: 'bg-paper text-ink ring-1 ring-rule-strong hover:ring-ink',
  ghost: 'text-ink-soft hover:bg-mist hover:text-ink',
  danger: 'bg-paper text-bad ring-1 ring-rule-strong hover:ring-bad',
}

export function Button({
  variant = 'line',
  size = 'md',
  loading,
  className,
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[11px] font-semibold transition-all duration-150 disabled:pointer-events-none disabled:opacity-40',
        size === 'sm' && 'h-8 px-3 text-[13.5px]',
        size === 'md' && 'h-10 px-4 text-[14.5px]',
        size === 'lg' && 'h-12 px-5 text-[16px]',
        variants[variant],
        className,
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  )
}

export function Field({
  label,
  hint,
  children,
  className,
  group,
}: {
  label: ReactNode
  hint?: ReactNode
  children: ReactNode
  className?: string
  group?: boolean
}) {
  const Tag = group ? 'div' : 'label'
  return (
    <Tag className={cn('flex flex-col gap-2', className)} {...(group ? { role: 'group' } : {})}>
      <span className="text-[13.5px] font-semibold text-ink">{label}</span>
      {children}
      {hint && <span className="text-[13px] leading-relaxed text-ink-mute">{hint}</span>}
    </Tag>
  )
}

const control =
  'w-full rounded-[10px] bg-paper px-3 text-[15px] text-ink placeholder:text-ink-mute outline-none ring-1 ring-rule-strong transition focus:ring-2 focus:ring-key'

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(control, 'h-10', className)} {...props} />
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(control, 'h-10 cursor-pointer pr-8', className)} {...props} />
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(control, 'py-2.5 leading-relaxed', className)} {...props} />
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex cursor-pointer items-center gap-3 text-left text-[14.5px]">
      <span className={cn('flex h-6 w-10 shrink-0 rounded-full p-[3px] transition-colors', checked ? 'bg-key' : 'bg-rule-strong')}>
        <span className={cn('h-[18px] w-[18px] rounded-full bg-white shadow transition-transform duration-200', checked && 'translate-x-4')} />
      </span>
      {label}
    </button>
  )
}

/** Segmented choice; the selected option gets the pop block. */
export function Choice<T extends string | number>({
  value,
  options,
  onChange,
  className,
  label,
}: {
  value: T
  options: { value: T; label: ReactNode; title?: string }[]
  onChange: (value: T) => void
  className?: string
  label?: string
}) {
  return (
    <div role="group" aria-label={label} className={cn('inline-flex gap-0.5 rounded-[11px] bg-mist p-[3px] ring-1 ring-rule', className)}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          title={o.title}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex-1 cursor-pointer whitespace-nowrap rounded-[8px] px-3 py-1.5 text-[13.5px] font-semibold transition-colors',
            value === o.value ? 'pop-block' : 'text-ink-soft hover:bg-paper hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (v: number) => void
  format?: (v: number) => string
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-baseline justify-between text-[13.5px] font-semibold">
        {label}
        <span className="font-mono text-[12.5px] font-normal text-ink-mute">{format ? format(value) : value}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

export function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 rounded-[10px] px-1.5 py-1 text-[13.5px] font-semibold hover:bg-mist">
      <span className="relative h-7 w-7 shrink-0 overflow-hidden rounded-[8px] ring-1 ring-rule-strong" style={{ background: value }}>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="absolute inset-0 cursor-pointer opacity-0" aria-label={label} />
      </span>
      {label}
    </label>
  )
}

/**
 * A panel that opens from a trigger. It renders in a portal with fixed positioning, so
 * scrolling or clipped containers (like the bottom console) can never hide it.
 */
export function Popover({
  trigger,
  children,
  align = 'left',
  side = 'top',
  className,
  open: controlledOpen,
  onOpenChange,
}: {
  trigger: (open: boolean) => ReactNode
  children: ReactNode
  align?: 'left' | 'right' | 'center'
  side?: 'top' | 'bottom'
  className?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [innerOpen, setInnerOpen] = useState(false)
  const open = controlledOpen ?? innerOpen
  const setOpen = (value: boolean) => {
    setInnerOpen(value)
    onOpenChange?.(value)
  }
  const anchor = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null)

  useLayoutEffect(() => {
    if (!open) {
      setPos(null)
      return
    }
    const place = () => {
      const a = anchor.current?.getBoundingClientRect()
      if (!a) return
      const width = panel.current?.offsetWidth ?? 340
      const gap = 10
      const margin = 10
      let left = align === 'left' ? a.left : align === 'right' ? a.right - width : a.left + a.width / 2 - width / 2
      left = Math.max(margin, Math.min(left, window.innerWidth - width - margin))
      if (side === 'top') setPos({ left, bottom: window.innerHeight - a.top + gap, maxHeight: a.top - gap - margin })
      else setPos({ left, top: a.bottom + gap, maxHeight: window.innerHeight - a.bottom - gap - margin })
    }
    place()
    // Re-place when the panel's content changes size (switching tabs inside it, for example).
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    if (panel.current) observer?.observe(panel.current)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, align, side])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (anchor.current?.contains(t) || panel.current?.contains(t)) return
      if ((t as Element).closest?.('[data-keep-popover]')) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return (
    <div ref={anchor} className="relative">
      <div onClick={() => setOpen(!open)}>{trigger(open)}</div>
      {open &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            className={cn(
              'sheet fixed z-[90] w-[min(360px,calc(100vw-20px))] overflow-y-auto p-4 shadow-[0_24px_60px_-18px_rgba(14,14,20,0.45),0_0_0_1px_var(--color-rule)]',
              pos ? 'pop-in' : 'invisible',
              className,
            )}
            style={pos ? { left: pos.left, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight } : { left: 0, top: 0 }}
          >
            {children}
          </div>,
          document.body,
        )}
    </div>
  )
}

export function formatTime(seconds: number | null | undefined, fine = false) {
  if (seconds == null || !Number.isFinite(seconds)) return '–'
  const s = Math.max(0, seconds)
  const m = Math.floor(s / 60)
  const rest = s - m * 60
  return fine ? `${m}:${rest.toFixed(2).padStart(5, '0')}` : `${m}:${String(Math.floor(rest)).padStart(2, '0')}`
}

export function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(bytes > 100 * 1024 * 1024 ? 0 : 1)} MB`
}

export function timeAgo(iso: string) {
  const seconds = (Date.now() - new Date(iso).getTime()) / 1000
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
