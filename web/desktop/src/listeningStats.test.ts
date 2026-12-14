import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  app: { getPath: vi.fn(), once: vi.fn() },
  ipcMain: { on: vi.fn(), handle: vi.fn() },
  createServer: vi.fn(),
  send: vi.fn(),
}));
vi.mock('electron', () => ({ app: mocks.app, ipcMain: mocks.ipcMain, BrowserWindow: { getAllWindows: () => [] } }));
vi.mock('node:dgram', () => ({ createSocket: () => ({ send: mocks.send, close: vi.fn() }) }));
vi.mock('node:net', () => ({ createServer: mocks.createServer }));
vi.mock('node:os', async (original) => ({
  ...await original<typeof import('node:os')>(),
  networkInterfaces: () => ({ WiFi: [{ family: 'IPv4', internal: false, address: '192.168.1.10' }] }),
}));
const { registerListeningStats } = await import('./listeningStats');

it('authenticates incremental pulls and exports cumulative snapshots on repeated sync', async () => {
  const root = mkdtempSync(join(tmpdir(), 'octet-stats-'));
  try {
    mocks.app.getPath.mockReturnValue(root);
    const listener = new EventEmitter();
    mocks.createServer.mockReturnValue(Object.assign(listener, { listen: (_port: number, _host: string, ready: () => void) => ready() }));
    registerListeningStats(() => true);
    const ipc = (channel: string) => mocks.ipcMain.handle.mock.calls.find(([name]) => name === channel)![1];
    const [code] = await ipc('octet-stats:pair')({});
    const [, , , device, secret] = code.split(':');
    const key = Buffer.from(secret, 'hex');
    const record = mocks.ipcMain.on.mock.calls[0]![1];
    const connect = mocks.createServer.mock.calls[0]![1];
    const sample = { id: 'track', title: 'A track', artist: 'An artist', album: 'An album', ms: 30_000, play: true };

    function pull(months: Record<string, string>, authenticated = true, upload?: unknown) {
      const nonce = randomBytes(16).toString('hex');
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from('upload-v2:' + nonce));
      const encrypted = upload
        ? Buffer.concat([iv, cipher.update(JSON.stringify(upload)), cipher.final(), cipher.getAuthTag()]).toString('base64')
        : undefined;
      const request = JSON.stringify({ nonce, months, upload: encrypted });
      const mac = createHmac('sha256', key).update('request-v1:').update(request).digest('hex');
      const socket = Object.assign(new EventEmitter(), {
        remoteAddress: '192.168.1.20', end: vi.fn(), setTimeout: vi.fn(), setEncoding: vi.fn(), destroy: vi.fn(),
      });
      connect(socket);
      socket.emit('data', JSON.stringify({ request, mac: authenticated ? mac : '0'.repeat(64) }));
      socket.emit('end');
      const bytes: Buffer | undefined = socket.end.mock.calls[0]?.[0];
      if (!bytes) return undefined;
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAAD(Buffer.from('response-v1:' + nonce));
      decipher.setAuthTag(bytes.subarray(-16));
      return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString());
    }

    record({}, sample);
    expect(pull({}, false)).toBeUndefined();
    const first = pull({});
    expect(first.device).toBe(device);
    const { bucket, digest } = first.changed[0];
    expect(bucket.tracks).toMatchObject([{ id: 'track', ms: 30_000, plays: 1 }]);
    expect(pull({ [bucket.month]: digest }).changed).toEqual([]);

    record({}, { ...sample, play: false });
    const updated = pull({ [bucket.month]: digest });
    expect(updated.changed[0].bucket.tracks).toMatchObject([{ id: 'track', ms: 60_000, plays: 1 }]);
    expect(pull({ [bucket.month]: updated.changed[0].digest }).changed).toEqual([]);
    expect(ipc('octet-stats:summary')({})).toMatchObject({ minutes: 1, topSong: { name: 'A track' } });

    const phone = { device: 'a'.repeat(32), revision: 1, changed: [{ bucket, digest }] };
    expect(pull({ [bucket.month]: digest }, true, phone).received).toEqual({ [bucket.month]: digest });
    expect(pull({}, true, phone).changed[0].bucket.tracks[0].ms).toBe(60_000);
    expect(ipc('octet-stats:summary')({})).toMatchObject({ minutes: 1, plays: 2, topSong: { ms: 90_000 } });
    pull({}, true, { ...phone, revision: 2, changed: updated.changed });
    expect(ipc('octet-stats:summary')({})).toMatchObject({ minutes: 2, plays: 2, topSong: { ms: 120_000 } });

    mocks.send.mockImplementation((message: string, port: number, host: string, sent: () => void) => {
      expect(port).toBe(42168);
      expect(host).toBe('192.168.1.20');
      sent();
      pull({}, true, { ...phone, revision: 3, changed: [], wake: message.split(':')[0] });
    });
    await expect(ipc('octet-stats:sync')({})).resolves.toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
