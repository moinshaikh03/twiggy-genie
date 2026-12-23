// End-to-end check of the MCP server. Run while the server is up.
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const base = process.env.BASE_URL ?? "http://localhost:4000";
const { token } = await (await fetch(`${base}/api/eval/token`, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }),
})).json() as { token: string };

const client = new Client({ name: "smoke", version: "1.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
}));
const { tools } = await client.listTools();
console.log("tools:", tools.map((t) => t.name).join(", "));
assert.equal(tools.length, 9);

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await client.callTool({ name, arguments: args }) as any;
  console.log(name, r.isError ? `refused: ${r.content[0].text}` : "ok");
  return r;
};

const found = await call("search_restaurants", { max_price: 300 });
const first = found.structuredContent.results[0];
await call("get_menu", { restaurant_id: first.restaurantId });
await call("add_to_cart", { dish_id: first.dishes[0].dishId, quantity: 2 });
await call("view_cart");
assert.ok((await call("place_order", { confirmation_id: "made-up" })).isError);
const preview = await call("preview_order");
const id = { confirmation_id: preview.structuredContent.confirmationId };
const order = await call("place_order", id);
assert.ok((await call("place_order", id)).isError, "confirmation id must be single use");
await call("track_order", { order_id: order.structuredContent.orderId });
await call("cancel_order", { order_id: order.structuredContent.orderId });
await client.close();
console.log("ALL GOOD");
