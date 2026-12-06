/**
 * Whisper, in a worker, for the public-speaking coach.
 *
 * Why Whisper at all: the coach needs the time of every word to measure pace
 * and pauses, and neither free recogniser the app already uses gives that — the
 * browser's SpeechRecognition returns bare text, and the app's ElevenLabs path
 * needs a paid key. Whisper with word timestamps runs on-device through
 * transformers.js (already in the tree for Kokoro), so a speech never leaves
 * the machine and there is nothing to sign up for.
 *
 * Why a worker: transcribing two minutes of audio is tens of seconds of solid
 * compute. On the main thread that freezes the reactor, the HUD and the voice
 * loop for the whole time, which reads as a crash.
 *
 * The protocol is three messages: `load` (download and initialise, reporting
 * progress), `transcribe` (16 kHz mono PCM in, words with timestamps out), and
 * the replies `progress`, `ready`, `result` and `error`.
 */

import { pipeline as rawPipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'

/**
 * transformers.js types `pipeline` as a union over every task, which TypeScript
 * gives up on ("union type too complex"). Only one task is used here, so it is
 * narrowed once to that.
 */
const pipeline = rawPipeline as unknown as (
  task: 'automatic-speech-recognition',
  model: string,
  options: Record<string, unknown>,
) => Promise<AutomaticSpeechRecognitionPipeline>

type Request =
  | { type: 'load'; model: string }
  | { type: 'transcribe'; id: number; pcm: Float32Array; language: string }

let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null
let loadedModel = ''

const post = (msg: unknown) => (self as unknown as Worker).postMessage(msg)

function load(model: string) {
  if (asr && loadedModel === model) return asr
  loadedModel = model
  const gpu = typeof navigator !== 'undefined' && 'gpu' in navigator
  asr = pipeline('automatic-speech-recognition', `onnx-community/${model}_timestamped`, {
    // On WebGPU the encoder stays full precision (quantising it costs accuracy
    // and, on many GPUs, silently falls back to the CPU) while the decoder is
    // 4-bit. Without WebGPU, 8-bit everything is what keeps WASM usable.
    device: gpu ? 'webgpu' : 'wasm',
    dtype: gpu ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8',
    progress_callback: (p: unknown) => {
      const e = p as { status?: string; file?: string; progress?: number }
      if (e?.status === 'progress' && typeof e.progress === 'number') {
        post({ type: 'progress', file: e.file ?? '', progress: e.progress / 100 })
      }
    },
  })
  asr.catch(() => {
    // A failed load must not be cached: the next attempt should retry the
    // download, not replay the same rejection forever.
    asr = null
  })
  return asr
}

self.onmessage = async (ev: MessageEvent<Request>) => {
  const msg = ev.data
  try {
    if (msg.type === 'load') {
      await load(msg.model)
      post({ type: 'ready' })
      return
    }
    if (msg.type === 'transcribe') {
      const run = await load(loadedModel || 'whisper-small')
      const out = (await run(msg.pcm, {
        language: msg.language,
        task: 'transcribe',
        return_timestamps: 'word',
        // Whisper reads 30-second windows; longer speeches are chunked with an
        // overlap so a word straddling the boundary is not lost or doubled.
        chunk_length_s: 30,
        stride_length_s: 5,
      })) as { text: string; chunks?: Array<{ text: string; timestamp: [number, number | null] }> }
      const words = (out.chunks ?? []).map((c) => ({
        text: c.text,
        start: c.timestamp[0],
        end: c.timestamp[1] ?? c.timestamp[0],
      }))
      post({ type: 'result', id: msg.id, text: out.text.trim(), words })
    }
  } catch (err) {
    post({
      type: 'error',
      id: msg.type === 'transcribe' ? msg.id : undefined,
      message: String((err as Error)?.message ?? err),
    })
  }
}
