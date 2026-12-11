// views.ts: read-only ERP views for os-viewer (v6).
// These 4 views are granted to erp_reader only (item_class_map is also readable by the app).
// Reads go straight to Postgres via the built-in SUPABASE_DB_URL inside a READ ONLY
// transaction with SET LOCAL ROLE erp_reader, so the database role enforces select-only.
// The caller never sends SQL: columns, operators and order are checked against the lists
// below and every value is a bound parameter.
import postgres from 'npm:postgres@3.4.4';

type ViewDef = { cols: Record<string, string>; order: string };

export const VIEWS: Record<string, ViewDef> = {
  erp_open_qa_holds: {
    order: 'hold_at.desc,id.asc',
    cols: { id: 'uuid', hold_at: 'timestamptz', held_by: 'text', item_id: 'text', item_name: 'text', lot: 'text', hold_qty: 'numeric', location: 'text', hold_reason: 'text', status: 'text', receiving_log_id: 'uuid', shipping_log_id: 'uuid', qa_signoff_by: 'text', qa_signoff_at: 'timestamptz', updated_at: 'timestamptz' },
  },
  erp_lot_to_run: {
    order: 'prod_date.desc,pallet_id.asc',
    cols: { pallet_id: 'uuid', prod_date: 'date', channel: 'text', line: 'text', flavor_code: 'text', cases: 'numeric', log_time: 'text', pallet_lot: 'text', lot_derived: 'boolean', best_by: 'date', day_lot_list: 'text', shift_lead: 'text', counter_start: 'numeric', counter_end: 'numeric', crew: 'numeric', hours: 'numeric', pallet_updated_at: 'timestamptz', day_updated_at: 'timestamptz' },
  },
  erp_stock_count_adjustments: {
    order: 'changed_at.desc,audit_id.desc',
    cols: { audit_id: 'bigint', changed_at: 'timestamptz', action: 'text', user_email: 'text', actor_role: 'text', operator: 'text', note: 'text', item_id: 'text', item_code: 'text', item_name: 'text', location: 'text', lot: 'text', qty_before: 'numeric', qty_after: 'numeric', qty_delta: 'numeric' },
  },
  item_class_map: {
    order: 'code.asc,item_id.asc',
    cols: { item_id: 'text', code: 'text', name: 'text', category: 'text', item_class: 'text', class_basis: 'text', needs_review: 'boolean', on_hand_total: 'numeric' },
  },
};
export const VIEW_NAMES = Object.keys(VIEWS);

const OPS: Record<string, string> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
const RESERVED = new Set(['table', 'action', 'select', 'order', 'limit', 'offset']);
const DEFAULT_LIMIT = 200;
const MAX_LIMIT = 5000;

class BadRequest extends Error {}

let sql: ReturnType<typeof postgres> | null = null;
function db() {
  if (!sql) {
    const url = Deno.env.get('SUPABASE_DB_URL');
    if (!url) throw new Error('database connection is not configured');
    sql = postgres(url, { prepare: false, max: 2, idle_timeout: 20, connect_timeout: 10 });
  }
  return sql;
}

function q(name: string) { return '"' + name + '"'; }

export function buildQuery(view: string, params: URLSearchParams) {
  const def = VIEWS[view];
  const cols = def.cols;
  const values: unknown[] = [];
  const bind = (v: unknown, type: string) => { values.push(v); return '$' + values.length + '::' + type; };

  const selRaw = (params.get('select') || '*').trim();
  let sel: string[];
  if (selRaw === '' || selRaw === '*') sel = Object.keys(cols);
  else {
    sel = selRaw.split(',').map((s) => s.trim()).filter(Boolean);
    for (const c of sel) if (!(c in cols)) throw new BadRequest('unknown column in select: ' + c);
  }

  const where: string[] = [];
  for (const [key, raw] of params.entries()) {
    if (RESERVED.has(key)) continue;
    if (!(key in cols)) throw new BadRequest('unknown filter column: ' + key);
    const dot = raw.indexOf('.');
    if (dot < 1) throw new BadRequest('filter must look like col=op.value');
    const op = raw.slice(0, dot), val = raw.slice(dot + 1);
    if (op === 'is') {
      const v = val.toLowerCase();
      if (v === 'null') where.push(q(key) + ' is null');
      else if (v === 'true' || v === 'false') { if (cols[key] !== 'boolean') throw new BadRequest('is.true/false needs a boolean column'); where.push(q(key) + ' is ' + v); }
      else throw new BadRequest('is supports null, true, false');
    } else if (op === 'not' && val.toLowerCase() === 'is.null') {
      where.push(q(key) + ' is not null');
    } else if (OPS[op]) {
      where.push(q(key) + ' ' + OPS[op] + ' ' + bind(val, cols[key]));
    } else throw new BadRequest('unsupported operator: ' + op + ' (use eq, neq, gt, gte, lt, lte, is, not.is.null)');
  }

  const orderRaw = (params.get('order') || def.order).trim();
  const order = orderRaw.split(',').map((s) => s.trim()).filter(Boolean).map((part) => {
    const bits = part.split('.');
    const c = bits[0];
    if (!(c in cols)) throw new BadRequest('unknown order column: ' + c);
    let dir = 'asc', nulls = '';
    for (const b of bits.slice(1)) {
      if (b === 'asc' || b === 'desc') dir = b;
      else if (b === 'nullsfirst') nulls = ' nulls first';
      else if (b === 'nullslast') nulls = ' nulls last';
      else throw new BadRequest('bad order modifier: ' + b);
    }
    return q(c) + ' ' + dir + nulls;
  });

  let limit = DEFAULT_LIMIT;
  if (params.has('limit')) {
    limit = Number(params.get('limit'));
    if (!Number.isInteger(limit) || limit < 0) throw new BadRequest('limit must be a whole number');
    limit = Math.min(limit, MAX_LIMIT);
  }
  let offset = 0;
  if (params.has('offset')) {
    offset = Number(params.get('offset'));
    if (!Number.isInteger(offset) || offset < 0) throw new BadRequest('offset must be a whole number');
  }

  const inner = 'select ' + sel.map(q).join(', ') + ' from public.' + q(view) +
    (where.length ? ' where ' + where.join(' and ') : '') +
    (order.length ? ' order by ' + order.join(', ') : '') +
    ' limit ' + bind(limit, 'int') + ' offset ' + bind(offset, 'int');
  const text = "select coalesce(json_agg(r), '[]'::json) as rows from (" + inner + ') r';
  return { text, values };
}

export async function readView(view: string, params: URLSearchParams): Promise<{ status: number; body: unknown }> {
  let built;
  try { built = buildQuery(view, params); }
  catch (e) {
    if (e instanceof BadRequest) return { status: 400, body: { error: e.message, view, columns: Object.keys(VIEWS[view].cols) } };
    throw e;
  }
  try {
    const rows = await db().begin('read only', async (tx) => {
      await tx.unsafe('set local role erp_reader');
      await tx.unsafe("set local statement_timeout = '15s'");
      const r = await tx.unsafe(built.text, built.values as never[]);
      return r[0] ? r[0].rows : [];
    });
    return { status: 200, body: rows };
  } catch (e) {
    const msg = e && (e as Error).message ? String((e as Error).message).slice(0, 200) : 'read failed';
    return { status: 500, body: { error: 'view read failed: ' + msg } };
  }
}
