export const createClient = () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' + Math.random() } }, error: null }) } });
