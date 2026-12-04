// The captain's log: a dated line for every find, warning and turn of the expedition, newest
// last. The HUD shows the latest lines; the codex and the results screen show all of them.

export function createLog() {
  return { entries: [] };
}

/**
 * Writes one line. tone: 'find' | 'wonder' | 'warn' | 'info' | 'fuel'.
 * rarity colours a find's line (common .. legendary).
 */
export function writeLog(log, day, text, tone = 'info', rarity = null) {
  log.entries.push({ day: Math.floor(day), text, tone, rarity });
  if (log.entries.length > 200) log.entries.shift();
}

export function latestEntries(log, count) {
  return log.entries.slice(-count);
}

export function findsOnly(log) {
  return log.entries.filter((e) => e.tone === 'find' || e.tone === 'wonder');
}
