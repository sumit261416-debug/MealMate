import assert from "node:assert/strict";
import test from "node:test";
import { checkPoint } from "./service-areas.js";

const area = (over: Partial<Parameters<typeof checkPoint>[0][number]>) => ({
  id: over.name ?? "x",
  name: "Noida",
  kind: "city" as const,
  city: "Noida",
  state: "Uttar Pradesh",
  latitude: 28.5355,
  longitude: 77.391,
  radiusMeters: 15_000,
  isActive: true,
  pausedMessage: null,
  ...over,
});

const sector62 = { latitude: 28.6273, longitude: 77.3713 }; // ~10 km from Noida's centre
const mumbai = { latitude: 19.076, longitude: 72.8777 };

test("with no area on the map MealMate runs everywhere", () => {
  assert.equal(checkPoint([], mumbai).status, "unrestricted");
  // An old area without a centre doesn't restrict anything either.
  assert.equal(checkPoint([area({ latitude: null, longitude: null })], mumbai).serviceable, true);
});

test("a point outside every area isn't served, and the message names the live cities", () => {
  const check = checkPoint([area({})], mumbai);
  assert.equal(check.status, "outside");
  assert.equal(check.serviceable, false);
  assert.match(check.message!, /Noida/);
});

test("the smallest open circle is the point's area", () => {
  const locality = area({ name: "Sector 62", kind: "area", latitude: 28.6273, longitude: 77.3713, radiusMeters: 2_000 });
  const check = checkPoint([area({}), locality], sector62);
  assert.equal(check.status, "open");
  assert.equal(check.area?.name, "Sector 62");
});

test("switching a city off pauses its localities too, with the admin's message", () => {
  const locality = area({ name: "Sector 62", kind: "area", latitude: 28.6273, longitude: 77.3713, radiusMeters: 2_000 });
  const city = area({ isActive: false, pausedMessage: "Back on Monday" });
  const check = checkPoint([city, locality], sector62);
  assert.equal(check.status, "paused");
  assert.equal(check.area?.name, "Noida");
  assert.equal(check.message, "Back on Monday");

  // A locality off inside an open city pauses only the locality.
  const off = checkPoint([area({}), { ...locality, isActive: false }], sector62);
  assert.equal(off.status, "paused");
  assert.match(off.message!, /Sector 62/);
});
