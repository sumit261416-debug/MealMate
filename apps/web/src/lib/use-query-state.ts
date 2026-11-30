"use client";

import { useCallback, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export function useQueryState() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const values = useMemo(() => {
    const obj: Record<string, string> = {};
    searchParams.forEach((value, key) => {
      obj[key] = value;
    });
    return obj;
  }, [searchParams]);

  const setValues = useCallback(
    (patch: Record<string, string | null | undefined>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === undefined || value === "") {
          next.delete(key);
        } else {
          next.set(key, value);
        }
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    },
    [pathname, router, searchParams],
  );

  /** Changes list filters and goes back to page 1, but only when a filter value actually changed. */
  const setFilters = useCallback(
    (patch: Record<string, string>) => {
      const changed = Object.entries(patch).some(
        ([key, value]) => (searchParams.get(key) ?? "") !== value,
      );
      if (changed) setValues({ ...patch, page: null });
    },
    [searchParams, setValues],
  );

  return { values, setValues, setFilters, get: (key: string) => searchParams.get(key) ?? "" };
}
