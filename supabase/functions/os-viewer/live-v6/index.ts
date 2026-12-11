// os-viewer — READ-ONLY gateway into Smackin OS for external viewers (e.g. Brian's ChatGPT).
// Only GET requests are allowed and only SELECT reads are ever forwarded. No writes possible.
// v6: the 4 read-only ERP views in views.ts are read as erp_reader in a READ ONLY transaction.
import { VIEWS, VIEW_NAMES, readView } from './views.ts';
const SUPABASE_URL = 'https://otwjxqhhwljwfyqbfuxz.supabase.co';
const ANON = 'sb_publishable_KlPxfCQUmxbIAVc2p_M5Lw_ligy0COY';
const VIEWER_TOKEN = '<set-from-secret-or-redacted>';
const TABLES = ['items','orders','demand_lines','production_output','production_days','production_pallets','machine_live','launch_pipeline','supplier_pos','purchase_orders','po_lines','suppliers','shipping_log','receiving_log','stock','seasoning_lots','seed_lots','rd_test_log','improvements','waste_log','wip_snapshot'];
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-api-key, content-type, apikey',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};
function json(body, status){
  return new Response(JSON.stringify(body, null, 2), { status: status || 200, headers: { ...cors, 'content-type': 'application/json' } });
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = new URL(req.url);
  const bearer = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const key = bearer || (req.headers.get('x-api-key') || '').trim();
  if (key !== VIEWER_TOKEN) return json({ error: 'unauthorized' }, 401);
  if (req.method !== 'GET') return json({ error: 'read-only: only GET is allowed' }, 405);
  const seg = url.pathname.split('/').filter(Boolean).pop() || '';
  if (seg === 'tables' || url.searchParams.get('action') === 'tables') {
    return json({ tables: TABLES.concat(VIEW_NAMES) });
  }
  const table = url.searchParams.get('table');
  if (!table) return json({ error: 'Read-only gateway. Use /tables to list, or ?table=<name>&select=*&limit=50 with PostgREST filters (col=eq.value, order=col.desc).', tables: TABLES.concat(VIEW_NAMES) }, 400);
  if (Object.prototype.hasOwnProperty.call(VIEWS, table)) {
    const out = await readView(table, url.searchParams);
    return json(out.body, out.status);
  }
  if (!TABLES.includes(table)) return json({ error: 'unknown table: ' + table, allowed: TABLES.concat(VIEW_NAMES) }, 400);
  const fwd = new URLSearchParams(url.search);
  fwd.delete('table'); fwd.delete('action');
  if (!fwd.has('limit')) fwd.set('limit', '200');
  const r = await fetch(SUPABASE_URL + '/rest/v1/' + encodeURIComponent(table) + '?' + fwd.toString(), { headers: { apikey: ANON, Authorization: 'Bearer ' + ANON } });
  const text = await r.text();
  return new Response(text, { status: r.status, headers: { ...cors, 'content-type': 'application/json' } });
});
