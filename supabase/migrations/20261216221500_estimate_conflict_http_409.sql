-- A stale estimate revision is a business conflict, not a retryable
-- PostgreSQL serialization failure. PostgREST 14 retries SQLSTATE 40001
-- indefinitely, exhausting the API connection pool and blocking sign-in.
-- Change only the SQLSTATE in the live definition, preserving RLS, ownership,
-- grants, signature, revision comparison and every other part of the function.
DO $migration$
DECLARE
  v_definition text;
  v_old constant text := 'using errcode = ''40001''';
  v_new constant text := 'using errcode = ''PT409''';
BEGIN
  SELECT pg_get_functiondef('public.estim8r_save_snapshot(uuid,jsonb,bigint)'::regprocedure)
    INTO v_definition;
  IF position(v_new in v_definition) > 0 AND position(v_old in v_definition) = 0 THEN
    RETURN; -- Already applied; safe to rerun.
  END IF;
  IF position('Estimate changed on another device. Reload before saving.' in v_definition) = 0
    OR (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old) <> 1
    OR position(v_new in v_definition) > 0 THEN
    RAISE EXCEPTION 'Unexpected estim8r_save_snapshot definition; review before changing it.';
  END IF;
  EXECUTE replace(v_definition, v_old, v_new);
END
$migration$;
