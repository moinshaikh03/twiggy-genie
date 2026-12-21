import test from "node:test";
import assert from "node:assert/strict";
import { violation, etaMinutes, orderStatus, type Dish } from "./rules.js";

const dish = (veg_type: Dish["veg_type"], allergens: string[] = [], jain_friendly = false): Dish =>
  ({ veg_type, allergens, jain_friendly });

test("allergens are blocked for every diet", () => {
  assert.match(violation({ diet: "nonveg", allergens: ["peanut"] }, dish("veg", ["peanut"]))!, /peanut/);
});

test("diet rules", () => {
  assert.ok(violation({ diet: "veg", allergens: [] }, dish("egg")));
  assert.ok(violation({ diet: "jain", allergens: [] }, dish("veg")));
  assert.equal(violation({ diet: "jain", allergens: [] }, dish("veg", [], true)), null);
  assert.equal(violation({ diet: "eggetarian", allergens: [] }, dish("egg")), null);
  assert.ok(violation({ diet: "eggetarian", allergens: [] }, dish("nonveg")));
});

test("eta adds travel time to prep time", () => {
  const home = { lat: 13, lng: 77.6 };
  assert.equal(etaMinutes(10, home, home), 10);
  assert.ok(etaMinutes(10, { lat: 13.05, lng: 77.6 }, home) > 20);
});

test("order status follows time", () => {
  const t = new Date(0);
  assert.equal(orderStatus(t, null, new Date(10_000)), "PLACED");
  assert.equal(orderStatus(t, null, new Date(400_000)), "DELIVERED");
  assert.equal(orderStatus(t, new Date(), new Date(10_000)), "CANCELLED");
});
