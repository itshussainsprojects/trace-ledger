export const localMode = document.documentElement.dataset.traceLocal;
const api = localMode ? "/" : "https://ops.2-29-54-110.sslip.io/trace/";

export async function request(path, body, onEvent, signal) {
  const key = "trace-session-v1";
  let token = localStorage.getItem(key);
  if (!token) {
    token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    localStorage.setItem(key, token);
  }
  const res = await fetch(api + path, {
    method: body ? "POST" : "GET",
    headers: {
      Accept: onEvent ? "text/event-stream" : "application/json",
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: signal || AbortSignal.timeout(130000),
    credentials: "omit",
    cache: "no-store",
  });
  if (!res.ok) {
    const info = await res.json().catch(() => ({}));
    throw Error(
      typeof info.detail === "string"
        ? info.detail
        : "Server check failed. Review the inputs or try again.",
    );
  }
  if (
    onEvent &&
    res.body &&
    res.headers.get("content-type")?.includes("text/event-stream")
  ) {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) throw Error("Review interrupted. Reload before retrying.");
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const event = JSON.parse(line.slice(6));
          if (event.error) throw Error(event.error);
          if (event.result) return event.result;
          onEvent(event);
        }
      }
    } finally {
      await reader.cancel();
    }
  }
  return res.json();
}
