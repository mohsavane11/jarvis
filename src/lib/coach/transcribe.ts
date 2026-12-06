import { COACH_MODEL } from '../../config'
import type { Word } from './metrics'

/**
 * The main-thread side of the Whisper worker: one worker for the page, loaded
 * on first use, with download progress surfaced so a first session that has to
 * fetch a few hundred megabytes says so instead of looking frozen.
 *
 * The download starts when a session starts, not at boot: most people who open
 * JARVIS never press the coach key, and they should not pay for a model they
 * will not use. Starting it at "entraînement" means it downloads while the user
 * is talking, which on a typical connection is long enough to hide it.
 */

type Reply =
  | { type: 'progress'; file: string; progress: number }
  | { type: 'ready' }
  | { type: 'result'; id: number; text: string; words: Word[] }
  | { type: 'error'; id?: number; message: string }

let worker: Worker | null = null
let ready: Promise<void> | null = null
let nextId = 1
const pending = new Map<number, { resolve: (r: { text: string; words: Word[] }) => void; reject: (e: Error) => void }>()
let onProgress: ((p: number) => void) | null = null
/** Per-file progress, so the overall figure does not jump back to zero each
 *  time the next file of the model starts downloading. */
const files = new Map<string, number>()

function spawn(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (ev: MessageEvent<Reply>) => {
    const msg = ev.data
    if (msg.type === 'progress') {
      files.set(msg.file, msg.progress)
      const all = [...files.values()]
      onProgress?.(all.reduce((a, b) => a + b, 0) / all.length)
    } else if (msg.type === 'result') {
      pending.get(msg.id)?.resolve({ text: msg.text, words: msg.words })
      pending.delete(msg.id)
    } else if (msg.type === 'error' && msg.id !== undefined) {
      pending.get(msg.id)?.reject(new Error(msg.message))
      pending.delete(msg.id)
    }
  }
  return worker
}

/** Start (or join) the model download. Safe to call repeatedly. */
export function preload(progress?: (p: number) => void): Promise<void> {
  if (progress) onProgress = progress
  if (ready) return ready
  const w = spawn()
  ready = new Promise<void>((resolve, reject) => {
    const listen = (ev: MessageEvent<Reply>) => {
      if (ev.data.type === 'ready') {
        w.removeEventListener('message', listen)
        resolve()
      } else if (ev.data.type === 'error' && ev.data.id === undefined) {
        w.removeEventListener('message', listen)
        ready = null
        reject(new Error(ev.data.message))
      }
    }
    w.addEventListener('message', listen)
  })
  w.postMessage({ type: 'load', model: COACH_MODEL })
  return ready
}

/** 16 kHz mono PCM in; the transcript and its words, with times, out. */
export async function transcribe(
  pcm: Float32Array,
  language: 'french' | 'english',
  progress?: (p: number) => void,
): Promise<{ text: string; words: Word[] }> {
  await preload(progress)
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    // Transferred, not copied: two minutes of audio is ~8 MB.
    spawn().postMessage({ type: 'transcribe', id, pcm, language }, [pcm.buffer])
  })
}
