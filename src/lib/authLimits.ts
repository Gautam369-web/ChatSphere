// Per-process backstop. Multi-instance deployments also need shared edge limits.
const attempts = new Map<string, { until: number; count: number }>();

export function limited(action: string, identity: string, max: number, now = Date.now()) {
  const key = action + ":" + identity;
  const entry = attempts.get(key);
  if (entry && entry.until > now) return ++entry.count > max;
  // Entries are ordered by start time. Stop at the first active window.
  if (entry) attempts.delete(key);
  for (const [id, bucket] of attempts) {
    if (bucket.until > now) break;
    attempts.delete(id);
  }
  if (attempts.size >= 10000) return true;
  attempts.set(key, { until: now + 60000, count: 1 });
  return false;
}
