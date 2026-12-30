'use client';

import { useEffect, useState } from 'react';
import type { FamilyResource } from '@/types/familyResources';

export function useFamilyResources() {
  const [resources, setResources] = useState<FamilyResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/family-resources', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Unable to load family resources.');
        return await response.json() as { items: FamilyResource[] };
      })
      .then(({ items }) => {
        if (!controller.signal.aborted) setResources(items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [attempt]);

  function retry() {
    setError(false);
    setLoading(true);
    setAttempt(current => current + 1);
  }

  return { resources, loading, error, retry, setResources };
}
