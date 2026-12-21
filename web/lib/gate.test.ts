import test from "node:test";
import assert from "node:assert/strict";
// @ts-ignore Node needs the .ts extension to run this test
import { isYes, orderBlock } from "./gate.ts";

const user = (text: string) => ({ role: "user", parts: [{ type: "text", text }] });
const preview = (large = false) => ({ role: "assistant", parts: [{ type: "dynamic-tool", toolName: "preview_order",
  output: { structuredContent: { confirmationId: "c1", needsExtraConfirmation: large } } }] });

test("only a clear yes counts", () => {
  for (const t of ["yes", "Haan bhai", "yes, place the order", "order kar do"]) assert.ok(isYes(t), t);
  for (const t of ["no", "yes but make it two", "not ok", "order biryani"]) assert.ok(!isYes(t), t);
});

test("preview and order cannot happen in one turn", () => {
  assert.ok(orderBlock([user("yes order it"), preview()], "c1").reason);
  assert.equal(orderBlock([user("biryani"), preview(), user("yes")], "c1").reason, null);
});

test("large orders need two yeses", () => {
  const ask = { role: "assistant", parts: [{ type: "text", text: "sure?" }] };
  assert.ok(orderBlock([user("party"), preview(true), user("yes")], "c1").reason);
  assert.equal(orderBlock([user("party"), preview(true), user("yes"), ask, user("yes")], "c1").reason, null);
});
