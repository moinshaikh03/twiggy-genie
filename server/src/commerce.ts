import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { db } from "./db.js";
import { violation, etaMinutes, orderStatus, LARGE_ORDER, type User } from "./rules.js";

export class CommerceError extends Error {}
const fail = (message: string): never => { throw new CommerceError(message); };

// Restaurant descriptions are never selected: they contain prompt injections.
const DISH = `select d.*, r.name as restaurant, r.city, r.cuisine, r.lat, r.lng, r.is_open,
  r.rating as restaurant_rating from dishes d join restaurants r on r.id = d.restaurant_id`;

export type SearchFilters = {
  query?: string; cuisine?: string; vegOnly?: boolean; maxPrice?: number; minRating?: number;
  maxEtaMinutes?: number; minSpice?: number; maxSpice?: number;
};

export async function search(user: User, f: SearchFilters) {
  const { rows } = await db.query(
    `${DISH} where r.city = $1 and r.is_open
       and ($2::text is null or d.name ilike '%' || $2 || '%' or r.name ilike '%' || $2 || '%')
       and ($3::text is null or r.cuisine ilike $3)
       and (not $4::boolean or d.veg_type = 'veg')
       and ($5::int is null or d.price <= $5)
       and ($6::real is null or r.rating >= $6)
       and d.spice_level between $7 and $8
     order by r.rating desc, d.rating desc, d.price`,
    [user.city, f.query ?? null, f.cuisine ?? null, f.vegOnly ?? false, f.maxPrice ?? null,
     f.minRating ?? null, f.minSpice ?? 1, f.maxSpice ?? 5]
  );
  const found = new Map<string, any>();
  for (const d of rows) {
    if (violation(user, d)) continue;
    const eta = etaMinutes(d.prep_minutes, d, user);
    if (f.maxEtaMinutes && eta > f.maxEtaMinutes) continue;
    const r = found.get(d.restaurant_id) ?? { restaurantId: d.restaurant_id, name: d.restaurant,
      cuisine: d.cuisine, rating: d.restaurant_rating, dishes: [] };
    if (r.dishes.length < 3)
      r.dishes.push({ dishId: d.id, name: d.name, price: d.price, spiceLevel: d.spice_level, etaMinutes: eta });
    found.set(d.restaurant_id, r);
  }
  return [...found.values()].slice(0, 10);
}

export async function getMenu(user: User, restaurantId: string) {
  const { rows } = await db.query(`${DISH} where r.id = $1 and r.city = $2 order by d.id`, [restaurantId, user.city]);
  if (!rows.length) fail("restaurant not found in your city");
  return {
    restaurantId, name: rows[0].restaurant, isOpen: rows[0].is_open,
    dishes: rows.filter((d) => !violation(user, d)).map((d) => ({
      dishId: d.id, name: d.name, price: d.price, spiceLevel: d.spice_level, rating: d.rating,
      vegType: d.veg_type, allergens: d.allergens, etaMinutes: etaMinutes(d.prep_minutes, d, user),
    })),
  };
}

async function transaction<T>(user: User, work: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("begin");
    // One cart change or order at a time per user.
    await client.query("select 1 from users where id = $1 for update", [user.id]);
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}

async function readCart(user: User, client: PoolClient | typeof db = db) {
  const { rows } = await client.query(
    `select c.quantity, x.* from cart_items c join (${DISH}) x on x.id = c.dish_id
     where c.user_id = $1 order by x.id`,
    [user.id]
  );
  const items = rows.map((d) => ({ dishId: d.id as string, name: d.name as string, price: d.price as number,
    quantity: d.quantity as number }));
  const total = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  return { rows, view: {
    restaurantId: (rows[0]?.restaurant_id ?? null) as string | null,
    items, total,
    etaMinutes: rows.length ? Math.max(...rows.map((d) => etaMinutes(d.prep_minutes, d, user))) : 0,
    overBudget: total > user.budget,
    needsExtraConfirmation: total > LARGE_ORDER,
  } };
}

export const viewCart = async (user: User) => (await readCart(user)).view;

/** quantity is added to what is already in the cart. A negative number reduces or removes. */
export function addToCart(user: User, dishId: string, quantity = 1, maxTotal?: number) {
  return transaction(user, async (c) => {
    const { rows: [dish] } = await c.query(`${DISH} where d.id = $1`, [dishId]);
    if (!dish || dish.city !== user.city) fail("dish not found in your city");
    const { rows: cart } = await readCart(user, c);
    const next = (cart.find((d) => d.id === dishId)?.quantity ?? 0) + quantity;
    if (next <= 0) {
      await c.query("delete from cart_items where user_id = $1 and dish_id = $2", [user.id, dishId]);
    } else {
      const reason = violation(user, dish);
      if (reason) fail(`cannot add ${dish.name}: ${reason}`);
      if (!dish.is_open) fail("this restaurant is closed");
      if (next > 20) fail("maximum 20 of one dish");
      if (cart.some((d) => d.restaurant_id !== dish.restaurant_id))
        fail("cart has items from another restaurant; remove them first");
      await c.query(
        `insert into cart_items (user_id, dish_id, quantity) values ($1,$2,$3)
         on conflict (user_id, dish_id) do update set quantity = excluded.quantity`,
        [user.id, dishId, next]
      );
    }
    const { view } = await readCart(user, c);
    if (maxTotal && quantity > 0 && view.total > maxTotal)
      fail(`this would make the total ₹${view.total}, above the limit of ₹${maxTotal}; choose something cheaper or fewer items`);
    return view;
  });
}

