import { describe, expect, it } from 'vitest';
import { migrateVoiceSettings, speechRequest, voiceDefaults } from './astralVoice';

describe('Astral speech', () => {
  it('uses Heart on the PC and clips long text', () => {
    const body = speechRequest('x'.repeat(1600), { engine: 'astral', ...voiceDefaults });
    expect(body.text).toHaveLength(1500);
    expect(body.pack_voice).toBe('af_heart');
    expect(body.speed).toBe(1.1);
  });
  it('upgrades old defaults once', () => {
    const old = { engine: 'astral', kokoroVoice: 'bm_george', rate: 1.05, pauseMs: 1600 };
    expect(migrateVoiceSettings(old)).toMatchObject(voiceDefaults);
    old.kokoroVoice = 'bm_george';
    expect(migrateVoiceSettings(old).kokoroVoice).toBe('bm_george');
  });
  it('preserves customized settings and a separate online option', () => {
    const custom = { engine: 'edge', kokoroVoice: 'bf_emma', rate: 1.25, pauseMs: 1800 };
    expect(migrateVoiceSettings({ ...custom })).toMatchObject(custom);
    expect(speechRequest('Test', custom)).toEqual({ text: 'Test' });
  });
});
