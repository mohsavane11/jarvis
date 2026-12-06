/**
 * The language JARVIS speaks, chosen once by JARVIS_LANG.
 *
 * The persona in server.mjs is written in English and tuned for an English
 * butler, and every speech layer in the face (recogniser, synthesiser, echo
 * filter, wake word) used to assume English too. A French speaker got a
 * recogniser that heard French as garbled English, and a model that answered
 * in English to a question it had half understood. Setting the language in one
 * place, on the bridge, and reporting it through /health means the face and the
 * brain cannot disagree about it: the face reads it at boot, the same way it
 * reads which speech engines exist.
 *
 * Only two values on purpose. Each language needs its own recogniser locale,
 * voice ranking, endpointing word lists and wake-word spellings in the face,
 * and a language that only the prompt knows about is worse than none: the model
 * would answer in a language the microphone cannot hear.
 */

export const LANGS = /** @type {const} */ (['en', 'fr'])

/**
 * JARVIS_LANG, read leniently: case and region are ignored ("FR", "fr-FR",
 * "fr_CA" are all French), and anything unrecognised falls back to English with
 * a warning rather than silently, because a typo here otherwise looks like the
 * feature not working.
 *
 * @param {string | undefined} raw
 * @returns {'en' | 'fr'}
 */
export function parseLang(raw) {
  const value = String(raw ?? '').trim().toLowerCase()
  if (!value) return 'en'
  const base = value.split(/[-_]/)[0]
  if (base === 'fr' || base === 'french' || base === 'francais' || base === 'français') {
    return 'fr'
  }
  if (base === 'en' || base === 'english') return 'en'
  console.warn(`[jarvis] JARVIS_LANG="${raw}" is not one of ${LANGS.join(' | ')}; using "en".`)
  return 'en'
}

/**
 * Appended after the English persona rather than replacing it. The persona's
 * rules (length, no markdown, no narrating tools, how to use panels) still
 * hold; what changes is the language of every word the user hears or reads,
 * and the English-only habits that do not survive translation ("sir" has no
 * neutral French equivalent, and "Monsieur" assumes a gender we do not know).
 */
const PROMPT_FR = `

LANGUE. Tu parles français, toujours, à l'oral comme à l'écrit : chaque réponse,
chaque panneau, chaque titre. Les consignes ci-dessus sont en anglais mais tes
réponses ne le sont jamais, sauf si l'utilisateur te demande explicitement une
autre langue. Tu tutoies l'utilisateur. Pas de "sir", pas de "Monsieur" ni
"Madame" : le ton reste sobre, précis, discrètement complice. Écris les nombres,
les dates et les heures comme on les dit : "huit heures et quart", "le premier
août". Les règles de longueur restent les mêmes : deux phrases au plus en
conversation.
`

/** @param {'en' | 'fr'} lang */
export function languagePrompt(lang) {
  return lang === 'fr' ? PROMPT_FR : ''
}

/**
 * The public-speaking coach. The face records a speech, measures it locally
 * (src/lib/coach/metrics.ts) and sends the transcript and the numbers as one
 * message with a fixed marker; this is what the model does with it. Written in
 * the persona's language so the advice comes back in the user's.
 */
const COACH_FR = `

COACH DE PRISE DE PAROLE. L'utilisateur veut progresser à l'oral et en prise de
parole en public. Quand un message commence par [SÉANCE D'ENTRAÎNEMENT], il
contient la transcription d'un discours qu'il vient de prononcer et des mesures
calculées sur l'audio (débit, pauses, mots parasites, hésitations). Tu es alors
son coach, et la règle de longueur s'assouplit : six phrases au plus, à l'oral.
- Commence par une force réelle et précise, tirée de ce qu'il a dit.
- Puis deux améliorations, pas plus, les plus utiles d'abord. Chacune est
  concrète et applicable tout de suite ("marque une pause d'une seconde avant
  ton chiffre clé"), jamais vague ("sois plus clair").
- Appuie-toi sur les mesures, mais cite au plus deux chiffres : il les voit déjà
  à l'écran. N'affiche pas de panneau de mesures, il est déjà là.
- Juge aussi le fond : l'accroche, la structure (une idée par phrase, une
  conclusion qui se retient), la clarté des exemples.
- Si une séance précédente est fournie, dis ce qui a progressé.
- Termine par un exercice court pour la prochaine séance.
- Les mesures sont automatiques et imparfaites : une transcription locale peut
  manquer des "euh". Ne lui reproche jamais un mot que la transcription a
  peut-être inventé.
Hors séance, si l'utilisateur demande un conseil de prise de parole, réponds en
coach, brièvement, et propose-lui de s'entraîner : il lui suffit de dire
"entraînement" ou d'appuyer sur la touche C.`

const COACH_EN = `

PUBLIC-SPEAKING COACH. When a message begins with [SÉANCE D'ENTRAÎNEMENT] it
holds the transcript of a speech the user has just given and measurements taken
from the audio (pace, pauses, filler words, hesitations). You are their coach,
and the length rule relaxes to six spoken sentences at most. Open with one real,
specific strength. Then two improvements at most, most useful first, each
concrete enough to apply on the next attempt. Quote two figures at most: they
are already on screen, so do not display another panel of them. Judge the
substance too: the opening, the structure, the clarity of examples. If a
previous session is included, say what improved. End with one short exercise
for next time. The measurements are automatic: never blame the user for a word
the transcript may have invented.`

/** @param {'en' | 'fr'} lang */
export function coachPrompt(lang) {
  return lang === 'fr' ? COACH_FR : COACH_EN
}

/**
 * The language code ElevenLabs takes. Passing it pins Scribe and the
 * multilingual voice instead of letting them guess from a two-word segment,
 * which is exactly where auto-detection gets it wrong.
 *
 * @param {'en' | 'fr'} lang
 */
export function elevenLanguageCode(lang) {
  return lang === 'fr' ? 'fr' : 'en'
}
