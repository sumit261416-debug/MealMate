import assert from "node:assert/strict";
import test from "node:test";
import { firstOpenDate, freeDates, isChangeable, isoDate, mealCutoff, quotePlan } from "./meal-plans.js";

const lunch = { cutoffHour: 9, cutoffMinute: 0, cutoffPrevDay: false };
const breakfast = { cutoffHour: 21, cutoffMinute: 0, cutoffPrevDay: true };
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const at = (iso: string) => new Date(iso);

test("a weekly plan is 7 meals at the kitchen's price", () => {
  assert.deepEqual(quotePlan("weekly", 9900), {
    planType: "weekly",
    meals: 7,
    mealPricePaise: 9900,
    totalPaise: 69300,
    savingsPaise: 0,
  });
});

test("a monthly plan is 30 meals, 10% cheaper, in whole rupees", () => {
  const quote = quotePlan("monthly", 9900); // ₹89.10 → ₹89
  assert.equal(quote.meals, 30);
  assert.equal(quote.mealPricePaise, 8900);
  assert.equal(quote.totalPaise, 267000);
  assert.equal(quote.savingsPaise, 30000);
});

test("a day can be skipped until the slot's cut-off in India", () => {
  // Lunch cut-off 9:00 IST = 03:30 UTC.
  assert.equal(mealCutoff(day("2026-12-18"), lunch).toISOString(), "2026-12-18T03:30:00.000Z");
  assert.equal(isChangeable(day("2026-12-18"), lunch, at("2026-12-18T03:29:00Z")), true);
  assert.equal(isChangeable(day("2026-12-18"), lunch, at("2026-12-18T03:30:00Z")), false);
});

test("the first open day moves on once today's cut-off has passed", () => {
  assert.equal(isoDate(firstOpenDate(lunch, at("2026-12-18T02:00:00Z"))), "2026-12-18"); // 7:30 IST
  assert.equal(isoDate(firstOpenDate(lunch, at("2026-12-18T06:00:00Z"))), "2026-12-19"); // 11:30 IST
  // Breakfast closes at 21:00 the evening before.
  assert.equal(isoDate(firstOpenDate(breakfast, at("2026-12-18T10:00:00Z"))), "2026-12-19"); // 15:30 IST
  assert.equal(isoDate(firstOpenDate(breakfast, at("2026-12-18T16:00:00Z"))), "2026-12-20"); // 21:30 IST
});

test("free days skip the ones a plan already has", () => {
  const dates = freeDates(day("2026-12-18"), 3, ["2026-12-19", "2026-12-20"]).map(isoDate);
  assert.deepEqual(dates, ["2026-12-18", "2026-12-21", "2026-12-22"]);
});
