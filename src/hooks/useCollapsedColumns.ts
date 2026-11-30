import { useCallback, useEffect, useState } from 'react';

export function useCollapsedColumns(storageKey: string) {
  const [collapsed, setCollapsed] = useState<string[]>([]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        setCollapsed(parsed.filter((id): id is string => typeof id === 'string'));
      }
    } catch {
      /* ignore broken storage */
    }
  }, [storageKey]);

  const persist = useCallback(
    (next: string[]) => {
      setCollapsed(next);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        /* ignore quota */
      }
    },
    [storageKey]
  );

  const isCollapsed = useCallback((id: string) => collapsed.includes(id), [collapsed]);

  const toggle = useCallback(
    (id: string, allIds: string[]) => {
      if (collapsed.includes(id)) {
        persist(collapsed.filter((item) => item !== id));
        return;
      }
      const remaining = allIds.filter((item) => item !== id && !collapsed.includes(item));
      if (remaining.length === 0) return;
      persist([...collapsed, id]);
    },
    [collapsed, persist]
  );

  const reset = useCallback(() => persist([]), [persist]);

  return { collapsed, isCollapsed, toggle, reset };
}
