// Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nativeVault = vi.hoisted(() => ({ stored: '', failWrite: false }));
vi.mock('@tauri-apps/api/core', () => ({
  Channel: class {
    onmessage = (_: unknown) => {};
  },
  invoke: async (cmd: string, args?: { data?: string }) => {
    if (cmd === 'plugin:astralbrain|vaultget') return { data: nativeVault.stored };
    if (cmd === 'plugin:astralbrain|vaultset') {
      if (nativeVault.failWrite) throw new Error('KeyStoreException');
      nativeVault.stored = args?.data ?? '';
    }
    return undefined;
  },
}));

import { authHeaders } from './api';
import { pcKeys } from './brain';
import { checkLink, fetchHistory, loadLink, logTurn, saveLink } from './phone';
import { getPhonePairKey, hydrateVault, resetVaultCache, useVault } from './vault';

const NV = `nvapi-${'a'.repeat(40)}`;
const CL = `sk-ant-api03-${'e'.repeat(40)}`;

beforeEach(() => {
  nativeVault.stored = '';
  nativeVault.failWrite = false;
  resetVaultCache();
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => kept.set(k, v),
    removeItem: (k: string) => kept.delete(k),
  });
  vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 14)' });
});

afterEach(() => vi.unstubAllGlobals());

describe('Android Keystore vault', () => {
  it('does not replace a vault it cannot open', async () => {
    nativeVault.stored = 'unreadable';
    await hydrateVault();
    saveLink({ ...loadLink(), nvidia: NV });
    await new Promise((r) => setTimeout(r, 0));
    expect(nativeVault.stored).toBe('unreadable');
    expect(localStorage.getItem('astral.phone')).not.toContain(NV);
    expect(loadLink().nvidia).toBe(NV);
  });

  it('keeps pairing and AI keys out of localStorage and exposes them in memory', async () => {
    saveLink({ ...loadLink(), address: 'https://my-pc.tail1.ts.net', key: 'pair-secret-123456', nvidia: NV, claude: CL });
    await new Promise((r) => setTimeout(r, 0));

    const rawLink = localStorage.getItem('astral.phone') || '';
    expect(rawLink).not.toContain('pair-secret-123456');
    expect(rawLink).not.toContain(NV);
    expect(rawLink).not.toContain(CL);
    expect(JSON.parse(rawLink).address).toBe('https://my-pc.tail1.ts.net');

    expect(nativeVault.stored).toContain('pair-secret-123456');
    expect(nativeVault.stored).toContain(NV);
    expect(loadLink().key).toBe('pair-secret-123456');
    expect(loadLink().nvidia).toBe(NV);
    expect(getPhonePairKey()).toBe('pair-secret-123456');
    expect(authHeaders()['X-Astral-Phone']).toBe('pair-secret-123456');
  });

  it('migrates legacy plaintext secrets from localStorage into Keystore on startup', async () => {
    localStorage.setItem(
      'astral.phone',
      JSON.stringify({ address: 'https://my-pc.tail1.ts.net', standalone: false, key: 'legacy-pair', nvidia: NV }),
    );
    localStorage.setItem('astral.phone.pckeys', JSON.stringify({ openrouter: 'or-legacy' }));

    await hydrateVault();

    expect(localStorage.getItem('astral.phone')).not.toContain('legacy-pair');
    expect(localStorage.getItem('astral.phone')).not.toContain(NV);
    expect(localStorage.getItem('astral.phone.pckeys')).toBeNull();
    expect(JSON.parse(localStorage.getItem('astral.phone') || '{}').address).toBe('https://my-pc.tail1.ts.net');
    expect(loadLink().key).toBe('legacy-pair');
    expect(loadLink().nvidia).toBe(NV);
    expect(pcKeys().openrouter).toBe('or-legacy');
    expect(nativeVault.stored).toContain('legacy-pair');
    expect(nativeVault.stored).toContain('or-legacy');
  });

  it('rejects non-tailnet addresses and checks pairing without requesting PC provider keys', async () => {
    const f = vi.fn(async (url: string) => {
      if (url.endsWith('/v1/astral/phone')) return new Response(JSON.stringify({ paired: true }));

      return new Response('{}');
    });
    vi.stubGlobal('fetch', f);

    saveLink({ ...loadLink(), address: 'http://evil.example.com', key: 'pair-1234567890123456', standalone: false });
    expect(await checkLink()).toBe(false);
    expect(f).not.toHaveBeenCalled();

    saveLink({ ...loadLink(), address: 'https://my-pc.tail1.ts.net', key: 'pair-1234567890123456', standalone: false });
    expect(await checkLink()).toBe(true);
    expect(f.mock.calls.map(([url]) => url)).toEqual(['https://my-pc.tail1.ts.net/v1/astral/phone']);
    expect(localStorage.getItem('astral.phone.pckeys')).toBeNull();
    expect(pcKeys().nvidia).toBeUndefined();
    expect(nativeVault.stored).not.toContain(NV);
  });

  it('retains old entries for retry but never persists new plaintext keys if migration fails', async () => {
    nativeVault.failWrite = true;
    localStorage.setItem(
      'astral.phone',
      JSON.stringify({ address: 'https://my-pc.tail1.ts.net', standalone: false, key: 'legacy-pair', nvidia: NV }),
    );
    localStorage.setItem('astral.phone.pckeys', JSON.stringify({ openrouter: 'or-legacy' }));

    await hydrateVault();

    expect(useVault()).toBe(true);
    expect(nativeVault.stored).toBe('');
    expect(JSON.parse(localStorage.getItem('astral.phone') || '{}')).toMatchObject({ key: 'legacy-pair', nvidia: NV });
    expect(JSON.parse(localStorage.getItem('astral.phone.pckeys') || '{}')).toEqual({ openrouter: 'or-legacy' });
    expect(loadLink().key).toBe('legacy-pair');
    expect(pcKeys().openrouter).toBe('or-legacy');
    expect(authHeaders()['X-Astral-Phone']).toBe('legacy-pair');

    // Further changes must stay in memory if secure persistence is unavailable.
    saveLink({ ...loadLink(), claude: CL });
    await new Promise((r) => setTimeout(r, 0));
    expect(JSON.parse(localStorage.getItem('astral.phone') || '{}').claude).toBeUndefined();
    expect(loadLink().claude).toBe(CL);
  });

  it('keeps new keys in memory if a fresh Keystore save fails', async () => {
    nativeVault.failWrite = true;
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ nvidia: NV })));

    saveLink({ ...loadLink(), address: 'https://my-pc.tail1.ts.net', key: 'new-pair-123456', claude: CL });
    await new Promise((r) => setTimeout(r, 0));

    expect(useVault()).toBe(true);
    const saved = localStorage.getItem('astral.phone') || '';
    expect(saved).not.toContain('new-pair-123456');
    expect(saved).not.toContain(CL);
    expect(loadLink().claude).toBe(CL);
    expect(loadLink().key).toBe('new-pair-123456');

    expect(localStorage.getItem('astral.phone.pckeys')).toBeNull();
    expect(pcKeys().nvidia).toBeUndefined();
  });
});

