// An in-memory stand-in for the parts of supabase-js that send-reminders uses.
export function createClient() { return globalThis.fakeDb; }
export function makeDb(tables, rpcs) {
  const calls = [];
  const query = table => {
    let rows = () => tables[table] || [];
    const filters = [];
    let action = 'select'; let payload; let range = null; let single = false;
    const apply = () => { let out = rows().filter(row => filters.every(f => f(row))); if (range) out = out.slice(range[0], range[1] + 1); return out; };
    const q = {
      select() { return q; }, order() { return q; }, limit(n) { range = [0, n - 1]; return q; },
      range(a, b) { range = [a, b]; return q; },
      eq(k, v) { filters.push(r => String(r[k]) === String(v)); return q; },
      lt(k, v) { filters.push(r => String(r[k]) < String(v)); return q; },
      in(k, vs) { filters.push(r => vs.map(String).includes(String(r[k]))); return q; },
      maybeSingle() { single = true; return q; },
      insert(row) { action = 'insert'; payload = row; return q; },
      update(row) { action = 'update'; payload = row; return q; },
      delete() { action = 'delete'; return q; },
      then(resolve) {
        calls.push(`${action} ${table}`);
        tables[table] ??= [];
        if (action === 'insert') {
          const dup = table === 'reminder_sends' && tables[table].some(r => r.user_id === payload.user_id && r.event_id === payload.event_id && r.day === payload.day);
          if (dup) return resolve({ error: { message: 'duplicate key' } });
          tables[table].push(payload); return resolve({ error: null });
        }
        if (action === 'update') { apply().forEach(r => Object.assign(r, payload)); return resolve({ error: null }); }
        if (action === 'delete') { const gone = new Set(apply()); tables[table] = tables[table].filter(r => !gone.has(r)); return resolve({ error: null }); }
        const data = apply();
        return resolve({ data: single ? data[0] || null : data, error: null });
      }
    };
    return q;
  };
  return { calls, from: query, rpc: async (name, args) => { calls.push(`rpc ${name}`); return rpcs[name] ? rpcs[name](args) : { data: null, error: { code: 'PGRST202', message: 'not found' } }; } };
}
