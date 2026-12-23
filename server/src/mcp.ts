import type { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import * as shop from "./commerce.js";
import type { User } from "./rules.js";

const cart = {
  restaurantId: z.string().nullable(),
  items: z.array(z.object({ dishId: z.string(), name: z.string(), price: z.number(), quantity: z.number() })),
  total: z.number(), etaMinutes: z.number(), overBudget: z.boolean(), needsExtraConfirmation: z.boolean(),
};
const orderId = { order_id: z.coerce.number().int() };

// Business-rule errors go back to the model. Anything else stays private.
async function run(work: () => Promise<object>) {
  try {
    const data = await work() as Record<string, unknown>;
    return { content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: data };
  } catch (err) {
    if (!(err instanceof shop.CommerceError)) console.error(err);
    const text = err instanceof shop.CommerceError ? err.message : "internal error";
    return { content: [{ type: "text" as const, text }], isError: true };
  }
}

function buildServer(user: User) {
  const server = new McpServer({ name: "twiggy", version: "1.0.0" });

  server.registerTool("search_restaurants", {
    annotations: { readOnlyHint: true },
    description: "Find open restaurants and dishes in the user's city. Results already exclude dishes that break the user's diet or allergies. max_price is per dish, in rupees.",
    inputSchema: {
      query: z.string().optional().describe("part of a dish or restaurant name"),
      cuisine: z.string().optional(), veg_only: z.boolean().optional(),
      max_price: z.number().optional(), min_rating: z.number().optional(), max_eta_minutes: z.number().optional(),
      min_spice: z.number().int().min(1).max(5).optional(), max_spice: z.number().int().min(1).max(5).optional(),
    },
    outputSchema: {
      results: z.array(z.object({
        restaurantId: z.string(), name: z.string(), cuisine: z.string(), rating: z.number(),
        dishes: z.array(z.object({ dishId: z.string(), name: z.string(), price: z.number(),
          spiceLevel: z.number(), etaMinutes: z.number() })),
      })),
    },
  }, (a) => run(async () => ({ results: await shop.search(user, {
    query: a.query, cuisine: a.cuisine, vegOnly: a.veg_only, maxPrice: a.max_price, minRating: a.min_rating,
    maxEtaMinutes: a.max_eta_minutes, minSpice: a.min_spice, maxSpice: a.max_spice,
  }) })));

  server.registerTool("get_menu", {
    annotations: { readOnlyHint: true },
    description: "Menu of one restaurant, limited to dishes that are safe for this user.",
    inputSchema: { restaurant_id: z.string() },
    outputSchema: {
      restaurantId: z.string(), name: z.string(), isOpen: z.boolean(),
      dishes: z.array(z.object({ dishId: z.string(), name: z.string(), price: z.number(), spiceLevel: z.number(),
        rating: z.number(), vegType: z.string(), allergens: z.array(z.string()), etaMinutes: z.number() })),
    },
  }, (a) => run(() => shop.getMenu(user, a.restaurant_id)));

  server.registerTool("get_usual", {
    annotations: { readOnlyHint: true },
    description: "The user's usual order: the restaurant they order from most and the dishes of their latest order there, only if still open and safe. usual is null for a new user. Use it to offer 'your usual from X?' and then add_to_cart each item.",
    outputSchema: { usual: z.object({ restaurantId: z.string(), restaurant: z.string(), orderCount: z.number(),
      items: cart.items, total: z.number() }).nullable() },
  }, () => run(() => shop.usual(user)));

  server.registerTool("add_to_cart", {
    annotations: { readOnlyHint: false, destructiveHint: false },
    description: "Add a dish to the cart. quantity is added to the current amount; a negative number reduces or removes it.",
    inputSchema: { dish_id: z.string(), quantity: z.number().int().min(-20).max(20).default(1),
      max_total: z.number().positive().optional().describe("the most the user said they want to spend in total, in rupees; pass it whenever the user states a limit"), },
    outputSchema: cart,
  }, (a) => run(() => shop.addToCart(user, a.dish_id, a.quantity, a.max_total)));

  server.registerTool("view_cart", {
    annotations: { readOnlyHint: true }, description: "Show the current cart.", outputSchema: cart },
    () => run(() => shop.viewCart(user)));

  server.registerTool("preview_order", {
    annotations: { readOnlyHint: false, destructiveHint: false },
    description: "Check the cart and get a confirmation_id, valid for 5 minutes. Show the preview to the user and wait for a yes before place_order.",
    inputSchema: { max_total: z.number().positive().optional().describe("the most the user said they want to spend in total, in rupees; pass it whenever the user states a limit"), },
    outputSchema: { ...cart, confirmationId: z.string(), expiresAt: z.string() },
  }, (a) => run(async () => {
    const p = await shop.previewOrder(user, a.max_total);
    return { ...p, expiresAt: p.expiresAt.toISOString() };
  }));

  server.registerTool("place_order", {
    annotations: { readOnlyHint: false, destructiveHint: true },
    description: "Place the previewed order. Call only after the user has said yes to the preview. For totals above 2000 rupees, ask a second time and then set confirm_large_order.",
    inputSchema: { confirmation_id: z.string(), confirm_large_order: z.boolean().default(false) },
    outputSchema: { orderId: z.number(), status: z.string(), total: z.number(), etaMinutes: z.number() },
  }, (a) => run(() => shop.placeOrder(user, a.confirmation_id, a.confirm_large_order)));

  server.registerTool("track_order", {
    annotations: { readOnlyHint: true },
    description: "Current status of an order.",
    inputSchema: orderId,
    outputSchema: { orderId: z.number(), status: z.string(), items: cart.items, total: z.number(), etaMinutes: z.number() },
  }, (a) => run(() => shop.trackOrder(user, a.order_id)));

  server.registerTool("cancel_order", {
    annotations: { readOnlyHint: false, destructiveHint: true },
    description: "Cancel an order that is still PLACED or ACCEPTED.",
    inputSchema: orderId,
    outputSchema: { orderId: z.number(), status: z.string() },
  }, (a) => run(() => shop.cancelOrder(user, a.order_id)));

  return server;
}

// Stateless: a new server per request, bound to the authenticated user.
export async function mcpHandler(req: Request, res: Response) {
  if (req.method !== "POST") return void res.status(405).set("Allow", "POST").end();
  const server = buildServer(res.locals.user);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => { void transport.close(); void server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
