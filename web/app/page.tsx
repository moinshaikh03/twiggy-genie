"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useEffect, useRef, useState } from "react";

const ink = "text-[#14211B]";
const field = "w-full rounded-md border border-[#14211B]/30 bg-white px-3 py-2 text-[#14211B] placeholder:text-[#14211B]/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14211B]";
const solid = "rounded-md bg-[#14211B] px-4 py-2 font-medium text-white hover:bg-[#23372d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14211B] disabled:opacity-50";
const serif = { fontFamily: "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif" };
const mono = { fontFamily: "ui-monospace, 'Cascadia Mono', Consolas, monospace" };
const shell = `min-h-screen bg-[#EAF0E6] ${ink}`;

const IDEAS = ["Something spicy under ₹300", "Mysore masala dosa", "Order my usual", "Kuch veg aur halka chahiye"];

export default function Home() {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    setToken(localStorage.getItem("token"));
  }, []);
  const save = (t: string | null) => {
    if (t) localStorage.setItem("token", t);
    else localStorage.removeItem("token");
    setToken(t);
  };
  return token ? <Genie token={token} logout={() => save(null)} /> : <Login done={save} />;
}

function Login({ done }: { done: (token: string) => void }) {
  const [signup, setSignup] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = signup
      ? { ...Object.fromEntries(f), allergens: f.getAll("allergens"), budget: Number(f.get("budget")) }
      : { email: f.get("email"), password: f.get("password") };
    const res = await fetch(`/backend/auth/${signup ? "signup" : "login"}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) done(data.token);
    else setError(typeof data.error === "string" ? data.error : "Check your details and try again.");
  }

  return (
    <main className={`${shell} grid md:grid-cols-2`}>
      <section className="flex flex-col justify-center bg-[#14211B] p-8 text-[#EAF0E6] md:p-16">
        <h1 style={serif} className="text-5xl leading-tight md:text-6xl">Say what you're craving. Genie finds it, safely.</h1>
        <p className="mt-5 max-w-md text-lg text-[#EAF0E6]/80">
          It knows your diet and allergies, keeps to your budget, and never places an order until you say yes.
        </p>
      </section>
      <form onSubmit={submit} className="mx-auto flex w-full max-w-sm flex-col justify-center gap-3 p-8">
        <h2 style={serif} className="text-3xl">{signup ? "Create your account" : "Welcome back"}</h2>
        <input className={field} name="email" type="email" placeholder="Email" required />
        <input className={field} name="password" type="password" placeholder="Password, 8 or more characters" minLength={8} required />
        {signup && <>
          <input className={field} name="address" placeholder="Delivery address" minLength={3} required />
          <div className="grid grid-cols-2 gap-3">
            <select className={field} name="city" aria-label="City">
              {["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"].map((c) => <option key={c}>{c}</option>)}
            </select>
            <select className={field} name="diet" aria-label="Diet">
              {["veg", "jain", "eggetarian", "nonveg"].map((d) => <option key={d}>{d}</option>)}
            </select>
          </div>
          <fieldset className="text-sm">
            <legend className="mb-1 font-medium">Allergies</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"].map((a) =>
                <label key={a}><input type="checkbox" name="allergens" value={a} /> {a.replace("_", " ")}</label>)}
            </div>
          </fieldset>
          <label className="text-sm font-medium">Usual budget in ₹
            <input className={`${field} mt-1`} name="budget" type="number" defaultValue={500} min={1} />
          </label>
        </>}
        <button className={solid}>{signup ? "Sign up" : "Log in"}</button>
        <button type="button" className="text-sm underline" onClick={() => { setSignup(!signup); setError(""); }}>
          {signup ? "I already have an account" : "Create an account"}
        </button>
        {error && <p role="alert" className="text-[#B3261E]">{error}</p>}
      </form>
    </main>
  );
}

function Genie({ token, logout }: { token: string; logout: () => void }) {
  const [input, setInput] = useState("");
  const [cart, setCart] = useState<any>(null);
  const [transport] = useState(() => new DefaultChatTransport({ api: "/api/chat", headers: { Authorization: `Bearer ${token}` } }));
  const { messages, sendMessage, status, error } = useChat({ transport });
  const busy = status === "submitted" || status === "streaming";
  const end = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<"chat" | "menu">("chat");
  const [cartTick, setCartTick] = useState(0);

  useEffect(() => {
    fetch("/backend/cart", { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null)).then(setCart).catch(() => {});
  }, [busy, token, cartTick]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  // Voice: the browser's speech recognition and speech synthesis. Both work best in Chrome or Edge.
  const [canListen, setCanListen] = useState(false);
  const [listening, setListening] = useState(false);
  const [speak, setSpeak] = useState(false);
  const [lang, setLang] = useState("en-IN");
  const recognition = useRef<any>(null);
  const wasBusy = useRef(false);
  useEffect(() => {
    const w = window as any;
    setCanListen(!!(w.SpeechRecognition ?? w.webkitSpeechRecognition));
  }, []);

  function send(text: string) {
    if (!text.trim() || busy) return;
    window.speechSynthesis?.cancel();
    sendMessage({ text });
    setInput("");
  }

  function listen() {
    if (listening) return recognition.current?.stop();
    const w = window as any;
    const rec = new (w.SpeechRecognition ?? w.webkitSpeechRecognition)();
    rec.lang = lang;
    rec.onresult = (e: any) => send(e.results[0][0].transcript);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    window.speechSynthesis?.cancel();
    recognition.current = rec;
    rec.start();
    setListening(true);
  }

  // Read the reply aloud once it has finished streaming.
  useEffect(() => {
    if (wasBusy.current && !busy && speak) {
      const last = [...messages].reverse().find((m) => m.role === "assistant");
      const text = last?.parts.filter((x: any) => x.type === "text").map((x: any) => x.text).join(" ").trim();
      if (text) {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
        window.speechSynthesis.speak(utterance);
      }
    }
    wasBusy.current = busy;
  }, [busy, speak, messages]);

  useEffect(() => {
    fetch("/backend/cart", { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null)).then(setCart).catch(() => {});
  }, [busy, token]);

  const button = "rounded-md border border-[#14211B]/30 bg-white px-3 py-2 hover:bg-[#14211B]/5 focus-visible:outline-2 focus-visible:outline-[#14211B]";
  return (
    <main className={`${shell} mx-auto flex max-w-6xl flex-col gap-6 p-4 md:h-screen md:flex-row`}>
      <section className="flex min-h-[70vh] min-w-0 flex-1 flex-col md:min-h-0">
        <header className="flex items-center justify-between pb-3">
          <h1 style={serif} className="text-3xl">Twiggy Genie</h1>
          <AccountMenu token={token} logout={logout} />
        </header>
        <div role="tablist" className="mb-3 flex gap-1 border-b border-[#14211B]/20">
          {(["chat", "menu"] as const).map((v) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
              className={`-mb-px border-b-2 px-4 py-2 font-medium focus-visible:outline-2 focus-visible:outline-[#14211B] ${view === v ? "border-[#14211B]" : "border-transparent text-[#14211B]/60"}`}>
              {v === "chat" ? "Chat" : "Menu"}
            </button>
          ))}
        </div>
        {view === "menu" && <MenuBrowser token={token} onAdded={() => setCartTick((n) => n + 1)}
          onOrder={() => { setView("chat"); send("Order what is in my cart"); }} />}
        <div className={view === "chat" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        <div className="flex-1 space-y-4 overflow-y-auto pr-1">
          {messages.length === 0 && (
            <div className="pt-8">
              <p style={serif} className="max-w-md text-4xl leading-tight">What are you in the mood for?</p>
              <div className="mt-5 flex flex-wrap gap-2">
                {IDEAS.map((t) => <button key={t} onClick={() => send(t)} className={`${button} rounded-full text-sm`}>{t}</button>)}
              </div>
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={m.role === "user" ? "flex justify-end" : ""}>
              <div className={m.role === "user" ? "max-w-[85%] rounded-2xl rounded-br-sm bg-[#14211B] px-4 py-2 text-white" : "max-w-[90%] space-y-1"}>
                {m.parts.map((p: any, i) => p.type === "text"
                  ? <p key={i} className="whitespace-pre-wrap leading-relaxed">{p.text}</p>
                  : p.type === "dynamic-tool" || p.type.startsWith("tool-")
                    ? <div key={i}>
                        <details className="text-sm text-[#14211B]/70">
                          <summary className="cursor-pointer">{p.output?.isError || p.state === "output-error" ? "✕" : p.state === "output-available" ? "✓" : "…"} {(p.toolName ?? p.type.slice(5)).replaceAll("_", " ")}</summary>
                          <pre style={mono} className="overflow-x-auto rounded bg-white/70 p-2 text-xs">{JSON.stringify({ input: p.input, output: p.output?.structuredContent ?? p.output?.content ?? p.errorText }, null, 2)}</pre>
                        </details>
                        {(p.toolName ?? p.type.slice(5)) === "place_order" && p.output?.structuredContent?.orderId &&
                          <OrderTracker orderId={p.output.structuredContent.orderId} token={token} />}
                      </div>
                    : null)}
              </div>
            </div>
          ))}
          {busy && <p className="text-sm text-[#14211B]/60" aria-live="polite">Genie is working…</p>}
          {error && <p role="alert" className="text-[#B3261E]">{error.message}</p>}
          <div ref={end} />
        </div>
        <form className="flex gap-2 pt-3" onSubmit={(e) => { e.preventDefault(); send(input); }}>
          <input className={`${field} flex-1`} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Type or tap the mic" aria-label="Message Genie" />
          {canListen && <>
            <button type="button" onClick={listen} className={`${button} ${listening ? "!bg-[#B3261E] text-white" : ""}`} aria-label={listening ? "Stop listening" : "Speak your order"}>{listening ? "Listening…" : "🎤"}</button>
            <button type="button" onClick={() => setLang(lang === "en-IN" ? "hi-IN" : "en-IN")} className={button} aria-label="Speech language">{lang === "en-IN" ? "EN" : "हिं"}</button>
          </>}
          <button type="button" onClick={() => { setSpeak(!speak); window.speechSynthesis?.cancel(); }} className={`${button} ${speak ? "!bg-[#F0B323]" : ""}`} aria-pressed={speak} aria-label="Read replies aloud">🔊</button>
          <button className={solid} disabled={busy}>Send</button>
        </form>
        </div>
      </section>
      <aside className="w-full md:w-80 md:self-start" aria-label="Your order slip">
        <div className="bg-white p-5 shadow-[0_2px_0_#14211B]" style={{ ...mono, clipPath: "polygon(0 0,100% 0,100% calc(100% - 8px),95% 100%,90% calc(100% - 8px),85% 100%,80% calc(100% - 8px),75% 100%,70% calc(100% - 8px),65% 100%,60% calc(100% - 8px),55% 100%,50% calc(100% - 8px),45% 100%,40% calc(100% - 8px),35% 100%,30% calc(100% - 8px),25% 100%,20% calc(100% - 8px),15% 100%,10% calc(100% - 8px),5% 100%,0 calc(100% - 8px))" }}>
          <h2 className="text-center font-bold">YOUR ORDER</h2>
          <hr className="my-3 border-dashed border-[#14211B]/50" />
          {cart?.items?.length ? <>
            {cart.items.map((i: any) => (
              <p key={i.dishId} className="flex justify-between gap-3 text-sm"><span>{i.quantity} × {i.name}</span><span>₹{i.price * i.quantity}</span></p>
            ))}
            <hr className="my-3 border-dashed border-[#14211B]/50" />
            <p className="flex justify-between font-bold"><span>Total</span><span>₹{cart.total}</span></p>
            <p className="text-sm text-[#14211B]/70">Arrives in about {cart.etaMinutes} min</p>
            {cart.overBudget && <p className="mt-2 bg-[#F0B323]/40 p-1 text-sm">Above your usual budget</p>}
            <p className="mt-4 pb-2 text-center text-xs text-[#14211B]/60">Not ordered yet. Say yes in the chat.</p>
          </> : <p className="pb-3 text-center text-sm text-[#14211B]/60">Nothing here yet.<br />Ask Genie for a dish.</p>}
        </div>
      </aside>
    </main>
  );
}

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

