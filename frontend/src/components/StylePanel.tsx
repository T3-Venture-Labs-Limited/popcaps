import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { toast } from 'sonner'
import { api, type FontInfo, type Preset } from '../api'
import { Button, Choice, ColorInput, Field, Input, Select, Slider, cn } from './ui'

const loaded = new Set<string>()

/** Make the caption fonts available to the page, so style tiles show the real typefaces. */
export function useFontFaces(fonts: FontInfo[] | undefined) {
  const [, setReady] = useState(0)
  useEffect(() => {
    if (!fonts) return
    for (const f of fonts) {
      if (loaded.has(f.name)) continue
      loaded.add(f.name)
      const face = new FontFace(`pc-${f.name}`, `url(${f.url})`)
      face
        .load()
        .then((ready) => {
          document.fonts.add(ready)
          setReady((n) => n + 1)
        })
        .catch(() => loaded.delete(f.name))
    }
  }, [fonts])
}

/** A sample caption drawn in a preset's own font and colours. */
export function Sample({ preset, text = 'Pop caps', className }: { preset: Preset; text?: string; className?: string }) {
  const words = text.split(' ')
  const shown = (w: string) => (preset.case === 'upper' ? w.toUpperCase() : preset.case === 'lower' ? w.toLowerCase() : w)
  const stroke = preset.outline > 0 && preset.box === 'none' ? `${Math.max(1.2, preset.outline * 22)}px ${preset.outline_color}` : undefined
  const glow = preset.blur > 0 ? `0 0 ${preset.blur * 60}px ${preset.outline_color}, 0 0 ${preset.blur * 30}px ${preset.outline_color}` : undefined
  const shadow = preset.shadow > 0 ? `${preset.shadow * 30}px ${preset.shadow * 30}px 0 ${hexAlpha(preset.shadow_color, preset.shadow_alpha)}` : undefined
  const base: CSSProperties = {
    fontFamily: `"pc-${preset.font}", sans-serif`,
    WebkitTextStroke: stroke,
    paintOrder: 'stroke fill',
    textShadow: [glow, shadow].filter(Boolean).join(', ') || undefined,
    letterSpacing: `${preset.spacing}em`,
    transform: preset.tilt ? `rotate(${-preset.tilt}deg)` : undefined,
  }
  return (
    <span
      className={cn('inline-flex flex-wrap items-center justify-center gap-x-[0.25em] leading-[1.15]', className)}
      style={{ ...base, ...(preset.box === 'line' ? { background: hexAlpha(preset.box_color, preset.box_alpha), padding: '0.1em 0.3em', borderRadius: 4 } : {}) }}
    >
      {words.map((w, i) => {
        const active = i === 0
        const color = preset.mode === 'karaoke' ? (active ? preset.active_color : preset.text_color) : active ? preset.active_color : preset.text_color
        const boxed = preset.box === 'word' && active
        return (
          <span
            key={i}
            style={{
              color,
              opacity: !active && preset.mode === 'group' ? Math.max(0.35, preset.inactive_alpha) : 1,
              ...(boxed ? { background: hexAlpha(preset.box_color, preset.box_alpha), padding: '0 0.18em', borderRadius: 3 } : {}),
            }}
          >
            {shown(w)}
          </span>
        )
      })}
    </span>
  )
}

export function StylePanel({
  presets,
  fonts,
  presetId,
  style,
  effective,
  onPreset,
  onStyle,
}: {
  presets: Preset[]
  fonts: FontInfo[]
  presetId: string
  style: Partial<Preset>
  effective: Preset | undefined
  onPreset: (id: string) => void
  onStyle: (style: Partial<Preset>) => void
}) {
  const [tab, setTab] = useState<'styles' | 'customize'>('styles')
  return (
    <div className="flex flex-col gap-4">
      <Choice
        label="Style panel"
        value={tab}
        onChange={setTab}
        className="w-full"
        options={[
          { value: 'styles', label: 'Styles' },
          { value: 'customize', label: Object.keys(style).length ? `Customize · ${Object.keys(style).length}` : 'Customize' },
        ]}
      />
      {tab === 'styles' ? (
        <Gallery presets={presets} presetId={presetId} edited={Object.keys(style).length > 0} onPreset={onPreset} />
      ) : effective ? (
        <Customize preset={effective} fonts={fonts} presetId={presetId} style={style} onStyle={onStyle} onSaved={onPreset} />
      ) : null}
    </div>
  )
}

