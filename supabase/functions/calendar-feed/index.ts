// Serves your Alterity calendar as a live feed that Google Calendar, Apple Calendar and Outlook can subscribe to.
// The link carries a long random code (made on the Calendar page); calendar apps can't sign in, so the code is the key.
// It only reads: changes in those apps don't come back. Deploy with: supabase functions deploy calendar-feed --no-verify-jwt
const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
type Row = { event_id: string; title: string; event_type: string; data: Record<string, unknown> };
type Event = { id?: string; date?: string; time?: string; minutes?: number; title?: string; type?: string; reminder?: boolean; skip?: string[]; recurrence?: { frequency?: string; interval?: number; days?: string[]; until?: string; nth?: number[] } };

const escape = (value: unknown) => String(value ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
// Lines longer than 75 bytes are folded, as the calendar format asks.
function fold(line: string) {
  const bytes = new TextEncoder();
  if (bytes.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  for (const char of line) {
    if (bytes.encode(current + char).length > (parts.length ? 74 : 75)) { parts.push(current); current = ''; }
    current += char;
  }
  parts.push(current);
  return parts.join('\r\n ');
}
const weekdayOf = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };

/** The same calendar file as the Calendar page's export (js/calendar-utils.js serializeICS). */
export function toICS(rows: Row[], now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Alterity//Calendar feed//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Alterity', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  for (const row of rows) {
    const event = (row.data || {}) as Event;
    const date = String(event.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(event.time || '')) ? String(event.time) : '';
    const day = date.replaceAll('-', '');
    lines.push('BEGIN:VEVENT', `UID:${escape(row.event_id)}@lassitude`, `DTSTAMP:${stamp}`, time ? `DTSTART:${day}T${time.replace(':', '')}00` : `DTSTART;VALUE=DATE:${day}`);
    if (time && Number(event.minutes) > 0) lines.push(`DURATION:PT${Math.min(1440, Math.round(Number(event.minutes)))}M`);
    lines.push(`SUMMARY:${escape(String(event.title || row.title).slice(0, 200))}`, `CATEGORIES:${escape(event.type || row.event_type || 'custom')}`);
    const repeat = event.recurrence || {};
    const frequency = ['daily', 'weekly', 'monthly', 'yearly'].includes(String(repeat.frequency)) ? String(repeat.frequency) : 'none';
    if (frequency !== 'none') {
      const rule = [`FREQ=${frequency.toUpperCase()}`];
      const interval = Math.round(Number(repeat.interval) || 1);
      if (interval > 1 && interval < 100) rule.push(`INTERVAL=${interval}`);
      const days = (Array.isArray(repeat.days) ? repeat.days : []).filter(code => DAY_CODES.includes(code));
      const nth = (Array.isArray(repeat.nth) ? repeat.nth : []).filter(count => Number.isInteger(count) && count >= 0 && count <= 4);
      if (frequency === 'monthly' && nth.length) rule.push(`BYDAY=${nth.flatMap(count => (days.length ? days : [DAY_CODES[weekdayOf(date)]]).map(code => `${count || -1}${code}`)).join(',')}`);
      else if (days.length && frequency === 'weekly') rule.push(`BYDAY=${days.join(',')}`);
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(repeat.until || ''))) rule.push(`UNTIL=${String(repeat.until).replaceAll('-', '')}${time ? 'T235959' : ''}`);
      lines.push(`RRULE:${rule.join(';')}`);
      for (const key of (Array.isArray(event.skip) ? event.skip : []).filter(item => /^\d{4}-\d{2}-\d{2}$/.test(item))) lines.push(time ? `EXDATE:${key.replaceAll('-', '')}T${time.replace(':', '')}00` : `EXDATE;VALUE=DATE:${key.replaceAll('-', '')}`);
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

export async function handle(request: Request, env: (name: string) => string | undefined = name => Deno.env.get(name)) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  const url = new URL(request.url);
  // ?t=CODE, or …/calendar-feed/CODE.ics (some calendar apps like a file name on the end)
  const code = (url.searchParams.get('t') || url.pathname.split('/').pop() || '').replace(/\.ics$/i, '').toLowerCase();
  if (!/^[a-f0-9]{48}$/.test(code)) return new Response('This calendar link isn’t right. Make a new one on Alterity’s Calendar page.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const projectUrl = env('SUPABASE_URL');
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!projectUrl || !key) return new Response('Not set up', { status: 500 });
  const reply = await fetch(`${projectUrl}/rest/v1/rpc/calendar_feed_events`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_token: code }) });
  if (!reply.ok) return new Response('Try again later', { status: 503, headers: { 'Retry-After': '600' } });
  const rows = await reply.json() as Row[];
  // No events: an empty calendar if the link is live, otherwise say it was turned off (same as a wrong code).
  if (!rows.length) {
    const known = await fetch(`${projectUrl}/rest/v1/calendar_feeds?select=user_id&token=eq.${code}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    if (!known.ok || !(await known.json() as unknown[]).length) return new Response('This calendar link was turned off or replaced. Make a new one on Alterity’s Calendar page.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  return new Response(request.method === 'HEAD' ? null : toICS(rows), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="alterity.ics"', 'Cache-Control': 'private, max-age=900', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' } });
}

Deno.serve(request => handle(request));
