import { useEffect, useRef, useState } from 'react';

/**
 * Subscribes to the server's SSE stream. The callback runs on every
 * `report:new` / `report:update` event so the screens that consume it can
 * refetch their data instantly — no manual refresh needed.
 */
export function useLiveUpdates(onUpdate) {
  const [connected, setConnected] = useState(false);
  const callback = useRef(onUpdate);

  useEffect(() => {
    callback.current = onUpdate;
  }, [onUpdate]);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return undefined;
    const source = new EventSource('/api/events');
    const handle = (event) => {
      setConnected(true);
      callback.current?.(event);
    };
    const ready = () => setConnected(true);

    source.addEventListener('ready', ready);
    source.addEventListener('report:new', handle);
    source.addEventListener('report:update', handle);
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);

    return () => source.close();
  }, []);

  return connected;
}
