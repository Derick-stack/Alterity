// Runs supabase/schema.sql in PGlite (Postgres in Node) with a stand-in auth schema, then checks the
// accountability-partner rules as the real Supabase roles. Run: node tests/rls.mjs
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';
const db = new PGlite({ extensions: { pgcrypto } });
let fails = 0;
const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ` — ${x}`)); if (!c) fails++; };
await db.exec(`
  create role anon; create role authenticated;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon;
  grant execute on function auth.uid() to authenticated, anon;
  grant usage on schema public to authenticated, anon;
`);
const schema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
try { await db.exec(schema); ok(true, 'schema.sql runs'); } catch (error) { ok(false, 'schema.sql runs', error.message); process.exit(1); }
const [A, B, C, D, E] = ['a', 'b', 'c', 'd', 'e'].map(ch => `${ch.repeat(8)}-0000-4000-8000-000000000000`);
await db.exec(`insert into auth.users values ${[A, B, C, D, E].map(id => `('${id}')`).join(',')}`);
const as = async (uid, sql, params = []) => {
  await db.exec(`reset role; select set_config('request.uid', '${uid}', false); set role authenticated;`);
  try { return { rows: (await db.query(sql, params)).rows }; } catch (error) { return { error: error.message }; } finally { await db.exec('reset role'); }
};
const code = (await as(A, `select public.create_partner_invite('Ann') as code`)).rows?.[0]?.code;
ok(/^[0-9a-f]{32}$/.test(code || ''), 'invite code created');
ok((await as(B, `select * from public.partner_invites`)).error?.includes('permission denied'), 'invites table not readable directly');
const peek = (await as(B, `select * from public.peek_partner_invite($1)`, [code])).rows?.[0];
ok(peek?.inviter_name === 'Ann' && peek.status === 'ok', 'peek shows inviter name', JSON.stringify(peek));
ok((await as(A, `select * from public.peek_partner_invite($1)`, [code])).rows?.[0]?.status === 'own', 'peek flags own invite');
ok(/own invite/.test((await as(A, `select public.accept_partner_invite($1, 'Ann')`, [code])).error || ''), 'cannot accept own invite');
ok(!!(await as(B, `select public.accept_partner_invite($1, 'Ben') as id`, [code])).rows?.[0]?.id, 'B accepts');
ok(/expired or was already used/.test((await as(C, `select public.accept_partner_invite($1, 'Cy')`, [code])).error || ''), 'invite is one-time');
ok((await as(B, `select name_a, name_b from public.partnerships`)).rows?.[0]?.name_a === 'Ann', 'B sees the partnership');
ok((await as(C, `select * from public.partnerships`)).rows?.length === 0, 'C (stranger) sees no partnerships');
// daily status
ok(!(await as(A, `insert into public.daily_status (user_id, day, done_count, done_areas) values ($1, '2026-12-19', 2, '{faith,focus}')`, [A])).error, 'A publishes own status');
ok(/row-level security/.test((await as(A, `insert into public.daily_status (user_id, day, done_count) values ($1, '2026-12-19', 3)`, [C])).error || ''), 'A cannot write C status');
ok((await as(B, `select done_count from public.daily_status where user_id = $1`, [A])).rows?.[0]?.done_count === 2, 'partner B reads A status');
ok((await as(C, `select * from public.daily_status where user_id = $1`, [A])).rows?.length === 0, 'stranger C cannot read A status');
ok(/check constraint|violates/.test((await as(A, `insert into public.daily_status (user_id, day, done_count) values ($1, '2026-12-18', 7)`, [A])).error || ''), 'done_count limited to 0..3');
// cheers
ok(!(await as(B, `insert into public.cheers (from_user, to_user, kind, day) values ($1, $2, 'pray', '2026-12-19')`, [B, A])).error, 'B cheers A');
ok(/duplicate|unique/.test((await as(B, `insert into public.cheers (from_user, to_user, kind, day) values ($1, $2, 'pray', '2026-12-19')`, [B, A])).error || ''), 'one of each cheer per day');
ok(/row-level security/.test((await as(C, `insert into public.cheers (from_user, to_user, kind, day) values ($1, $2, 'pray', '2026-12-19')`, [C, A])).error || ''), 'stranger cannot cheer');
ok(/row-level security/.test((await as(B, `insert into public.cheers (from_user, to_user, kind, day) values ($1, $2, 'keep', '2026-12-19')`, [A, B])).error || ''), 'cannot send as someone else');
ok((await as(A, `select kind from public.cheers where to_user = $1`, [A])).rows?.length === 1, 'A reads cheers sent to them');
ok((await as(C, `select * from public.cheers`)).rows?.length === 0, 'C reads no cheers');
ok((await as(B, `delete from public.cheers where from_user = $1 returning id`, [B])).rows?.length === 0, 'a sent cheer cannot be deleted and re-sent');
ok(/permission denied/.test((await as(B, `update public.cheers set notified_at = null where from_user = $1`, [B])).error || ''), 'sender cannot reset the notified flag');
// limit of 3
for (const [who, name] of [[C, 'Cy'], [D, 'Di'], [E, 'Ed']]) {
  const c2 = (await as(A, `select public.create_partner_invite('Ann') as code`)).rows?.[0]?.code;
  const r = await as(who, `select public.accept_partner_invite($1, $2) as id`, [c2, name]);
  if (who === E) ok(/3 partners/.test(r.error || '') || /3 partners/.test((await as(A, `select public.create_partner_invite('Ann')`)).error || ''), 'max 3 partners', JSON.stringify(r));
  else if (who === C) ok(!r.error, 'second partner ok', r.error);
}
// ending
ok(!(await as(B, `delete from public.partnerships where user_a = $1 and user_b = $2`, [A, B])).error, 'B ends partnership');
ok((await as(B, `select * from public.daily_status where user_id = $1`, [A])).rows?.length === 0, 'after ending, B no longer reads A status');
// anon
await db.exec(`reset role; select set_config('request.uid', '', false); set role anon;`);
let anonErr = ''; try { await db.query(`select * from public.daily_status`); } catch (error) { anonErr = error.message; }
ok(/permission denied/.test(anonErr), 'anon has no access');
let anonFn = ''; try { await db.query(`select public.create_partner_invite('x')`); } catch (error) { anonFn = error.message; }
ok(/permission denied/.test(anonFn), 'anon cannot create invites');
// problem reports: anyone may add, nobody may read
let anonReport = ''; try { await db.query(`insert into public.problem_reports (message, page) values ('Button did nothing', '/index.html')`); } catch (error) { anonReport = error.message; }
ok(!anonReport, 'guest can send a problem report', anonReport);
let anonRead = ''; try { await db.query(`select * from public.problem_reports`); } catch (error) { anonRead = error.message; }
ok(/permission denied/.test(anonRead), 'guest cannot read problem reports');
let longReport = ''; try { await db.query(`insert into public.problem_reports (message) values (repeat('x', 2001))`); } catch (error) { longReport = error.message; }
ok(/check constraint|violates/.test(longReport), 'problem report length is limited');
ok(/permission denied/.test((await as(A, `select * from public.problem_reports`)).error || ''), 'signed-in user cannot read problem reports');
ok(!(await as(A, `insert into public.problem_reports (message) values ('Sync failed')`)).error, 'signed-in user can send a problem report');
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
