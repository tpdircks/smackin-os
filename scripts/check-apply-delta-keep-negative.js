// v338: fn_apply_delta must keep negative count-correction rows (Sidelines
// return bug Dec 7, 2026). Static check of the migration and local-mode parity.
// Live DB check: run scripts/check-apply-delta-negative.sql with execute_sql;
// it must end with 'APPLY_DELTA_CHECK PASS (rolled back)'.
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
let fails = 0;
function eq(c, m) { if (!c) { fails++; console.log("FAIL", m); } else console.log("ok", m); }
const mig = read("supabase/migrations/20261208011500_fn_apply_delta_keep_negative_offsets.sql");
eq(/select qty into v_prior/.test(mig), "migration reads prior qty");
eq(/v_new = 0 or \(v_new < 0 and \(v_prior is null or v_prior >= 0\)\)/.test(mig), "migration delete rule");
eq(!/and qty<=0;/.test(mig), "old unconditional delete gone");
const db = read("db.js");
eq(db.indexOf("(row.qty === 0 || (row.qty < 0 && prior >= 0))") > 0, "local mode uses same rule");
eq(db.indexOf("if (row.qty <= 0) cache.stock") < 0, "old local delete gone");
eq(db.indexOf('sb.rpc("fn_apply_delta"') >= 0, "cloud still uses fn_apply_delta");
// simulate the rule
function rule(prior, d) { const exists = prior !== null; const p = exists ? prior : 0; const n = p + d; const del = n === 0 || (n < 0 && (!exists || p >= 0)); return del ? null : n; }
eq(rule(-500, 144) === -356, "negative offset + return kept");
eq(rule(-400, 400) === null, "offset to zero deleted");
eq(rule(100, -150) === null, "positive picked below zero deleted");
eq(rule(null, -10) === null, "new negative not created");
eq(rule(10, 5) === 15, "positive add");
eq(read("build-id.txt").trim() === "smackin-inv-v342", "build id v338");
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("check-apply-delta-keep-negative: all passed");
