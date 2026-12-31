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
// push reminders
ok(/permission denied/.test((await as(A, 'select * from public.reminder_sends')).error || ''), 'the reminder log is only for the server');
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
// small groups: A leads, B and C join; D is an outsider
await db.exec('reset role');
const gid = (await as(A, `select public.create_group('Youth group', 'Ann') as id`)).rows?.[0]?.id;
ok(!!gid, 'A creates a group');
const joinCode = (await as(A, `select join_code from public.groups where id = $1`, [gid])).rows?.[0]?.join_code;
ok(/^[0-9A-F]{12}$/.test(joinCode || ''), 'members see the join code');
ok((await as(D, `select * from public.groups`)).rows?.length === 0, 'outsider cannot list groups');
const gpeek = (await as(B, `select * from public.peek_group($1)`, [joinCode.toLowerCase()])).rows?.[0];
ok(gpeek?.name === 'Youth group' && gpeek.members === 1 && gpeek.status === 'ok', 'peek shows name and size', JSON.stringify(gpeek));
ok(!(await as(B, `select public.join_group($1, 'Ben')`, [joinCode])).error, 'B joins with the code');
ok(/already in this group/.test((await as(B, `select public.join_group($1, 'Ben')`, [joinCode])).error || ''), 'cannot join twice');
ok(!(await as(C, `select public.join_group($1, 'Cy')`, [joinCode])).error, 'C joins');
ok((await as(B, `select display_name from public.group_members where group_id = $1`, [gid])).rows?.length === 3, 'members see each other');
ok((await as(D, `select * from public.group_members`)).rows?.length === 0, 'outsider sees no members');
ok(/permission denied/.test((await as(B, `insert into public.group_members (group_id, user_id) values ($1, $2)`, [gid, D])).error || ''), 'cannot add members directly');
ok((await as(B, `update public.groups set name = 'Mine' where id = $1 returning id`, [gid])).rows?.length === 0, 'member cannot rename the group');
await as(B, `insert into public.daily_status (user_id, day, done_count) values ($1, '2026-12-20', 3)`, [B]);
await as(C, `insert into public.daily_status (user_id, day, done_count) values ($1, '2026-12-20', 1)`, [C]);
const today = (await as(C, `select * from public.group_today($1, '2026-12-20')`, [gid])).rows?.[0];
ok(today?.members === 3 && today.finished === 1, 'group sees a count of who finished', JSON.stringify(today));
ok((await as(D, `select * from public.group_today($1, '2026-12-20')`, [gid])).rows?.length === 0, 'outsider gets no group count');
ok((await as(C, `select * from public.daily_status where user_id = $1`, [B])).rows?.length === 0, 'group members cannot read each other’s scores');
// shared prayer requests
const gpr = await as(B, `insert into public.shared_prayers (owner, owner_name, group_id, body) values ($1, 'Ben', $2, 'Exam on Friday') returning id`, [B, gid]); const gp = gpr.rows?.[0]?.id;
ok(!!gp, 'B shares a request with the group');
ok((await as(C, `select body from public.shared_prayers where id = $1`, [gp])).rows?.[0]?.body === 'Exam on Friday', 'group member reads it');
ok((await as(D, `select * from public.shared_prayers where id = $1`, [gp])).rows?.length === 0, 'outsider cannot read it');
ok(/row-level security/.test((await as(D, `insert into public.shared_prayers (owner, group_id, body) values ($1, $2, 'x')`, [D, gid])).error || ''), 'outsider cannot post to the group');
ok(/row-level security/.test((await as(C, `insert into public.shared_prayers (owner, body) values ($1, 'x')`, [B])).error || ''), 'cannot post as someone else');
ok(!(await as(C, `insert into public.prayer_support (prayer_id, user_id) values ($1, $2)`, [gp, C])).error, 'C taps praying');
ok(/row-level security/.test((await as(B, `insert into public.prayer_support (prayer_id, user_id) values ($1, $2)`, [gp, B])).error || ''), 'cannot pray-tap your own request');
ok(/row-level security/.test((await as(D, `insert into public.prayer_support (prayer_id, user_id) values ($1, $2)`, [gp, D])).error || ''), 'outsider cannot pray-tap');
ok((await as(B, `select user_id from public.prayer_support where prayer_id = $1`, [gp])).rows?.length === 1, 'owner sees who is praying');
ok((await as(C, `update public.shared_prayers set answered = true where id = $1 returning id`, [gp])).rows?.length === 0, 'only the owner marks it answered');
ok((await as(B, `update public.shared_prayers set answered = true where id = $1 returning id`, [gp])).rows?.length === 1, 'owner marks it answered');
ok(/permission denied/.test((await as(B, `update public.shared_prayers set body = 'changed' where id = $1`, [gp])).error || ''), 'body cannot be edited after sharing');
// partner requests: A and C are partners; D is A's partner too; B is not (ended earlier)
const pp = (await as(A, `insert into public.shared_prayers (owner, owner_name, body) values ($1, 'Ann', 'My mom’s surgery') returning id`, [A])).rows?.[0]?.id;
ok((await as(C, `select * from public.shared_prayers where id = $1`, [pp])).rows?.length === 1, 'partner reads a partner request');
ok((await as(B, `select * from public.shared_prayers where id = $1`, [pp])).rows?.length === 0, 'ex-partner and group member cannot read a partner-only request');
for (let i = 0; i < 9; i += 1) await as(A, `insert into public.shared_prayers (owner, body) values ($1, 'r')`, [A]);
ok(/row-level security/.test((await as(A, `insert into public.shared_prayers (owner, body) values ($1, 'one too many')`, [A])).error || ''), 'at most 10 open shared requests');
// leader tools and safety
ok((await as(A, `update public.groups set note = 'Read James 1 this week' where id = $1 returning id`, [gid])).rows?.length === 1, 'leader posts a group note');
ok((await as(B, `update public.groups set note = 'spam' where id = $1 returning id`, [gid])).rows?.length === 0, 'member cannot change the group note');
const cp = (await as(C, `insert into public.shared_prayers (owner, owner_name, group_id, body) values ($1, 'Cy', $2, 'something unkind') returning id`, [C, gid])).rows?.[0]?.id;
ok((await as(B, `delete from public.shared_prayers where id = $1 returning id`, [cp])).rows?.length === 0, 'member cannot delete another member’s request');
ok(!(await as(B, `insert into public.content_reports (kind, target, group_id, reason) values ('prayer', $1, $2, 'unkind')`, [cp, gid])).error, 'member can report a request');
ok(/permission denied/.test((await as(B, `select * from public.content_reports`)).error || ''), 'reports are not readable through the API');
ok((await as(A, `delete from public.shared_prayers where id = $1 returning id`, [cp])).rows?.length === 1, 'leader removes a request from the group');
ok(/row-level security/.test((await as(B, `insert into public.content_reports (reporter, kind, target) values ($1, 'member', 'x')`, [C])).error || ''), 'cannot file a report as someone else');
for (let i = 0; i < 25; i += 1) await as(E, `select * from public.peek_group('ZZZZZZZZZZZZ')`);
ok(/Too many codes/.test((await as(E, `select * from public.peek_group($1)`, [joinCode])).error || ''), 'code guessing is throttled');
const quota = [];
for (let i = 0; i < 3; i += 1) quota.push((await as(D, `select public.use_ai_quota(2) as ok`)).rows?.[0]?.ok);
ok(quota.join() === 'true,true,false', 'AI quota is counted in the database', quota.join());
ok(/permission denied/.test((await as(D, `select * from public.ai_usage`)).error || ''), 'AI usage is not readable');
const daily = [];
for (let i = 0; i < 3; i += 1) daily.push((await as(E, `select public.use_ai_quota(30, 2) as ok`)).rows?.[0]?.ok);
ok(daily.join() === 'true,true,false', 'AI daily cap is counted in the database', daily.join());
await db.exec(`update public.ai_usage set hour = hour - interval '3 hours' where user_id = '${E}'`);
ok((await as(E, `select public.use_ai_quota(30, 2) as ok`)).rows?.[0]?.ok === false, 'daily cap holds across hours');
// leaving
ok(/row-level security|0/.test(String((await as(A, `delete from public.group_members where user_id = $1 and group_id = $2 returning user_id`, [A, gid])).rows?.length ?? 'err')), 'leader cannot leave (ends the group instead)');
ok((await as(C, `delete from public.group_members where user_id = $1 and group_id = $2 returning user_id`, [C, gid])).rows?.length === 1, 'C leaves');
ok((await as(C, `select * from public.shared_prayers where id = $1`, [gp])).rows?.length === 0, 'after leaving, C no longer reads group requests');
ok((await as(B, `delete from public.group_members where user_id = $1 and group_id = $2 returning user_id`, [A, gid])).rows?.length === 0, 'member cannot remove the leader');
const newCode = (await as(A, `select public.new_group_code($1) as code`, [gid])).rows?.[0]?.code;
ok(newCode && newCode !== joinCode && /only the group leader/i.test((await as(B, `select public.new_group_code($1)`, [gid])).error || ''), 'leader can reset the code, members cannot');
ok((await as(A, `delete from public.groups where id = $1 returning id`, [gid])).rows?.length === 1, 'leader ends the group');
ok((await as(B, `select * from public.shared_prayers where id = $1`, [gp])).rows?.length === 1 ? false : true, 'ending a group removes its requests');
// shared quizzes: only by code, owner can delete, at most 20, reportable
const quizQs = JSON.stringify([{ q: 'Moles in 36 g H2O?', choices: ['1', '2', '3', '4'], answer: 1 }]);
const qcode = (await as(A, `select public.share_quiz('Moles quiz', 'Chem', $1::jsonb) as code`, [quizQs])).rows?.[0]?.code;
ok(/^[0-9A-F]{12}$/.test(qcode || ''), 'share a quiz: 12-character code', qcode);
ok(/permission denied/.test((await as(B, `select questions from public.shared_quizzes`)).error || ''), 'quiz questions are not readable from the table');
ok((await as(B, `select code from public.shared_quizzes`)).rows?.length === 0, 'others cannot list your shared quizzes');
ok((await as(A, `select code from public.shared_quizzes`)).rows?.length === 1, 'you can list your own shares');
const opened = (await as(B, `select * from public.open_shared_quiz($1)`, [qcode.toLowerCase()])).rows?.[0];
ok(opened?.title === 'Moles quiz' && opened.questions?.[0]?.answer === 1 && opened.mine === false, 'a friend opens it with the code', JSON.stringify(opened));
ok((await as(B, `delete from public.shared_quizzes where code = $1 returning code`, [qcode])).rows?.length === 0, 'a friend cannot delete it');
ok(!(await as(B, `insert into public.content_reports (kind, target, reason) values ('quiz', $1, 'wrong answers')`, [qcode])).error, 'a shared quiz can be reported');
ok(/check constraint|violates/.test((await as(A, `select public.share_quiz('Big', 'Chem', $1::jsonb)`, [JSON.stringify(Array.from({ length: 41 }, () => ({ q: 'x', choices: ['a', 'b', 'c', 'd'], answer: 0 })))])).error || ''), 'at most 40 questions');
for (let i = 0; i < 19; i += 1) await as(A, `select public.share_quiz('Q', 'Chem', $1::jsonb)`, [quizQs]);
ok(/20 shared quizzes/.test((await as(A, `select public.share_quiz('one more', 'Chem', $1::jsonb)`, [quizQs])).error || ''), 'at most 20 shares each');
ok((await as(A, `delete from public.shared_quizzes where code = $1 returning code`, [qcode])).rows?.length === 1, 'the owner deletes a share');
await db.exec(`reset role; update public.shared_quizzes set expires_at = now() - interval '1 minute'`);
const anyCode = (await db.query(`select code from public.shared_quizzes limit 1`)).rows[0].code;
ok((await as(B, `select * from public.open_shared_quiz($1)`, [anyCode])).rows?.length === 0, 'expired shares cannot be opened');
ok(/permission denied/.test((await db.exec(`set role anon`).then(() => db.query(`select public.share_quiz('x','y','[]'::jsonb)`)).then(() => '', e => e.message).finally(() => db.exec('reset role')))), 'signed-out visitors cannot share');
// 👎 feedback: your own rows only, at most 200
{ const r = await as(A, `insert into public.ai_feedback (user_id, kind, question, answer) values ($1, 'tutor', 'what is a mole', 'a small animal')`, [A]); ok(!r.error, 'save a bad answer', r.error); }
ok(/row-level security/.test((await as(B, `insert into public.ai_feedback (user_id, kind, answer) values ($1, 'tutor', 'x')`, [A])).error || ''), 'cannot save feedback as someone else');
ok((await as(B, `select * from public.ai_feedback`)).rows?.length === 0, 'others cannot read your feedback');
ok((await as(A, `select * from public.ai_feedback`)).rows?.length === 1, 'you can read your own feedback');
ok((await as(B, `delete from public.ai_feedback returning id`)).rows?.length === 0, 'others cannot delete your feedback');
for (let i = 0; i < 199; i += 1) await as(A, `insert into public.ai_feedback (user_id, answer) values ($1, 'x')`, [A]);
ok(/up to 200/.test((await as(A, `insert into public.ai_feedback (user_id, answer) values ($1, 'x')`, [A])).error || ''), 'at most 200 feedback rows each');
// Every table the API can reach must have row level security on, so a new table can't ship open.
// private calendar link
const feed = (await as(A, `select public.calendar_feed_token() as t`)).rows?.[0]?.t;
ok(/^[a-f0-9]{48}$/.test(feed || ''), 'calendar link code made');
ok((await as(A, `select public.calendar_feed_token() as t`)).rows?.[0]?.t === feed, 'the same code comes back');
const fresh = (await as(A, `select public.calendar_feed_token(true) as t`)).rows?.[0]?.t;
ok(fresh && fresh !== feed, 'a new code replaces the old one');
ok((await as(B, `select * from public.calendar_feeds`)).rows?.length === 0, 'nobody else sees your calendar link');
ok(/permission denied/.test((await as(B, `select * from public.calendar_feed_events($1)`, [fresh])).error || ''), 'only the server reads a calendar feed');
await db.exec(`insert into public.calendar_events (user_id, event_id, event_date, title, event_type, data) values ('${A}', 'e1', '2027-03-10', 'Chem test', 'study', '{"id":"e1","date":"2027-03-10","time":"08:00","title":"Chem test"}')`);
ok((await db.query(`select title from public.calendar_feed_events($1)`, [fresh])).rows?.[0]?.title === 'Chem test', 'the feed has your events');
ok((await db.query(`select * from public.calendar_feed_events($1)`, [feed])).rows.length === 0, 'an old code shows nothing');
ok(!(await as(A, `delete from public.calendar_feeds where user_id = $1`, [A])).error && (await db.query(`select * from public.calendar_feed_events($1)`, [fresh])).rows.length === 0, 'turning the link off stops it');
// ---- blocking and words that aren't allowed ----
{
  const { BAD_WORDS, hasBadWords } = await import('../js/clean-words.js');
  ok(schema.includes(`~ '${BAD_WORDS.replaceAll('\\b', '\\y')}'`), 'the database and the app use the same word list');
  const bad = ['what the fuck', 'FUCKING hell', 'f.u.c.k', 'f*ck this', 'sh1t', 'bullshit', 'b1tch', 'you n1gger', 'niggas', 'kys', 'go kill yourself', 'Fu\u0301ck', 'a$$hole', 'send nudes'];
  const fine = ['Pray for my exam on Friday', 'My family in Nigeria and Niger', 'help me quit porn', 'I was assaulted, please pray', 'the ass and the ox', 'He was hit by a car', 'It’s hit me hard', 'Scunthorpe', 'class assignment', 'snigger', 'niggardly', 'shiitake', 'Matthew 5:22 hell', 'cocktail', 'spice', 'Dick Van Dyke', 'I want to stop hurting myself', 'thank God!!! 100%', 'pray I pass 3 tests @ 7:15', 'f u n c k', 'Shitake mushrooms', 'Uncle Fagan', ''];
  for (const [list, want] of [[bad, true], [fine, false]]) for (const text of list) {
    const here = (await db.query('select public.has_bad_words($1) as bad', [text])).rows[0].bad;
    ok(here === want && hasBadWords(text) === want, `${want ? 'stopped' : 'allowed'}: ${JSON.stringify(text)}`, `database ${here}, app ${hasBadWords(text)}`);
  }
  await db.exec(`reset role; delete from public.partnerships; delete from public.group_members; delete from public.groups; delete from public.shared_prayers; delete from public.blocked_people; delete from public.daily_status; delete from public.cheers;
    insert into public.partnerships (user_a, user_b, name_a, name_b) values ('${A}', '${B}', 'Ann', 'fuck you');`);
  ok((await db.query('select name_b from public.partnerships')).rows[0].name_b === '', 'a bad display name is left blank');
  const share = (who, body, group = null) => as(who, 'insert into public.shared_prayers (owner, owner_name, body, group_id) values ($1, $2, $3, $4)', [who, 'N', body, group]);
  const sees = async who => (await as(who, 'select owner from public.shared_prayers')).rows.map(row => row.owner);
  ok(/not allowed/.test((await share(A, 'pray for this shit')).error || ''), 'a request with a bad word is refused by the database');
  ok(!(await share(A, 'Pray for my exam')).error && !(await share(B, 'Pray for my dad')).error, 'ordinary requests go through');
  await as(A, `insert into public.daily_status (user_id, day, done_count) values ($1, '2026-12-27', 2)`, [A]);
  ok((await sees(A)).includes(B) && (await sees(B)).includes(A), 'partners see each other before blocking');
  ok(!(await as(A, 'insert into public.blocked_people (blocked) values ($1)', [B])).error, 'you can block someone');
  ok(!(await sees(A)).includes(B) && !(await sees(B)).includes(A), 'after blocking, neither sees the other’s requests');
  ok((await as(B, 'select * from public.daily_status where user_id = $1', [A])).rows.length === 0, 'or their score');
  ok(/row-level security/.test((await as(B, `insert into public.cheers (from_user, to_user, kind, day) values ($1, $2, 'pray', '2026-12-27')`, [B, A])).error || ''), 'and a blocked person can’t send cheers');
  ok((await as(B, 'select * from public.blocked_people')).rows.length === 0, 'the other person can’t see that they’re blocked');
  ok(/permission denied/.test((await as(B, 'select public.blocked_between($1, $2)', [A, B])).error || ''), 'or ask the database');
  ok(/row-level security/.test((await as(B, 'insert into public.blocked_people (owner, blocked) values ($1, $2)', [A, C])).error || ''), 'nobody can block on someone else’s behalf');
  ok(/check constraint/.test((await as(A, 'insert into public.blocked_people (blocked) values ($1)', [A])).error || ''), 'you can’t block yourself');
  // Groups: members who blocked each other don't see each other; the leader still sees all.
  ok(/not allowed/.test((await as(C, `select public.create_group('Bitches', 'Cy')`)).error || ''), 'a group name with a bad word is refused');
  const g = (await as(C, `select public.create_group('Youth', 'Cy') as id`)).rows[0].id;
  await db.exec(`insert into public.group_members (group_id, user_id, display_name) values ('${g}', '${A}', 'Ann'), ('${g}', '${B}', 'Ben')`);
  ok(!(await share(B, 'For my group', g)).error, 'a member shares with the group');
  await as(B, 'insert into public.blocked_people (blocked) values ($1)', [C]);
  ok((await sees(C)).includes(B), 'a leader still sees requests from someone who blocked them');
  ok(!(await sees(A)).includes(B), 'a member who blocked them doesn’t');
  ok(/not allowed/.test((await as(C, `update public.groups set note = 'shit' where id = $1`, [g])).error || ''), 'a group note with a bad word is refused');
  await as(A, 'delete from public.blocked_people where owner = $1', [A]);
  ok((await sees(A)).includes(B), 'unblocking brings them back');
  const part = schema.slice(schema.indexOf('-- ===== Blocking and words'));
  let twice = ''; try { await db.exec(part); await db.exec(schema); } catch (error) { twice = error.message; }
  ok(!twice, 'the new part runs by itself and again', twice);
}
// Problem reports: each sender gets 5 an hour, so one person can't block everyone else's.
{
  const send = async (ip, uid = '') => {
    await db.exec(`reset role; select set_config('request.uid', '${uid}', false); select set_config('request.headers', '${JSON.stringify({ 'x-forwarded-for': `${ip}, 10.0.0.1` })}', false); set role ${uid ? 'authenticated' : 'anon'};`);
    try { await db.query(`insert into public.problem_reports (message) values ('it broke')`); return ''; } catch (error) { return error.message; } finally { await db.exec(`reset role; select set_config('request.headers', '', false)`); }
  };
  await db.exec('delete from public.report_throttle');
  const five = []; for (let i = 0; i < 5; i++) five.push(await send('203.0.113.9'));
  ok(five.every(error => !error), 'a visitor can send 5 reports', five.join(' | '));
  ok(/try again in an hour/.test(await send('203.0.113.9')), 'the 6th in an hour is refused, kindly');
  ok(!(await send('198.51.100.4')), 'someone else can still send theirs');
  ok(!(await send('203.0.113.9', A)), 'and a signed-in person counts as themselves, not their network');
  ok(!(await db.query(`select sender from public.report_throttle`)).rows.some(row => /203\.0\.113/.test(row.sender)), 'the network address is never kept as it is');
  ok(/permission denied/.test((await as(A, `select * from public.report_throttle`)).error || ''), 'nobody can read who sent what');
}
// Sync marks: one number per account that moves whenever its synced rows change.
{
  const mark = async uid => Number((await as(uid, `select version from public.sync_marks where user_id = $1`, [uid])).rows?.[0]?.version || 0);
  const m0 = await mark(D);
  ok(!(await as(D, `insert into public.habit_logs (user_id, habit_id, log_date, status) select $1, 'h' || n, '2026-12-01', 'yes' from generate_series(1, 300) n`, [D])).error, 'a big upload works');
  const m1 = await mark(D);
  ok(m1 === m0 + 1, 'one upload of 300 rows moves the mark once, not 300 times', `${m0} → ${m1}`);
  await as(D, `update public.habit_logs set note = 'x' where user_id = $1 and habit_id = 'h1'`, [D]);
  const m2 = await mark(D);
  ok(m2 > m1, 'a change moves it', `${m1} → ${m2}`);
  await as(D, `delete from public.habit_logs where user_id = $1 and habit_id = 'h2'`, [D]);
  ok(await mark(D) > m2, 'a delete moves it');
  const before = await mark(D);
  await as(D, `update public.habit_logs set note = 'y' where user_id = $1 and habit_id = 'nothing-here'`, [D]);
  ok(await mark(D) === before, 'a change that touches nothing leaves it');
  ok((await as(E, `select * from public.sync_marks where user_id = $1`, [D])).rows?.length === 0, 'nobody else can read it');
  ok(/permission denied/.test((await as(D, `update public.sync_marks set version = 1 where user_id = $1`, [D])).error || ''), 'it can’t be set by hand');
  ok(/permission denied/.test((await as(D, `insert into public.sync_marks (user_id) values ($1)`, [D])).error || ''), 'or made by hand');
  await db.exec(`reset role; delete from auth.users where id = '${D}'`).catch(error => ok(false, 'deleting an account still works', error.message));
  ok((await db.query(`select count(*)::int as n from public.sync_marks where user_id = $1`, [D])).rows[0].n === 0, 'deleting an account still works, mark and all');
}
const open = (await db.query(`select tablename from pg_tables where schemaname = 'public' and not rowsecurity`)).rows.map(row => row.tablename);
ok(open.length === 0, 'row level security is on for every public table', open.join(', '));
const anonGrants = (await db.query(`select distinct table_name from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public' and privilege_type in ('INSERT','UPDATE','DELETE')`)).rows.map(row => row.table_name).filter(name => name !== 'problem_reports'); // guests may file a problem report (rate-limited)
ok(anonGrants.length === 0, 'signed-out visitors cannot write to any table', anonGrants.join(', '));
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
