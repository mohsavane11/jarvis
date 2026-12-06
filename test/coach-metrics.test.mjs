/**
 * The public-speaking coach's measurements (src/lib/coach/metrics.ts).
 *
 * These numbers are what the coach's advice stands on and what the user
 * compares from one session to the next, so a regression here is a coach that
 * confidently tells someone they said "euh" eleven times when they said it
 * twice. The module is TypeScript in src/, loaded through tsx so the test runs
 * on every Node version the project supports.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tsImport } from 'tsx/esm/api'

const m = await tsImport('../src/lib/coach/metrics.ts', import.meta.url)

/** Words at a steady rate, `step` seconds apart, with optional extra gaps
 *  after given indexes. */
function timed(text, { step = 0.4, length = 0.3, gaps = {} } = {}) {
  let t = 0
  return text.split(' ').map((w, i) => {
    const word = { text: ` ${w}`, start: t, end: t + length }
    t += step + (gaps[i] ?? 0)
    return word
  })
}

test('pace is words per minute over the speech, not the recording', () => {
  // 20 words, 0.4 s apart: the first starts at 0, the last ends at 7.9 s.
  const words = timed(Array.from({ length: 20 }, (_, i) => `mot${i}`).join(' '))
  const r = m.analyse(words, 30)
  assert.equal(r.wordCount, 20)
  assert.equal(r.speakingSec, 7.9)
  assert.equal(r.wpm, Math.round((20 * 60) / 7.9))
  assert.equal(r.pace, 'confortable') // 152 words a minute
  assert.equal(m.paceOf(185), 'rapide')
  assert.equal(m.paceOf(90), 'lent')
})

test('pauses and long pauses are counted from the gaps between words', () => {
  const words = timed('un deux trois quatre cinq six', { gaps: { 1: 0.8, 3: 2.5 } })
  const r = m.analyse(words, 10)
  assert.equal(r.pauses.count, 2)
  assert.equal(r.pauses.long, 1)
  assert.equal(r.pauses.longestSec, 2.6)
})

test('fillers: single words, pairs, and clause-final tics only at a clause end', () => {
  const words = timed(
    "Bonjour, euh, du coup je vais parler de quoi de neuf, enfin, c'est bien, quoi. En fait voilà le plan",
  )
  const r = m.analyse(words, 20)
  const by = Object.fromEntries(r.fillers.byWord)
  assert.equal(by.euh, 1)
  assert.equal(by['du coup'], 1)
  assert.equal(by['en fait'], 1)
  assert.equal(by.enfin, 1)
  // "quoi de neuf" is a question, "quoi." is a tic.
  assert.equal(by.quoi, 1)
  // "voilà le plan" is not a tic.
  assert.equal(by['voilà'], undefined)
  assert.equal(r.fillers.total, 5)
  // Every word of every filler is marked for highlighting, pairs included.
  assert.equal(r.fillers.indexes.length, 7)
})

test('a filler at the very end of the speech counts even without punctuation', () => {
  const r = m.analyse(timed('et voilà'), 2)
  assert.deepEqual(r.fillers.byWord, [['voilà', 1]])
})

test('repetitions skip the doubles French grammar requires', () => {
  const r = m.analyse(timed('je je pense que nous nous sommes trompés sur le le projet'), 10)
  assert.equal(r.repetitions, 2)
})

test('longest run is the longest stretch without a pause', () => {
  const words = timed('a b c d e f g h', { gaps: { 2: 1 } })
  const r = m.analyse(words, 10)
  // Words 3..7 run from 2.2 s to 4.1 s.
  assert.equal(r.longestRunSec, 1.9)
})

test('an empty transcript gives zeros, not NaN', () => {
  const r = m.analyse([], 5)
  assert.equal(r.wpm, 0)
  assert.equal(r.speakingSec, 0)
  assert.equal(r.fillers.perMinute, 0)
  assert.deepEqual(r.wpmWindows, [])
})

test('pace windows show a speaker accelerating', () => {
  // 30 s at one word a second, then 30 s at two words a second.
  const words = []
  for (let t = 0; t < 30; t += 1) words.push({ text: ' a', start: t, end: t + 0.3 })
  for (let t = 30; t < 60; t += 0.5) words.push({ text: ' b', start: t, end: t + 0.3 })
  const r = m.analyse(words, 60)
  assert.equal(r.wpmWindows.length, 2)
  assert.ok(r.wpmWindows[1] > r.wpmWindows[0] * 1.8)
})

test('hesitations: a voiced gap between words is found, a silent one is not', () => {
  const rate = 16000
  const pcm = new Float32Array(rate * 4)
  const tone = (from, to, amp) => {
    for (let i = Math.floor(from * rate); i < Math.floor(to * rate); i++) {
      pcm[i] = amp * Math.sin((2 * Math.PI * 150 * i) / rate)
    }
  }
  tone(0, 0.5, 0.5) // word 1
  tone(0.6, 1.1, 0.4) // "euhhh", not transcribed
  tone(1.3, 1.8, 0.5) // word 2
  tone(3.0, 3.5, 0.5) // word 3, after a silent gap
  const words = [
    { text: ' Alors', start: 0, end: 0.5 },
    { text: ' voici', start: 1.3, end: 1.8 },
    { text: ' tout.', start: 3.0, end: 3.5 },
  ]
  const found = m.findHesitations(pcm, rate, words)
  assert.equal(found.length, 1)
  assert.ok(found[0].start >= 0.5 && found[0].start < 1.1)
})
