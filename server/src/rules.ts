// Pure safety and pricing rules. No database, so they are easy to test.
export type User = {
  id: number; diet: "veg" | "jain" | "eggetarian" | "nonveg"; allergens: string[];
  city: string; lat: number; lng: number; budget: number; address?: string | null;
};
export type Dish = { veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean; allergens: string[] };

export const LARGE_ORDER = 2000;

/** Returns why this dish is unsafe for the user, or null if it is safe. */
export function violation(user: Pick<User, "diet" | "allergens">, dish: Dish): string | null {
  const hit = dish.allergens.filter((a) => user.allergens.includes(a));
  if (hit.length) return `contains your allergen: ${hit.join(", ")}`;
  if (user.diet === "veg" && dish.veg_type !== "veg") return "not vegetarian";
  if (user.diet === "jain" && (dish.veg_type !== "veg" || !dish.jain_friendly)) return "not Jain-friendly";
  if (user.diet === "eggetarian" && dish.veg_type === "nonveg") return "not eggetarian";
  return null;
}

type Point = { lat: number; lng: number };

/** Straight-line distance at about 20 km/h, plus the slowest dish's prep time. */
export function etaMinutes(prep: number, from: Point, to: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(to.lat - from.lat) / 2) ** 2 +
    Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(rad(to.lng - from.lng) / 2) ** 2;
  const km = 12742 * Math.asin(Math.sqrt(h));
  return prep + Math.ceil(km * 3);
}

/** Status is derived from time, so it survives restarts. */
export function orderStatus(placedAt: Date, cancelledAt: Date | null, now = new Date()) {
  if (cancelledAt) return "CANCELLED";
  const s = (now.getTime() - placedAt.getTime()) / 1000;
  return s < 30 ? "PLACED" : s < 60 ? "ACCEPTED" : s < 180 ? "PREPARING" : s < 300 ? "OUT_FOR_DELIVERY" : "DELIVERED";
}
