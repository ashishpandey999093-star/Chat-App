export function demoSecurity() {
  const counters = new Map();

  return {
    count(key, seconds) {
      const now = Date.now();
      for (const [id, value] of counters) if (value.until <= now) counters.delete(id);
      const entry = counters.get(key) || { count: 0, until: now + seconds * 1000 };
      counters.set(key, entry);
      return ++entry.count;
    },
  };
}
