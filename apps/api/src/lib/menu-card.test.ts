import assert from "node:assert/strict";
import test from "node:test";
import { AppError } from "./errors.js";
import { parseMenuCardReply } from "./menu-card.js";

test("reads dishes and prices, in paise", () => {
  const dishes = parseMenuCardReply(
    '```json\n{"isMenu": true, "dishes": [' +
      '{"name": "  Rajma  Chawal ", "priceRupees": 90, "description": "", "isVeg": true, "section": "Main Course"},' +
      '{"name": "Dal Makhani (Half)", "priceRupees": 120.5, "description": "slow cooked", "isVeg": null, "section": ""}' +
      "]}\n```",
  );
  assert.deepEqual(dishes, [
    { name: "Rajma Chawal", description: null, pricePaise: 9000, isVeg: true, section: "Main Course" },
    { name: "Dal Makhani (Half)", description: "slow cooked", pricePaise: 12050, isVeg: null, section: null },
  ]);
});

test("drops repeated names and keeps unclear prices empty", () => {
  const dishes = parseMenuCardReply(
    JSON.stringify({
      isMenu: true,
      dishes: [
        { name: "Thali", priceRupees: null, description: "", isVeg: true, section: "" },
        { name: "thali", priceRupees: 99, description: "", isVeg: true, section: "" },
        { name: "Party Pack", priceRupees: 5000, description: "", isVeg: true, section: "" },
        { name: "x", priceRupees: 10, description: "", isVeg: true, section: "" },
      ],
    }),
  );
  assert.deepEqual(
    dishes.map((d) => [d.name, d.pricePaise]),
    [
      ["Thali", null],
      ["Party Pack", null],
    ],
  );
});

test("a photo that isn't a menu is refused", () => {
  assert.throws(
    () => parseMenuCardReply('{"isMenu": false, "dishes": []}'),
    (error) => error instanceof AppError && error.code === "NOT_A_MENU",
  );
  assert.throws(
    () => parseMenuCardReply("sorry, I can't"),
    (error) => error instanceof AppError && error.code === "MENU_NOT_READ",
  );
});
