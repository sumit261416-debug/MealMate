import { useEffect, useState } from 'react';

import { addressPoint, placeName, type CustomerAddress } from '@/lib/api';

// Looked up once per address: a pin doesn't move, and each lookup asks the phone's geocoder.
const cache = new Map<string, string | null>();

/**
 * The area each address is pinned in, like "Sector 135, Noida", by address id. Kitchens are matched by
 * the pin, not the typed text, so showing it lets a customer spot an address pinned in the wrong place.
 */
export function usePinAreas(addresses: CustomerAddress[]) {
  const [areas, setAreas] = useState<Record<string, string | null>>(() => Object.fromEntries(cache));
  const ids = addresses.map((a) => a.id).join(',');
  useEffect(() => {
    let current = true;
    for (const address of addresses) {
      const point = addressPoint(address);
      if (!point || cache.has(address.id)) continue;
      void placeName(point).then((area) => {
        cache.set(address.id, area);
        if (current) setAreas((before) => ({ ...before, [address.id]: area }));
      });
    }
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the ids say when the list changed
  }, [ids]);
  return areas;
}
