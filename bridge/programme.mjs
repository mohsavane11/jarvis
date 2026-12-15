import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'

/**
 * The twelve-week coaching programme, and where the user is in it.
 *
 * The coach used to carry a four-step plan in its prompt and nothing else. Each
 * conversation started from zero: the model could not know that the user had
 * finished the week on pauses yesterday, so it either asked ("where are we?"),
 * which a coach should never have to, or guessed and restarted the basics. A
 * programme is only a programme if it remembers.
 *
 * So the curriculum lives here as data, and the progress lives in one small
 * JSON file the bridge owns (~/.jarvis/coach-programme.json). The model reads
 * it through `programme_status` and moves it through `programme_record`; it
 * never chooses a path or writes free-form content to disk, which is why these
 * two tools are not held behind write mode (see policy.mjs). The same state is
 * summarised into the persona at the start of every connection, so the coach
 * opens with "on en est à la semaine 3" without spending a tool call on it.
 *
 * The rhythm is five short sessions a week: a lesson on day 1, drills on days
 * 2 to 4, a measured challenge (the C key) on day 5. Weeks 4, 8 and 12 end on a
 * monthly review against the reference recording made in week 1.
 */

/** @typedef {{ theme: string, objectif: string, lecon: string, quotidien: string[], defi: string, reussite: string, bilan?: boolean }} Semaine */

