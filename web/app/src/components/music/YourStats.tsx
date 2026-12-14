import { useEffect, useState } from 'react';
import { Dialog, DialogButton, dialogField } from '@/components/Dialog';
import { LogoMark } from '@/components/icons/LogoMark';
import { shelfHeader, shelfSection } from '@/components/shelf';
import { useYtAuth } from '@/extension/useYtAuth';
import { desktop, type DesktopStatsSummary } from '@/desktop';
import { flushDesktopListening, statsUpdateEvent } from '@/playback/desktopListening';

export function YourStats() {
  const api = desktop?.stats;
  const account = useYtAuth();
  const holder = (account.state === 'ready' ? account.auth.active?.name : null) || 'Octet listener';
  const [summary, setSummary] = useState<DesktopStatsSummary | null>(null);
  const [pairing, setPairing] = useState(false);
  const [codes, setCodes] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (!api) return;
    let active = true;
    const refresh = () => void api.summary().then((value) => {
      if (active) setSummary(value);
    }).catch(() => {});
    refresh();
    window.addEventListener(statsUpdateEvent, refresh);
    const unsubscribe = api.onUpdated(refresh);
    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener(statsUpdateEvent, refresh);
    };
  }, [api]);

  if (!api) return null;
  async function pair() {
    setCodes([]);
    setError('');
    setCopied('');
    setPairing(true);
    try {
      const available = await api!.pair();
      setCodes(available);
      if (!available.length) setError('Connect this computer to your home network and try again.');
    } catch {
      setError('Could not start Wi-Fi sync. Check that the sync port is available and try again.');
    }
  }

  async function syncNow() {
    setSyncing(true);
    setStatus('');
    try {
      flushDesktopListening();
      setStatus(await api!.sync()
        ? 'Devices synced.'
        : 'Open Octet on your phone and confirm both devices are on the same Wi-Fi.');
    } catch {
      setStatus('Wi-Fi sync was unavailable. Try again with both apps open.');
    } finally {
      setSyncing(false);
    }
  }

  const playCount = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'play' : 'plays'}`;
  const minutes = (ms: number) => {
    const total = Math.floor(ms / 60_000);
    return total >= 60 && total < 1440 ? `${Math.floor(total / 60)}h ${total % 60}m` : `${total.toLocaleString()} min`;
  };
  const song = summary?.topSong;
  const artist = summary?.topArtist;
  const album = summary?.topAlbum;
  const cards = [
    { label: 'Minutes listened', value: summary?.minutes.toLocaleString(), art: song?.art, detail: `${playCount(summary?.plays ?? 0)} · This month` },
    { label: 'Top song', value: song?.name, art: song?.art, detail: song && [song.artist, playCount(song.plays)].filter(Boolean).join(' · ') },
    { label: 'Top artist', value: artist?.name, art: artist?.art, detail: artist && `${minutes(artist.ms)} · ${playCount(artist.plays)}` },
    { label: 'Top album', value: album?.name, art: album?.art, detail: album && [album.sub, minutes(album.ms)].filter(Boolean).join(' · ') },
  ];
  return (
    <section className={shelfSection} aria-labelledby="your-stats-title">
      <div className={`${shelfHeader} justify-between gap-3`}>
        <h2 id="your-stats-title">Your Stats</h2>
        <div className="flex gap-2">
          <DialogButton onClick={() => void syncNow()} disabled={syncing}>{syncing ? 'Syncing…' : 'Sync now'}</DialogButton>
          <DialogButton onClick={() => void pair()}>Pair phone</DialogButton>
        </div>
      </div>
      {status && <p role="status" className="mx-(--body-gutter) mb-3 type-footnote text-secondary">{status}</p>}
      <ul aria-label="This month’s listening stats" tabIndex={0}
        className="flex gap-2.5 overflow-x-auto overscroll-x-contain px-(--shelf-gutter,var(--body-gutter)) pb-2 lg:gap-4">
        {cards.map(({ label, value, art, detail }) => (
          <li key={label} className="relative isolate grid aspect-[1.586] w-[300px] shrink-0 grid-rows-[1fr_auto_1fr] items-start overflow-hidden rounded-[20px] bg-[radial-gradient(ellipse_at_top_left,#70648d,transparent_72%),radial-gradient(ellipse_at_bottom_right,#4c737b,#282435)] px-[18px] py-4 text-white shadow-[0_6px_16px_#0003]">
            {art && <img src={art} alt="" className="absolute inset-0 -z-20 size-full scale-125 object-cover blur-xl" />}
            <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-black/20 to-black/60" />
            <div className="flex items-start justify-between gap-3 text-white/90">
              <span className="max-w-32 text-[11px] leading-[13px] font-bold tracking-[0.12em] uppercase">Your listening experience</span>
              <LogoMark size={24} />
            </div>
            <div>
              <div className="line-clamp-2 text-[27px] leading-[30px] font-extrabold" title={value}>{value ?? '—'}</div>
              <div className="text-[11px] font-bold tracking-[0.15em] text-white/85 uppercase">{label}</div>
            </div>
            <div className="flex min-w-0 items-end justify-between gap-2 self-end">
              <div className="min-w-0">
                <div className="truncate font-mono text-[13px] font-semibold tracking-wider uppercase">{holder}</div>
                {detail && <div className="truncate text-[11px] text-white/85">{detail}</div>}
              </div>
              {summary?.memberSince && (
                <div className="shrink-0 text-right">
                  <div className="text-[8px] leading-[9px] tracking-wide text-white/85 uppercase">Member<br />since</div>
                  <div className="font-mono text-[12px] font-semibold tracking-wider">{summary.memberSince}</div>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
      {pairing && (
        <Dialog title="Pair phone" description="On the same Wi-Fi network, open Settings → Device Pairing in Octet on your phone, choose Pair desktop, and paste a pairing code."
          actions={<DialogButton onClick={() => setPairing(false)}>Done</DialogButton>} onClose={() => setPairing(false)}>
          {error && <p role="alert">{error}</p>}
          {!error && !codes.length && <p role="status">Starting Wi-Fi sync…</p>}
          {codes.map((code) => (
            <div key={code} className="flex flex-col gap-2">
              <label className="flex flex-col gap-1">
                Pairing code for {code.split(':')[1]}
                <input className={dialogField} readOnly value={code} onFocus={(event) => event.target.select()} />
              </label>
              <DialogButton onClick={() => void navigator.clipboard.writeText(code).then(
                () => setCopied(code), () => setError('Select the pairing code and copy it manually.'),
              )}>{copied === code ? 'Copied' : 'Copy code'}</DialogButton>
            </div>
          ))}
        </Dialog>
      )}
    </section>
  );
}
