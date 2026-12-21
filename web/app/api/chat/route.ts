import { createUIMessageStreamResponse, toUIMessageStream } from "ai";
import { runAgent } from "@/lib/agent";

export async function POST(req: Request) {
  const { messages } = await req.json();
  try {
    const result = await runAgent(messages, req.headers.get("authorization") ?? "");
    return createUIMessageStreamResponse({
      stream: toUIMessageStream({ stream: result.stream, onError: (e) => (e instanceof Error ? e.message : "Something went wrong") }),
    });
  } catch (err) {
    const expired = err instanceof Error && err.message === "unauthorized";
    return new Response(expired ? "Please log in again" : "Genie is unavailable", { status: expired ? 401 : 502 });
  }
}
