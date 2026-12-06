/**
 * JARVIS_LANG (bridge/lang.mjs).
 *
 * The face trusts the language the bridge reports to pick its recogniser and
 * voice, so a value the bridge misreads is a French speaker talking to an
 * English microphone. And the persona's French section is the only thing that
 * makes the model answer in French, so it must be there for 'fr' and absent
 * for 'en'.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { coachPrompt, elevenLanguageCode, languagePrompt, parseLang } from '../bridge/lang.mjs'

test('JARVIS_LANG is read leniently, and anything else is English', () => {
  for (const v of ['fr', 'FR', 'fr-FR', 'fr_CA', ' français ', 'french']) {
    assert.equal(parseLang(v), 'fr', v)
  }
  for (const v of [undefined, '', 'en', 'en-GB', 'English']) {
    assert.equal(parseLang(v), 'en', String(v))
  }
  const warn = console.warn
  console.warn = () => {}
  try {
    assert.equal(parseLang('klingon'), 'en')
  } finally {
    console.warn = warn
  }
})

test('the French section is added only for French', () => {
  assert.equal(languagePrompt('en'), '')
  assert.match(languagePrompt('fr'), /Tu parles français/)
})

test('the coach section exists in both languages and names the marker the face sends', () => {
  for (const lang of ['en', 'fr']) {
    assert.match(coachPrompt(lang), /\[SÉANCE D'ENTRAÎNEMENT\]/, lang)
  }
  assert.match(coachPrompt('fr'), /coach/i)
  // The scored grid is what makes a session an evaluation rather than a chat.
  for (const criterion of ['Accroche', 'Structure', 'Clarté', 'Concision', 'Fluidité', 'Rythme', 'Conviction', 'Impact']) {
    assert.match(coachPrompt('fr'), new RegExp(criterion), criterion)
  }
  assert.match(coachPrompt('fr'), /sur 100/)
})

test('ElevenLabs gets the matching language code', () => {
  assert.equal(elevenLanguageCode('fr'), 'fr')
  assert.equal(elevenLanguageCode('en'), 'en')
})