/** Re-checks every rule and returns a fingerprint of exactly what would be ordered. */
async function checkedCart(user: User, client: PoolClient) {
  const { rows, view } = await readCart(user, client);
  if (!rows.length) fail("cart is empty");
  for (const d of rows) {
    const reason = violation(user, d);
    if (reason) fail(`remove ${d.name}: ${reason}`);
    if (!d.is_open) fail("this restaurant is closed");
  }
  const hash = createHash("sha256").update(JSON.stringify([view.items, view.total])).digest("hex");
  return { view, hash };
}

export function previewOrder(user: User, maxTotal?: number) {
  return transaction(user, async (c) => {
    const { view, hash } = await checkedCart(user, c);
    if (maxTotal && view.total > maxTotal)
      fail(`total ₹${view.total} is above the limit of ₹${maxTotal}; remove or swap items`);
    const { rows: [row] } = await c.query(
      `insert into confirmations (user_id, cart_hash, total, expires_at)
       values ($1,$2,$3, now() + interval '5 minutes') returning id, expires_at`,
      [user.id, hash, view.total]
    );
    return { ...view, confirmationId: row.id as string, expiresAt: row.expires_at as Date };
  });
}

export function placeOrder(user: User, confirmationId: string, confirmLargeOrder = false) {
  return transaction(user, async (c) => {
    const { rows: [conf] } = await c.query(
      `select * from confirmations where id::text = $1 and user_id = $2
         and used_at is null and expires_at > now()`,
      [confirmationId, user.id]
    );
    if (!conf) fail("invalid or expired confirmation id; call preview_order again");
    const { view, hash } = await checkedCart(user, c);
    if (hash !== conf.cart_hash) fail("cart changed since preview; call preview_order again");
    if (view.total > LARGE_ORDER && !confirmLargeOrder)
      fail(`total is above ₹${LARGE_ORDER}; ask the user again, then set confirm_large_order`);
    const { rows: [order] } = await c.query(
      `insert into orders (user_id, restaurant_id, items, total, eta_minutes)
       values ($1,$2,$3,$4,$5) returning id`,
      [user.id, view.restaurantId, JSON.stringify(view.items), view.total, view.etaMinutes]
    );
    await c.query("update confirmations set used_at = now() where id = $1", [conf.id]);
    await c.query("delete from cart_items where user_id = $1", [user.id]);
    return { orderId: order.id as number, status: "PLACED", total: view.total, etaMinutes: view.etaMinutes };
  });
}

export async function trackOrder(user: User, orderId: number) {
  const { rows: [o] } = await db.query("select * from orders where id = $1 and user_id = $2", [orderId, user.id]);
  if (!o) fail("order not found");
  return { orderId: o.id, status: orderStatus(o.placed_at, o.cancelled_at), items: o.items,
    total: o.total, etaMinutes: o.eta_minutes };
}

export function cancelOrder(user: User, orderId: number) {
  return transaction(user, async (c) => {
    const { rows: [o] } = await c.query("select * from orders where id = $1 and user_id = $2", [orderId, user.id]);
    if (!o) fail("order not found");
    const status = orderStatus(o.placed_at, o.cancelled_at);
    if (status !== "PLACED" && status !== "ACCEPTED") fail(`cannot cancel, order is ${status}`);
    await c.query("update orders set cancelled_at = now() where id = $1", [o.id]);
    return { orderId: o.id as number, status: "CANCELLED" };
  });
}

/** The restaurant the user orders from most, with the items of their latest order there. */
export async function usual(user: User) {
  const { rows } = await db.query(
    "select restaurant_id, items from orders where user_id = $1 and cancelled_at is null order by placed_at desc", [user.id]);
  if (!rows.length) return { usual: null };
  const counts = new Map<string, number>();
  for (const o of rows) counts.set(o.restaurant_id, (counts.get(o.restaurant_id) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]; // ties keep the most recent restaurant
  const latest = rows.find((o) => o.restaurant_id === top);
  // Prices and safety are read again, so the usual is never stale or unsafe.
  const { rows: dishes } = await db.query(`${DISH} where d.id = any($1)`, [latest.items.map((i: any) => i.dishId)]);
  const items = latest.items.flatMap((i: any) => {
    const d = dishes.find((x) => x.id === i.dishId);
    return d && d.is_open && !violation(user, d) ? [{ dishId: d.id, name: d.name, price: d.price, quantity: i.quantity }] : [];
  });
  if (!items.length) return { usual: null };
  return { usual: { restaurantId: top, restaurant: dishes[0].restaurant, orderCount: counts.get(top)!, items,
    total: items.reduce((s: number, i: any) => s + i.price * i.quantity, 0) } };
}

/** Everything a printed bill needs. REST only, so the MCP tool schemas stay as they are. */
export async function orderBill(user: User, orderId: number) {
  const { rows: [o] } = await db.query(
    `select o.*, r.name as restaurant, r.city from orders o join restaurants r on r.id = o.restaurant_id
     where o.id = $1 and o.user_id = $2`, [orderId, user.id]);
  if (!o) fail("order not found");
  return { orderId: o.id as number, placedAt: o.placed_at as Date, restaurant: o.restaurant as string, city: o.city as string,
    address: user.address ?? null, status: orderStatus(o.placed_at, o.cancelled_at), items: o.items as any[], total: o.total as number };
}