describe('Paired chat stays with the right PC', () => {
  const pair = (pc: string) => saveLink({ ...loadLink(), address: 'https://' + pc + '.tail1.ts.net', key: 'pair-1234567890123456', standalone: false });

  it('keeps standalone chat local when pairing a PC', async () => {
    saveLink({ ...loadLink(), standalone: true });
    await logTurn('local request', 'local answer');
    expect((await fetchHistory()).map(e => e.text)).toEqual(['local request', 'local answer']);
    const requests = vi.fn(async (_url: string) => new Response('{}'));
    vi.stubGlobal('fetch', requests);
    pair('desktop');
    expect(await checkLink()).toBe(true);
    expect(requests.mock.calls.map(([url]) => url)).toEqual(['https://desktop.tail1.ts.net/v1/astral/phone']);
  });

  it('does not send an offline exchange to a different PC', async () => {
    pair('first');
    await logTurn('offline', 'saved');
    pair('second');
    const requests = vi.fn(async (_url: string) => new Response('{}'));
    vi.stubGlobal('fetch', requests);
    await checkLink();
    expect(requests.mock.calls.map(([url]) => url)).toEqual(['https://second.tail1.ts.net/v1/astral/phone']);
    saveLink({ ...loadLink(), standalone: true });
    expect((await fetchHistory())[0].text).toBe('offline');
  });

  it('respects the server limit and sends every queued entry once', async () => {
    pair('home');
    const batches: number[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      if (init.method === 'POST') batches.push(JSON.parse(String(init.body)).entries.length);
      return new Response('{}');
    });
    for (let i = 0; i < 105; i++) await logTurn('hello', 'world');
    await checkLink();
    await checkLink();
    expect(batches).toEqual([200, 10]);
    expect(localStorage.getItem('astral.phone.pending')).toBeNull();
  });
});
