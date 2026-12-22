import type { ServiceArea } from "@prisma/client";
import { z } from "zod";
import { AppError } from "./errors.js";
import { distanceMeters, type Point } from "./geo.js";
import { prisma } from "./prisma.js";

/**
 * Where MealMate runs. An admin draws circles on the map — a whole city, or a locality inside one — and
 * switches each on or off. The rules for a point (a customer's address, a kitchen):
 *  - No circle drawn yet: MealMate runs everywhere ("unrestricted"), as it did before areas existed.
 *  - Outside every circle: not served ("outside").
 *  - Inside a circle that is switched off: paused ("paused"). Switching a city off pauses every locality in it,
 *    even ones that are on — so one switch closes a whole city.
 *  - Otherwise: open, and the area is the smallest circle around the point (the locality before its city).
 */

/** Roughly India's box; an area's centre must be inside it. */
export const INDIA_BOUNDS = { minLat: 6, maxLat: 37.5, minLng: 68, maxLng: 97.5 } as const;

export const AREA_RADIUS_LIMITS = { min: 500, max: 60_000 } as const;

export const areaPointSchema = z
  .object({
    latitude: z.number().min(INDIA_BOUNDS.minLat).max(INDIA_BOUNDS.maxLat),
    longitude: z.number().min(INDIA_BOUNDS.minLng).max(INDIA_BOUNDS.maxLng),
  })
  .strict();

export type AreaStatus = "open" | "paused" | "outside" | "unrestricted";

export type AreaSummary = {
  id: string;
  name: string;
  kind: ServiceArea["kind"];
  city: string | null;
  state: string | null;
};

export type AreaCheck = {
  status: AreaStatus;
  /** True when orders can be placed here. */
  serviceable: boolean;
  /** The area the point is in: the open locality/city, or the one that is switched off. */
  area: AreaSummary | null;
  /** What to tell the user when it isn't serviceable. */
  message: string | null;
};

type AreaRow = Pick<
  ServiceArea,
  "id" | "name" | "kind" | "city" | "state" | "latitude" | "longitude" | "radiusMeters" | "isActive" | "pausedMessage"
>;

const summary = (area: AreaRow): AreaSummary => ({
  id: area.id,
  name: area.name,
  kind: area.kind,
  city: area.city,
  state: area.state,
});

/** Whether a point is inside an area's circle (areas without a centre match nothing). */
export function inArea(area: AreaRow, point: Point): boolean {
  if (area.latitude === null || area.longitude === null) return false;
  return distanceMeters(point, { latitude: area.latitude, longitude: area.longitude }) <= area.radiusMeters;
}

export function pausedMessageFor(area: Pick<AreaRow, "name" | "pausedMessage">): string {
  return area.pausedMessage?.trim() || `MealMate is paused in ${area.name} right now. We'll be back soon!`;
}

/** Applies the rules above to one point. `areas` is every area, on or off. */
export function checkPoint(areas: AreaRow[], point: Point): AreaCheck {
  const mapped = areas.filter((area) => area.latitude !== null && area.longitude !== null);
  if (mapped.length === 0) {
    return { status: "unrestricted", serviceable: true, area: null, message: null };
  }

  const around = mapped.filter((area) => inArea(area, point)).sort((a, b) => a.radiusMeters - b.radiusMeters);
  if (around.length === 0) {
    const live = [...new Set(mapped.filter((a) => a.isActive).map((a) => (a.kind === "city" ? a.name : a.city ?? a.name)))];
    return {
      status: "outside",
      serviceable: false,
      area: null,
      message:
        live.length > 0
          ? `MealMate isn't available here yet. We're serving ${listNames(live)} right now.`
          : "MealMate isn't available here yet.",
    };
  }

  // The widest switched-off circle explains the pause best: "paused in Noida" over "paused in Sector 18".
  const paused = around.filter((area) => !area.isActive).at(-1);
  if (paused) {
    return { status: "paused", serviceable: false, area: summary(paused), message: pausedMessageFor(paused) };
  }
  return { status: "open", serviceable: true, area: summary(around[0]!), message: null };
}

function listNames(names: string[]): string {
  const shown = names.slice(0, 4);
  const more = names.length - shown.length;
  return more > 0 ? `${shown.join(", ")} and ${more} more` : shown.join(", ");
}

export function loadAreas(): Promise<AreaRow[]> {
  return prisma.serviceArea.findMany({
    select: {
      id: true,
      name: true,
      kind: true,
      city: true,
      state: true,
      latitude: true,
      longitude: true,
      radiusMeters: true,
      isActive: true,
      pausedMessage: true,
    },
  });
}

/** Checks one point against the areas in the database. */
export async function checkServiceArea(point: Point): Promise<AreaCheck> {
  return checkPoint(await loadAreas(), point);
}

/**
 * Throws unless both the customer's address and the kitchen are in an open area. Returns the customer's
 * area id (null when unrestricted) to store on the order.
 */
export async function assertServiceable(customer: Point, kitchen: Point): Promise<string | null> {
  const areas = await loadAreas();
  const here = checkPoint(areas, customer);
  if (!here.serviceable) {
    throw new AppError(400, here.message!, here.status === "paused" ? "AREA_PAUSED" : "AREA_NOT_SERVED");
  }
  const kitchenArea = checkPoint(areas, kitchen);
  if (!kitchenArea.serviceable) {
    throw new AppError(
      400,
      "This kitchen's area is paused on MealMate right now, so it can't take orders. Please try another kitchen.",
      "KITCHEN_AREA_PAUSED",
    );
  }
  return here.area?.id ?? null;
}
