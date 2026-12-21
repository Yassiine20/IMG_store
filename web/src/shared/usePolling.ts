import { useEffect, useLayoutEffect, useRef } from 'react';

// Keep timers and in-flight requests independent of form edits and countdown ticks.
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}

type Options = {
  interval: number;
  enabled?: boolean;
  immediate?: boolean;
  refreshKey?: string | number;
  boundary?: number;
};
export function usePolling(
  load: (signal: AbortSignal) => Promise<void>,
  { interval, enabled = true, immediate = true, refreshKey, boundary }: Options
) {
  const latest = useLatest(load);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let running = false;
    async function poll() {
      if (document.hidden || running || controller.signal.aborted) return;
      running = true;
      try {
        await latest.current(controller.signal);
      } finally {
        running = false;
      }
    }
    const trigger = () => void poll();
    if (immediate) trigger();
    let edge: number | undefined;
    function armBoundary() {
      if (edge !== undefined || !boundary) return;
      const delay = boundary - Date.now();
      if (delay > 0 && delay <= interval) edge = window.setTimeout(trigger, delay + 100);
    }
    armBoundary();
    const timer = window.setInterval(() => {
      armBoundary();
      trigger();
    }, interval);
    document.addEventListener('visibilitychange', trigger);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.clearTimeout(edge);
      document.removeEventListener('visibilitychange', trigger);
    };
  }, [latest, enabled, interval, immediate, refreshKey, boundary]);
}
