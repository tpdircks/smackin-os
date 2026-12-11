# Brian ERP / SQF UI (v353)

UI on top of schema that is already in project `otwjxqhhwljwfyqbfuxz`. No new tables, no migrations, no edge-function deploy. `supabase/functions/os-viewer` is Brian's gateway and is not changed here. See `docs/erp-reader.md` for the later allowlist note.

Cache: `smackin-inv-v353`.

## What the screens do

### HOLD Log (`receiving-sop.js`)

WHSE_FORM_3.0 rows show location and Quality sign-off. Held rows have a location field. The list is RECEIVING, QUARANTINE, QA-HOLD, ST-01 through ST-08, WIP, PACKOUT, and CAGE. A save writes `hold_log.location` and reads the row back with `cache: "no-store"`.

Quality sign-off is a button on rows whose status is not `held`. `role-tabs.js` does not name a Quality role, so the person types the name. That typed name is stored in `qa_signoff_by`, and `qa_signoff_at` is the time they tapped. Nothing is signed automatically.

Filter chips: Needs sign-off (disposition set, `qa_signoff_at` empty) and Open > 14 days. There is no bulk close.

New holds from a known rack pass `location`: stock holds in `db.js` use the hold location, and a COA hold uses `QA-HOLD`. A dock receipt and a shipping-lane hold leave location empty when the rack is not known.

`updated_at` is not sent on hold updates. The database trigger owns it.

### Pallet lot and best-by (`pallet-lots.js`, `db.js`)

The Daily Production pallet table shows Lot and Best-by. A derived lot (`lot_derived` true) is grey with a "from day" tag. A typed lot is normal text. The add form has optional Lot and Best-by fields. `DB.addProdPallet` stores a typed lot with `lot_derived` false and leaves both null when blank. An inline save updates only `lot`, `best_by`, and `lot_derived` false.

Best-by is never filled in. If `kv_status` `fg_shelf_life` parses through the reader in `fg-lots.js`, a hint can be tapped into the field. That key is not set, so there is no hint until someone confirms a rule.

`fg-lots.js` and `trace.js` are unchanged. `data-health.js` and `daily-metrics.js` still read their own pallet columns.

### Retail loads (`outbound-release.js`, `db.js`, `shipping-lanes.js`)

A RELEASED Trailer Release also writes one `shipping_log` row: `ship_type` retail, ship day, customer, PO, BOL (the new BOL field, or PRO / BOL if BOL is blank), pallet count, carrier, seal, lane (`xpo`, `wwex`, or `other`), comma-joined lots, a flavor and cases summary, and the operator name. Status is `Shipped`, which is the word this screen already uses. `entered_by` is that name and does not start with `sync:`.

The same PO, BOL, and ship day updates the row instead of inserting another. If the shipping write fails, the Trailer Release stays saved and the toast is "Release saved. Shipping log write failed." Past orders are not backfilled. ShipStation rows are not written.

Pallet lines (flavor, lot, best-by, cases) are stored in `notes` as `[[PALLETS:{"lines":[...]}]]`. The object wrapper keeps the closing `]]` from swallowing the array bracket, same rule as `[[LANE:{...}]]`. `[[LANE:...]]` and `[[SHIPSYNC:` parsing are unchanged. The tag is not written onto ShipStation rows. Editing a retail row in Shipping Log shows PO, BOL, pallet count, and lot.

### Item class (`item-class.js`)

On the On hand list (`#dashBody`), the module reads `item_class_map` once per session (`item_id`, `code`, `name`, `item_class`, `needs_review`, `on_hand_total`). Chips filter by hiding rows. Each item gets a class badge. Rows with `needs_review` get a review badge and no action.

The count line is item counts from the view (Finished Goods, Packaging, Components, Raw, Retired / Hold). Packaging and Components are not summed, because the units differ. On hand stays on each row.

### Worklists (`worklists.js`)

One nav entry, three tabs.

- RECEIVING put-away lists stock at RECEIVING with qty not zero, sorted by class then name. Destinations come from the app zone list except RETURNS, RETURNS-HOLD, QUARANTINE, QA-HOLD, and RECEIVING. Move calls `DB.move` for the full row qty only when that lot is the only pile, or the unique largest pile, so a different lot is not taken. The stock row is read back with `cache: "no-store"`. A miss shows "Nothing moved."
- Missing best-by lists lot-tracked rows with `expires_on` empty. The default is qty greater than zero. The date is saved with `DB.setRawExpires`. No date is guessed.
- Seasoning lots lists `lot_status` Unverified and Review. Confirm is disabled until a lot is selected, shows how many will change, and needs a second tap plus a typed name. It sets `lot_status` to Available and `review_note` to "Confirmed by <name> <date>" through `DB.updateSeasLot`. Rows that were not selected are not written.

### Shipping log paging (`db.js` `loadShippingLog`)

The recent window is keyset paging: `order ship_date.desc, id.asc`, then `or=(ship_date.lt.X,and(ship_date.eq.X,id.gt.Y))`. The 3000 cap stays. Manual rows and `awaiting_shipment` are still unioned in, still capped at 2000, still read with `readRows`. The select stays `*`. `shipping-sync.js` and `trace-recall.js` are unchanged.

## Database objects used

Already present. Not recreated by this change.

- `hold_log.location`, `hold_log.qa_signoff_by`, `hold_log.qa_signoff_at`
- `production_pallets.lot`, `production_pallets.best_by`, `production_pallets.lot_derived`
- `updated_at` triggers on `receiving_log`, `production_pallets`, and `shipping_log` (the UI does not write `updated_at`)
- `shipping_log` indexes `(ship_date desc, id)` and `(created_at desc, id)`
- `item_class_map` (anon, authenticated, erp_reader)
- `seasoning_lots.lot_status`, `seasoning_lots.review_note`
- `stock.expires_on` through the existing raw-expiration update

`erp_open_qa_holds`, `erp_lot_to_run`, and `erp_stock_count_adjustments` are not read by the app.
