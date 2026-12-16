import assert from "node:assert/strict";
import test from "node:test";
import { cancellationDeadline, cancellationFor, indiaToday } from "./cancellation.js";

const lunch = { cutoffHour: 9, cutoffMinute: 0, cutoffPrevDay: false };
const breakfast = { cutoffHour: 21, cutoffMinute: 0, cutoffPrevDay: true };
const policy = { cancellationCutoffMinutes: 60 };
const day = new Date("2026-12-14T00:00:00Z");
const at = (iso: string) => new Date(iso);

test("today is the Indian date", () => {
  assert.equal(indiaToday(at("2026-12-13T19:00:00Z")).toISOString(), "2026-12-14T00:00:00.000Z"); // 00:30 IST
  assert.equal(indiaToday(at("2026-12-14T18:00:00Z")).toISOString(), "2026-12-14T00:00:00.000Z"); // 23:30 IST
});

test("the deadline is the slot cut-off in India minus the window", () => {
  // Lunch cut-off 9:00 IST = 03:30 UTC; minus 60 min.
  assert.equal(cancellationDeadline(day, lunch, 60)?.toISOString(), "2026-12-14T02:30:00.000Z");
  // Breakfast cut-off 21:00 IST the day before.
  assert.equal(cancellationDeadline(day, breakfast, 0)?.toISOString(), "2026-12-13T15:30:00.000Z");
  assert.equal(cancellationDeadline(null, lunch, 60), null);
});

test("orders the kitchen hasn't accepted can always be cancelled, with a full refund", () => {
  const late = at("2026-12-14T08:00:00Z");
  assert.deepEqual(cancellationFor({ status: "placed", deliveryDate: day, mealSlot: lunch }, 10900, policy, late), {
    allowed: true,
    until: null,
    refundPaise: 10900,
    reason: null,
  });
});

test("accepted orders can be cancelled until the window closes", () => {
  const order = { status: "accepted" as const, deliveryDate: day, mealSlot: lunch };
  const early = cancellationFor(order, 10900, policy, at("2026-12-14T01:00:00Z"));
  assert.equal(early.allowed, true);
  assert.equal(early.until, "2026-12-14T02:30:00.000Z");
  const late = cancellationFor(order, 10900, policy, at("2026-12-14T02:31:00Z"));
  assert.equal(late.allowed, false);
  assert.equal(late.refundPaise, 0);
  assert.match(late.reason!, /window has closed/);
});

test("orders being prepared or later can't be cancelled", () => {
  for (const status of ["preparing", "ready", "out_for_delivery", "delivered", "cancelled"] as const) {
    const result = cancellationFor({ status, deliveryDate: day, mealSlot: lunch }, 10900, policy, at("2026-12-14T00:00:00Z"));
    assert.equal(result.allowed, false, status);
    assert.ok(result.reason, status);
  }
});

test("unpaid orders can be dropped with nothing to refund", () => {
  const result = cancellationFor({ status: "pending_payment", deliveryDate: day, mealSlot: lunch }, 0, policy);
  assert.equal(result.allowed, true);
  assert.equal(result.refundPaise, 0);
});
