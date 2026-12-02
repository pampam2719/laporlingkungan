import { useEffect, useRef, useState } from 'react';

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
