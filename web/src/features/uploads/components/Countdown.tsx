import { useEffect, useState } from 'react';
import { remaining } from '../../../shared/schedule';
import type { Settings } from '../types';

export function Countdown({ config }: { config: Settings }) {
  const [time, tick] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const opens = config.status === 'scheduled';
  const target = opens ? config.opensAt : config.uploadDeadline;
  if (!target || (!opens && config.status !== 'open')) return null;
  return (
    <p className="countdown">
      {opens ? 'Opens in' : 'Closes in'} <strong>{remaining(target, time + config.clockOffset)}</strong>
    </p>
  );
}
