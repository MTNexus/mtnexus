// Supabase Edge Function "customers-sync": writes the customers list to an Excel file in Google Drive.
// File: MT Nexus / Clients.xlsx (updated in place every time a customer changes).
// Requires a signed-in user (verify_jwt = true). Uses the Google connection made by the admin.
import * as XLSX from "npm:xlsx@0.18.5";

const SB = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CID = Deno.env.get("GOOGLE_CLIENT_ID")!;
const SECRET = Deno.env.get("GOOGLE_CLIENT_SECRET")!;
const DRIVE = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function accessToken(f: typeof fetch): Promise<string> {
  const r = await f(`${SB}/rest/v1/drive_config?id=eq.main&select=refresh_token`, { headers: { apikey: SERVICE } });
  if (!r.ok) throw new Error("Could not read the Drive connection: " + r.status + " " + (await r.text()));
  const rows = await r.json();
  if (!rows[0]) throw new Error("Google Drive is not connected yet. The admin must press Connect Drive.");
  const t = await f("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CID, client_secret: SECRET, refresh_token: rows[0].refresh_token, grant_type: "refresh_token" }),
  });
  const t2 = await t.json();
  if (!t2.access_token) throw new Error("Google refused the connection. The admin must press Connect Drive again.");
  return t2.access_token;
}

const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

async function ensureFolder(tok: string, name: string, parent: string, f: typeof fetch): Promise<string> {
  const query = `name='${q(name)}' and '${parent}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const r = await f(`${DRIVE}?q=${encodeURIComponent(query)}&fields=files(id)`, { headers: { Authorization: `Bearer ${tok}` } });
  const found = (await r.json()).files || [];
  if (found[0]) return found[0].id;
  const c = await f(DRIVE, {
    method: "POST", headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", parents: [parent] }),
  });
  return (await c.json()).id;
}

function multipart(meta: object, file: Uint8Array, fileType: string): { body: Uint8Array; type: string } {
  const boundary = "mtnexusclients" + crypto.randomUUID().replace(/-/g, "");
  const enc = new TextEncoder();
  const head = enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${fileType}\r\n\r\n`);
  const tail = enc.encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + file.length + tail.length);
  body.set(head, 0); body.set(file, head.length); body.set(tail, head.length + file.length);
  return { body, type: `multipart/related; boundary=${boundary}` };
}

export async function handle(req: Request, f: typeof fetch = fetch): Promise<Response> {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    // 1. Read every customer, with the date each one was created
    const rr = await f(`${SB}/rest/v1/records?collection=eq.clients&select=id,data,created_at,updated_at&order=created_at.asc`, { headers: { apikey: SERVICE } });
    if (!rr.ok) throw new Error("Could not read the customers: " + rr.status + " " + (await rr.text()));
    const rows = await rr.json();

    // 2. Build the Excel file: one row per customer
    const header = ["Date created / Date de création", "Name / Nom", "ICE", "City / Ville", "Address / Adresse", "Phone / Téléphone", "Email", "Last change / Dernière modification"];
    const table = [header].concat(rows.map((x: any) => [
      String(x.created_at || "").slice(0, 10), x.data?.name || "", x.data?.ice || "", x.data?.city || "",
      x.data?.address || "", x.data?.phone || "", x.data?.email || "", String(x.updated_at || "").slice(0, 10),
    ]));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(table), "Clients");
    const file = new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));

    // 3. Save it in Google Drive: MT Nexus / Clients.xlsx (replaces the old copy)
    const tok = await accessToken(f);
    const root = await ensureFolder(tok, "MT Nexus", "root", f);
    const query = `name='Clients.xlsx' and '${root}' in parents and trashed=false`;
    const found = await f(`${DRIVE}?q=${encodeURIComponent(query)}&fields=files(id)`, { headers: { Authorization: `Bearer ${tok}` } });
    const existing = ((await found.json()).files || [])[0];
    const meta: Record<string, unknown> = { name: "Clients.xlsx", mimeType: XLSX_TYPE };
    let r: Response;
    if (existing) {
      const m = multipart(meta, file, XLSX_TYPE);
      r = await f(`${UPLOAD}/${existing.id}?uploadType=multipart`, { method: "PATCH", headers: { Authorization: `Bearer ${tok}`, "Content-Type": m.type }, body: m.body });
    } else {
      meta.parents = [root];
      const m = multipart(meta, file, XLSX_TYPE);
      r = await f(`${UPLOAD}?uploadType=multipart`, { method: "POST", headers: { Authorization: `Bearer ${tok}`, "Content-Type": m.type }, body: m.body });
    }
    if (!r.ok) return json({ error: "Drive upload failed", detail: await r.text() }, 502);
    return json({ ok: true, customers: rows.length, updated: !!existing });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
}

const CORS = { "Access-Control-Allow-Origin": "https://mtnexus.github.io", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
if (typeof Deno !== "undefined" && Deno.env.get("SUPABASE_URL")) Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const res = await handle(req);
  const h = new Headers(res.headers); Object.entries(CORS).forEach(([k, v]) => h.set(k, v));
  return new Response(res.body, { status: res.status, headers: h });
});
