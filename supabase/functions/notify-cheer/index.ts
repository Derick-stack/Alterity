// Sends a push notification when a partner taps 🙏 💪 or 🎉, so the other person sees it right away.
// The browser calls this after saving the cheer. The function only notifies for a cheer that the
// signed-in sender really saved in the last few minutes and that was not already notified, so it
// cannot be used to send arbitrary notifications. Needs the same VAPID secrets as send-reminders.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';
import webpush from 'npm:web-push@3.6.7';

const allowedOrigins = (Deno.env.get('ALLOWED_ORIGINS') || '').split(',').map(value => value.trim()).filter(Boolean);
const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin'
};
const TEXT: Record<string, string> = { pray: '🙏 is praying for you today', keep: '💪 says keep going', proud: '🎉 is proud of you' };
const FRESH_MS = 5 * 60 * 1000;

Deno.serve(async request => {
  const origin = request.headers.get('origin') || '';
  if (!allowedOrigins.includes(origin)) return new Response('Origin not allowed', { status: 403 });
  const headers = { ...corsHeaders, 'Access-Control-Allow-Origin': origin };
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers });

  const authorization = request.headers.get('authorization') || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) return Response.json({ error: 'Authentication required.' }, { status: 401, headers });
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: 'Invalid request body.' }, { status: 400, headers }); }
  const to = String(body?.to || '');
  const kind = String(body?.kind || '');
  const day = String(body?.day || '');
  if (!/^[0-9a-f-]{36}$/i.test(to) || !TEXT[kind] || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return Response.json({ error: 'Invalid cheer.' }, { status: 400, headers });

  const projectUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY');
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  const subject = Deno.env.get('VAPID_SUBJECT');
  const siteUrl = (Deno.env.get('SITE_URL') || '').replace(/\/$/, '');
  if (!projectUrl || !serviceRoleKey || !publicKey || !privateKey || !subject) return Response.json({ sent: 0, reason: 'not-configured' }, { headers });
  webpush.setVapidDetails(subject, publicKey, privateKey);
  const admin = createClient(projectUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await admin.auth.getUser(token);
  if (authError || !user) return Response.json({ error: 'Session is invalid or expired.' }, { status: 401, headers });

  const { data: link } = await admin.from('partnerships').select('user_a, name_a, name_b')
    .or(`and(user_a.eq.${user.id},user_b.eq.${to}),and(user_a.eq.${to},user_b.eq.${user.id})`).maybeSingle();
  if (!link) return Response.json({ sent: 0, reason: 'not-partners' }, { headers });

  // Claim the cheer: only one notification per saved cheer, and only while it is fresh.
  const since = new Date(Date.now() - FRESH_MS).toISOString();
  const { data: claimed } = await admin.from('cheers').update({ notified_at: new Date().toISOString() })
    .eq('from_user', user.id).eq('to_user', to).eq('kind', kind).eq('day', day)
    .is('notified_at', null).gte('created_at', since).select('id');
  if (!claimed?.length) return Response.json({ sent: 0, reason: 'no-fresh-cheer' }, { headers });
  const name = (link.user_a === user.id ? link.name_a : link.name_b) || 'Your partner';

  const { data: subscriptions } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', to);
  const [emoji, ...rest] = TEXT[kind].split(' ');
  const payload = JSON.stringify({ title: `${emoji} ${name}`, body: `${name} ${rest.join(' ')}`, url: siteUrl ? `${siteUrl}/index.html#partners` : 'index.html#partners', tag: 'cheer' });
  let sent = 0;
  for (const row of subscriptions || []) {
    try {
      await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, payload, { TTL: 86400 });
      sent += 1;
    } catch (pushError) {
      const status = (pushError as { statusCode?: number })?.statusCode;
      if (status === 404 || status === 410) await admin.from('push_subscriptions').delete().eq('id', row.id);
    }
  }
  return Response.json({ sent }, { headers });
});
