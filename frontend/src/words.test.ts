// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Word } from './api'
import { replaceWord, useHistory, wordAt } from './words'

const w = (text: string, start: number, end: number, extra: Partial<Word> = {}): Word => ({ text, start, end, emph: null, emoji: null, br: false, ...extra })
const words = [w('stop', 0, 0.4), w('scrolling', 0.4, 1.0, { emph: true, emoji: '🔥', br: true }), w('now', 1.6, 2.0)]

describe('replaceWord', () => {
  it('fixes a word in place, keeping its timing and settings', () => {
    const out = replaceWord(words, 1, 'scrollin')
    expect(out[1]).toEqual({ ...words[1], text: 'scrollin' })
  })

  it('splits one word into several within its time slot', () => {
    const out = replaceWord(words, 1, 'scroll ing')
    expect(out.map((x) => x.text)).toEqual(['stop', 'scroll', 'ing', 'now'])
    expect(out[1].start).toBe(0.4)
    expect(out[2].end).toBe(1)
    expect(out[1].end).toBe(out[2].start)
    expect(out[1].emoji).toBe('🔥') // the first piece keeps the emoji and emphasis
    expect(out[2].br).toBe(true) // the last piece keeps the caption break
  })

  it('deletes the word when the text is empty', () => {
    expect(replaceWord(words, 0, '  ').map((x) => x.text)).toEqual(['scrolling', 'now'])
  })
})

describe('wordAt', () => {
  it('finds the word being spoken, and nothing during a long pause', () => {
    expect(wordAt(words, 0.1)).toBe(0)
    expect(wordAt(words, 0.99)).toBe(1)
    expect(wordAt(words, 1.3)).toBe(1) // a short gap keeps the last word
    expect(wordAt(words, 1.7)).toBe(2)
    expect(wordAt([w('a', 0, 0.2), w('b', 3, 3.2)], 1.5)).toBe(-1)
    expect(wordAt(words, -1)).toBe(-1)
  })
})

describe('useHistory', () => {
  it('undoes and redoes edits once each', () => {
    const { result } = renderHook(() => useHistory(words))
    act(() => result.current.commit(replaceWord(result.current.words, 0, 'go')))
    act(() => result.current.commit(replaceWord(result.current.words, 2, 'today')))
    expect(result.current.words.map((x) => x.text)).toEqual(['go', 'scrolling', 'today'])
    act(() => result.current.undo())
    expect(result.current.words.map((x) => x.text)).toEqual(['go', 'scrolling', 'now'])
    act(() => result.current.undo())
    expect(result.current.words).toBe(words)
    expect(result.current.canUndo).toBe(false)
    act(() => result.current.redo())
    act(() => result.current.redo())
    expect(result.current.words.map((x) => x.text)).toEqual(['go', 'scrolling', 'today'])
    expect(result.current.canRedo).toBe(false)
  })
})
