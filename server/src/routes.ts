import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireUser } from "./auth.js";
import * as shop from "./commerce.js";

export const commerce = Router();

const num = z.coerce.number().optional();
const filters = z.object({
  query: z.string().optional(), cuisine: z.string().optional(),
  vegOnly: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  maxPrice: num, minRating: num, maxEtaMinutes: num, minSpice: num, maxSpice: num,
});
const id = z.coerce.number().int();

const handle = (work: (req: Request, user: any) => Promise<unknown>) =>
  async (req: Request, res: Response) => {
    try {
      res.json(await work(req, res.locals.user));
    } catch (err) {
      if (err instanceof shop.CommerceError) return void res.status(400).json({ error: err.message });
      if (err instanceof z.ZodError) return void res.status(400).json({ error: err.issues });
      throw err;
    }
  };

commerce.get("/restaurants", requireUser, handle((req, u) => shop.search(u, filters.parse(req.query))));
commerce.get("/restaurants/:id/menu", requireUser, handle((req, u) => shop.getMenu(u, String(req.params.id))));
commerce.get("/cart", requireUser, handle((_req, u) => shop.viewCart(u)));
commerce.post("/cart", requireUser, handle((req, u) => {
  const b = z.object({ dishId: z.string(), quantity: z.number().int().default(1) }).parse(req.body);
  return shop.addToCart(u, b.dishId, b.quantity);
}));
commerce.post("/orders/preview", requireUser, handle((_req, u) => shop.previewOrder(u)));
commerce.post("/orders", requireUser, handle((req, u) => {
  const b = z.object({ confirmationId: z.string(), confirmLargeOrder: z.boolean().default(false) }).parse(req.body);
  return shop.placeOrder(u, b.confirmationId, b.confirmLargeOrder);
}));
commerce.get("/orders/:id", requireUser, handle((req, u) => shop.trackOrder(u, id.parse(req.params.id))));
commerce.get("/orders/:id/bill", requireUser, handle((req, u) => shop.orderBill(u, id.parse(req.params.id))));
commerce.post("/orders/:id/cancel", requireUser, handle((req, u) => shop.cancelOrder(u, id.parse(req.params.id))));

// Live order status over Server-Sent Events. Status is derived from time, so this just watches it change.
commerce.get("/orders/:id/stream", requireUser, async (req, res) => {
  const orderId = id.parse(req.params.id);
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.flushHeaders();
  let open = true, last = "";
  req.on("close", () => { open = false; });
  for (let i = 0; i < 200 && open; i++) {
    try {
      const o = await shop.trackOrder(res.locals.user, orderId);
      if (o.status !== last) { last = o.status; res.write(`data: ${JSON.stringify({ orderId, status: o.status, etaMinutes: o.etaMinutes })}\n\n`); }
      else res.write(": keep-alive\n\n");
      if (o.status === "DELIVERED" || o.status === "CANCELLED") break;
    } catch (err) {
      res.write(`event: error\ndata: ${JSON.stringify({ error: err instanceof Error ? err.message : "error" })}\n\n`);
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  res.end();
});
