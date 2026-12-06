/**
 * What can be measured about a speech, from words with timestamps.
 *
 * The coach's feedback is the model's, but the numbers it reasons from are
 * computed here, deterministically, for two reasons. A language model asked to
 * count "euh"s in a transcript, or to work out a speaking rate from it, gets it
 * wrong often enough that the user stops trusting the rest of the advice. And
 * the same numbers drive the panel on screen and the comparison with the last
 * session, which only means something if they are computed the same way every
 * time.
 *
 * No DOM and no audio APIs in here — plain data in, plain data out — so it runs
 * under the Node test runner (test/coach-metrics.test.mjs).
 *
 * Every threshold is a convention, not a law. The ones chosen are the common
 * coaching references for French: roughly 130 to 160 words a minute reads as
 * comfortable, a pause under half a second is just articulation, and a silence
 * of two seconds or more is one the audience notices.
 */

export type Word = {
  /** As the transcriber wrote it, punctuation and leading space included. */
  text: string
  /** Seconds from the start of the recording. */
  start: number
  end: number
}

/** A stretch between words where the voice was audible but said no word —
 *  in practice almost always "euh", "hum" or a drawn-out syllable. */
export type Span = { start: number; end: number }

export type Pace = 'lent' | 'confortable' | 'rapide'

export type Metrics = {
  /** The whole recording. */
  durationSec: number
  /** First word to last word: the speech itself, without the run-up. */
  speakingSec: number
  wordCount: number
  /** Words per minute over speakingSec. */
  wpm: number
  pace: Pace
  /** Words per minute in consecutive 30-second windows: shows a speaker who
   *  starts calm and races by the end, which an average hides. */
  wpmWindows: number[]
  pauses: {
    /** Gaps of PAUSE_SEC or more between words. */
    count: number
    /** Gaps of LONG_PAUSE_SEC or more. */
    long: number
    longestSec: number
    perMinute: number
  }
  /** The longest stretch without a pause, in seconds: "speaking without
   *  breathing", the most common sign of nerves. */
  longestRunSec: number
  fillers: {
    total: number
    perMinute: number
    /** Most frequent first. */
    byWord: Array<[string, number]>
    /** Indexes into `words` of every word that is part of a filler, so the
     *  transcript can highlight them. */
    indexes: number[]
  }
  /** Voiced gaps between words (see `findHesitations`). */
  hesitations: { count: number; perMinute: number }
  /** The same word twice in a row: "le le", "je je". */
  repetitions: number
}

export const PAUSE_SEC = 0.6
export const LONG_PAUSE_SEC = 2
export const PACE_SLOW = 110
export const PACE_FAST = 170

