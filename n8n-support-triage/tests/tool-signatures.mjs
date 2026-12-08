// Optional helper for tests/n8n-e2e-live.mjs (LIVE_TOOL_SIGNATURES=gemini, off by default).
// Gemini 3 models on Google's OpenAI-compatible endpoint return a provider field with each tool call
// (tool_calls[i].extra_content.google.thought_signature) and reject the next request if that field is not sent back
// with the same assistant tool call. n8n's OpenAI Chat Model node does not send it back, so the test forwarder keeps
// the signatures it saw, by tool call id, and puts them back. The endpoint signs only the first call of a turn with
// parallel calls, and n8n sends each of those calls back as its own assistant message; a call with no stored signature
// gets Google's documented placeholder value for calls without a signature (PLACEHOLDER below).
export const PLACEHOLDER = "context_engineering_is_the_way_to_go";
export function createSignatureStore() {
  const byId = new Map();
  return {
    size: () => byId.size,
    // Read signatures from an upstream response body (string). Streamed responses are not handled.
    remember(responseText) {
      let n = 0;
      try {
        for (const choice of JSON.parse(responseText).choices ?? []) {
          for (const tc of choice.message?.tool_calls ?? []) {
            const sig = tc?.extra_content?.google?.thought_signature;
            if (tc?.id && typeof sig === "string" && sig) { byId.set(tc.id, sig); n += 1; }
          }
        }
      } catch {}
      return n;
    },
    // Return the request body (string) with stored signatures added to matching assistant tool calls.
    restore(requestText) {
      let body;
      try { body = JSON.parse(requestText); } catch { return { text: requestText, added: 0, placeholders: 0 }; }
      let added = 0;
      let placeholders = 0;
      for (const m of body.messages ?? []) {
        if (m?.role !== "assistant" || !Array.isArray(m.tool_calls)) continue;
        for (const tc of m.tool_calls) {
          if (tc?.extra_content?.google?.thought_signature) continue;
          const sig = byId.get(tc?.id);
          tc.extra_content = { ...(tc.extra_content ?? {}), google: { ...(tc.extra_content?.google ?? {}), thought_signature: sig ?? PLACEHOLDER } };
          if (sig) added += 1; else placeholders += 1;
        }
      }
      return { text: added || placeholders ? JSON.stringify(body) : requestText, added, placeholders };
    },
  };
}