/** @type {Semaine[]} */
export const PROGRAMME = [
  {
    theme: 'Diagnostic et respiration',
    objectif: 'Poser le point de départ et installer une respiration qui porte la voix.',
    lecon:
      "Respiration abdominale : on inspire par le ventre, pas par les épaules, et on parle sur l'expiration. " +
      'Routine 4-4-6 (inspirer 4 s, bloquer 4 s, expirer 6 s) avant chaque prise de parole. ' +
      'Débit cible : 130 à 160 mots par minute.',
    quotidien: [
      'Trois cycles de respiration 4-4-6, puis lecture à voix haute deux minutes, en visant 140 mots par minute.',
      "Se présenter en une minute (qui je suis, ce que je fais, ce que je veux), sans notes.",
    ],
    defi:
      'Discours de référence de deux minutes, mesuré avec la touche C : « Qui je suis et ce que je veux améliorer à l\'oral ». Il sert de point de comparaison jusqu\'à la semaine 12.',
    reussite: 'Référence enregistrée et objectif personnel formulé en une phrase (contexte, échéance, difficulté principale).',
  },
  {
    theme: 'Fluidité : la chasse aux mots parasites',
    objectif: 'Remplacer « euh », « du coup », « en fait », « voilà » par un silence.',
    lecon:
      "Le mot parasite comble un silence dont on a peur. Le public, lui, entend le silence comme de l'assurance. " +
      'Technique : dès que tu sens venir un « euh », ferme la bouche, respire, repars. Phrases courtes : une idée, un point.',
    quotidien: [
      'Jeu du « zéro euh » : trois sujets imposés d\'une minute, on recommence au premier parasite.',
      'Relire le transcript de la veille et entourer ses trois parasites favoris.',
    ],
    defi: 'Sujet imposé de deux minutes, mesuré.',
    reussite: 'Mots parasites divisés par deux par rapport à la référence, ou moins de trois par minute.',
  },
  {
    theme: 'Voix : rythme, pauses et intonation',
    objectif: 'Faire sonner le message : pauses stratégiques, intonation qui affirme, volume qui varie.',
    lecon:
      "Une pause d'une seconde avant et après l'idée clé, deux secondes avant la conclusion. " +
      "L'intonation descend en fin de phrase pour affirmer ; elle monte pour poser une question, jamais pour une affirmation. " +
      'On varie le volume et le débit pour éviter la voix monotone.',
    quotidien: [
      'Lecture d\'un texte annoté (/ = pause courte, // = pause longue), puis le même texte sans annotations.',
      'Dire « Ce projet va changer notre façon de travailler » sur trois intentions : enthousiasme, gravité, confidence.',
    ],
    defi: 'Texte de quatre-vingt-dix secondes dit (pas lu), mesuré.',
    reussite: 'Débit entre 130 et 160 mots par minute, au moins trois pauses volontaires audibles, Rythme ≥ 7/10.',
  },
  {
    theme: 'Structure et message clé',
    objectif: 'Savoir ce qu\'on veut dire en une phrase et l\'organiser pour qu\'on s\'en souvienne.',
    lecon:
      'Message clé en une phrase avant tout. Puis une structure : règle de trois, PREP (Point, Raison, Exemple, Point), ' +
      'problème-solution-bénéfice, ou chronologique. Annoncer le plan, signaler les transitions (« premier point », « enfin »).',
    quotidien: [
      'Trois PREP de soixante secondes sur des sujets imposés.',
      'Écrire le message clé de sa prochaine vraie prise de parole en moins de quinze mots.',
    ],
    defi: 'Présentation structurée de deux minutes en trois parties, mesurée. Bilan du premier mois.',
    reussite: 'Plan audible en trois parties, Structure ≥ 7/10, et progression nette de la note globale par rapport à la référence.',
    bilan: true,
  },
  {
    theme: 'Accroche et conclusion',
    objectif: 'Capter l\'attention dès la première phrase et finir fort.',
    lecon:
      'Cinq accroches : question, chiffre frappant, anecdote, citation, contraste. Jamais « alors », jamais d\'excuse. ' +
      'La conclusion reprend l\'accroche, résume le message clé et donne un appel à l\'action. On ne finit jamais par « voilà ».',
    quotidien: [
      'Trois accroches différentes pour le même sujet, en trente secondes chacune.',
      'Conclusion de vingt secondes qui reprend l\'accroche, puis appel à l\'action.',
    ],
    defi: 'Ouverture de trente secondes et conclusion de trente secondes d\'un sujet réel, mesurées.',
    reussite: 'Accroche ≥ 7/10, aucune ouverture par un mot creux, aucune fin par « voilà » ou « c\'est tout ».',
  },
  {
    theme: 'Clarté et concision',
    objectif: 'Dire plus avec moins : phrases courtes, mots concrets, zéro jargon.',
    lecon:
      'Une phrase, une idée. Mots concrets plutôt qu\'abstraits, exemples plutôt que concepts. ' +
      "Couper tout ce qui ne sert pas le message clé. L'entonnoir : si tu ne peux pas le dire en une phrase, tu ne l'as pas encore compris.",
    quotidien: [
      'Entonnoir : le même message en soixante secondes, puis trente, puis une seule phrase.',
      'Expliquer un sujet technique de son travail à un enfant de dix ans, en une minute.',
    ],
    defi: 'Pitch d\'une minute exactement, mesuré.',
    reussite: 'Durée tenue à dix secondes près, Clarté et Concision ≥ 7/10.',
  },
  {
    theme: 'Storytelling',
    objectif: 'Illustrer chaque idée importante par une histoire qui se retient.',
    lecon:
      'Situation, complication, résolution. Un personnage, un enjeu, un détail concret (un lieu, une heure, une phrase dite). ' +
      'On raconte au présent pour faire vivre la scène, et l\'histoire finit sur la leçon qu\'elle porte.',
    quotidien: [
      'Raconter un souvenir en quatre-vingt-dix secondes avec situation, complication, résolution.',
      'Ajouter un détail sensoriel et une réplique au discours direct à une histoire déjà racontée.',
    ],
    defi: 'Histoire personnelle de deux minutes qui illustre une idée professionnelle, mesurée.',
    reussite: 'Structure narrative complète, au moins un détail concret, Impact ≥ 7/10.',
  },
  {
    theme: 'Conviction et langage affirmé',
    objectif: 'Parler comme quelqu\'un qu\'on croit : verbes forts, affirmations nettes, arguments solides.',
    lecon:
      'Supprimer les adoucisseurs : « je pense que », « un petit peu », « juste », « j\'essaie de ». Verbes d\'action. ' +
      'Ethos (pourquoi te croire), logos (preuves), pathos (ce que ça change pour eux). Anticiper l\'objection principale.',
    quotidien: [
      'Reformuler cinq phrases faibles en phrases affirmées.',
      'Défendre une opinion en soixante secondes, puis l\'opinion inverse avec la même conviction.',
    ],
    defi: 'Discours de conviction de deux minutes, mesuré. Bilan du deuxième mois.',
    reussite: 'Conviction ≥ 7/10, aucun adoucisseur dans l\'ouverture et la conclusion, note globale en hausse sur le bilan du mois 1.',
    bilan: true,
  },
  {
    theme: 'Présence non verbale',
    objectif: 'Que le corps dise la même chose que les mots.',
    lecon:
      'Posture ancrée, pieds à la largeur des hanches. Regard par îlots : une phrase, une personne. ' +
      'Gestes ouverts au niveau du buste, mains visibles. Sourire au début et à la fin. Jarvis ne te voit pas : tu te filmes et tu t\'évalues.',
    quotidien: [
      'Deux minutes debout face à la caméra du téléphone, puis revoir la vidéo sans le son.',
      'Grille d\'auto-évaluation : ancrage, regard, gestes, sourire, tics (notés sur 5).',
    ],
    defi: 'Se filmer en refaisant le pitch de la semaine 6, l\'auto-évaluer avec la grille et le mesurer avec la touche C.',
    reussite: 'Auto-évaluation faite et un tic corporel identifié et corrigé entre deux prises.',
  },
  {
    theme: 'Trac et gestion du stress',
    objectif: 'Transformer le trac en énergie et avoir une routine fiable avant de parler.',
    lecon:
      'Le trac est de l\'énergie : on le recadre (« je suis prêt » plutôt que « j\'ai peur »). ' +
      'Routine de cinq minutes : respiration 4-4-6, ancrage, posture haute, trois premières phrases sues par cœur. ' +
      'Préparer le pire scénario (trou de mémoire) et sa parade.',
    quotidien: [
      'Routine de cinq minutes, puis prendre la parole une fois dans la vraie vie (réunion, appel, question en public).',
      'Visualisation : se voir réussir les trente premières secondes, en détail.',
    ],
    defi: 'Discours de deux minutes devant une vraie personne ou en visio, mesuré.',
    reussite: 'Routine faite avant le défi, ouverture fluide (aucun parasite dans les trente premières secondes), ressenti noté de 1 à 10.',
  },
  {
    theme: 'Improvisation et questions difficiles',
    objectif: 'Rester clair quand on n\'a pas préparé et tenir face à une question piège.',
    lecon:
      'Pour improviser, une structure prête : PREP, ou passé-présent-futur. ' +
      'Face à une question difficile : écouter jusqu\'au bout, reformuler, répondre court, revenir au message clé. ' +
      'Gagner du temps sans perdre la face (« bonne question, je vais être précis »), et dire « je ne sais pas, je reviens vers vous » sans s\'excuser.',
    quotidien: [
      'Cinq questions pièges posées par Jarvis, quarante-cinq secondes chacune.',
      'Sujet surprise : trente secondes de réflexion, une minute de parole.',
    ],
    defi: 'Simulation de questions-réponses de cinq minutes, Jarvis en contradicteur ; la dernière réponse est mesurée.',
    reussite: 'Méthode reformuler-répondre-revenir appliquée à chaque question, Fluidité ≥ 7/10 sans préparation.',
  },
  {
    theme: 'Le discours final',
    objectif: 'Tout assembler dans une vraie prise de parole de trois à cinq minutes.',
    lecon:
      'Choisir un vrai sujet et un vrai public. Message clé, structure, accroche, une histoire, conclusion avec appel à l\'action. ' +
      'Répéter par morceaux, puis en entier, debout, chronométré, avec la routine anti-trac.',
    quotidien: [
      'Répéter une partie du discours par jour et corriger le défaut relevé la veille.',
      'Une répétition complète filmée en fin de semaine.',
    ],
    defi: 'Discours final de trois à cinq minutes, mesuré. Bilan final comparé à la référence de la semaine 1.',
    reussite: 'Note globale ≥ 75/100 ou au moins quinze points de plus que la référence. Puis plan d\'entretien : une séance par semaine.',
    bilan: true,
  },
]