function Gallery({ presets, presetId, edited, onPreset }: { presets: Preset[]; presetId: string; edited: boolean; onPreset: (id: string) => void }) {
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: api.deletePreset,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['presets'] }),
  })
  return (
    <div className="flex flex-col gap-2">
      {edited && <p className="rounded-[10px] bg-caption/40 px-3 py-2 text-[13px]">Picking a style replaces your changes. Save them under Customize first to keep them.</p>}
      <ul className="grid grid-cols-2 gap-2">
        {presets.map((p) => (
          <li key={p.id} className="relative">
            <button
              type="button"
              onClick={() => onPreset(p.id)}
              aria-pressed={p.id === presetId}
              title={p.description}
              className={cn(
                'flex w-full cursor-pointer flex-col overflow-hidden rounded-[12px] text-left ring-1 transition-all',
                p.id === presetId ? 'ring-[3px] ring-pop' : 'ring-rule hover:ring-ink',
              )}
            >
              <span className="flex h-[74px] items-center justify-center bg-[linear-gradient(135deg,#3a3f55,#14151d)] px-2 text-[21px]">
                <Sample preset={p} />
              </span>
              <span className="flex items-center justify-between px-2.5 py-1.5 text-[13px] font-semibold">
                {p.name}
                {!p.builtin && <span className="text-[11px] font-normal text-ink-mute">yours</span>}
              </span>
            </button>
            {!p.builtin && (
              <button
                type="button"
                aria-label={`Delete ${p.name}`}
                onClick={() => confirmDelete(p, () => remove.mutate(p.id))}
                className="absolute right-1.5 top-1.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] bg-ink/70 text-white hover:bg-bad"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

function confirmDelete(p: Preset, run: () => void) {
  toast(`Delete your style "${p.name}"?`, { action: { label: 'Delete', onClick: run } })
}

const FONT_SIZES = { min: 0.025, max: 0.11 }

function Customize({
  preset,
  fonts,
  presetId,
  style,
  onStyle,
  onSaved,
}: {
  preset: Preset
  fonts: FontInfo[]
  presetId: string
  style: Partial<Preset>
  onStyle: (style: Partial<Preset>) => void
  onSaved: (id: string) => void
}) {
  const queryClient = useQueryClient()
  const fontInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const set = <K extends keyof Preset>(key: K, value: Preset[K]) => onStyle({ ...style, [key]: value })
  const upload = useMutation({
    mutationFn: api.uploadFont,
    onSuccess: (font) => {
      queryClient.invalidateQueries({ queryKey: ['fonts'] })
      set('font', font.name)
      toast.success(`Added ${font.name}`)
    },
    onError: (e) => toast.error(e.message),
  })
  const save = useMutation({
    mutationFn: () => api.savePreset(name.trim(), presetId, style),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['presets'] })
      onSaved(saved.id)
      setName('')
      toast.success(`Saved "${saved.name}" to your styles`)
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="flex flex-col gap-4">
      <Field label="Font" group>
        <div className="flex gap-2">
          <Select value={preset.font} onChange={(e) => set('font', e.target.value)} aria-label="Font">
            {fonts.map((f) => (
              <option key={f.name} value={f.name}>
                {f.name}
                {f.bundled ? '' : ' (yours)'}
              </option>
            ))}
          </Select>
          <input
            ref={fontInput}
            type="file"
            accept=".ttf,.otf"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) upload.mutate(file)
            }}
          />
          <Button aria-label="Upload a font" title="Upload a .ttf or .otf font" loading={upload.isPending} onClick={() => fontInput.current?.click()} className="w-10 !px-0">
            {!upload.isPending && <Upload className="h-4 w-4" />}
          </Button>
        </div>
      </Field>
      <Slider label="Size" value={preset.size} min={FONT_SIZES.min} max={FONT_SIZES.max} step={0.001} onChange={(v) => set('size', v)} format={(v) => `${Math.round(v * 1000) / 10}%`} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Letters" group>
          <Choice label="Letters" value={preset.case} onChange={(v) => set('case', v)} options={[{ value: 'upper', label: 'AB' }, { value: 'none', label: 'Ab' }, { value: 'lower', label: 'ab' }]} />
        </Field>
        <Field label="Lines" group>
          <Choice label="Lines" value={preset.lines} onChange={(v) => set('lines', v)} options={[{ value: 1, label: 'One' }, { value: 2, label: 'Two' }]} />
        </Field>
      </div>
      <Slider label="Words per caption" value={preset.max_words} min={1} max={10} step={1} onChange={(v) => set('max_words', v)} format={(v) => (v === 1 ? 'one at a time' : `up to ${v}`)} />
      <div className="grid grid-cols-2 gap-x-2 gap-y-1">
        <ColorInput label="Text" value={preset.text_color} onChange={(v) => set('text_color', v)} />
        <ColorInput label={preset.mode === 'karaoke' ? 'Fill' : 'Spoken word'} value={preset.active_color} onChange={(v) => set('active_color', v)} />
        <ColorInput label="Highlight" value={preset.emphasis_color} onChange={(v) => set('emphasis_color', v)} />
        {preset.box === 'none' ? (
          <ColorInput label="Outline" value={preset.outline_color} onChange={(v) => set('outline_color', v)} />
        ) : (
          <ColorInput label="Box" value={preset.box_color} onChange={(v) => set('box_color', v)} />
        )}
      </div>
      {preset.box === 'none' && <Slider label="Outline" value={preset.outline} min={0} max={0.2} step={0.005} onChange={(v) => set('outline', v)} format={(v) => (v ? `${Math.round(v * 100)}` : 'none')} />}
      <Field label="Captions show" group>
        <Choice
          label="Captions show"
          value={preset.mode}
          onChange={(v) => set('mode', v)}
          className="w-full"
          options={[
            { value: 'group', label: 'Highlight', title: 'The caption is shown and the spoken word is highlighted' },
            { value: 'karaoke', label: 'Fill', title: 'The caption fills in as it is spoken' },
            { value: 'reveal', label: 'Build', title: 'Words appear one by one as they are spoken' },
          ]}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Caption enters">
          <Select value={preset.enter} onChange={(e) => set('enter', e.target.value as Preset['enter'])}>
            <option value="pop">Pop</option>
            <option value="bounce">Bounce</option>
            <option value="slide">Slide up</option>
            <option value="drop">Drop in</option>
            <option value="fade">Fade</option>
            <option value="none">Cut</option>
          </Select>
        </Field>
        <Field label="Spoken word">
          <Select value={preset.active_anim} onChange={(e) => set('active_anim', e.target.value as Preset['active_anim'])}>
            <option value="pop">Pops</option>
            <option value="grow">Grows</option>
            <option value="none">Stays still</option>
          </Select>
        </Field>
      </div>

      <div className="flex flex-col gap-2 border-t border-rule pt-4">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) save.mutate()
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this style" aria-label="Style name" maxLength={60} />
          <Button type="submit" variant="key" loading={save.isPending} disabled={!name.trim()}>
            Save style
          </Button>
        </form>
        {Object.keys(style).length > 0 && (
          <button type="button" onClick={() => onStyle({})} className="w-fit cursor-pointer text-[13px] text-key hover:underline">
            Undo all changes to {preset.name}
          </button>
        )}
      </div>
    </div>
  )
}

function hexAlpha(hex: string, alpha: number) {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
  return `${hex}${a.toString(16).padStart(2, '0')}`
}
