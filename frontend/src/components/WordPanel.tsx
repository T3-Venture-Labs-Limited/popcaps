import { useQuery } from '@tanstack/react-query'
import { Minus, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, type Word } from '../api'
import { replaceWord } from '../words'
import { Button, Choice, Switch, cn } from './ui'

const NUDGE = 0.05

export function WordPanel({
  index,
  words,
  onWords,
  onClose,
}: {
  index: number
  words: Word[]
  onWords: (words: Word[]) => void
  onClose: () => void
}) {
  const word = words[index]
  const [text, setText] = useState(word?.text ?? '')
  const emoji = useQuery({ queryKey: ['emoji'], queryFn: api.emoji, staleTime: Infinity })
  useEffect(() => setText(word?.text ?? ''), [word?.text])
  if (!word) return null

  const update = (patch: Partial<Word>) => onWords(words.map((w, i) => (i === index ? { ...w, ...patch } : w)))
  const nudge = (edge: 'start' | 'end', delta: number) => {
    const prev = words[index - 1]
    const next = words[index + 1]
    if (edge === 'start') {
      const start = Math.min(word.end - 0.02, Math.max(prev ? prev.start + 0.02 : 0, word.start + delta))
      const updated = words.map((w, i) => (i === index ? { ...w, start: round(start) } : i === index - 1 && w.end > start ? { ...w, end: round(start) } : w))
      onWords(updated)
    } else {
      const end = Math.max(word.start + 0.02, Math.min(next ? next.end - 0.02 : Infinity, word.end + delta))
      const updated = words.map((w, i) => (i === index ? { ...w, end: round(end) } : i === index + 1 && w.start < end ? { ...w, start: round(end) } : w))
      onWords(updated)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim() !== word.text) onWords(replaceWord(words, index, text))
          if (!text.trim()) onClose()
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Word"
          className="h-10 min-w-0 flex-1 rounded-[10px] bg-paper px-3 text-[17px] font-semibold outline-none ring-1 ring-rule-strong focus:ring-2 focus:ring-key"
        />
        <Button type="submit" variant="key" disabled={text.trim() === word.text}>
          Fix
        </Button>
      </form>

      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold">Highlight</span>
        <Choice
          label="Highlight"
          value={word.emph === true ? 'on' : word.emph === false ? 'off' : 'auto'}
          onChange={(v) => update({ emph: v === 'on' ? true : v === 'off' ? false : null })}
          options={[
            { value: 'auto', label: 'Automatic' },
            { value: 'on', label: 'Always' },
            { value: 'off', label: 'Never' },
          ]}
        />
      </div>

      <div className="flex flex-col gap-2">
        <span className="flex items-center justify-between text-[13px] font-semibold">
          Emoji
          {word.emoji && (
            <button type="button" onClick={() => update({ emoji: null })} className="cursor-pointer text-[12.5px] font-normal text-key hover:underline">
              Remove {word.emoji}
            </button>
          )}
        </span>
        <div className="grid max-h-[124px] grid-cols-9 gap-0.5 overflow-y-auto rounded-[10px] bg-mist p-1">
          {(emoji.data ?? []).map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => update({ emoji: word.emoji === e ? null : e })}
              aria-pressed={word.emoji === e}
              className={cn('flex aspect-square cursor-pointer items-center justify-center rounded-[7px] text-[18px] hover:bg-paper', word.emoji === e && 'bg-paper ring-2 ring-pop')}
            >
              {e}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold">Timing</span>
        <div className="grid grid-cols-2 gap-2">
          <Nudger label="Starts" value={word.start} onDown={() => nudge('start', -NUDGE)} onUp={() => nudge('start', NUDGE)} />
          <Nudger label="Ends" value={word.end} onDown={() => nudge('end', -NUDGE)} onUp={() => nudge('end', NUDGE)} />
        </div>
      </div>

      <Switch checked={word.br} onChange={(br) => update({ br })} label="Start a new caption after this word" />

      <button
        type="button"
        onClick={() => {
          onWords(words.filter((_, i) => i !== index))
          onClose()
        }}
        className="flex w-fit cursor-pointer items-center gap-1.5 text-[13.5px] text-bad hover:underline"
      >
        <Trash2 className="h-4 w-4" /> Delete this word
      </button>
    </div>
  )
}

function Nudger({ label, value, onDown, onUp }: { label: string; value: number; onDown: () => void; onUp: () => void }) {
  return (
    <div className="flex items-center justify-between rounded-[10px] bg-mist px-1 py-1">
      <button type="button" onClick={onDown} aria-label={`${label} earlier`} className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] hover:bg-paper">
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span className="flex flex-col items-center leading-tight">
        <span className="text-[11.5px] text-ink-mute">{label}</span>
        <span className="font-mono text-[13px] tabular-nums">{value.toFixed(2)}s</span>
      </span>
      <button type="button" onClick={onUp} aria-label={`${label} later`} className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] hover:bg-paper">
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

const round = (n: number) => Math.round(n * 1000) / 1000
