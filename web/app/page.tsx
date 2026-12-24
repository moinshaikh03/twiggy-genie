"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useEffect, useRef, useState } from "react";

const box = "rounded border border-gray-400 bg-transparent p-2";
const button = "rounded bg-orange-600 px-4 py-2 text-white disabled:opacity-50";

export default function Home() {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => setToken(localStorage.getItem("token")), []);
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
    else setError(typeof data.error === "string" ? data.error : "Please check the details");
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-sm flex-col gap-3 p-6">
      <h1 className="text-2xl font-bold">Twiggy Genie</h1>
      <input className={box} name="email" type="email" placeholder="Email" required />
      <input className={box} name="password" type="password" placeholder="Password (8+)" minLength={8} required />
      {signup && <>
        <input className={box} name="address" placeholder="Address" minLength={3} required />
        <select className={box} name="city">
          {["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"].map((c) => <option key={c} className="text-black">{c}</option>)}
        </select>
        <select className={box} name="diet">
          {["veg", "jain", "eggetarian", "nonveg"].map((d) => <option key={d} className="text-black">{d}</option>)}
        </select>
        <div className="flex flex-wrap gap-3 text-sm">
          {["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"].map((a) =>
            <label key={a}><input type="checkbox" name="allergens" value={a} /> {a}</label>)}
        </div>
        <input className={box} name="budget" type="number" defaultValue={500} min={1} />
      </>}
      <button className={button}>{signup ? "Sign up" : "Log in"}</button>
      <button type="button" className="text-sm underline" onClick={() => setSignup(!signup)}>
        {signup ? "I have an account" : "Create an account"}
      </button>
      {error && <p className="text-red-500">{error}</p>}
    </form>
  );
}

function Genie({ token, logout }: { token: string; logout: () => void }) {
  const [input, setInput] = useState("");
  const [cart, setCart] = useState<any>(null);
  const [transport] = useState(() => new DefaultChatTransport({ api: "/api/chat", headers: { Authorization: `Bearer ${token}` } }));
  const { messages, sendMessage, status, error } = useChat({ transport });
  const busy = status === "submitted" || status === "streaming";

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

  return (
    <main className="mx-auto flex h-screen max-w-5xl flex-col gap-4 p-4 md:flex-row">
      <section className="flex min-h-0 flex-1 flex-col gap-3">
        <header className="flex justify-between"><h1 className="text-xl font-bold">Twiggy Genie</h1>
          <button onClick={logout} className="text-sm underline">Log out</button></header>
        <div className="flex-1 space-y-3 overflow-y-auto">
          {messages.map((m) => (
            <div key={m.id} className={m.role === "user" ? "text-right" : ""}>
              {m.parts.map((p: any, i) => p.type === "text"
                ? <p key={i} className="whitespace-pre-wrap">{p.text}</p>
                : p.type === "dynamic-tool" || p.type.startsWith("tool-")
                  ? <div key={i}>
                    <details className="my-1 text-sm opacity-70">
                      <summary>🔧 {p.toolName ?? p.type.slice(5)}: {p.output?.isError ? "refused" : p.state === "output-available" ? "done" : p.state === "output-error" ? "failed" : "running"}</summary>
                      <pre className="overflow-x-auto text-xs">{JSON.stringify({ input: p.input, output: p.output?.structuredContent ?? p.output?.content ?? p.errorText }, null, 2)}</pre>
                    </details>
                    {(p.toolName ?? p.type.slice(5)) === "place_order" && p.output?.structuredContent?.orderId &&
                      <OrderTracker orderId={p.output.structuredContent.orderId} token={token} />}
                  </div>
                  : null)}
            </div>
          ))}
          {error && <p className="text-red-500">{error.message}</p>}
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(input); }}>
          <input className={`${box} flex-1`} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Something spicy under ₹300…" />
          {canListen && <>
            <button type="button" onClick={listen} className={`${box} ${listening ? "bg-red-600 text-white" : ""}`}
              title="Speak your order" aria-label={listening ? "Stop listening" : "Speak your order"}>{listening ? "● Listening" : "🎤"}</button>
            <button type="button" onClick={() => setLang(lang === "en-IN" ? "hi-IN" : "en-IN")} className={box}
              title="Speech language">{lang === "en-IN" ? "EN" : "हिं"}</button>
          </>}
          <button type="button" onClick={() => { setSpeak(!speak); window.speechSynthesis?.cancel(); }} className={`${box} ${speak ? "bg-orange-600 text-white" : ""}`}
            title="Read replies aloud" aria-label="Read replies aloud">🔊</button>
          <button className={button} disabled={busy}>Send</button>
        </form>
      </section>
      <aside className="rounded border border-gray-400 p-3 md:w-72">
        <h2 className="font-bold">Cart</h2>
        {cart?.items?.length ? <>
          {cart.items.map((i: any) => <p key={i.dishId} className="flex justify-between text-sm"><span>{i.quantity} × {i.name}</span><span>₹{i.price * i.quantity}</span></p>)}
          <p className="mt-2 font-bold">Total ₹{cart.total} · {cart.etaMinutes} min</p>
        </> : <p className="text-sm opacity-70">Empty</p>}
      </aside>
    </main>
  );
}

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

// Live order status. Uses Server-Sent Events and falls back to polling if the stream fails.
function OrderTracker({ orderId, token }: { orderId: number; token: string }) {
  const [status, setStatus] = useState("PLACED");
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
  return (
    <div className="my-2 rounded border border-gray-400 p-2 text-sm">
      <p className="font-bold">Order #{orderId}: {status.replaceAll("_", " ").toLowerCase()}</p>
      {status === "CANCELLED" ? null : (
        <div className="mt-1 flex gap-1">
          {STEPS.map((s, i) => <div key={s} title={s} className={`h-2 flex-1 rounded ${i <= at ? "bg-orange-600" : "bg-gray-600"}`} />)}
        </div>
      )}
    </div>
  );
}