// Live order status. Uses Server-Sent Events and falls back to polling if the stream fails.
async function downloadBill(orderId: number, token: string) {
  const res = await fetch(`/backend/orders/${orderId}/bill`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error("Could not load the bill");
  const { buildBill } = await import("@/lib/bill");
  buildBill(await res.json()).save(`twiggy-bill-${orderId}.pdf`);
}

function OrderTracker({ orderId, token }: { orderId: number; token: string }) {
  const [status, setStatus] = useState("PLACED");
  const [billError, setBillError] = useState("");
  useEffect(() => {
    const stop = new AbortController();
    const headers = { Authorization: `Bearer ${token}` };
    const finished = (s: string) => s === "DELIVERED" || s === "CANCELLED";
    async function poll() {
      while (!stop.signal.aborted) {
        const r = await fetch(`/backend/orders/${orderId}`, { headers, signal: stop.signal }).catch(() => null);
        const s = r?.ok ? (await r.json()).status : null;
        if (s) setStatus(s);
        if (s && finished(s)) return;
        await new Promise((resolve) => setTimeout(resolve, 4000));
      }
    }
    async function stream() {
      try {
        const res = await fetch(`/backend/orders/${orderId}/stream`, { headers, signal: stop.signal });
        if (!res.ok || !res.body) throw new Error("no stream");
        const reader = res.body.getReader(), decoder = new TextDecoder();
        let buffer = "", last = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split("\n\n");
          buffer = events.pop() ?? "";
          for (const e of events) {
            const line = e.split("\n").find((l) => l.startsWith("data: "));
            if (line && !e.startsWith("event: error")) { last = JSON.parse(line.slice(6)).status; setStatus(last); }
          }
        }
        if (!finished(last)) await poll();
      } catch {
        if (!stop.signal.aborted) await poll();
      }
    }
    stream();
    return () => stop.abort();
  }, [orderId, token]);

  const at = STEPS.indexOf(status);
  const labels = ["Placed", "Accepted", "Preparing", "On the way", "Delivered"];
  return (
    <div className="my-2 rounded-md border border-[#14211B]/30 bg-white p-3 text-sm" aria-live="polite">
      <p className="font-medium">Order #{orderId}{status === "CANCELLED" ? " was cancelled" : ""}</p>
      {status !== "CANCELLED" && (
        <ol className="mt-2 flex">
          {STEPS.map((s, i) => (
            <li key={s} className="flex-1 text-center text-xs">
              <span className={`mx-auto mb-1 block h-3 w-3 rounded-full border border-[#14211B] transition-colors ${i < at ? "bg-[#14211B]" : i === at ? "bg-[#F0B323]" : "bg-white"}`} />
              <span className={i === at ? "font-bold" : "text-[#14211B]/60"}>{labels[i]}</span>
            </li>
          ))}
        </ol>
      )}
      <button onClick={() => downloadBill(orderId, token).then(() => setBillError("")).catch((e) => setBillError(e.message))}
        className="mt-3 rounded-md border border-[#14211B] px-3 py-1 font-medium hover:bg-[#14211B] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14211B]">
        Download bill (PDF)
      </button>
      {billError && <p role="alert" className="mt-1 text-[#B3261E]">{billError}</p>}
    </div>
  );
}

