CREATE INDEX IF NOT EXISTS shared_quota_cycles_observed
  ON shared_quota_cycles(pool_id, model_pool, window_kind, sampled_at_ms DESC, id DESC);

-- Older clients could move a model to a different pool when a snapshot appeared.
-- Keep one complete bucket, preferring an explicit Argon assignment on ties.
DELETE FROM shared_quota_buckets WHERE rowid IN (
  SELECT rowid FROM (
    SELECT rowid, ROW_NUMBER() OVER (
      PARTITION BY pool_id, user_id, device_id, bucket_start_ms, model
      ORDER BY requests DESC, (input_tokens + cache_read_tokens + output_tokens) DESC,
               model_pool = 'argon' DESC, updated_at DESC
    ) AS priority FROM shared_quota_buckets WHERE model LIKE '%argon%'
  ) WHERE priority > 1
);
