import assert from "node:assert/strict";
import test from "node:test";
import { parseDishPhotoReply } from "./dish-photo-details.js";

test("reads the JSON even when the model wraps it in prose", () => {
  const details = parseDishPhotoReply(
    'Here you go:\n```json\n{"isFood": true, "name": " Rajma Chawal ", "description": "Rajma with rice", "isVeg": true, "allergens": "", "priceRupees": 119.6}\n```',
  );
  assert.deepEqual(details, {
    name: "Rajma Chawal",
    description: "Rajma with rice",
    isVeg: true,
    allergens: null,
    pricePaise: 12000,
  });
});

test("drops a price outside what partners may set, and odd field types", () => {
  const details = parseDishPhotoReply('{"isFood": true, "name": "Thali", "isVeg": "maybe", "priceRupees": 5000}');
  assert.equal(details.pricePaise, null);
  assert.equal(details.isVeg, null);
  assert.equal(details.description, null);
});

test("refuses photos that aren't food, and replies that aren't JSON", () => {
  assert.throws(() => parseDishPhotoReply('{"isFood": false, "name": ""}'), { code: "NOT_A_DISH" });
  assert.throws(() => parseDishPhotoReply("I can't see the image"), { code: "PHOTO_NOT_READ" });
});
