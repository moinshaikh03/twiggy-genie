// "No order without a yes", enforced in code rather than in the prompt.
type Msg = { role: string; parts: any[] };

const YES = ["yes", "y", "yeah", "yep", "haan", "han", "ha", "ok", "okay", "confirm", "confirmed", "sure"];
const FILLER = ["please", "pls", "bhai", "ji", "go", "ahead", "place", "it", "the", "order", "kar", "karo", "do", "de"];

export function isYes(text: string) {
  const words = text.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
  const agrees = words.some((w) => YES.includes(w)) || /^(go ahead|place (it|the order)|order kar ?do|kar do)/.test(words.join(" "));
  return agrees && words.every((w) => YES.includes(w) || FILLER.includes(w));
}

const textOf = (m: Msg) => m.parts.filter((p) => p.type === "text").map((p) => p.text).join(" ");

function findPreview(messages: Msg[], id: string) {
  for (let i = messages.length - 1; i >= 0; i--)
    for (const p of messages[i].role === "assistant" ? messages[i].parts : []) {
      const data = p.output?.structuredContent;
      const name = p.toolName ?? p.type.replace("tool-", "");
      if (name === "preview_order" && data?.confirmationId === id) return { index: i, data };
    }
  return null;
}

/** Returns why the order must not be placed yet, or null if it may be. */
export function orderBlock(messages: Msg[], id: string): { reason: string } | { reason: null; large: boolean } {
  const users = messages.flatMap((m, i) => (m.role === "user" ? [i] : []));
  const yes = (n: number) => users.length >= n && isYes(textOf(messages[users[users.length - n]]));
  const preview = findPreview(messages, id);
  if (!preview) return { reason: "Show the order preview first and wait for the user to say yes." };
  if (!yes(1)) return { reason: "The user has not said yes. Ask them to confirm." };
  const large = preview.data.needsExtraConfirmation === true;
  const needed = large ? 2 : 1;
  // The preview must sit directly before the yes (or before both yeses for a large order).
  const before = users[users.length - needed - 1] ?? -1;
  if (large && !yes(2)) return { reason: "This total is above ₹2,000. Ask the user to confirm once more." };
  if (preview.index < before || preview.index > users[users.length - needed])
    return { reason: "That preview is not the one the user just confirmed. Preview again." };
  return { reason: null, large };
}
