import type { Settings } from '../types';

export function ThankYou({ config, onMore }: { config: Settings | undefined; onMore: () => void }) {
  return (
    <section className="thanks-panel" aria-labelledby="thanks-heading">
      <span className="thanks-mark" aria-hidden="true">
        ♡
      </span>
      <p className="eyebrow">A little note from Houssem &amp; Narjess</p>
      <h3 id="thanks-heading">
        Thank you for sharing
        <br />
        <em>these memories.</em>
      </h3>
      <p className="thanks-copy guest-copy" dir="auto">
        {config?.messages?.thanks ??
          'Every photo, every little moment, helps us remember the day through your eyes.'}
      </p>
      <div className="thanks-actions">
        <button className="text-button" type="button" onClick={onMore}>
          Choose more memories
        </button>
      </div>
    </section>
  );
}
