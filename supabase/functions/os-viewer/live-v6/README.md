# os-viewer v6 (live source)

Deployed Dec 11 2026 as os-viewer v6; adds read-only views erp_open_qa_holds, erp_lot_to_run, erp_stock_count_adjustments, item_class_map via SUPABASE_DB_URL with SET LOCAL ROLE erp_reader in a READ ONLY transaction, 15s timeout, column allowlist, bound params, GET only; token is redacted in repo.

This folder records the source that is already live. The function entrypoint stays `supabase/functions/os-viewer/index.js`.
