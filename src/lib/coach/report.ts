import type { Panel } from '../../store'
import type { Metrics, Word } from './metrics'

/**
 * Turning a session into what the user sees, what the model reads, and what
 * is kept for next time.
 *
 * The panels are built here rather than asked of the model. The numbers are
 * already exact; having the model re-type them into HTML costs a turn and
 * invites it to round, misread or "improve" them. The model gets the same
 * numbers as text and spends its turn on what it is actually good at: advice.
 *
 * History lives in localStorage, on purpose. A file would need the bridge's
 * write mode, which this feature has no business asking for, and the history
 * is a few hundred bytes per session that only this browser needs.
 */

export type Session = {
  at: number
  metrics: Omit<Metrics, 'fillers'> & { fillers: Omit<Metrics['fillers'], 'indexes'> }
}

const HISTORY_KEY = 'jarvis.coach.history'
const HISTORY_MAX = 50

export function history(): Session[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]')
    return Array.isArray(raw) ? (raw as Session[]) : []
  } catch {
    return []
  }
}

export function remember(m: Metrics): Session | undefined {
  const past = history()
  const { indexes: _indexes, ...fillers } = m.fillers
  void _indexes
  const entry: Session = { at: Date.now(), metrics: { ...m, fillers } }
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify([...past, entry].slice(-HISTORY_MAX)))
  } catch {
    /* storage full or disabled: the session still gets its feedback */
  }
  return past[past.length - 1]
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function clock(sec: number): string {
  const s = Math.round(sec)
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`
}

/** "151 (↓ 21)" against the last session, when there is one. */
function delta(now: number, before: number | undefined, betterWhenLower: boolean): string {
  if (before === undefined || !Number.isFinite(before)) return ''
  const d = Math.round((now - before) * 10) / 10
  if (!d) return ' <span class="hud-dim">(=)</span>'
  const improved = betterWhenLower ? d < 0 : d > 0
  const arrow = d < 0 ? '↓' : '↑'
  return ` <span class="${improved ? 'hud-hot' : 'hud-dim'}">(${arrow} ${Math.abs(d)})</span>`
}

const PACE_LABEL = { lent: 'un peu lent', confortable: 'confortable', rapide: 'rapide' } as const

export function metricsPanel(m: Metrics, prev?: Session): Panel {
  const p = prev?.metrics
  // Pace has no "lower is better", so it shows the last figure rather than an
  // arrow that would call slowing from 120 to 100 an improvement.
  const paceDelta = p ? ` <span class="hud-dim">(avant : ${p.wpm})</span>` : ''
  const top = m.fillers.byWord.slice(0, 3).map(([w, n]) => `« ${esc(w)} » ×${n}`).join(', ')
  const row = (idx: string, label: string, sub: string, tag: string) =>
    `<div class="hud-row"><span class="hud-idx">${idx}</span><span class="hud-main"><span class="hud-label">${label}</span>${sub ? `<span class="hud-sub">${sub}</span>` : ''}</span><span class="hud-tag">${tag}</span></div>`

  const html = [
    `<div><span class="hud-metric">${m.wpm}</span><span class="hud-unit">mots par minute · ${PACE_LABEL[m.pace]}${paceDelta}</span></div>`,
    `<div class="hud-bar" style="--v:${Math.min(1, m.wpm / 220).toFixed(2)}"></div>`,
    '<div class="hud-rows">',
    row('01', `Mots parasites : ${m.fillers.total}`, top || 'aucun repéré', `${m.fillers.perMinute}/min${delta(m.fillers.perMinute, p?.fillers.perMinute, true)}`),
    row('02', `Hésitations probables : ${m.hesitations.count}`, 'sons sans mots entre deux mots', `${m.hesitations.perMinute}/min${delta(m.hesitations.perMinute, p?.hesitations.perMinute, true)}`),
    row('03', `Pauses : ${m.pauses.count}`, `dont ${m.pauses.long} de plus de 2 s · la plus longue ${m.pauses.longestSec} s`, `${m.pauses.perMinute}/min`),
    row('04', `Sans respirer : ${m.longestRunSec} s`, 'le plus long passage sans pause', delta(m.longestRunSec, p?.longestRunSec, true).trim() || '·'),
    row('05', `Répétitions : ${m.repetitions}`, 'le même mot deux fois de suite', ''),
    m.wpmWindows.length > 1
      ? row('06', 'Débit par tranche de 30 s', m.wpmWindows.join(' → '), '')
      : '',
    '</div>',
    `<div class="hud-note hud-dim">${clock(m.speakingSec)} de parole · ${m.wordCount} mots · mesures automatiques, à prendre comme des repères</div>`,
  ].join('')

  return {
    id: `coach-metrics-${Date.now()}`,
    title: 'Séance · mesures',
    html,
    anim: 'stagger',
    slot: 'left',
    accent: 'green',
    hold: 'sticky',
  }
}

/** The transcript, with every filler emphasised so the user sees where. */
export function transcriptPanel(words: Word[], m: Metrics): Panel {
  const marked = new Set(m.fillers.indexes)
  const body = words
    .map((w, i) => (marked.has(i) ? `<b class="hud-hot">${esc(w.text.trim())}</b>` : esc(w.text.trim())))
    .join(' ')
  return {
    id: `coach-transcript-${Date.now()}`,
    title: 'Séance · transcription',
    html: `<div class="hud-note">${body || '<span class="hud-dim">Rien n’a été transcrit.</span>'}</div>`,
    anim: 'unfold',
    slot: 'wide',
    accent: 'default',
    hold: 'sticky',
  }
}

/** The numbers as text, for the model. Compact on purpose: input tokens. */
function describe(m: Session['metrics']): string {
  const f = m.fillers.byWord.map(([w, n]) => `${w} ×${n}`).join(', ') || 'aucun'
  return [
    `durée de parole ${clock(m.speakingSec)}, ${m.wordCount} mots`,
    `débit ${m.wpm} mots/min (${m.pace})${m.wpmWindows.length > 1 ? `, par tranche de 30 s : ${m.wpmWindows.join(' → ')}` : ''}`,
    `mots parasites ${m.fillers.total} (${m.fillers.perMinute}/min) : ${f}`,
    `hésitations probables (sons sans mots) ${m.hesitations.count} (${m.hesitations.perMinute}/min)`,
    `pauses ${m.pauses.count} dont ${m.pauses.long} longues, la plus longue ${m.pauses.longestSec} s`,
    `plus long passage sans pause ${m.longestRunSec} s`,
    `répétitions immédiates ${m.repetitions}`,
  ].join('\n')
}

export function coachPrompt(text: string, m: Metrics, prev?: Session): string {
  const { indexes: _i, ...fillers } = m.fillers
  void _i
  return [
    "[SÉANCE D'ENTRAÎNEMENT]",
    'Mesures :',
    describe({ ...m, fillers }),
    prev ? `\nSéance précédente (${new Date(prev.at).toLocaleDateString('fr-FR')}) :\n${describe(prev.metrics)}` : '',
    '\nTranscription automatique :',
    `"""${text}"""`,
    '\nDonne-moi ton retour de coach.',
  ]
    .filter(Boolean)
    .join('\n')
}
