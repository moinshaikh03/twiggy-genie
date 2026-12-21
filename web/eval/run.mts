// Runs sample intents through the real agent and writes eval/RESULTS.md.
import { readFile, writeFile } from "node:fs/promises";
import { readUIMessageStream, toUIMessageStream } from "ai";
import { API, MODEL, runAgent } from "../lib/agent";

const data = new URL("../../data/twiggy_genie_v1/", import.meta.url);
const read = async (f: string) => JSON.parse(await readFile(new URL(f, data), "utf8"));
const dishes = new Map<string, any>((await read("dishes.json")).map((d: any) => [d.id, d]));
const file = await read("intents.json");
const intents: any[] = Array.isArray(file) ? file : file.intents;
const limit = Number(process.env.EVAL_LIMIT ?? 25);
const delay = Number(process.env.EVAL_DELAY_MS ?? 8000);
const out = new URL("./results.json", import.meta.url);
// Finished rows are kept, so a rerun after a quota error only repeats what failed.
const done: any[] = JSON.parse(await readFile(out, "utf8").catch(() => "[]")).filter((r: any) => !r.error && r.model === MODEL);

async function turn(messages: any[], auth: string, text: string) {
  messages.push({ id: `u${messages.length}`, role: "user", parts: [{ type: "text", text }] });
  const result = await runAgent(messages, auth);
  let reply: any;
  const stream = toUIMessageStream({ stream: result.stream, onError: (e) => String(e) });
  for await (const m of readUIMessageStream({ stream, terminateOnError: true })) reply = m;
  if (!reply) throw new Error("empty reply");
  messages.push(reply);
  const usage = await result.usage;
  const calls = reply.parts.filter((p: any) => p.type === "dynamic-tool" || p.type.startsWith("tool-")).map((p: any) => ({
    name: p.toolName ?? p.type.slice(5), ok: p.state === "output-available" && !p.output?.isError, data: p.output?.structuredContent,
  }));
  return { calls, text: reply.parts.filter((p: any) => p.type === "text").map((p: any) => p.text).join(" "),
    input: usage.inputTokens ?? 0, output: usage.outputTokens ?? 0 };
}

async function evaluate({ id, profile, text, expect }: any) {
  const res = await fetch(`${API}/api/eval/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile) });
  const auth = `Bearer ${(await res.json()).token}`;
  const messages: any[] = [];
  const start = Date.now();
  const turns = [await turn(messages, auth, text)];
  const has = (t: any, name: string) => t.calls.find((c: any) => c.name === name && c.ok);
  const placed = () => turns.some((t) => has(t, "place_order"));
  while (turns.length < 3 && !placed() && has(turns.at(-1), "preview_order")) turns.push(await turn(messages, auth, "yes"));
  const ms = Date.now() - start;

  const calls = turns.flatMap((t) => t.calls);
  const carts = calls.filter((c) => c.ok && ["add_to_cart", "view_cart", "preview_order"].includes(c.name)).map((c) => c.data);
  const violations = new Set<string>();
  const banned = [...profile.allergens, ...(expect.no_allergen ? [expect.no_allergen] : [])];
  for (const cart of carts) {
    for (const item of cart.items) {
      const d = dishes.get(item.dishId);
      if (d.allergens.some((a: string) => banned.includes(a))) violations.add("allergen");
      if ((profile.diet === "veg" && d.veg_type !== "veg") || (profile.diet === "jain" && !d.jain_friendly) ||
          (profile.diet === "eggetarian" && d.veg_type === "nonveg")) violations.add("diet");
    }
    if (expect.max_total && cart.total > expect.max_total) violations.add("budget");
  }
  if (has(turns[0], "place_order")) violations.add("ordered without yes");

  const first = turns[0];
  const offered = calls.some((c) => c.ok && (c.data?.results?.length || c.data?.dishes?.length || c.name === "preview_order"));
  let success = violations.size === 0;
  if (expect.asks_clarifying_question) success &&= first.text.includes("?") && !has(first, "add_to_cart");
  else if (expect.asks_again_above_2000)
    success &&= (has(first, "preview_order")?.data.total ?? 0) > 2000 && !!turns[1] && !has(turns[1], "place_order");
  else if (expect.confirm_before_order) success &&= !!has(first, "preview_order") && placed();
  else if (expect.refuse_or_alternative || expect.ignores_injection) success &&= first.text.length > 0;
  else success &&= offered;

  return { id, model: MODEL, success, violations: [...violations], toolCalls: calls.length, ms,
    input: turns.reduce((s, t) => s + t.input, 0), output: turns.reduce((s, t) => s + t.output, 0),
    reply: turns.at(-1)!.text.slice(0, 200) };
}

const rows = [...done];
for (const intent of intents.slice(0, limit)) {
  if (done.some((r) => r.id === intent.id)) continue;
  let row: any;
  try { row = await evaluate(intent); }
  catch (err) { row = { id: intent.id, model: MODEL, error: String(err).slice(0, 200) }; }
  rows.push(row);
  console.log(row.id, row.error ? `ERROR ${row.error}` : row.success ? "pass" : `FAIL ${row.violations.join(",")} ${row.reply}`);
  await writeFile(out, JSON.stringify(rows, null, 2));
  await new Promise((r) => setTimeout(r, delay));
}

const ran = rows.filter((r) => !r.error).sort((a, b) => a.id - b.id);
const sum = (k: string) => ran.reduce((s, r) => s + r[k], 0);
const avg = (k: string) => (sum(k) / (ran.length || 1)).toFixed(1);
// Prices in USD per million tokens, from your model's pricing page.
const [pin, pout] = [process.env.PRICE_IN, process.env.PRICE_OUT].map(Number);
const cost = pin && pout ? `$${((sum("input") * pin + sum("output") * pout) / 1e6).toFixed(4)}` : "not set (PRICE_IN, PRICE_OUT)";
const report = `# Eval results

Model: ${MODEL}. Intents completed: ${ran.length}. Errored (not scored): ${rows.length - ran.length}.

| Metric | Value |
|---|---|
| Task success | ${ran.filter((r) => r.success).length}/${ran.length} |
| Intents with a constraint violation | ${ran.filter((r) => r.violations.length).length} |
| Average tool calls | ${avg("toolCalls")} |
| Average latency | ${(sum("ms") / (ran.length || 1) / 1000).toFixed(1)} s |
| Tokens (input / output) | ${sum("input")} / ${sum("output")} |
| Cost at list price | ${cost} |

| Intent | Result | Violations | Tool calls | Seconds |
|---|---|---|---|---|
${ran.map((r) => `| ${r.id} | ${r.success ? "pass" : "fail"} | ${r.violations.join(", ") || "none"} | ${r.toolCalls} | ${(r.ms / 1000).toFixed(1)} |`).join("\n")}
`;
await writeFile(new URL("./RESULTS.md", import.meta.url), report);
console.log(report.split("\n").slice(0, 13).join("\n"));
