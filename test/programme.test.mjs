/**
 * The twelve-week programme (bridge/programme.mjs).
 *
 * The whole point of the programme is that it remembers: a week validated on
 * Friday must still be validated on Monday, and a coach must never skip the
 * user ahead because of a bad argument. These drive the state machine through
 * all twelve weeks, and the file round trip, without a model.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  PROGRAMME,
  WEEKS,
  applyAction,
  dayOfWeek,
  describeStatus,
  loadProgress,
  programmeBrief,
} from '../bridge/programme.mjs'
import { decideTool } from '../bridge/policy.mjs'

const DAY = 24 * 60 * 60 * 1000

test('the programme has twelve complete weeks, with monthly reviews on 4, 8 and 12', () => {
  assert.equal(WEEKS, 12)
  for (const [i, w] of PROGRAMME.entries()) {
    for (const k of ['theme', 'objectif', 'lecon', 'defi', 'reussite']) {
      assert.ok(w[k] && w[k].length > 10, `semaine ${i + 1} : ${k}`)
    }
    assert.ok(w.quotidien.length >= 2, `semaine ${i + 1} : exercices`)
  }
  assert.deepEqual(
    PROGRAMME.flatMap((w, i) => (w.bilan ? [i + 1] : [])),
    [4, 8, 12],
  )
})

test('start, log, and complete all twelve weeks in order', () => {
  let p = null
  ;({ progress: p } = applyAction(p, { action: 'log', score: 50 }, 0))
  assert.equal(p, null, 'nothing is logged before the programme starts')

  ;({ progress: p } = applyAction(p, { action: 'start' }, 0))
  assert.equal(p.week, 1)
  ;({ progress: p } = applyAction(p, { action: 'log', score: 58.4, note: 'trop de euh' }, DAY))
  assert.equal(p.log.at(-1).score, 58)

  for (let w = 1; w < WEEKS; w++) {
    ;({ progress: p } = applyAction(p, { action: 'complete_week', score: 60 + w }, w * 7 * DAY))
    assert.equal(p.week, w + 1)
  }
  const { progress: done, message } = applyAction(p, { action: 'complete_week', score: 80 }, 100 * DAY)
  assert.equal(done.finished, true)
  assert.equal(done.week, WEEKS)
  assert.match(message, /terminé/)
  assert.match(describeStatus(done), /Programme terminé/)
  assert.match(describeStatus(done), /Note de référence \(semaine 1\) : 58\/100/)
})

test('a bad week or unknown action changes nothing', () => {
  const { progress: p } = applyAction(null, { action: 'start' }, 0)
  for (const args of [{ action: 'set_week', week: 0 }, { action: 'set_week', week: 13 }, { action: 'set_week' }, { action: 'skip' }]) {
    assert.equal(applyAction(p, args, 0).progress, p, JSON.stringify(args))
  }
  assert.equal(applyAction(p, { action: 'start' }, 5).progress, p, 'start does not restart a running programme')
  assert.equal(applyAction(p, { action: 'set_week', week: 7 }, 0).progress.week, 7)
  assert.equal(applyAction(p, { action: 'log', score: 400 }, 0).progress.log.at(-1).score, 100)
})

test('the day of the week picks the session: lesson, drills, then challenge', () => {
  const { progress: p } = applyAction(null, { action: 'start' }, 0)
  assert.equal(dayOfWeek(p, 0), 1)
  assert.match(describeStatus(p, 0), /leçon/)
  assert.match(describeStatus(p, 2 * DAY), /exercices \(jour 3\)/)
  assert.match(describeStatus(p, 4 * DAY), /défi \(jour 5\)/)
  assert.match(programmeBrief(p, 9 * DAY), /en retard/)
  assert.match(programmeBrief(null), /pas encore commencé/)
})

test('progress survives a round trip, and a corrupt file reads as not started', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jarvis-prog-'))
  const file = join(dir, 'coach-programme.json')
  assert.equal(loadProgress(file), null)
  writeFileSync(file, '{ not json')
  assert.equal(loadProgress(file), null)
  writeFileSync(file, JSON.stringify({ week: 99 }))
  assert.equal(loadProgress(file), null)
  writeFileSync(file, JSON.stringify({ startedAt: 1, week: 3, weekStartedAt: 2, log: [{ week: 1, at: 1, kind: 'log', score: 55 }] }))
  const p = loadProgress(file)
  assert.equal(p.week, 3)
  assert.equal(p.log.length, 1)
})

test('the programme tools run in read-only mode, other servers are unaffected', () => {
  assert.equal(decideTool('mcp__jarvis_coach__programme_status'), true)
  assert.equal(decideTool('mcp__jarvis_coach__programme_record'), true)
  assert.equal(decideTool('mcp__other__programme_record'), false)
})
