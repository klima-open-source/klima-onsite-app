-- A blocker's reason for what an SST asks to correct: «Seguridad y salud en el trabajo» (§3.9.1, TS.2).
--
-- Alone in its file, on purpose. A value added to an enum cannot be used in the transaction that adds it
-- ("unsafe use of new enum value"), and each migration runs in its own transaction: whatever reads
-- 'seguridad_trabajo' (the board, the extraction of the safety report) is in the next migration,
-- 20261202080000_safety_store_reports, applied after this one has committed. Never both in one transaction.
--
-- Additive: no existing value changes, and nothing written so far is touched. Its first statement sets
-- `lock_timeout` for the transaction (`begin; <this file>; commit;`); outside one, as the local test runs
-- it, that statement only warns.

set local lock_timeout = '3s';

alter type public.variance_reason add value if not exists 'seguridad_trabajo';
