export async function request(path, body) {
  const key = "trace-session-v1";
  let token = localStorage.getItem(key);
  if (!token) {
    token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    localStorage.setItem(key, token);
  }
  const res = await fetch("https://ops.2-29-54-110.sslip.io/trace/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(130000),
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
  return res.json();
}
