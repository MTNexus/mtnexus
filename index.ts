// Supabase Edge Function "device-check": at most 2 devices per user.
// A third device waits for the admin's approval (temporary access for 15 days, then it is deactivated).
// Called by the app before a sign-in is kept, and every 15 minutes while signed in. Requires a signed-in user (verify_jwt = true).
const SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MAX_DEVICES = 2;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const claims = (auth: string): any => {
  try { return JSON.parse(atob(auth.replace(/^Bearer /, "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); }
  catch { return null; }
};

export async function handle(req: Request, f: typeof fetch = fetch): Promise<Response> {
  const auth = req.headers.get("authorization") || "";
  const c = claims(auth);
  if (!c || !c.sub) return json({ error: "not signed in" }, 401);
  const uid: string = c.sub;
  const sid: string = c.session_id || "";
  const body = await req.json().catch(() => ({})) as any;
  const deviceId = String(body.device_id || "").slice(0, 100);
  if (!deviceId) return json({ error: "device_id is required" }, 400);
  const label = String(body.label || req.headers.get("user-agent") || "").slice(0, 300);
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("cf-connecting-ip") || "";

  const pr = await f(`${SB}/rest/v1/profiles?id=eq.${uid}&select=role`, { headers: { apikey: ANON, Authorization: auth } });
  const me = await pr.json();
  if (me[0] && me[0].role === "admin") return json({ allowed: true, exempt: true });

  const admin = { apikey: SERVICE, "Content-Type": "application/json" };
  const rr = await f(`${SB}/rest/v1/user_devices?user_id=eq.${uid}&select=id,device_id,status,grant_until`, { headers: admin });
  const rows: any[] = await rr.json();
  if (!rr.ok || !Array.isArray(rows)) return json({ error: "Could not read the devices." }, 502);

  const now = Date.now();
  const isActive = (r: any) => r.status === "allowed" && (!r.grant_until || new Date(r.grant_until).getTime() > now);
  const row = rows.find(r => r.device_id === deviceId);
  const nowIso = new Date(now).toISOString();
  let allowed = false; let reason = "";

  if (row) {
    if (isActive(row)) { allowed = true; }
    else if (row.status === "allowed" && row.grant_until) { reason = "expired"; await f(`${SB}/rest/v1/user_devices?id=eq.${row.id}`, { method: "PATCH", headers: { ...admin, Prefer: "return=minimal" }, body: JSON.stringify({ status: "expired" }) }); }
    else if (row.status === "blocked") { reason = "limit"; }
    else { reason = "pending"; }
    await f(`${SB}/rest/v1/user_devices?id=eq.${row.id}`, { method: "PATCH", headers: { ...admin, Prefer: "return=minimal" }, body: JSON.stringify({ last_seen: nowIso, label, ip }) });
  } else {
    const active = rows.filter(isActive).length;
    const status = active < MAX_DEVICES ? "allowed" : "pending";
    const ins = await f(`${SB}/rest/v1/user_devices`, { method: "POST", headers: { ...admin, Prefer: "return=minimal" },
      body: JSON.stringify([{ user_id: uid, device_id: deviceId, label, ip, status, last_seen: nowIso }]) });
    if (!ins.ok) return json({ error: "Could not register this device." }, 502);
    allowed = status === "allowed";
    if (!allowed) reason = "pending";
  }

  if (!allowed && sid) {
    // Sign this session out: the device is not allowed (yet)
    await f(`${SB}/rest/v1/rpc/admin_revoke_session`, { method: "POST", headers: admin, body: JSON.stringify({ p_session_id: sid }) });
  }
  return json({ allowed, reason });
}

const CORS = { "Access-Control-Allow-Origin": "https://mtnexus.github.io", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
if (typeof Deno !== "undefined" && Deno.env.get("SUPABASE_URL")) Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const res = await handle(req);
  const h = new Headers(res.headers); Object.entries(CORS).forEach(([k, v]) => h.set(k, v));
  return new Response(res.body, { status: res.status, headers: h });
});
