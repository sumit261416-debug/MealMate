/**
 * Place search and "what is here" for the admin area map, from OpenStreetMap's Nominatim. Its policy allows
 * light use like this: one request per search (never per keystroke) or per pin drop, India only.
 */

export type Place = {
  latitude: number;
  longitude: number;
  /** e.g. "Sector 62, Noida, Uttar Pradesh" */
  label: string;
  /** The locality: sector, suburb, neighbourhood or village. */
  locality: string | null;
  city: string | null;
  state: string | null;
  /** A radius that roughly covers the place, from its bounding box (search results only). */
  radiusMeters: number | null;
};

type NominatimAddress = Partial<
  Record<
    | "suburb"
    | "neighbourhood"
    | "quarter"
    | "residential"
    | "village"
    | "hamlet"
    | "city_district"
    | "city"
    | "town"
    | "municipality"
    | "county"
    | "state_district"
    | "state",
    string
  >
>;

type NominatimResult = {
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  boundingbox?: [string, string, string, string];
  address?: NominatimAddress;
};

const BASE = "https://nominatim.openstreetmap.org";
const COMMON = "format=jsonv2&addressdetails=1&accept-language=en";

function toPlace(result: NominatimResult): Place {
  const a = result.address ?? {};
  const latitude = Number(result.lat);
  const longitude = Number(result.lon);
  const locality = a.suburb ?? a.neighbourhood ?? a.quarter ?? a.residential ?? a.village ?? a.hamlet ?? null;
  const city = a.city ?? a.town ?? a.municipality ?? a.city_district ?? a.state_district ?? a.county ?? null;
  const state = a.state ?? null;

  let radiusMeters: number | null = null;
  if (result.boundingbox) {
    const [south, north, west, east] = result.boundingbox.map(Number) as [number, number, number, number];
    // Half the box's diagonal, in metres (1° latitude ≈ 111 km).
    const dy = (north - south) * 111_000;
    const dx = (east - west) * 111_000 * Math.cos((latitude * Math.PI) / 180);
    radiusMeters = Math.round(Math.min(60_000, Math.max(500, Math.hypot(dx, dy) / 2)) / 500) * 500;
  }

  const label = [locality ?? result.name, city, state].filter((part, i, all) => part && all.indexOf(part) === i).join(", ");
  return { latitude, longitude, label: label || result.display_name, locality, city, state, radiusMeters };
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const url = `${BASE}/search?${COMMON}&countrycodes=in&limit=6&q=${encodeURIComponent(query)}`;
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Place search isn't available right now.");
  return ((await response.json()) as NominatimResult[]).map(toPlace);
}

export async function placeAt(latitude: number, longitude: number, signal?: AbortSignal): Promise<Place | null> {
  const url = `${BASE}/reverse?${COMMON}&zoom=16&lat=${latitude}&lon=${longitude}`;
  try {
    const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    const result = (await response.json()) as NominatimResult & { error?: string };
    if (result.error) return null;
    // Keep the dropped pin, not the address's own point.
    return { ...toPlace(result), latitude, longitude, radiusMeters: null };
  } catch {
    return null;
  }
}