/** Lower-case, strip punctuation, keep apostrophes and hyphens inside words. */
export function clean(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFC')
    .replace(/[’`]/g, "'")
    .replace(/[^\p{L}\p{N}'-]+/gu, ' ')
    .replace(/^[-']+|[-']+$/g, '')
    .trim()
}

/** Ends a clause: "quoi." "enfin," — what separates the tic from the word. */
const endsClause = (text: string) => /[,.;:!?…]\s*$/.test(text.trim())

/**
 * Always fillers, wherever they fall. Spelling variants included: Whisper,
 * when it does transcribe hesitations, spells them inconsistently.
 */
const ALWAYS = new Set(['euh', 'euhh', 'heu', 'hum', 'hmm', 'hm', 'mmh', 'bah', 'beh', 'ben', 'genre'])

/**
 * Fillers only when they close a clause. "quoi" and "voilà" are ordinary words
 * mid-sentence ("quoi de neuf", "voilà le plan") and verbal tics at the end of
 * one ("c'était bien, quoi."). Same for "enfin", "bref" and "bon".
 */
const AT_CLAUSE_END = new Set(['quoi', 'voilà', 'voila', 'enfin', 'bref', 'bon', 'donc'])

/** Two-word tics. Matched on consecutive cleaned words. */
const PAIRS = new Set([
  'du coup',
  'en fait',
  'en gros',
  'tu vois',
  'vous voyez',
  'tu sais',
  'vous savez',
  'je veux dire',
  "j'veux dire",
  'on va dire',
])

/** Words French legitimately doubles: "nous nous sommes", "vous vous êtes". */
const LEGIT_DOUBLE = new Set(['nous', 'vous'])

export function paceOf(wpm: number): Pace {
  if (wpm < PACE_SLOW) return 'lent'
  if (wpm > PACE_FAST) return 'rapide'
  return 'confortable'
}

const perMinute = (n: number, sec: number) => (sec > 0 ? (n * 60) / sec : 0)
const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * Find the fillers. Three-word phrases first, then pairs, then single words,
 * so "je veux dire" is one filler and not a pair plus a stray "dire".
 */
function findFillers(words: Word[]): Metrics['fillers'] & { counts: Map<string, number> } {
  const c = words.map((w) => clean(w.text))
  const used = new Array<boolean>(words.length).fill(false)
  const counts = new Map<string, number>()
  const indexes: number[] = []
  const hit = (label: string, from: number, n: number) => {
    for (let k = from; k < from + n; k++) {
      used[k] = true
      indexes.push(k)
    }
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }

  for (const n of [3, 2]) {
    for (let i = 0; i + n <= c.length; i++) {
      if (used.slice(i, i + n).some(Boolean)) continue
      const phrase = c.slice(i, i + n).join(' ')
      if (PAIRS.has(phrase)) hit(phrase, i, n)
    }
  }
  for (let i = 0; i < c.length; i++) {
    if (used[i]) continue
    const w = c[i]
    if (ALWAYS.has(w)) hit(w === 'heu' || w === 'euhh' ? 'euh' : w, i, 1)
    else if (AT_CLAUSE_END.has(w) && (endsClause(words[i].text) || i === c.length - 1)) {
      hit(w === 'voila' ? 'voilà' : w, i, 1)
    }
  }

  indexes.sort((a, b) => a - b)
  const byWord = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const total = [...counts.values()].reduce((a, b) => a + b, 0)
  return { total, perMinute: 0, byWord, indexes, counts }
}

/**
 * Hesitations the transcriber did not write down.
 *
 * Whisper is trained on subtitles, and subtitles leave out "euh". So a speaker
 * full of hesitations can come back with a clean transcript and a coach that
 * congratulates them on it. The audio still has them: a stretch between two
 * words where the voice is audible but no word was recognised. That is what
 * this looks for — gaps of at least MIN_GAP_SEC, inside which the signal stays
 * above a threshold for at least MIN_VOICED_SEC in a row.
 *
 * The threshold is relative to the speaker's own level (a fraction of the
 * median loudness inside recognised words), so a quiet voice and a loud room
 * are judged on the same terms. It is a heuristic, and is reported as one:
 * "hésitations probables".
 *
 * @param pcm mono samples in [-1, 1]
 */
export function findHesitations(
  pcm: Float32Array,
  sampleRate: number,
  words: Word[],
): Span[] {
  const FRAME_SEC = 0.02
  const MIN_GAP_SEC = 0.3
  const MIN_VOICED_SEC = 0.22
  const RELATIVE = 0.35
  const frame = Math.max(1, Math.round(sampleRate * FRAME_SEC))
  const frames = Math.floor(pcm.length / frame)
  if (!frames || words.length < 2) return []

  const rms = new Float32Array(frames)
  for (let f = 0; f < frames; f++) {
    let sum = 0
    const o = f * frame
    for (let k = 0; k < frame; k++) sum += pcm[o + k] * pcm[o + k]
    rms[f] = Math.sqrt(sum / frame)
  }
  const at = (sec: number) => Math.min(frames - 1, Math.max(0, Math.floor(sec / FRAME_SEC)))

  const inWords: number[] = []
  for (const w of words) {
    for (let f = at(w.start); f <= at(w.end); f++) inWords.push(rms[f])
  }
  if (!inWords.length) return []
  inWords.sort((a, b) => a - b)
  const median = inWords[Math.floor(inWords.length / 2)]
  const threshold = median * RELATIVE
  if (threshold <= 0) return []

  const found: Span[] = []
  const minRun = Math.ceil(MIN_VOICED_SEC / FRAME_SEC)
  for (let i = 0; i + 1 < words.length; i++) {
    const gapStart = words[i].end
    const gapEnd = words[i + 1].start
    if (gapEnd - gapStart < MIN_GAP_SEC) continue
    // A frame of margin either side: word boundaries from Whisper are a few
    // tens of milliseconds loose, and the tail of a word is not a hesitation.
    let run = 0
    let runStart = 0
    for (let f = at(gapStart) + 2; f <= at(gapEnd) - 2; f++) {
      if (rms[f] >= threshold) {
        if (!run) runStart = f
        run++
        if (run === minRun) {
          found.push({ start: runStart * FRAME_SEC, end: gapEnd })
          break
        }
      } else run = 0
    }
  }
  return found
}

export function analyse(words: Word[], durationSec: number, hesitations: Span[] = []): Metrics {
  const spoken = words.filter((w) => clean(w.text))
  const first = spoken[0]
  const last = spoken[spoken.length - 1]
  const speakingSec = first && last ? Math.max(0, last.end - first.start) : 0
  const wpm = speakingSec > 0 ? Math.round((spoken.length * 60) / speakingSec) : 0

  // Pace per 30-second window, from the first word. The last window counts
  // only if it is at least ten seconds long; a three-second tail would read as
  // a dramatic slowdown that never happened.
  const wpmWindows: number[] = []
  if (first) {
    const WINDOW = 30
    for (let t = first.start; t < last.end; t += WINDOW) {
      const span = Math.min(WINDOW, last.end - t)
      if (span < 10 && wpmWindows.length) break
      const n = spoken.filter((w) => w.start >= t && w.start < t + WINDOW).length
      wpmWindows.push(Math.round((n * 60) / span))
    }
  }

  let count = 0
  let long = 0
  let longestSec = 0
  let longestRunSec = 0
  let runStart = first?.start ?? 0
  for (let i = 0; i + 1 < spoken.length; i++) {
    const gap = spoken[i + 1].start - spoken[i].end
    if (gap >= PAUSE_SEC) {
      count++
      if (gap >= LONG_PAUSE_SEC) long++
      longestSec = Math.max(longestSec, gap)
      longestRunSec = Math.max(longestRunSec, spoken[i].end - runStart)
      runStart = spoken[i + 1].start
    }
  }
  if (last) longestRunSec = Math.max(longestRunSec, last.end - runStart)

  const f = findFillers(words)
  const cleaned = words.map((w) => clean(w.text))
  let repetitions = 0
  for (let i = 1; i < cleaned.length; i++) {
    const w = cleaned[i]
    if (w && w === cleaned[i - 1] && !LEGIT_DOUBLE.has(w) && !ALWAYS.has(w)) repetitions++
  }

  return {
    durationSec: round1(durationSec),
    speakingSec: round1(speakingSec),
    wordCount: spoken.length,
    wpm,
    pace: paceOf(wpm),
    wpmWindows,
    pauses: {
      count,
      long,
      longestSec: round1(longestSec),
      perMinute: round1(perMinute(count, speakingSec)),
    },
    longestRunSec: round1(longestRunSec),
    fillers: {
      total: f.total,
      perMinute: round1(perMinute(f.total, speakingSec)),
      byWord: f.byWord,
      indexes: f.indexes,
    },
    hesitations: {
      count: hesitations.length,
      perMinute: round1(perMinute(hesitations.length, speakingSec)),
    },
    repetitions,
  }
}
