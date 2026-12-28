/** The PC voice pack is shared with the Windows setup. No extra model download. */
export const voiceDefaults = {
  kokoroVoice: 'af_heart',
  rate: 1.1,
  pauseMs: 900,
} as const;

export function migrateVoiceSettings(saved: Record<string, unknown>) {
  if (saved.voiceVersion === 1) return saved;
  // Only migrate the old stock choices. Keep manually chosen voices and timing.
  if (saved.engine === 'astral' && saved.kokoroVoice === 'bm_george') {
    saved.kokoroVoice = voiceDefaults.kokoroVoice;
  }
  if (saved.rate === 1.05) saved.rate = voiceDefaults.rate;
  if (saved.pauseMs === 1600) saved.pauseMs = voiceDefaults.pauseMs;
  saved.voiceVersion = 1;
  return saved;
}

export function speechRequest(text: string, settings: { engine: string; kokoroVoice: string; rate: number }) {
  const clipped = text.slice(0, 1500);
  return settings.engine === 'edge'
    ? { text: clipped }
    : { text: clipped, pack_voice: settings.kokoroVoice || voiceDefaults.kokoroVoice, speed: settings.rate };
}
