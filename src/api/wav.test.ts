import { describe, expect, it } from 'vitest';
import { encodeWav, toMono16k } from './wav';

describe('wav', () => {
  it('writes a 44 byte header and 16 bit samples', async () => {
    const b = encodeWav(new Float32Array([0, 1, -1]), 16000);
    expect(b.size).toBe(44 + 6);
    const v = new DataView(await b.arrayBuffer());
    expect(String.fromCharCode(v.getUint8(0), v.getUint8(1), v.getUint8(2), v.getUint8(3))).toBe('RIFF');
    expect(v.getUint32(24, true)).toBe(16000);
    expect(v.getInt16(46, true)).toBe(32767);
  });
  it('mixes to mono and resamples 48 kHz to 16 kHz', () => {
    const out = toMono16k([new Float32Array(48000).fill(0.5), new Float32Array(48000).fill(-0.5)], 48000);
    expect(out.length).toBe(16000); expect(out[100]).toBeCloseTo(0);
  });
});
