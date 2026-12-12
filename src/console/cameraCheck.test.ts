import { describe, expect, it } from 'vitest';
import { imageSrc, verdictChip, type CameraResult } from './cameraCheck';

const base: CameraResult = { camera_id: 'c', label: 'c', licence: 'x', demo: true, analysis: null, error: null };

describe('verdictChip', () => {
  it('shows unavailable on error', () => expect(verdictChip({ ...base, error: 'x' })).toEqual({ text: 'CAMERA UNAVAILABLE', tone: 'error' }));
  it('shows not checked with no analysis', () => expect(verdictChip(base).tone).toBe('off'));
  it('uses a burst chip as given', () => {
    expect(verdictChip({ ...base, analysis: { verdict: 'fire', chip: 'FIRE 4 of 5 frames, 0.80' } })).toEqual({ text: 'FIRE 4 of 5 frames, 0.80', tone: 'hazard' });
  });
  it('single frame hazard and clear', () => {
    expect(verdictChip({ ...base, analysis: { flagged_type: 'fire', confidence: 0.8 } }).text).toBe('FIRE 1 frame, 0.80');
    expect(verdictChip({ ...base, analysis: { flagged_type: 'none' } }).tone).toBe('clear');
  });
  it('builds an image src only when a frame exists', () => {
    expect(imageSrc(null)).toBe(null);
    expect(imageSrc({ annotated_image_b64: 'AAA' })).toBe('data:image/png;base64,AAA');
  });
});