export const WEEKS = PROGRAMME.length
const DAY = 24 * 60 * 60 * 1000
const LOG_MAX = 200

export function defaultProgrammeFile() {
  return join(homedir(), '.jarvis', 'coach-programme.json')
}

/**
 * @typedef {{ week: number, at: number, kind: 'log' | 'done', score?: number, note?: string }} Entry
 * @typedef {{ startedAt: number, week: number, weekStartedAt: number, finished?: boolean, log: Entry[] }} Progress
 */

/**
 * The saved progress, or null before the programme has started. A file that
 * fails to parse is treated as "not started" rather than thrown, because a
 * coach that crashes on a corrupt file is worse than one that offers to begin.
 *
 * @param {string} file
 * @returns {Progress | null}
 */
export function loadProgress(file) {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    const week = Math.trunc(Number(raw?.week))
    if (!Number.isFinite(week) || week < 1 || week > WEEKS) return null
    return {
      startedAt: Number(raw.startedAt) || Date.now(),
      week,
      weekStartedAt: Number(raw.weekStartedAt) || Date.now(),
      finished: Boolean(raw.finished),
      log: Array.isArray(raw.log) ? raw.log.slice(-LOG_MAX) : [],
    }
  } catch {
    return null
  }
}

/** Written to a temp file then renamed, so a crash mid-write cannot leave half a file. */
function saveProgress(file, progress) {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify({ ...progress, log: progress.log.slice(-LOG_MAX) }, null, 2))
  renameSync(tmp, file)
}

