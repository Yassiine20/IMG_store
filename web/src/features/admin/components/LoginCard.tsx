export function LoginCard({
  message,
  busy,
  login,
}: {
  message: string;
  busy: boolean;
  login: () => Promise<void>;
}) {
  return (
    <main className="access-card">
      <p className="eyebrow">Houssem &amp; Narjess</p>
      <h1>Private album</h1>
      <p>Invited organizers only. Have your authenticator app ready.</p>
      <button type="button" className="primary" disabled={busy} onClick={login}>
        {busy ? 'Please wait…' : 'Sign in securely'}
      </button>
      <p role="status">{message}</p>
    </main>
  );
}
