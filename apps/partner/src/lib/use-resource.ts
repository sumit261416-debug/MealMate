import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { useSession } from './session';

/** Refresh interval for screens that show live orders. */
export const LIVE_POLL_MS = 15_000;

/** Loads a partner API resource whenever the screen is focused, optionally polling while it stays focused. */
export function useResource<T>(path: string, pollMs?: number) {
  const { request } = useSession();
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);
  // A response for a path the screen has since left (e.g. a quickly changed filter) must not overwrite newer data.
  const currentPath = useRef(path);
  currentPath.current = path;

  const reload = useCallback(async () => {
    try {
      const result = await request<T>(path);
      if (currentPath.current !== path) return;
      setData(result);
      setError(undefined);
    } catch (e) {
      if (currentPath.current === path) setError((e as Error).message);
    }
  }, [request, path]);

  useFocusEffect(
    useCallback(() => {
      void reload();
      if (!pollMs) return;
      const timer = setInterval(reload, pollMs);
      return () => clearInterval(timer);
    }, [reload, pollMs]),
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }, [reload]);

  return { data, setData, error, reload, refresh, refreshing };
}