/** 1 on the day the week began. */
export function dayOfWeek(progress, now = Date.now()) {
  return Math.max(1, Math.floor((now - progress.weekStartedAt) / DAY) + 1)
}

function sessionFor(day) {
  if (day === 1) return 'leçon (jour 1) : enseigne la technique de la semaine et fais-la pratiquer tout de suite'
  if (day <= 4) return `exercices (jour ${day}) : un des exercices quotidiens, puis un retour précis`
  if (day <= 7) return `défi (jour ${day}) : propose le défi mesuré avec la touche C, puis le bilan de la semaine`
  return `semaine en retard (jour ${day}) : propose le défi tout de suite pour valider la semaine ou la refaire`
}

/** The user's real scores for the week, oldest first. */
function scores(progress, week) {
  return progress.log.filter((e) => e.week === week && Number.isFinite(e.score)).map((e) => e.score)
}

function referenceScore(progress) {
  const s = scores(progress, 1)
  return s.length ? s[0] : undefined
}

/**
 * Everything the model needs to run today's session, as text it can act on.
 *
 * @param {Progress | null} progress
 */
export function describeStatus(progress, now = Date.now()) {
  if (!progress) {
    return [
      'Programme non commencé.',
      `Propose à l'utilisateur de démarrer le programme de ${WEEKS} semaines (cinq séances de quinze à vingt minutes par semaine). ` +
        'Quand il accepte, appelle programme_record avec action "start", puis lance la leçon de la semaine 1.',
      '',
      overview(),
    ].join('\n')
  }
  const w = PROGRAMME[progress.week - 1]
  const day = dayOfWeek(progress, now)
  const ref = referenceScore(progress)
  const lines = [
    progress.finished
      ? `Programme terminé (les ${WEEKS} semaines sont validées). Propose une séance d'entretien par semaine ou de recommencer une semaine au choix.`
      : `Semaine ${progress.week} sur ${WEEKS} : ${w.theme}. Séance du jour : ${sessionFor(day)}.`,
    `Objectif : ${w.objectif}`,
    `Leçon : ${w.lecon}`,
    `Exercices quotidiens : ${w.quotidien.map((q, i) => `${i + 1}) ${q}`).join(' ')}`,
    `Défi de la semaine : ${w.defi}`,
    `Critère de réussite : ${w.reussite}`,
  ]
  if (w.bilan) {
    lines.push(
      'Bilan mensuel : compare la note du défi à la référence de la semaine 1 et aux bilans précédents, critère par critère, et affiche la progression dans un panneau.',
    )
  }
  if (ref !== undefined) lines.push(`Note de référence (semaine 1) : ${ref}/100.`)
  const done = progress.log.filter((e) => e.kind === 'done')
  if (done.length) {
    lines.push(
      'Semaines validées : ' +
        done.map((e) => `S${e.week}${Number.isFinite(e.score) ? ` ${e.score}/100` : ''}`).join(', ') +
        '.',
    )
  }
  const recent = progress.log.filter((e) => e.week === progress.week && e.kind === 'log').slice(-5)
  if (recent.length) {
    lines.push(
      'Cette semaine : ' +
        recent
          .map((e) => `${Number.isFinite(e.score) ? `${e.score}/100` : ''}${e.note ? ` ${e.note}` : ''}`.trim())
          .join(' ; ') +
        '.',
    )
  }
  const next = PROGRAMME[progress.week]
  if (next && !progress.finished) lines.push(`Semaine suivante : ${next.theme}.`)
  return lines.join('\n')
}

