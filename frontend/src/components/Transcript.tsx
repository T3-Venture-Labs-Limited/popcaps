import { Check, Pencil, RefreshCw, X } from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import type { Card, Word } from '../api'
import { WordPanel } from './WordPanel'
import { Popover, cn, formatTime } from './ui'

/** Caption lines as the viewer will read them. Click a word to jump to it and change it. */
export function Transcript({
  words,
  cards,
  active,
  selected,
  playing,
  onSelect,
  onSeek,
  onWords,
  onEditLine,
  onResync,
  busyLine,
}: {
  words: Word[]
  cards: Card[]
  active: number
  selected: number | null
  playing: boolean
  onSelect: (index: number | null) => void
  onSeek: (time: number) => void
  onWords: (words: Word[]) => void
  onEditLine: (start: number, end: number, text: string) => Promise<void>
  onResync: (start: number, end: number) => void
  busyLine: number | null
}) {
  const list = useRef<HTMLOListElement>(null)
  const activeCard = cards.findIndex((c) => c.indices.includes(active))

  // Keep the line being spoken in view, while playing and after seeking, but never move the
  // list while a word is open for editing.
  useEffect(() => {
    if (activeCard < 0 || selected != null) return
    const row = list.current?.children[activeCard] as HTMLElement | undefined
    const box = list.current?.parentElement
    if (!row || !box) return
    const offset = row.getBoundingClientRect().top - box.getBoundingClientRect().top
    const top = box.scrollTop + offset - box.clientHeight / 3
    if (Math.abs(offset - box.clientHeight / 3) > box.clientHeight / 3) box.scrollTo({ top, behavior: playing ? 'smooth' : 'auto' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCard])

  return (
    <ol ref={list} className="flex flex-col">
      {cards.map((card, n) => (
        <Line
          key={`${card.indices[0]}-${card.indices.length}`}
          card={card}
          words={words}
          active={activeCard === n ? active : -1}
          selected={selected}
          lineIsActive={activeCard === n}
          busy={busyLine === card.indices[0]}
          onSelect={onSelect}
          onSeek={onSeek}
          onWords={onWords}
          onEditLine={onEditLine}
          onResync={onResync}
          allWords={words}
        />
      ))}
    </ol>
  )
}

const Line = memo(function Line({
  card,
  words,
  active,
  selected,
  lineIsActive,
  busy,
  onSelect,
  onSeek,
  onWords,
  onEditLine,
  onResync,
  allWords,
}: {
  card: Card
  words: Word[]
  active: number
  selected: number | null
  lineIsActive: boolean
  busy: boolean
  onSelect: (index: number | null) => void
  onSeek: (time: number) => void
  onWords: (words: Word[]) => void
  onEditLine: (start: number, end: number, text: string) => Promise<void>
  onResync: (start: number, end: number) => void
  allWords: Word[]
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const first = card.indices[0]
  const last = card.indices[card.indices.length - 1]
  const text = card.indices.map((i) => words[i]?.text ?? '').join(' ')

  const save = async () => {
    if (draft.trim() === text) return setEditing(false)
    setSaving(true)
    try {
      await onEditLine(first, last + 1, draft)
      setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  return (
    <li
      className={cn(
        'group relative flex items-start gap-3 rounded-[12px] px-3 py-2 transition-colors',
        lineIsActive ? 'bg-key-soft' : 'hover:bg-mist',
      )}
    >
      <button
        type="button"
        onClick={() => onSeek(card.start)}
        className="mt-[3px] w-[52px] shrink-0 cursor-pointer text-left font-mono text-[12.5px] tabular-nums text-ink-mute hover:text-key"
        title="Play from here"
      >
        {formatTime(card.start, true)}
      </button>
      {editing ? (
        <form
          className="flex min-w-0 flex-1 items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
            aria-label="Caption text"
            className="h-9 min-w-0 flex-1 rounded-[9px] bg-paper px-2.5 text-[16px] outline-none ring-2 ring-key"
          />
          <button type="submit" disabled={saving} aria-label="Save caption" className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[9px] bg-key text-white disabled:opacity-50">
            <Check className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => setEditing(false)} aria-label="Cancel" className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[9px] text-ink-soft hover:bg-paper">
            <X className="h-4 w-4" />
          </button>
        </form>
      ) : (
        <p className="min-w-0 flex-1 text-[17px] leading-[1.9]">
          {card.indices.map((i) => (
            <WordChip
              key={i}
              index={i}
              word={words[i]}
              active={i === active}
              selected={i === selected}
              emphasized={card.emphasis.includes(i)}
              onSelect={onSelect}
              onWords={onWords}
              allWords={allWords}
            />
          ))}
        </p>
      )}
      {!editing && (
        <span className="flex shrink-0 items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
          <button
            type="button"
            onClick={() => {
              setDraft(text)
              setEditing(true)
            }}
            title="Edit this caption"
            aria-label="Edit this caption"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-ink-soft hover:bg-paper hover:text-ink"
          >
            <Pencil className="h-[15px] w-[15px]" />
          </button>
          <button
            type="button"
            onClick={() => onResync(first, last + 1)}
            disabled={busy}
            title="Re-sync: listen to this line again and fix its timing"
            aria-label="Re-sync this caption's timing"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-ink-soft hover:bg-paper hover:text-ink disabled:cursor-wait"
          >
            <RefreshCw className={cn('h-[15px] w-[15px]', busy && 'animate-spin')} />
          </button>
        </span>
      )}
    </li>
  )
})

function WordChip({
  index,
  word,
  active,
  selected,
  emphasized,
  onSelect,
  onWords,
  allWords,
}: {
  index: number
  word: Word | undefined
  active: boolean
  selected: boolean
  emphasized: boolean
  onSelect: (index: number | null) => void
  onWords: (words: Word[]) => void
  allWords: Word[]
}) {
  if (!word) return null
  const chip = (
    <button
      type="button"
      data-word={index}
      onClick={() => onSelect(selected ? null : index)}
      className={cn(
        'mr-[0.28em] inline cursor-pointer rounded-[5px] px-[3px] py-[1px] transition-colors duration-75',
        active ? 'pop-block' : selected ? 'bg-ink text-white' : 'hover:bg-rule',
        emphasized && !active && !selected && 'underline decoration-caption decoration-[5px] underline-offset-[5px]',
      )}
    >
      {word.text}
      {word.emoji && <span className="ml-0.5">{word.emoji}</span>}
      {word.br && <span className="ml-0.5 text-ink-mute" title="A new caption starts after this word">⏎</span>}
    </button>
  )
  if (!selected) return chip
  return (
    <Popover open side="bottom" align="left" onOpenChange={(open) => !open && onSelect(null)} trigger={() => chip} className="w-[min(340px,calc(100vw-20px))]">
      <WordPanel index={index} words={allWords} onWords={onWords} onClose={() => onSelect(null)} />
    </Popover>
  )
}
