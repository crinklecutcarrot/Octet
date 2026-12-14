import { BrowserWindow, app, ipcMain } from 'electron';
import { createDecipheriv, createCipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createSocket } from 'node:dgram';
import { createServer, type Server } from 'node:net';
import { hostname, networkInterfaces } from 'node:os';
import { join } from 'node:path';

type Totals = { ms: number; plays: number };
type Entry = Totals & { name: string; id?: string; art?: string; sub?: string; days: Record<string, Totals> };
type Track = Entry & { id: string; title: string; artist: string; artistId?: string; album?: string; albumId?: string; last: number };
type Bucket = { month: string; tracks: Track[]; artists: Entry[]; albums: Entry[]; hours: number[]; days: Record<number, number> };
type Sample = { id: string; title: string; artist: string; artistId?: string; album?: string; albumId?: string; art?: string; ms: number; play: boolean };
type Peer = { host: string; revision: number; months: Record<string, Bucket>; hashes: Record<string, string> };
type Store = { key?: string; device: string; months: Record<string, Bucket>; phones?: Record<string, Peer> };

const PORT = 42167;
const ZERO = { ms: 0, plays: 0 };
const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const hash = (input: string) => createHash('sha256').update(input).digest('hex');

function privateAddress(ip: string) {
  const [first, second = 0] = ip.replace(/^::ffff:/, '').split('.').map(Number);
  return first === 10 || (first === 192 && second === 168) || (first === 172 && second >= 16 && second <= 31);
}

function add(entry: Entry, day: string, ms: number, plays: number) {
  entry.ms += ms;
  entry.plays += plays;
  const total = entry.days[day] ??= { ...ZERO };
  total.ms += ms;
  total.plays += plays;
}

function addName(entries: Entry[], name: string | undefined, id: string | undefined, art: string | undefined, day: string, ms: number, plays: number, subtitle?: string) {
  if (!name) return;
  let entry = entries.find((item) => id && item.id ? item.id === id : item.name === name);
  if (!entry) {
    entry = { name, id, art, ...ZERO, days: {} };
    entries.push(entry);
  }
  entry.sub ??= subtitle || undefined;
  add(entry, day, ms, plays);
}

function sampleOf(value: unknown): Sample | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>;
  function field(name: string, max = 500) {
    const raw = input[name];
    return typeof raw === 'string' ? raw.slice(0, max) : undefined;
  }
  const id = field('id');
  const title = field('title');
  const ms = input.ms;
  if (!id || !title || typeof ms !== 'number' || !Number.isSafeInteger(ms) || ms <= 0 || ms > 30_000) return null;
  const art = field('art', 2048);
  return {
    id, title, ms, play: input.play === true, artist: field('artist') ?? '', artistId: field('artistId'),
    album: field('album'), albumId: field('albumId'), art: art?.startsWith('https://') ? art : undefined,
  };
}

function loadStore(file: string): Store {
  if (existsSync(file)) {
    try {
      const store = JSON.parse(readFileSync(file, 'utf8')) as Store;
      if (/^[a-f0-9]{32}$/.test(store.device) && store.months && typeof store.months === 'object') return store;
    } catch (error) {
      console.error('Could not read listening stats', error);
    }
  }
  return { device: randomBytes(16).toString('hex'), months: {} };
}