/** The twelve themes on one line each, for the prompt and for "montre-moi le programme". */
export function overview() {
  return PROGRAMME.map((w, i) => `Semaine ${i + 1} : ${w.theme}${w.bilan ? ' (bilan mensuel)' : ''}`).join('\n')
}

/**
 * The short version the persona gets at the start of each connection, so the
 * coach can greet the user with where they are without a tool call.
 *
 * @param {Progress | null} progress
 */
export function programmeBrief(progress, now = Date.now()) {
  const head = `

PROGRAMME DE ${WEEKS} SEMAINES. Tu fais suivre à l'utilisateur un programme de
${WEEKS} semaines, cinq séances courtes par semaine : jour 1 la leçon, jours 2 à
4 les exercices, jour 5 le défi mesuré (touche C) et le bilan de la semaine. Les
semaines 4, 8 et 12 finissent par un bilan mensuel comparé à la référence de la
semaine 1.
${overview()}

Le détail de la semaine (leçon, exercices, défi, critère de réussite,
historique) est dans programme_status : appelle-le en début de séance, et avant
de proposer un exercice si tu n'as pas la semaine en tête. Après chaque séance
mesurée, enregistre la note avec programme_record (action "log", score, une note
de quelques mots sur le défaut principal). Quand le défi de la semaine remplit
le critère de réussite, félicite-le, enregistre-le avec l'action "complete_week"
et annonce la semaine suivante. Sinon, dis précisément ce qui manque et propose
de refaire le défi plus tard dans la semaine ; ne valide jamais une semaine qui
ne remplit pas son critère. S'il veut changer de semaine, utilise "set_week".
Tu n'appelles jamais ces outils à voix haute : il voit juste son programme
avancer.
`
  if (!progress) {
    return head + `
ÉTAT : programme pas encore commencé. À la première occasion (un bonjour, une
hésitation), propose de le démarrer avec la semaine 1.`
  }
  if (progress.finished) {
    return head + `
ÉTAT : programme terminé. Propose une séance d'entretien ou une semaine à revoir.`
  }
  const w = PROGRAMME[progress.week - 1]
  const day = dayOfWeek(progress, now)
  return head + `
ÉTAT : semaine ${progress.week}, ${w.theme}, jour ${day}. Séance du jour :
${sessionFor(day)}. Dès qu'il te salue, dis-lui où il en est en une phrase et
lance la séance du jour.`
}

/**
 * Applies one action to the progress. Pure, so the tests can drive the whole
 * twelve weeks without a file or a model.
 *
 * @param {Progress | null} progress
 * @param {{ action: string, week?: number, score?: number, note?: string }} args
 * @returns {{ progress: Progress | null, message: string }}
 */
