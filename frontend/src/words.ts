import { useCallback, useRef, useState } from 'react'
import type { Word } from './api'

/**
 * Replace one word with new text, keeping its time slot. Several words share the slot by
 * length; an empty text deletes the word. Mirrors the engine's re-timing for one word.
 */
export function replaceWord(words: Word[], index: number, text: string): Word[] {
  const word = words[index]
  if (!word) return words
  const parts = text.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return words.filter((_, i) => i !== index)
  if (parts.length === 1) return words.map((w, i) => (i === index ? { ...w, text: parts[0] } : w))
  const weights = parts.map((p) => p.length + 2)
  const total = weights.reduce((a, b) => a + b, 0)
  let t = word.start
  const span = word.end - word.start
  const replaced = parts.map((part, k) => {
    const length = (span * weights[k]) / total
    const piece: Word = {
      text: part,
      start: round(t),
      end: round(t + length),
      emph: k === 0 ? word.emph : null,
      emoji: k === 0 ? word.emoji : null,
      br: k === parts.length - 1 ? word.br : false,
    }
    t += length
    return piece
  })
  return [...words.slice(0, index), ...replaced, ...words.slice(index + 1)]
}

/** The word being spoken at ``time`` (or the last one before it), by binary search. */
export function wordAt(words: Word[], time: number): number {
  let lo = 0
  let hi = words.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (words[mid].start <= time) {
      found = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  if (found >= 0 && time > words[found].end + 0.6) return -1 // a pause: nothing is being said
  return found
}

/** Undo and redo for transcript edits. Kept in a ref so StrictMode's double updates can't double-record. */
export function useHistory(initial: Word[]) {
  const state = useRef({ words: initial, past: [] as Word[][], future: [] as Word[][] })
  const [, force] = useState(0)
  const rerender = () => force((n) => n + 1)

  const commit = useCallback((next: Word[]) => {
    const s = state.current
    if (s.words === next) return
    s.past = [...s.past.slice(-79), s.words]
    s.future = []
    s.words = next
    rerender()
  }, [])
  const undo = useCallback(() => {
    const s = state.current
    const previous = s.past.at(-1)
    if (!previous) return
    s.past = s.past.slice(0, -1)
    s.future = [s.words, ...s.future]
    s.words = previous
    rerender()
  }, [])
  const redo = useCallback(() => {
    const s = state.current
    const next = s.future[0]
    if (!next) return
    s.future = s.future.slice(1)
    s.past = [...s.past, s.words]
    s.words = next
    rerender()
  }, [])
  const reset = useCallback((next: Word[]) => {
    state.current = { words: next, past: [], future: [] }
    rerender()
  }, [])
  const s = state.current
  return { words: s.words, commit, undo, redo, reset, canUndo: s.past.length > 0, canRedo: s.future.length > 0 }
}

const round = (n: number) => Math.round(n * 1000) / 1000
