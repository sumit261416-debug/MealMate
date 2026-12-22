import assert from "node:assert/strict";
import test from "node:test";
import { activeKitchenOffer, dishPrice, endOfIndiaDay, kitchenDiscount, offerLabel, validOfferPrice } from "./offers.js";

test("a dish offer only counts when it is lower than the price", () => {
  assert.equal(dishPrice({ pricePaise: 12_000, offerPricePaise: 9_900 }), 9_900);
  assert.equal(dishPrice({ pricePaise: 12_000, offerPricePaise: null }), 12_000);
  // The price was lowered below an old offer: the offer no longer applies.
  assert.equal(validOfferPrice({ pricePaise: 9_000, offerPricePaise: 9_900 }), null);
  assert.equal(dishPrice({ pricePaise: 9_000, offerPricePaise: 9_900 }), 9_000);
});

test("the kitchen offer takes a capped percentage off the food above the minimum", () => {
  const offer = { percent: 20, maxDiscountPaise: 5_000, minOrderPaise: 19_900 };
  assert.equal(kitchenDiscount(offer, 15_000), 0); // below ₹199
  assert.equal(kitchenDiscount(offer, 20_000), 4_000); // 20% of ₹200
  assert.equal(kitchenDiscount(offer, 50_000), 5_000); // capped at ₹50
  assert.equal(kitchenDiscount({ percent: 10, maxDiscountPaise: null, minOrderPaise: 0 }, 12_345), 1_235);
  assert.equal(kitchenDiscount(null, 50_000), 0);
  assert.equal(offerLabel(offer), "20% off up to ₹50 on orders above ₹199");
  assert.equal(offerLabel({ percent: 15, maxDiscountPaise: null, minOrderPaise: 0 }), "15% off");
});

test("a kitchen offer stops at the end of its last day in India", () => {
  const fields = { offerPercent: 20, offerMaxPaise: null, offerMinOrderPaise: 0, offerEndsAt: endOfIndiaDay("2026-12-31") };
  assert.equal(fields.offerEndsAt.toISOString(), "2026-12-31T18:29:59.999Z");
  assert.equal(activeKitchenOffer(fields, new Date("2026-12-31T18:00:00Z"))?.badge, "20% OFF");
  assert.equal(activeKitchenOffer(fields, new Date("2026-12-31T18:30:00Z")), null);
  assert.equal(activeKitchenOffer({ ...fields, offerPercent: null }), null);
  assert.equal(activeKitchenOffer({ ...fields, offerEndsAt: null }, new Date("2030-01-01"))?.label, "20% off");
});
