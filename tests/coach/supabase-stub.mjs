// Records quota calls; set globalThis.quota to { daily: true|false|'missing', hourly: true|false } to fake the database.
export const createClient = () => ({
  auth: { getUser: async () => ({ data: { user: { id: 'u' + Math.random() } }, error: null }) },
  rpc: async (name, args) => {
    (globalThis.rpcCalls ??= []).push({ name, args });
    const quota = globalThis.quota;
    if (!quota) throw new Error('no database');
    if ('p_daily' in args) return quota.daily === 'missing' ? { data: null, error: { message: 'function not found' } } : { data: quota.daily, error: null };
    return { data: quota.hourly, error: null };
  }
});
