import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { hubRequest } from './hub';

export function useHubData<T>(user: User, path: string) {
  const [entry, setEntry] = useState<{ path: string; data: T }>();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const sequence = useRef(0);
  const reload = useCallback(async () => {
    const request = ++sequence.current;
    setLoading(true);
    setError(false);
    try {
      const result = await hubRequest<T>(user, path);
      if (request === sequence.current) setEntry({ path, data: result });
    } catch {
      if (request === sequence.current) setError(true);
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }, [user, path]);
  useEffect(() => {
    void reload();
    return () => { sequence.current += 1; };
  }, [reload]);
  return { data: entry?.path === path ? entry.data : undefined, error, loading, reload };
}