function AccountMenu({ token, logout }: { token: string; logout: () => void }) {
  const [me, setMe] = useState<any>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fetch("/backend/me", { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null)).then(setMe).catch(() => {});
  }, [token]);
  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  const initial = (me?.email ?? "?")[0].toUpperCase();
  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Account"
        className="flex h-10 w-10 items-center justify-center rounded-full bg-[#14211B] font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14211B]">{initial}</button>
      {open && (
        <div className="absolute right-0 z-10 mt-2 w-64 rounded-md border border-[#14211B]/20 bg-white p-4 shadow-lg">
          <p className="truncate font-medium">{me?.email ?? "Guest"}</p>
          <dl className="mt-2 space-y-1 text-sm text-[#14211B]/80">
            <div className="flex justify-between"><dt>Diet</dt><dd>{me?.diet}</dd></div>
            <div className="flex justify-between"><dt>City</dt><dd>{me?.city}</dd></div>
            <div className="flex justify-between"><dt>Budget</dt><dd>₹{me?.budget}</dd></div>
            <div className="flex justify-between gap-3"><dt>Allergies</dt><dd className="text-right">{me?.allergens?.length ? me.allergens.join(", ").replaceAll("_", " ") : "none"}</dd></div>
          </dl>
          <button onClick={logout} className="mt-4 w-full rounded-md border border-[#B3261E] py-2 font-medium text-[#B3261E] hover:bg-[#B3261E] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B3261E]">Log out</button>
        </div>
      )}
    </div>
  );
}

