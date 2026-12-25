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
  interval: number | (() => number);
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
    let timer: number;
    function schedule() {
      const delay = typeof interval === 'function' ? interval() : interval;
      const remaining = boundary ? boundary - Date.now() : 0;
      // Use the earlier of the next regular refresh and the opening/closing edge.
      // Allow a small margin so the server sees the new state.
      const next = remaining > 0 && remaining <= delay ? remaining + 100 : delay;
      timer = window.setTimeout(() => {
        schedule();
        trigger();
      }, next);
    }
    schedule();
    document.addEventListener('visibilitychange', trigger);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', trigger);
    };
  }, [latest, enabled, interval, immediate, refreshKey, boundary]);
}
