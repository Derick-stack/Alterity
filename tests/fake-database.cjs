// A stand-in for the online database that behaves like the real one where it matters for sync: at most
// 1,000 rows per request, rows in no set order unless asked, and saved objects handed back with their
// fields rearranged (jsonb sorts them by length, then by letter).
const jsonb = value => Array.isArray(value) ? value.map(jsonb) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).map(key => [key, jsonb(value[key])])) : value;
const PAGE = 1000;
const NOT_FILTERS = ['select', 'on_conflict', 'order', 'limit', 'offset', 'columns'];

// "eq.value" or 'in.(a,"b,c")' → the values that match.
const wanted = value => value.startsWith('in.(') ? [...value.slice(4, -1).matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/g)].map(match => (match[1] ?? match[2]).replace(/\\(.)/g, '$1')) : [value.replace(/^eq\./, '')];

module.exports = function fakeDatabase() {
  const cloud = { db: {}, failWrites: false, log: [], rest }; // log: what was asked, for tests that count requests
  return cloud;
  async function rest(route) {
    const { db } = cloud;
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.replace(/.*\/rest\/v1\//, '');
    const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
    if (table.startsWith('rpc/')) return json([]);
    db[table] ??= [];
    const filters = [...url.searchParams].filter(([key]) => !NOT_FILTERS.includes(key)).map(([key, value]) => [key, wanted(value)]);
    const match = row => filters.every(([key, values]) => values.includes(String(row[key])));
    if (req.method() === 'GET') {
      cloud.log.push({ method: 'GET', table });
      const order = (url.searchParams.get('order') || '').split(',').filter(Boolean).map(part => part.split('.')[0]);
      // No order asked for: not the order it was saved in.
      const rows = db[table].filter(match).map((row, index) => ({ row, spot: (index * 7919) % 104729 }))
        .sort((a, b) => { for (const key of order) { const [x, y] = [String(a.row[key]), String(b.row[key])]; if (x !== y) return x < y ? -1 : 1; } return b.spot - a.spot; }).map(item => item.row);
      const from = Number(url.searchParams.get('offset')) || 0;
      const size = Math.min(PAGE, Number(url.searchParams.get('limit')) || PAGE);
      return json(rows.slice(from, from + size));
    }
    if (req.method() === 'POST') {
      if (cloud.failWrites) return json({ message: 'Service unavailable' }, 503);
      const keys = (url.searchParams.get('on_conflict') || 'user_id').split(',');
      const rows = [].concat(JSON.parse(req.postData() || '[]'));
      cloud.log.push({ method: 'POST', table, rows: rows.length });
      for (const sent of rows) {
        const row = Object.fromEntries(Object.entries(sent).map(([key, value]) => [key, jsonb(value)]));
        const index = db[table].findIndex(existing => keys.every(key => String(existing[key]) === String(row[key])));
        if (index >= 0) db[table][index] = { ...db[table][index], ...row }; else db[table].push(row);
      }
      return route.fulfill({ status: 201, contentType: 'application/json', body: '' });
    }
    if (req.method() === 'DELETE') {
      const kept = db[table].filter(row => !match(row));
      cloud.log.push({ method: 'DELETE', table, removed: db[table].length - kept.length });
      db[table] = kept;
      return route.fulfill({ status: 204, body: '' });
    }
    return json([]);
  }
};
