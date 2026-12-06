import { getMic } from '../audio'

/**
 * Records one practice speech, start to finish, regardless of pauses.
 *
 * The voice loop cannot do this: it is built to end a segment at the first
 * silence and turn it into a command, which is exactly right for "what's the
 * weather" and exactly wrong for a two-minute talk where the pauses are part
 * of what is being judged. So a session gets its own recorder on the same
 * microphone stream, and the voice loop is told to ignore everything except
 * the words that end the session.
 *
 * The result is decoded straight to 16 kHz mono, the only format Whisper
 * takes: an OfflineAudioContext at that rate resamples during decode, so no
 * resampler has to be written or shipped.
 */

export const MAX_SECONDS = 10 * 60
export const WHISPER_RATE = 16000

export type Recording = {
  stop: () => Promise<{ pcm: Float32Array; seconds: number }>
  cancel: () => void
  /** Seconds since the start. */
  elapsed: () => number
}

export async function record(onLimit: () => void): Promise<Recording> {
  const stream = await getMic()
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']
    .find((t) => MediaRecorder.isTypeSupported(t))
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }
  // A timeslice, so a long recording is not one giant buffer the browser has
  // to hand over all at once at the end.
  rec.start(1000)
  const startedAt = performance.now()
  // A forgotten session must not record all afternoon.
  const limit = setTimeout(onLimit, MAX_SECONDS * 1000)

  const finished = () =>
    new Promise<void>((resolve) => {
      if (rec.state === 'inactive') return resolve()
      rec.onstop = () => resolve()
      rec.stop()
    })

  return {
    elapsed: () => (performance.now() - startedAt) / 1000,
    cancel: () => {
      clearTimeout(limit)
      if (rec.state !== 'inactive') rec.stop()
    },
    stop: async () => {
      clearTimeout(limit)
      await finished()
      const blob = new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' })
      const bytes = await blob.arrayBuffer()
      const ctx = new OfflineAudioContext(1, 1, WHISPER_RATE)
      const audio = await ctx.decodeAudioData(bytes)
      // Mixed down if the microphone is stereo; most are mono already.
      const pcm = new Float32Array(audio.length)
      for (let c = 0; c < audio.numberOfChannels; c++) {
        const ch = audio.getChannelData(c)
        for (let i = 0; i < ch.length; i++) pcm[i] += ch[i] / audio.numberOfChannels
      }
      return { pcm, seconds: audio.duration }
    },
  }
}
