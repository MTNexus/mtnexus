// Supabase Edge Function "admin-users": user management for the admin only.
// Actions: list, set_password (temporary password), deactivate (account on hold), activate.
// Requires a signed-in user (verify_jwt = true). Only the admin role is allowed.
const SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const HOLD = "876000h";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export async function handle(req: Request, f: typeof fetch = fetch): Promise<Response> {
  const auth = req.headers.get("authorization") || "";
  let uid = "";
  try { uid = JSON.parse(atob(auth.replace(/^Bearer /, "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub; }
  catch { return json({ error: "not signed in" }, 401); }

  const pr = await f(`${SB}/rest/v1/profiles?id=eq.${uid}&select=role`, { headers: { apikey: ANON, Authorization: auth } });
  const me = await pr.json();
  if (!me[0] || me[0].role !== "admin") return json({ error: "Only the admin can manage users." }, 403);

  const body = await req.json().catch(() => ({})) as { action?: string; user_id?: string; password?: string };
  const admin = { apikey: SERVICE, "Content-Type": "application/json" };

  if (body.action === "list") {
    const ur = await f(`${SB}/auth/v1/admin/users?per_page=200`, { headers: admin });
    if (!ur.ok) return json({ error: "Could not read users: " + ur.status }, 502);
    const users = (await ur.json()).users || [];
    const pf = await (await f(`${SB}/rest/v1/profiles?select=id,full_name,role`, { headers: admin })).json();
    const byId: Record<string, { full_name: string; role: string }> = {};
    for (const p of pf) byId[p.id] = p;
    return json({
      users: users.map((u: any) => ({
        id: u.id, email: u.email, last_sign_in_at: u.last_sign_in_at,
        active: !(u.banned_until && new Date(u.banned_until) > new Date()),
        name: byId[u.id]?.full_name || "", role: byId[u.id]?.role || "staff",
      })),
    });
  }

  if (!body.user_id) return json({ error: "user_id is required" }, 400);

  if (body.action === "set_password") {
    if (!body.password || body.password.length < 8) return json({ error: "The password must have at least 8 characters." }, 400);
    const r = await f(`${SB}/auth/v1/admin/users/${body.user_id}`, { method: "PUT", headers: admin, body: JSON.stringify({ password: body.password }) });
    return r.ok ? json({ ok: true }) : json({ error: "Could not set the password: " + r.status }, 502);
  }

  if (body.action === "deactivate" || body.action === "activate") {
    if (body.user_id === uid) return json({ error: "You cannot put your own account on hold." }, 400);
    const duration = body.action === "deactivate" ? HOLD : "none";
    const r = await f(`${SB}/auth/v1/admin/users/${body.user_id}`, { method: "PUT", headers: admin, body: JSON.stringify({ ban_duration: duration }) });
    return r.ok ? json({ ok: true, active: body.action === "activate" }) : json({ error: "Could not update the account: " + r.status }, 502);
  }

  return json({ error: "Unknown action" }, 400);
}

const CORS = { "Access-Control-Allow-Origin": "https://mtnexus.github.io", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
if (typeof Deno !== "undefined" && Deno.env.get("SUPABASE_URL")) Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const res = await handle(req);
  const h = new Headers(res.headers); Object.entries(CORS).forEach(([k, v]) => h.set(k, v));
  return new Response(res.body, { status: res.status, headers: h });
});
