/** Times for a person to read: the wall-clock time of a time zone, never the raw ISO text a record keeps. */

/** The parts of `when` in `zone`, or null when the zone is not one Intl knows. */
function parts(when: Date, zone: string): Record<string, string> | null {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset' });
    return Object.fromEntries(fmt.formatToParts(when).map((p) => [p.type, p.value]));
  } catch { return null; }
}

/** The time zone of this machine (`Africa/Cairo`), or `UTC` when it has none Intl can use. */
export function localZone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return typeof zone === 'string' && parts(new Date(0), zone) !== null ? zone : 'UTC';
}

/** An ISO time as `2026-12-07 17:02` in `zone` (this machine's by default); a text that is not a time comes back as it is. */
export function localTime(iso: string, zone: string = localZone()): string {
  const t = Date.parse(iso);
  const p = Number.isNaN(t) ? null : parts(new Date(t), zone);
  return p === null ? iso : `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** The zone as a reader names it: `Africa/Cairo (GMT+2)` at the time `at`. */
export function zoneName(zone: string = localZone(), at: Date = new Date()): string {
  const offset = parts(at, zone)?.timeZoneName ?? '';
  return offset === '' || offset === zone ? zone : `${zone} (${offset})`;
}
