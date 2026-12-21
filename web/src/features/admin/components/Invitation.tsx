import { useEffect, useRef, useState } from 'react';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import { localTime } from '../../../shared/schedule';
import { Failure, verifyInvite } from '../../uploads/api';
import { type AdminProps, type Access, InvitationConflict, request, Unauthorized } from '../api';

type Invite = { url: string; event: string };

async function loadInvitation(access: Access, signal: AbortSignal) {
  const invite = await request<Invite>(access, 'invitation', signal);
  const prefix = location.origin + '/#invite=';
  const token = invite.url.slice(prefix.length);
  if (invite.event !== 'rehearsal' || !invite.url.startsWith(prefix) || !/^[A-Za-z0-9_-]{43}$/.test(token))
    throw new Error('Unexpected invitation origin or event.');
  const active = await verifyInvite(token, signal);
  if (active.event !== invite.event) throw new Error('The active event has changed.');
  return { url: invite.url, deadline: new Date(active.uploadDeadline) };
}

export default function Invitation({ access, logout }: AdminProps) {
  const [invite, setInvite] = useState<Awaited<ReturnType<typeof loadInvitation>>>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [attempt, reload] = useState(0);
  const svg = useRef<SVGSVGElement>(null);
  const png = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    loadInvitation(access, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setInvite(result);
      })
      .catch((reason) => {
        if (controller.signal.aborted) return;
        if (reason instanceof Unauthorized) return logout();
        if (reason instanceof InvitationConflict) return setError(reason.message);
        if (reason instanceof Failure && reason.status === 401)
          return setError(
            'The upload service rejected the saved QR code. Check that both services use the same invitation hash.'
          );
        if (reason instanceof Failure && reason.status === 410)
          setError('Rehearsal uploads are unavailable. Check the schedule in Settings.');
        else
          setError(
            'Could not verify the rehearsal invitation. Check the secret, active event and guest API.'
          );
      });
    return () => controller.abort();
  }, [access, logout, attempt]);

  useEffect(() => {
    if (!invite) return;
    const timer = window.setInterval(() => {
      if (Date.now() >= invite.deadline.getTime()) {
        setInvite(undefined);
        setError('Rehearsal uploads are closed.');
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [invite]);

  function download(format: 'png' | 'svg') {
    if (!svg.current || !png.current) return;
    const link = document.createElement('a');
    link.download = 'rehearsal-invitation.' + format;
    if (format === 'svg') {
      const xml = new XMLSerializer().serializeToString(svg.current);
      const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }));
      link.href = url;
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    } else {
      link.href = png.current.toDataURL('image/png');
    }
    link.click();
  }

  return (
    <section className="qr-panel">
      <p className="eyebrow">Houssem &amp; Narjess</p>
      <h1>Family rehearsal</h1>
      {invite ? (
        <>
          <p>Scan to share your photos and videos</p>
          <QRCodeSVG
            ref={svg}
            value={invite.url}
            level="M"
            size={2048}
            marginSize={4}
            title="Rehearsal invitation QR code"
          />
          <div hidden>
            <QRCodeCanvas ref={png} value={invite.url} level="M" size={1024} marginSize={4} />
          </div>
          <p>
            Verified · Uploads close {localTime(invite.deadline.toISOString()).replace('T', ' ')} (Tunisia)
          </p>
          <div className="album-tools">
            <button className="primary" onClick={() => download('png')}>
              Download PNG
            </button>
            <button onClick={() => download('svg')}>Download SVG</button>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(invite.url);
                  setNotice('Invitation copied.');
                } catch {
                  setNotice('Use the guest page link to copy the invitation.');
                }
              }}
            >
              Copy link
            </button>
            <a href={invite.url} target="_blank" rel="noopener noreferrer">
              Open guest page
            </a>
          </div>
          <p role="status">{notice}</p>
          <p>Share privately. Anyone with the link or code can upload during rehearsal.</p>
        </>
      ) : (
        <>
          <p role="status">{error || 'Checking the invitation…'}</p>
          {error && (
            <button
              onClick={() => {
                setError('');
                reload((n) => n + 1);
              }}
            >
              Retry
            </button>
          )}
        </>
      )}
    </section>
  );
}
