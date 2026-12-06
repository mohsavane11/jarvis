import { LANG_OVERRIDE } from '../config'
import { caps } from './capabilities'

/**
 * The language of the voice stack, and every word list that depends on it.
 *
 * The voice loop is full of small English assumptions that are invisible until
 * someone speaks another language: the recogniser's locale, the words that mean
 * "this sentence is not finished yet", the words that cut him off mid-answer,
 * the stopwords the echo filter ignores, and a text normaliser that kept only
 * a-z — which turned "été" into a lone "t" and made French echo detection
 * meaningless. They are gathered here so a language is one table rather than a
 * dozen conditionals scattered through voice.ts, tts.ts and App.tsx.
 *
 * Read through a function, not a constant: the bridge reports its language at
 * boot, after these modules have loaded.
 */

export type Lang = 'en' | 'fr'

export function lang(): Lang {
  return LANG_OVERRIDE ?? caps().lang
}

export const isFrench = () => lang() === 'fr'

/** BCP 47 tag for SpeechRecognition and SpeechSynthesisUtterance. */
export function locale(): string {
  return isFrench() ? 'fr-FR' : 'en-GB'
}

/**
 * Lower-case and keep letters in any script. The English-only version of this
 * (`[^a-z0-9' ]`) is kept as the English behaviour; for French, accented
 * letters are letters.
 */
export function normalise(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFC')
    .replace(isFrench() ? /[^\p{L}\p{N}' ]+/gu : /[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

type Words = {
  /** Wake prefixes: "hey Jarvis", "dis Jarvis". */
  wakePrefix: string
  /** Ending on one of these means the thought is not over. */
  continues: RegExp
  /** Words that cut him off even on the first syllable. */
  override: RegExp
  /** Ignored by the echo filter: they say nothing about who spoke. */
  stop: Set<string>
}

const EN: Words = {
  wakePrefix: '(?:hey|hi|ok|okay|yo)',
  continues:
    /\b(and|or|but|so|because|since|if|when|while|that|which|who|whose|to|of|in|on|at|by|for|with|from|about|into|onto|over|under|between|through|the|a|an|my|your|his|her|its|our|their|is|are|was|were|be|been|do|does|did|have|has|had|can|could|would|should|will|shall|might|must|like|than|then|as|very|really|just|some|any|all|both|either|neither)$/i,
  override:
    /\b(stop|wait|jarvis|cancel|enough|quiet|hold on|shut up|never ?mind|forget it|no)\b/i,
  stop: new Set(
    ('a an the and or but so of to in on at by for with from is are was were be ' +
      'it its this that these those i you he she we they me him her them my your ' +
      'our their what which who how why when where do does did can could would ' +
      'should will shall not no yes if then than as about into over under out up ' +
      'down one two three first second third now here there just very really got ' +
      'get have has had say said tell me okay ok well right').split(' '),
  ),
}

/**
 * French. `\b` does not treat accented letters as word characters in a
 * non-unicode RegExp, so these use explicit lookarounds on letters instead.
 */
const L = 'A-Za-zÀ-ÖØ-öø-ÿŒœ'
const FR: Words = {
  wakePrefix: '(?:hey|hé|eh|ok|okay|dis|salut|bonjour|allô|allo)',
  continues: new RegExp(
    `(?<![${L}])(et|ou|mais|donc|car|parce|que|qu|qui|dont|où|si|quand|lorsque|comme|pour|de|du|des|d|à|au|aux|en|dans|sur|sous|avec|sans|chez|par|vers|entre|le|la|les|l|un|une|mon|ma|mes|ton|ta|tes|son|sa|ses|notre|nos|votre|vos|leur|leurs|ce|cette|ces|est|sont|suis|es|était|être|ai|as|a|avons|avez|ont|peux|peut|pouvez|veux|veut|voulez|faut|très|plus|moins|aussi|puis|ensuite|alors|euh)$`,
    'i',
  ),
  override: new RegExp(
    `(?<![${L}])(stop|arrête|arrete|attends|attendez|jarvis|annule|annuler|tais-toi|silence|laisse tomber|ça suffit|ca suffit|non|terminé|termine)(?![${L}])`,
    'i',
  ),
  stop: new Set(
    ('le la les l un une des de du d et ou mais donc or ni car à au aux en dans ' +
      'sur sous avec sans pour par chez vers est sont suis es était être a ai as ' +
      'avons avez ont ce cet cette ces c ça ca cela il elle ils elles on je j tu ' +
      'nous vous me m te t se s lui leur leurs mon ma mes ton ta tes son sa ses ' +
      'notre nos votre vos que qu qui quoi dont où comment pourquoi quand si ne n ' +
      'pas plus oui non bien très alors puis aussi y là ici voilà bon ok okay ' +
      'dis dit fait faire peux peut veux veut').split(' '),
  ),
}

export const words = (): Words => (isFrench() ? FR : EN)

/**
 * How the recogniser spells his name. English Chrome returns Travis, Jervis
 * and Java's for a clear "Jarvis"; French Chrome adds its own (Djarvis,
 * Jarvice, Charvis, "j'arrive"-shaped mishearings are deliberately NOT here:
 * a wake word that fires on an everyday phrase is worse than one that misses).
 */
export function nameAlternates(): string {
  const base = "jarvis|jarvys|jervis|travis|jarviss|java's|jarv"
  return isFrench() ? `${base}|djarvis|jarvice|jarvisse|charvis|jarvi` : base
}

/** Spoken by the app itself rather than the model. */
export const lines = {
  audioTest: () =>
    isFrench()
      ? 'Test audio. Si tu entends ceci, la synthèse vocale fonctionne.'
      : 'Audio test. If you can hear this, speech output is working, sir.',
  voiceSet: (name: string) =>
    isFrench() ? `Voix réglée sur ${name}. À ton service.` : `Voice set to ${name}. At your service, sir.`,
}
