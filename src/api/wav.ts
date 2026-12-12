// Browsers record WebM or Ogg Opus. Gemini takes WAV, MP3, OGG, FLAC or AAC, so the clip is decoded and re-encoded
// as 16 kHz mono 16 bit WAV before it is sent.
export function encodeWav(samples: Float32Array, rate: number): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i += 1) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) { const s = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Blob([buf], { type: 'audio/wav' });
}

/** Mixes to mono and resamples by linear interpolation. */
export function toMono16k(channels: Float32Array[], rate: number, target = 16000): Float32Array {
  const n = channels[0]?.length ?? 0;
  const mono = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i += 1) mono[i] += ch[i] / channels.length;
  if (rate === target) return mono;
  const out = new Float32Array(Math.floor(n * target / rate));
  for (let i = 0; i < out.length; i += 1) { const x = i * rate / target; const a = Math.floor(x); const f = x - a; out[i] = (mono[a] ?? 0) * (1 - f) + (mono[a + 1] ?? mono[a] ?? 0) * f; }
  return out;
}

export async function clipToWav(clip: Blob): Promise<Blob> {
  const Ctx = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
  const ctx = new Ctx();
  try {
    const audio = await ctx.decodeAudioData(await clip.arrayBuffer());
    const chans = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
    return encodeWav(toMono16k(chans, audio.sampleRate), 16000);
  } finally { void ctx.close(); }
}
