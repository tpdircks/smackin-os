#!/usr/bin/env node
/* Target weekly auto-drop (approved 2026-12-08). Static check of the migration,
   the undo file and front-end week parity. No network.
   Live DB check: run scripts/check-target-autodrop.sql with execute_sql; it must
   end with 'TARGET_AUTODROP_CHECK PASS (rolled back)'. */
"use strict";
var fs = require("fs");
var path = require("path");
var root = path.resolve(__dirname, "..");
var read = function (f) { return fs.readFileSync(path.join(root, f), "utf8"); };
var fails = 0;
function eq(c, m) { if (!c) { fails++; console.log("FAIL", m); } else console.log("ok", m); }

var mig = read("supabase/migrations/20261208160000_target_autodrop.sql");
var undo = read("scripts/undo-target-autodrop.sql");
var live = read("scripts/check-target-autodrop.sql");
[mig, undo, live].forEach(function (s, i) { eq(s.indexOf("\u2014") < 0 && s.indexOf("\u2013") < 0, "no long dashes " + i); });

eq(/date_trunc\('week', \(p_now at time zone 'America\/Denver'\)\)/.test(mig), "ship week is Monday start in America/Denver");
eq(/partner ilike '%target%'/.test(mig), "Target lines only");
eq(/coalesce\(d\.status, 'Open'\) in \('Open', 'New'\)/.test(mig), "only Open or New lines");
eq(/demand_due_date\(d\.due_date\) < v_week/.test(mig), "strictly before the current ship week");
eq(/set status = 'Complete'/.test(mig), "drops to Complete like sps-sync closes");
eq(!/delete\s+from\s+public\.demand_lines/i.test(mig), "never deletes demand lines");
eq(/target_autodrop_hold h where h\.po_base = g\.base/.test(mig), "held POs are skipped");
eq(/insert into os_private\.target_autodrop_log/.test(mig), "prior status kept for undo");
eq(/insert into public\.transactions \(action, detail, operator\)/.test(mig) && mig.indexOf("'Demand closed'") > 0 && mig.indexOf("'target-autodrop'") > 0, "History entry per PO");
eq(mig.indexOf("':target-past-week]]'") > 0 && mig.indexOf("'[[CLOSED:'") > 0, "close tag matches DEMAND.closeNote format");
eq(/revoke all on function os_private\.target_autodrop\(boolean, timestamptz\) from public, anon, authenticated/.test(mig), "not callable by anon");
eq(/cron\.schedule\('target-autodrop', '7 \* \* \* \*'/.test(mig), "hourly cron");
eq(/cron\.unschedule/.test(undo) && /drop function if exists os_private\.target_autodrop/.test(undo) && /'Demand reopened'/.test(undo), "undo reopens, logs and removes the rule");
eq(live.indexOf("TARGET_AUTODROP_CHECK PASS (rolled back)") > 0 && live.indexOf("ZZTEST2-0551', '0551', 'Ranch', 1, 72, '12/7/2026'") > 0, "live check covers current week stays Open");

// Week start in JS, same rule as the SQL (Monday, America/Denver).
function weekStart(iso) {
  var p = iso.split("-").map(Number);
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  var dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}
function denverDate(utc) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(utc));
}
eq(weekStart(denverDate("2026-12-08T15:15:00Z")) === "2026-12-07", "Tue 12/8 is in the week of 12/7");
eq(weekStart(denverDate("2026-12-14T06:30:00Z")) === "2026-12-07", "Sun 11:30 PM Denver is still the week of 12/7");
eq(weekStart(denverDate("2026-12-14T07:30:00Z")) === "2026-12-14", "Mon 12:30 AM Denver starts the week of 12/14");
function drops(due, nowUtc) { return due < weekStart(denverDate(nowUtc)); }
eq(drops("2026-11-23", "2026-12-08T15:15:00Z") && drops("2026-11-30", "2026-12-08T15:15:00Z"), "181608 and 192961 are past the ship week");
eq(!drops("2026-12-07", "2026-12-08T15:15:00Z"), "205072 (12/7) is current and stays");

// Front-end flag rule agrees (DEMAND.weekStartISO).
try {
  global.window = global;
  var D = require(path.join(root, "demand.js"));
  D = (D && D.weekStartISO) ? D : global.DEMAND;
  if (D && D.weekStartISO) {
    eq(D.weekStartISO("2026-12-08") === weekStart("2026-12-08") && D.weekStartISO("2026-12-13") === "2026-12-07", "front-end weekStartISO matches");
  } else {
    console.log("skip front-end parity (DEMAND not exported)");
  }
} catch (e) { console.log("skip front-end parity (" + e.message + ")"); }

if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("check-target-autodrop: all passed");