export function registerListeningStats(fromPage: (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => boolean) {
  const file = join(app.getPath('userData'), 'listening-stats.json');
  const store = loadStore(file);
  let server: Server | undefined;
  let starting: Promise<void> | undefined;
  let pending: { id: string; done: () => void } | undefined;

  async function syncNow(): Promise<boolean> {
    const phone = Object.values(store.phones ?? {}).sort((a, b) => b.revision - a.revision)[0];
    if (!phone || !privateAddress(phone.host) || !store.key || pending) return false;
    await start();
    if (pending) return false;
    const id = randomBytes(16).toString('hex');
    const challenge = id + ':' + Date.now();
    const mac = createHmac('sha256', Buffer.from(store.key, 'hex')).update('wake-v2:' + challenge).digest('hex');
    return new Promise((resolve) => {
      const udp = createSocket('udp4');
      const finish = (ok: boolean) => {
        clearTimeout(timeout);
        pending = undefined;
        resolve(ok);
      };
      const timeout = setTimeout(() => finish(false), 9000);
      pending = { id, done: () => finish(true) };
      udp.send(challenge + ':' + mac, 42168, phone.host, (error) => {
        udp.close();
        if (error && pending?.id === id) finish(false);
      });
    });
  }

  function save() {
    writeFileSync(file + '.tmp', JSON.stringify(store), { mode: 0o600 });
    renameSync(file + '.tmp', file);
  }

  function start() {
    if (starting) return starting;
    const listener = createServer({ allowHalfOpen: true }, (socket) => {
      if (!privateAddress(socket.remoteAddress ?? '') || !store.key) {
        socket.destroy();
        return;
      }
      const key = Buffer.from(store.key, 'hex');
      socket.setTimeout(5000, () => socket.destroy());
      socket.on('error', () => socket.destroy());
      let input = '';
      socket.setEncoding('utf8');
      socket.on('data', (data: string) => {
        input += data;
        if (input.length > 24 * 1024 * 1024) socket.destroy();
      });
      socket.on('end', () => {
        try {
          const { request, mac } = JSON.parse(input);
          if (typeof request !== 'string' || typeof mac !== 'string' || !/^[a-f0-9]{64}$/.test(mac)) return socket.end();
          const expected = createHmac('sha256', key).update('request-v1:').update(request).digest();
          if (!timingSafeEqual(expected, Buffer.from(mac, 'hex'))) return socket.end();
          const { nonce, months, upload } = JSON.parse(request);
          if (typeof nonce !== 'string' || !/^[a-f0-9]{32}$/.test(nonce) || !months || typeof months !== 'object') return socket.end();
          let received: Record<string, string> | undefined;
          let wake: string | undefined;
          if (typeof upload === 'string') {
            const bytes = Buffer.from(upload, 'base64');
            if (bytes.length < 28) return socket.end();
            const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
            decipher.setAAD(Buffer.from('upload-v2:' + nonce));
            decipher.setAuthTag(bytes.subarray(-16));
            const payload = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString());
            const phone = payload.device;
            const revision = payload.revision;
            if (typeof phone !== 'string' || !/^[a-f0-9]{32}$/.test(phone) || !Number.isSafeInteger(revision) ||
                !Array.isArray(payload.changed)) return socket.end();
            const old = store.phones?.[phone];
            const next: Peer = { host: socket.remoteAddress!.replace(/^::ffff:/, ''), revision,
              months: { ...old?.months }, hashes: { ...old?.hashes } };
            if (!old || revision > old.revision) {
              for (const { bucket, digest } of payload.changed) {
                if (!bucket || !/^\d{4}-(0[1-9]|1[0-2])$/.test(bucket.month) ||
                    !Array.isArray(bucket.tracks) || !Array.isArray(bucket.artists) || !Array.isArray(bucket.albums) ||
                    !Array.isArray(bucket.hours) || !/^[a-f0-9]{64}$/.test(digest)) return socket.end();
                next.months[bucket.month] = bucket;
                next.hashes[bucket.month] = digest;
              }
              (store.phones ??= {})[phone] = next;
              try { save(); } catch (error) {
                if (old) store.phones![phone] = old;
                else delete store.phones![phone];
                throw error;
              }
              received = next.hashes;
              wake = payload.wake;
              BrowserWindow.getAllWindows().forEach((window) => window.webContents.send('octet-stats:updated'));
            } else received = old.hashes;
          }
          const changed = Object.values(store.months).flatMap((bucket) => {
            const digest = hash(JSON.stringify(bucket));
            return months[bucket.month] === digest ? [] : [{ bucket, digest }];
          });
          const iv = randomBytes(12);
          const cipher = createCipheriv('aes-256-gcm', key, iv);
          cipher.setAAD(Buffer.from('response-v1:' + nonce));
          const encrypted = Buffer.concat([cipher.update(JSON.stringify({ device: store.device, name: hostname(), changed, received })), cipher.final()]);
          socket.end(Buffer.concat([iv, encrypted, cipher.getAuthTag()]));
          if (pending && wake === pending.id) pending.done();
        } catch {
          socket.end();
        }
      });
    });
    listener.maxConnections = 8;
    starting = new Promise<void>((resolve, reject) => {
      listener.on('error', (error) => {
        starting = undefined;
        reject(error);
      });
      listener.listen(PORT, '0.0.0.0', () => {
        server = listener;
        resolve();
      });
    });
    return starting;
  }

  if (store.key) void start().then(syncNow).catch(console.error);
  ipcMain.handle('octet-stats:sync', (event) => fromPage(event) ? syncNow() : false);
  app.once('will-quit', () => server?.close());
  ipcMain.on('octet-stats:sample', (event, value: unknown) => {
    if (!fromPage(event)) return;
    const sample = sampleOf(value);
    if (!sample) return;
    const date = new Date();
    const month = monthKey(date);
    const day = `${month}-${String(date.getDate()).padStart(2, '0')}`;
    const bucket = store.months[month] ??= { month, tracks: [], artists: [], albums: [], hours: Array(24).fill(0), days: {} };
    let track = bucket.tracks.find((item) => item.id === sample.id);
    if (!track) {
      const { id, title, artist, artistId, album, albumId, art } = sample;
      track = { id, title, artist, artistId, album, albumId, art, name: title, ...ZERO, last: 0, days: {} };
      bucket.tracks.push(track);
    }
    const plays = Number(sample.play);
    track.last = date.getTime();
    add(track, day, sample.ms, plays);
    addName(bucket.artists, sample.artist, sample.artistId, sample.art, day, sample.ms, plays);
    addName(bucket.albums, sample.album, sample.albumId, sample.art, day, sample.ms, plays, sample.artist);
    const hour = date.getHours();
    bucket.hours[hour] = (bucket.hours[hour] ?? 0) + sample.ms;
    bucket.days[date.getDate()] = (bucket.days[date.getDate()] ?? 0) + sample.ms;
    try { save(); } catch (error) { console.error('Could not save listening stats', error); }
  });
  ipcMain.handle('octet-stats:summary', (event) => {
    if (!fromPage(event)) return null;
    const month = monthKey(new Date());
    const buckets = [store.months[month], ...Object.values(store.phones ?? {}).map((phone) => phone.months[month])]
      .filter((bucket): bucket is Bucket => !!bucket);
    function merge(items: Entry[]) {
      const groups = new Map<string, Entry>();
      for (const item of items) {
        const name = item.name || (item as Partial<Track>).title || '';
        const key = name.trim().toLowerCase() + ('artist' in item ? ':' + item.artist : '');
        const previous = groups.get(key);
        if (previous) {
          previous.ms += item.ms;
          previous.plays += item.plays;
          previous.art ??= item.art;
          previous.sub ??= item.sub;
        } else groups.set(key, { ...item, name });
      }
      return [...groups.values()];
    }
    const tracks = merge(buckets.flatMap((bucket) => bucket.tracks));
    const top = (items: Entry[] = []) => items.reduce<Entry | null>((best, item) => !best || item.ms > best.ms || (item.ms === best.ms && item.plays > best.plays) ? item : best, null);
    const earliest = [...Object.keys(store.months), ...Object.values(store.phones ?? {}).flatMap((phone) => Object.keys(phone.months))].sort()[0];
    return {
      memberSince: earliest ? earliest.slice(5) + '/' + earliest.slice(2, 4) : null,
      minutes: Math.floor(buckets.flatMap((bucket) => bucket.hours).reduce((sum, ms) => sum + ms, 0) / 60_000),
      plays: tracks.reduce((sum, track) => sum + track.plays, 0),
      topSong: top(tracks), topArtist: top(merge(buckets.flatMap((bucket) => bucket.artists))),
      topAlbum: top(merge(buckets.flatMap((bucket) => bucket.albums))),
    };
  });
  ipcMain.handle('octet-stats:pair', async (event) => {
    if (!fromPage(event)) return [];
    const addresses = [...new Set(Object.values(networkInterfaces()).flatMap((items) =>
      (items ?? []).filter((item) => item.family === 'IPv4' && !item.internal && privateAddress(item.address)).map((item) => item.address)))];
    if (!addresses.length) return [];
    if (!store.key) {
      store.key = randomBytes(32).toString('hex');
      save();
    }
    await start();
    return addresses.map((address) => `octet1:${address}:${PORT}:${store.device}:${store.key}`);
  });
}