// Restaurants and menus from the same safe search the agent uses: only dishes that suit this user.
function MenuBrowser({ token, onAdded, onOrder }: { token: string; onAdded: () => void; onOrder: () => void }) {
  const headers = { Authorization: `Bearer ${token}` };
  const [query, setQuery] = useState("");
  const [list, setList] = useState<any[]>([]);
  const [menu, setMenu] = useState<any>(null);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const t = setTimeout(() => {
      fetch(`/backend/restaurants?query=${encodeURIComponent(query)}`, { headers })
        .then((r) => (r.ok ? r.json() : []))
        .then((r) => { setList(r); setLoading(false); })
        .catch(() => setLoading(false));
    }, 300);
    return () => clearTimeout(t);
  }, [query, token]);

  async function open(id: string) {
    setNote("");
    const r = await fetch(`/backend/restaurants/${id}/menu`, { headers });
    if (r.ok) setMenu(await r.json());
  }

  async function add(dish: any) {
    const r = await fetch("/backend/cart", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ dishId: dish.dishId }) });
    if (r.ok) { onAdded(); setNote(`Added ${dish.name}. Say yes in the chat to order.`); }
    else setNote((await r.json().catch(() => ({}))).error ?? "Could not add this dish.");
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto pr-1">
      {menu ? <>
        <button onClick={() => { setMenu(null); setNote(""); }} className="text-sm underline">Back to restaurants</button>
        <h2 style={serif} className="mt-2 text-2xl">{menu.name}</h2>
        {!menu.isOpen && <p className="text-[#B3261E]">Closed right now</p>}
        <ul className="mt-3 divide-y divide-[#14211B]/15">
          {menu.dishes.map((d: any) => (
            <li key={d.dishId} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{d.name}</p>
                <p className="text-sm text-[#14211B]/70">₹{d.price} · spice {d.spiceLevel}/5 · {d.etaMinutes} min · rated {d.rating}</p>
              </div>
              <button onClick={() => add(d)} disabled={!menu.isOpen} className="shrink-0 rounded-md border border-[#14211B] px-3 py-1 font-medium hover:bg-[#14211B] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14211B] disabled:opacity-40">Add</button>
            </li>
          ))}
        </ul>
        {note && <p role="status" className="sticky bottom-0 mt-3 flex items-center justify-between gap-3 bg-[#14211B] p-3 text-white">
          <span>{note}</span><button onClick={onOrder} className="shrink-0 rounded bg-[#F0B323] px-3 py-1 font-medium text-[#14211B]">Order now</button></p>}
      </> : <>
        <input className={field} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a dish or restaurant" aria-label="Search menu" />
        {loading ? <p className="mt-4 text-[#14211B]/60">Loading…</p> : list.length === 0 ? <p className="mt-4 text-[#14211B]/70">Nothing matches your diet and allergies for "{query}". Try another word.</p> : (
          <ul className="mt-3 divide-y divide-[#14211B]/15">
            {list.map((r) => (
              <li key={r.restaurantId} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{r.name} <span className="text-sm font-normal text-[#14211B]/70">{r.cuisine} · {r.rating}★</span></p>
                  <p className="truncate text-sm text-[#14211B]/70">{r.dishes.map((d: any) => d.name).join(", ")}</p>
                </div>
                <button onClick={() => open(r.restaurantId)} className="shrink-0 rounded-md bg-[#14211B] px-3 py-1 font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14211B]">View menu</button>
              </li>
            ))}
          </ul>
        )}
      </>}
    </div>
  );
}