export function applyAction(progress, { action, week, score, note }, now = Date.now()) {
  const cleanNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 200) : undefined
  const cleanScore = Number.isFinite(score) ? Math.min(100, Math.max(0, Math.round(score))) : undefined
  const entry = (kind, w) => ({
    week: w,
    at: now,
    kind,
    ...(cleanScore !== undefined ? { score: cleanScore } : {}),
    ...(cleanNote ? { note: cleanNote } : {}),
  })

  switch (action) {
    case 'start':
      if (progress && !progress.finished) {
        return { progress, message: `Déjà en cours : semaine ${progress.week}. Rien n'a changé.` }
      }
      return {
        progress: { startedAt: now, week: 1, weekStartedAt: now, finished: false, log: progress?.log ?? [] },
        message: 'Programme démarré : semaine 1, jour 1. Lance la leçon.',
      }
    case 'reset':
      return {
        progress: { startedAt: now, week: 1, weekStartedAt: now, finished: false, log: [] },
        message: 'Programme remis à zéro : semaine 1, jour 1.',
      }
  }

  if (!progress) {
    return { progress, message: 'Le programme n\'est pas commencé. Appelle d\'abord programme_record avec action "start".' }
  }

  switch (action) {
    case 'log':
      return {
        progress: { ...progress, log: [...progress.log, entry('log', progress.week)] },
        message: `Séance enregistrée pour la semaine ${progress.week}.`,
      }
    case 'complete_week': {
      const log = [...progress.log, entry('done', progress.week)]
      if (progress.week >= WEEKS) {
        return {
          progress: { ...progress, finished: true, log },
          message: `Semaine ${WEEKS} validée : programme terminé. Fais le bilan final comparé à la référence de la semaine 1.`,
        }
      }
      const nextWeek = progress.week + 1
      return {
        progress: { ...progress, week: nextWeek, weekStartedAt: now, log },
        message: `Semaine ${progress.week} validée. Semaine ${nextWeek} : ${PROGRAMME[nextWeek - 1].theme}. La leçon commence à la prochaine séance, ou maintenant s'il le veut.`,
      }
    }
    case 'set_week': {
      const w = Math.trunc(Number(week))
      if (!Number.isFinite(w) || w < 1 || w > WEEKS) {
        return { progress, message: `Semaine invalide : donne un numéro entre 1 et ${WEEKS}.` }
      }
      return {
        progress: { ...progress, week: w, weekStartedAt: now, finished: false },
        message: `Passage à la semaine ${w} : ${PROGRAMME[w - 1].theme}, jour 1.`,
      }
    }
    default:
      return { progress, message: `Action inconnue "${action}". Actions : start, log, complete_week, set_week, reset.` }
  }
}

/** Loose like ui.mjs: a quoted number or a stray null must not fail the turn. */
const looseNumber = (note) =>
  z.union([z.number(), z.string()]).optional().catch(undefined).describe(note)

const toNumber = (v) => {
  if (v === undefined || v === null || v === '') return undefined
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.').trim())
  return Number.isFinite(n) ? n : undefined
}

const STATUS_DESCRIPTION = `Where the user is in their twelve-week public-speaking programme.

Returns the current week, today's session type (lesson, drills or measured
challenge), the week's lesson, daily exercises, challenge and success criterion,
the reference score from week 1 and the scores logged so far. Call it at the
start of a coaching session and whenever you need the week's content. Cheap,
local, no network.`

const RECORD_DESCRIPTION = `Move the user's twelve-week programme forward.

Actions:
  start          begin the programme at week 1 (only if not started or finished)
  log            record a measured session for the current week: score (0-100) and a short note
  complete_week  the week's challenge met its success criterion: record it (with its score) and move to the next week
  set_week       jump to a given week (1-12) when the user asks
  reset          start over from week 1 and clear the history, only when the user explicitly asks

Only complete a week when its success criterion is actually met.`

/**
 * @param {{ file?: string, now?: () => number }} [opts]
 */
export function programmeServer({ file = defaultProgrammeFile(), now = Date.now } = {}) {
  return createSdkMcpServer({
    name: 'jarvis_coach',
    version: '1.0.0',
    instructions:
      "The user's twelve-week public-speaking programme: read where they are, and record their progress.",
    alwaysLoad: true,
    tools: [
      tool('programme_status', STATUS_DESCRIPTION, {}, async () => ({
        content: [{ type: 'text', text: describeStatus(loadProgress(file), now()) }],
      })),
      tool(
        'programme_record',
        RECORD_DESCRIPTION,
        {
          action: z
            .string()
            .describe('One of: start, log, complete_week, set_week, reset.'),
          week: looseNumber('For set_week: the week number, 1 to 12.'),
          score: looseNumber('For log and complete_week: the overall score out of 100, when measured.'),
          note: z
            .string()
            .optional()
            .catch(undefined)
            .describe('A few words: the main fault or what was achieved.'),
        },
        async (args) => {
          const before = loadProgress(file)
          const { progress, message } = applyAction(
            before,
            {
              action: String(args.action ?? '').trim().toLowerCase(),
              week: toNumber(args.week),
              score: toNumber(args.score),
              note: args.note,
            },
            now(),
          )
          if (progress && progress !== before) {
            try {
              saveProgress(file, progress)
            } catch (err) {
              return {
                isError: true,
                content: [{ type: 'text', text: `Progress could not be saved: ${err?.message ?? err}.` }],
              }
            }
          }
          return { content: [{ type: 'text', text: message }] }
        },
      ),
    ],
  })
}
