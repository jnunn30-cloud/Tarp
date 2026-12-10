import { useEffect, useState } from 'react';

/**
 * Keeps minute/hour countdowns fresh while a workspace view is open.
 */
export function useNowTick(intervalMs = 30_000): Date {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(new Date());
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);

  return now;
}
