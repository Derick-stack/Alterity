create extension if not exists pgcrypto;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  avatar text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.habits (
  user_id uuid not null references auth.users(id) on delete cascade,
  habit_id text not null,
  title text not null,
  schedule jsonb not null default '{}'::jsonb,
  archived boolean not null default false,
  sort_order integer not null default 0,
  primary key (user_id, habit_id)
);

create table if not exists public.habit_logs (
  user_id uuid not null references auth.users(id) on delete cascade,
  habit_id text not null,
  log_date date not null,
  status text not null check (status in ('yes', 'no', 'skip')),
  note text not null default '',
  frozen boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, habit_id, log_date)
);

create table if not exists public.workouts (
  user_id uuid not null references auth.users(id) on delete cascade,
  routine_id text not null,
  title text not null,
  schedule_days smallint[] not null default '{}',
  data jsonb not null default '{}'::jsonb,
  primary key (user_id, routine_id)
);

create table if not exists public.workout_sessions (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id text not null,
  session_date date not null,
  data jsonb not null default '{}'::jsonb,
  primary key (user_id, session_id)
);

create table if not exists public.workout_posts (
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id text not null,
  post_date date not null,
  data jsonb not null default '{}'::jsonb,
  primary key (user_id, post_id)
);

create table if not exists public.calendar_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id text not null,
  event_date date not null,
  title text not null,
  event_type text not null,
  event_time time not null default '09:00',
  recurrence jsonb not null default '{}'::jsonb,
  data jsonb not null default '{}'::jsonb,
  primary key (user_id, event_id)
);

create table if not exists public.goals (
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_id text not null,
  title text not null,
  due_date date,
  data jsonb not null default '{}'::jsonb,
  primary key (user_id, entry_id)
);

create table if not exists public.journal_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_id text not null,
  entry_date date,
  kind text not null default 'reflection',
  data jsonb not null default '{}'::jsonb,
  primary key (user_id, entry_id)
);

create table if not exists public.prayer_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_id text not null,
  entry_date date,
  data jsonb not null default '{}'::jsonb,
  primary key (user_id, entry_id)
);

create table if not exists public.prayer_requests (
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_id text not null,
  entry_date date,
  data jsonb not null default '{}'::jsonb,
  primary key (user_id, entry_id)
);

create table if not exists public.scripture_cards (
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id text not null,
  reference text not null,
  due_date date,
  data jsonb not null default '{}'::jsonb,
  primary key (user_id, card_id)
);

create table if not exists public.gratitude_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_id text not null,
  entry_date date,
  data jsonb not null default '{}'::jsonb,
  primary key (user_id, entry_id)
);

create table if not exists public.focus_sessions (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id text not null,
  session_date date not null,
  data jsonb not null default '{}'::jsonb,
  primary key (user_id, session_id)
);

create table if not exists public.focus_tasks (
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id text not null,
  title text not null,
  data jsonb not null default '{}'::jsonb,
  primary key (user_id, task_id)
);

create table if not exists public.focus_garden (
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_id text not null,
  entry_date date not null,
  outcome text not null check (outcome in ('grown', 'withered')),
  data jsonb not null default '{}'::jsonb,
  primary key (user_id, entry_id)
);

create table if not exists public.water_logs (
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  amount integer not null default 0 check (amount >= 0),
  primary key (user_id, log_date)
);

create table if not exists public.prayer_time_logs (
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  minutes integer not null default 0 check (minutes >= 0),
  primary key (user_id, log_date)
);

create table if not exists public.future_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_id text not null,
  kind text not null check (kind in ('milestone', 'vision')),
  data jsonb not null default '{}'::jsonb,
  primary key (user_id, entry_id)
);

alter table public.profiles enable row level security;
alter table public.settings enable row level security;
alter table public.habits enable row level security;
alter table public.habit_logs enable row level security;
alter table public.workouts enable row level security;
alter table public.workout_sessions enable row level security;
alter table public.workout_posts enable row level security;
alter table public.calendar_events enable row level security;
alter table public.goals enable row level security;
alter table public.journal_entries enable row level security;
alter table public.prayer_entries enable row level security;
alter table public.prayer_requests enable row level security;
alter table public.scripture_cards enable row level security;
alter table public.gratitude_entries enable row level security;
alter table public.focus_sessions enable row level security;
alter table public.focus_tasks enable row level security;
alter table public.focus_garden enable row level security;
alter table public.water_logs enable row level security;
alter table public.prayer_time_logs enable row level security;
alter table public.future_items enable row level security;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles', 'settings', 'habits', 'habit_logs', 'workouts', 'workout_sessions', 'workout_posts',
    'calendar_events', 'goals', 'journal_entries', 'prayer_entries', 'prayer_requests', 'scripture_cards',
    'gratitude_entries', 'focus_sessions', 'focus_tasks', 'focus_garden', 'water_logs', 'prayer_time_logs', 'future_items'
  ] loop
    execute format('drop policy if exists owner_all on public.%I', table_name);
    execute format('create policy owner_all on public.%I for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)', table_name);
    execute format('revoke all on public.%I from anon', table_name);
    execute format('grant select, insert, update, delete on public.%I to authenticated', table_name);
  end loop;
end;
$$;

-- Web push reminders: one row per browser/device that turned reminders on.
-- The send-reminders Edge Function reads these with the service role; people can only see their own.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  reminder_time text not null default '18:00' check (reminder_time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  timezone text not null default 'UTC',
  areas text not null default 'faith,fitness,focus',
  last_sent_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists owner_all on public.push_subscriptions;
create policy owner_all on public.push_subscriptions for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- Which calendar reminders the send-reminders function already pushed (one row per event per day),
-- so a reminder is never sent twice. Only the server (service role) reads or writes it.
create table if not exists public.reminder_sends (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id text not null,
  day date not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, event_id, day)
);
alter table public.reminder_sends enable row level security;
revoke all on public.reminder_sends from anon, authenticated;

-- What send-reminders should send right now, worked out in the database, so each run reads only the
-- few people with something due (not every subscription). Server only (service role).
-- Calendar reminders: events with "Remind me" on, whose time today (in the person's own time zone) was
-- within the last p_window_minutes, not already sent. Repeating events are returned when they started on
-- or before that day; the function checks the repeat pattern. Yesterday is looked at too, so 11:58 pm still
-- goes out just after midnight. All-day events (no time) are due at 9 in the morning. Times are only read
-- once they've been checked, so one person's broken event can't stop everyone else's reminders.
create or replace function public.due_event_reminders(p_window_minutes integer default 30, p_now timestamptz default now())
returns table (user_id uuid, event_id text, title text, data jsonb, local_date date)
language sql stable security definer set search_path = public as $$
  with people as (
    select distinct on (s.user_id) s.user_id,
      coalesce((select z.name from pg_timezone_names z where z.name = s.timezone), 'UTC') as zone
    from public.push_subscriptions s
    order by s.user_id, s.updated_at desc
  ), clock as (
    select people.user_id, (p_now at time zone people.zone) as local from people
  )
  select e.user_id, e.event_id, e.title, e.data, days.day
  from public.calendar_events e
  join clock on clock.user_id = e.user_id
  cross join lateral (values (clock.local::date), (clock.local::date - 1)) as days(day)
  cross join lateral (select case
    when e.data->>'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then days.day + (e.data->>'time')::time
    when coalesce(e.data->>'time', '') = '' then days.day + time '09:00'
  end as at) as due
  where e.data->>'reminder' = 'true'
    and e.event_date <= days.day
    -- Monthly and yearly events only say so in the event itself (js/sync.js: serverRecurrence).
    and (e.event_date = days.day or coalesce(e.recurrence->>'frequency', 'none') <> 'none' or coalesce(e.data->'recurrence'->>'frequency', 'none') <> 'none')
    and clock.local >= due.at
    and clock.local - due.at <= make_interval(mins => greatest(1, least(p_window_minutes, 120)))
    and not exists (select 1 from public.reminder_sends r where r.user_id = e.user_id and r.event_id = e.event_id and r.day = days.day)
  limit 20000;
$$;

-- The daily nudge: devices whose reminder time today was within the last p_window_minutes, not yet sent today.
create or replace function public.due_daily_nudges(p_window_minutes integer default 45, p_now timestamptz default now())
returns table (id uuid, user_id uuid, endpoint text, p256dh text, auth text, areas text, local_date date)
language sql stable security definer set search_path = public as $$
  with clock as (
    select s.*, (p_now at time zone coalesce((select z.name from pg_timezone_names z where z.name = s.timezone), 'UTC')) as local
    from public.push_subscriptions s
    where s.areas <> 'none'
  )
  select clock.id, clock.user_id, clock.endpoint, clock.p256dh, clock.auth, clock.areas, clock.local::date
  from clock
  cross join lateral (select case when clock.reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then clock.reminder_time::time end as at) as due
  where clock.local::time >= due.at
    and clock.local::time - due.at <= make_interval(mins => greatest(1, least(p_window_minutes, 120)))
    and (clock.last_sent_date is null or clock.last_sent_date <> clock.local::date)
  limit 20000;
$$;
revoke all on function public.due_event_reminders(integer, timestamptz) from public, anon, authenticated;
revoke all on function public.due_daily_nudges(integer, timestamptz) from public, anon, authenticated;
create index if not exists calendar_events_reminder_idx on public.calendar_events(user_id) where (data->>'reminder') = 'true';

-- Accountability partners (up to 3 per person). Partners see only each other's Daily Three score
-- for a day (done_count, which areas), a shared streak, and one-tap encouragements. Nothing else
-- in either account is readable by the other person.
create table if not exists public.partnerships (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references auth.users(id) on delete cascade,
  user_b uuid not null references auth.users(id) on delete cascade,
  name_a text not null default '' check (char_length(name_a) <= 40),
  name_b text not null default '' check (char_length(name_b) <= 40),
  created_at timestamptz not null default now(),
  check (user_a <> user_b),
  unique (user_a, user_b)
);
create table if not exists public.partner_invites (
  code text primary key,
  inviter uuid not null references auth.users(id) on delete cascade,
  inviter_name text not null default '' check (char_length(inviter_name) <= 40),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at timestamptz
);
create table if not exists public.daily_status (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  done_count smallint not null check (done_count between 0 and 3),
  done_areas text[] not null default '{}' check (cardinality(done_areas) <= 3),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
create table if not exists public.cheers (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('pray', 'keep', 'proud')),
  day date not null,
  created_at timestamptz not null default now(),
  unique (from_user, to_user, kind, day)
);
create index if not exists partnerships_user_b_idx on public.partnerships(user_b);
create index if not exists cheers_to_idx on public.cheers(to_user, day);
-- Set by the notify-cheer function so each cheer sends at most one push notification.
alter table public.cheers add column if not exists notified_at timestamptz;

-- True when the signed-in person and `other` are partners. SECURITY DEFINER so policies can check
-- partnerships without recursing into its own policy.
create or replace function public.is_partner(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.partnerships
    where (user_a = auth.uid() and user_b = other) or (user_b = auth.uid() and user_a = other));
$$;

alter table public.partnerships enable row level security;
alter table public.partner_invites enable row level security;
alter table public.daily_status enable row level security;
alter table public.cheers enable row level security;

drop policy if exists partners_read on public.partnerships;
create policy partners_read on public.partnerships for select to authenticated using (auth.uid() in (user_a, user_b));
drop policy if exists partners_end on public.partnerships;
create policy partners_end on public.partnerships for delete to authenticated using (auth.uid() in (user_a, user_b));
-- partner_invites has no policies: it is reached only through the functions below.

drop policy if exists status_owner on public.daily_status;
create policy status_owner on public.daily_status for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists status_partner_read on public.daily_status;
create policy status_partner_read on public.daily_status for select to authenticated using (public.is_partner(user_id));

drop policy if exists cheers_send on public.cheers;
create policy cheers_send on public.cheers for insert to authenticated with check (from_user = auth.uid() and public.is_partner(to_user));
drop policy if exists cheers_read on public.cheers;
create policy cheers_read on public.cheers for select to authenticated using (auth.uid() in (from_user, to_user));
drop policy if exists cheers_undo on public.cheers;
-- No delete policy: a cheer can't be taken back and re-sent to trigger another notification.

revoke all on public.partnerships, public.partner_invites, public.daily_status, public.cheers from anon;
revoke all on public.partner_invites from authenticated;
grant select, delete on public.partnerships to authenticated;
grant select, insert, update, delete on public.daily_status to authenticated;
grant select, insert, delete on public.cheers to authenticated;

create or replace function public.partner_count(person uuid) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.partnerships where person in (user_a, user_b);
$$;

-- Makes a one-time invite code (valid 7 days). Older unused codes from the same person are dropped.
create or replace function public.create_partner_invite(p_name text) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  new_code text := replace(gen_random_uuid()::text, '-', '');
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if public.partner_count(me) >= 3 then raise exception 'You already have 3 partners.'; end if;
  delete from public.partner_invites where inviter = me and used_at is null;
  insert into public.partner_invites (code, inviter, inviter_name) values (new_code, me, left(coalesce(trim(p_name), ''), 40));
  return new_code;
end;
$$;

-- Who sent this invite, so the recipient can decide. Reveals only the inviter's chosen name.
create or replace function public.peek_partner_invite(p_code text) returns table (inviter_name text, status text)
language sql stable security definer set search_path = public as $$
  select i.inviter_name,
    case when i.used_at is not null then 'used' when i.expires_at < now() then 'expired' when i.inviter = auth.uid() then 'own' else 'ok' end
  from public.partner_invites i where i.code = p_code and auth.uid() is not null;
$$;

create or replace function public.accept_partner_invite(p_code text, p_name text) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  invite public.partner_invites%rowtype;
  new_id uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  select * into invite from public.partner_invites where code = p_code for update;
  if not found or invite.used_at is not null or invite.expires_at < now() then raise exception 'This invite link has expired or was already used.'; end if;
  if invite.inviter = me then raise exception 'That is your own invite link.'; end if;
  if exists (select 1 from public.partnerships where (user_a = invite.inviter and user_b = me) or (user_a = me and user_b = invite.inviter)) then raise exception 'You are already partners.'; end if;
  if public.partner_count(me) >= 3 or public.partner_count(invite.inviter) >= 3 then raise exception 'One of you already has 3 partners.'; end if;
  insert into public.partnerships (user_a, user_b, name_a, name_b) values (invite.inviter, me, invite.inviter_name, left(coalesce(trim(p_name), ''), 40)) returning id into new_id;
  update public.partner_invites set used_at = now() where code = p_code;
  return new_id;
end;
$$;

revoke all on function public.is_partner(uuid), public.partner_count(uuid), public.create_partner_invite(text), public.peek_partner_invite(text), public.accept_partner_invite(text, text) from public, anon;
grant execute on function public.is_partner(uuid), public.create_partner_invite(text), public.peek_partner_invite(text), public.accept_partner_invite(text, text) to authenticated;

-- Problem reports from the "Report a problem" button. Anyone (guests too) can add one; nobody can
-- read them through the API. The project owner reads them in Dashboard → Table Editor.
-- A report holds only what the person typed plus page, browser and recent error messages: no
-- account data, no email, no user id.
create table if not exists public.problem_reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  message text not null check (char_length(message) between 1 and 2000),
  page text not null default '' check (char_length(page) <= 200),
  browser text not null default '' check (char_length(browser) <= 400),
  details jsonb not null default '{}'::jsonb check (octet_length(details::text) <= 6000)
);
alter table public.problem_reports enable row level security;
drop policy if exists reports_add on public.problem_reports;
create policy reports_add on public.problem_reports for insert to anon, authenticated with check (true);
revoke all on public.problem_reports from anon, authenticated;
grant insert on public.problem_reports to anon, authenticated;

-- Small groups (a youth group, a Bible study): up to 40 people who join with a code. Members see
-- each other's display names, how many members finished their Daily Three today (a count, never
-- who), and prayer requests shared with the group. A person can be in up to 3 groups.
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 40),
  join_code text not null unique,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
-- A short note from the leader that every member sees: this week's verse or challenge.
alter table public.groups add column if not exists note text not null default '' check (char_length(note) <= 280);
create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 40),
  role text not null default 'member' check (role in ('leader', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_user_idx on public.group_members(user_id);

-- Prayer requests shared beyond your own device: with your partners (group_id null) or one group.
create table if not exists public.shared_prayers (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  owner_name text not null default '' check (char_length(owner_name) <= 40),
  group_id uuid references public.groups(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 200),
  answered boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists shared_prayers_owner_idx on public.shared_prayers(owner);
create index if not exists shared_prayers_group_idx on public.shared_prayers(group_id);
-- "Praying" taps on a shared request.
create table if not exists public.prayer_support (
  prayer_id uuid not null references public.shared_prayers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (prayer_id, user_id)
);

create or replace function public.in_group(g uuid, person uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = g and user_id = person);
$$;
create or replace function public.is_group_member(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.in_group(g, auth.uid());
$$;
create or replace function public.is_group_leader(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = g and user_id = auth.uid() and role = 'leader');
$$;
-- Who may see a shared request: its owner; their partners (for partner requests); fellow members
-- (for group requests, while the owner is still in the group).
create or replace function public.can_see_prayer(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.shared_prayers s where s.id = p and (
    s.owner = auth.uid()
    or (s.group_id is null and public.is_partner(s.owner))
    or (s.group_id is not null and public.is_group_member(s.group_id) and public.in_group(s.group_id, s.owner))));
$$;
create or replace function public.open_prayer_count() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.shared_prayers where owner = auth.uid() and not answered;
$$;

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.shared_prayers enable row level security;
alter table public.prayer_support enable row level security;

drop policy if exists groups_read on public.groups;
create policy groups_read on public.groups for select to authenticated using (public.is_group_member(id));
drop policy if exists groups_rename on public.groups;
create policy groups_rename on public.groups for update to authenticated using (public.is_group_leader(id)) with check (public.is_group_leader(id));
drop policy if exists groups_delete on public.groups;
create policy groups_delete on public.groups for delete to authenticated using (public.is_group_leader(id));

drop policy if exists members_read on public.group_members;
create policy members_read on public.group_members for select to authenticated using (public.is_group_member(group_id));
-- Leave a group yourself, or (as its leader) remove someone. A leader ends the group instead of leaving it.
drop policy if exists members_leave on public.group_members;
create policy members_leave on public.group_members for delete to authenticated using (role = 'member' and (user_id = auth.uid() or public.is_group_leader(group_id)));

drop policy if exists prayers_read on public.shared_prayers;
create policy prayers_read on public.shared_prayers for select to authenticated using (owner = auth.uid() or public.can_see_prayer(id));
drop policy if exists prayers_add on public.shared_prayers;
create policy prayers_add on public.shared_prayers for insert to authenticated with check (
  owner = auth.uid() and not answered and public.open_prayer_count() < 10
  and (group_id is null or public.is_group_member(group_id)));
drop policy if exists prayers_answer on public.shared_prayers;
create policy prayers_answer on public.shared_prayers for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists prayers_delete on public.shared_prayers;
-- The owner can delete a request; a group's leader can remove any request posted to that group.
create policy prayers_delete on public.shared_prayers for delete to authenticated using (owner = auth.uid() or (group_id is not null and public.is_group_leader(group_id)));

drop policy if exists support_read on public.prayer_support;
create policy support_read on public.prayer_support for select to authenticated using (public.can_see_prayer(prayer_id));
drop policy if exists support_add on public.prayer_support;
create policy support_add on public.prayer_support for insert to authenticated with check (
  user_id = auth.uid() and public.can_see_prayer(prayer_id)
  and not exists (select 1 from public.shared_prayers s where s.id = prayer_id and s.owner = auth.uid()));
drop policy if exists support_undo on public.prayer_support;
create policy support_undo on public.prayer_support for delete to authenticated using (user_id = auth.uid());

revoke all on public.groups, public.group_members, public.shared_prayers, public.prayer_support from anon, authenticated;
grant select, delete on public.groups to authenticated;
grant update (name, note) on public.groups to authenticated;
grant select, delete on public.group_members to authenticated;
grant select, insert, delete on public.shared_prayers to authenticated;
grant update (answered) on public.shared_prayers to authenticated;
grant select, insert, delete on public.prayer_support to authenticated;

create or replace function public.group_count(person uuid) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.group_members where user_id = person;
$$;

-- Starts a group with you as its leader. Returns the new group's id.
create or replace function public.create_group(p_name text, p_display text) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  new_id uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if char_length(trim(coalesce(p_name, ''))) = 0 then raise exception 'Give the group a name.'; end if;
  if public.group_count(me) >= 3 then raise exception 'You are already in 3 groups.'; end if;
  insert into public.groups (name, join_code, created_by)
    values (left(trim(p_name), 40), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)), me) returning id into new_id;
  insert into public.group_members (group_id, user_id, display_name, role) values (new_id, me, left(coalesce(trim(p_display), ''), 40), 'leader');
  return new_id;
end;
$$;

-- Join codes can't be guessed by brute force: each person gets 20 code lookups an hour.
create table if not exists public.code_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists code_attempts_user_idx on public.code_attempts(user_id, at);
alter table public.code_attempts enable row level security;
revoke all on public.code_attempts from anon, authenticated;
create or replace function public.note_code_attempt() returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  delete from public.code_attempts where at < now() - interval '1 day';
  if (select count(*) from public.code_attempts where user_id = auth.uid() and at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many codes tried. Wait an hour, or ask for the invite link.';
  end if;
  insert into public.code_attempts (user_id) values (auth.uid());
end;
$$;
revoke all on function public.note_code_attempt() from public, anon, authenticated;

-- What a join code leads to, so the person can decide. Reveals only the name and size.
drop function if exists public.peek_group(text);
create or replace function public.peek_group(p_code text) returns table (name text, members integer, status text)
language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  perform public.note_code_attempt();
  return query select g.name, (select count(*)::integer from public.group_members m where m.group_id = g.id),
    case when public.in_group(g.id, auth.uid()) then 'member'
      when (select count(*) from public.group_members m where m.group_id = g.id) >= 150 then 'full' else 'ok' end
  from public.groups g where g.join_code = upper(trim(p_code));
end;
$$;

create or replace function public.join_group(p_code text, p_display text) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  target public.groups%rowtype;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  perform public.note_code_attempt();
  select * into target from public.groups where join_code = upper(trim(p_code)) for update;
  if not found then raise exception 'No group has that code.'; end if;
  if public.in_group(target.id, me) then raise exception 'You are already in this group.'; end if;
  if (select count(*) from public.group_members where group_id = target.id) >= 150 then raise exception 'This group is full (150 people).'; end if;
  if public.group_count(me) >= 3 then raise exception 'You are already in 3 groups.'; end if;
  insert into public.group_members (group_id, user_id, display_name) values (target.id, me, left(coalesce(trim(p_display), ''), 40));
  return target.id;
end;
$$;

-- A new code, so an old one that was passed around stops working. Leaders only.
create or replace function public.new_group_code(g uuid) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  code text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
begin
  if not public.is_group_leader(g) then raise exception 'Only the group leader can do that.'; end if;
  update public.groups set join_code = code where id = g;
  return code;
end;
$$;

-- How many members finished their Daily Three on a day: a count only, never who.
create or replace function public.group_today(g uuid, p_day date) returns table (members integer, finished integer)
language sql stable security definer set search_path = public as $$
  select (select count(*)::integer from public.group_members m where m.group_id = g),
    (select count(*)::integer from public.group_members m join public.daily_status d on d.user_id = m.user_id
      where m.group_id = g and d.day = p_day and d.done_count = 3)
  where public.is_group_member(g);
$$;

revoke all on function public.in_group(uuid, uuid), public.is_group_member(uuid), public.is_group_leader(uuid), public.can_see_prayer(uuid), public.open_prayer_count(), public.group_count(uuid), public.create_group(text, text), public.peek_group(text), public.join_group(text, text), public.new_group_code(uuid), public.group_today(uuid, date) from public, anon;
grant execute on function public.is_group_member(uuid), public.is_group_leader(uuid), public.can_see_prayer(uuid), public.open_prayer_count(), public.create_group(text, text), public.peek_group(text), public.join_group(text, text), public.new_group_code(uuid), public.group_today(uuid, date) to authenticated;


-- Reports about another person's shared content (a prayer request, a display name, a group).
-- People can file a report; nobody can read reports through the API. The project owner reviews
-- them in Dashboard → Table Editor and can remove the content or the account.
create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  reporter uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('prayer', 'member', 'group', 'quiz')),
  target text not null check (char_length(target) <= 80),
  group_id uuid references public.groups(id) on delete set null,
  reason text not null default '' check (char_length(reason) <= 500),
  snapshot text not null default '' check (char_length(snapshot) <= 400)
);
alter table public.content_reports enable row level security;
-- Older databases: allow reporting a shared quiz too.
alter table public.content_reports drop constraint if exists content_reports_kind_check;
alter table public.content_reports add constraint content_reports_kind_check check (kind in ('prayer', 'member', 'group', 'quiz'));
drop policy if exists content_reports_add on public.content_reports;
create or replace function public.my_report_count() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.content_reports where reporter = auth.uid() and created_at > now() - interval '1 day';
$$;
revoke all on function public.my_report_count() from public, anon;
grant execute on function public.my_report_count() to authenticated;
create policy content_reports_add on public.content_reports for insert to authenticated with check (
  reporter = auth.uid() and public.my_report_count() < 20);
revoke all on public.content_reports from anon, authenticated;
grant insert on public.content_reports to authenticated;

-- AI coach limits per person per hour, kept in the database so restarts don't reset them.
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  hour timestamptz not null,
  count integer not null default 0,
  primary key (user_id, hour)
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
create or replace function public.use_ai_quota(p_limit integer) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare
  bucket timestamptz := date_trunc('hour', now());
  used integer;
begin
  if auth.uid() is null then return false; end if;
  delete from public.ai_usage where user_id = auth.uid() and hour < bucket - interval '1 day';
  insert into public.ai_usage (user_id, hour, count) values (auth.uid(), bucket, 1)
    on conflict (user_id, hour) do update set count = public.ai_usage.count + 1 returning count into used;
  return used <= greatest(1, least(coalesce(p_limit, 30), 200));
end;
$$;
revoke all on function public.use_ai_quota(integer) from public, anon;
grant execute on function public.use_ai_quota(integer) to authenticated;
-- The same count with a daily cap too, so nobody can run up the AI bill by spreading use over a day.
create or replace function public.use_ai_quota(p_limit integer, p_daily integer) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare
  bucket timestamptz := date_trunc('hour', now());
  used integer;
  today integer;
begin
  if auth.uid() is null then return false; end if;
  delete from public.ai_usage where user_id = auth.uid() and hour < bucket - interval '1 day';
  insert into public.ai_usage (user_id, hour, count) values (auth.uid(), bucket, 1)
    on conflict (user_id, hour) do update set count = public.ai_usage.count + 1 returning count into used;
  select coalesce(sum(count), 0)::integer into today from public.ai_usage
    where user_id = auth.uid() and hour > bucket - interval '24 hours';
  return used <= greatest(1, least(coalesce(p_limit, 30), 200))
    and today <= greatest(1, least(coalesce(p_daily, 150), 1000));
end;
$$;
revoke all on function public.use_ai_quota(integer, integer) from public, anon;
grant execute on function public.use_ai_quota(integer, integer) to authenticated;

-- "Report a problem" can't be used to flood the table, or to block everyone else's reports: each sender gets
-- 5 an hour (a signed-in account, or else a scrambled form of the network address, kept for a day), and the
-- whole app takes at most 500 in any 10 minutes as a backstop.
create table if not exists public.report_throttle (
  sender text not null,
  at timestamptz not null default now()
);
create index if not exists report_throttle_idx on public.report_throttle(sender, at);
alter table public.report_throttle enable row level security;
revoke all on public.report_throttle from anon, authenticated;
create or replace function public.limit_problem_reports() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  headers json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  address text := coalesce(headers->>'cf-connecting-ip', split_part(coalesce(headers->>'x-forwarded-for', ''), ',', 1), '');
  who text := md5('alterity-report:' || coalesce(auth.uid()::text, nullif(trim(address), ''), 'unknown'));
begin
  delete from public.report_throttle where at < now() - interval '1 day';
  if (select count(*) from public.report_throttle where sender = who and at > now() - interval '1 hour') >= 5 then
    raise exception 'You’ve sent a few reports already. Please try again in an hour.';
  end if;
  if (select count(*) from public.problem_reports where created_at > now() - interval '10 minutes') >= 500 then
    raise exception 'Too many reports right now. Please try again later.';
  end if;
  insert into public.report_throttle (sender) values (who);
  return new;
end;
$$;
drop trigger if exists problem_reports_limit on public.problem_reports;
create trigger problem_reports_limit before insert on public.problem_reports for each row execute function public.limit_problem_reports();

-- Shared quizzes: a student shares a practice test with friends by code. Only someone with the code
-- (and signed in) can open it; codes are throttled like group codes; a share expires after 30 days;
-- each person has at most 20 shares; the owner can delete one; anyone who opens it can report it.
create table if not exists public.shared_quizzes (
  code text primary key,
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  deck text not null default 'General' check (char_length(deck) <= 40),
  questions jsonb not null check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 1 and 40 and pg_column_size(questions) <= 60000),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days'
);
create index if not exists shared_quizzes_owner_idx on public.shared_quizzes(owner);
alter table public.shared_quizzes enable row level security;
revoke all on public.shared_quizzes from anon, authenticated;
-- Owners can see and delete their own shares; nobody can list anyone else's.
drop policy if exists shared_quizzes_own on public.shared_quizzes;
create policy shared_quizzes_own on public.shared_quizzes for select to authenticated using (owner = auth.uid());
drop policy if exists shared_quizzes_delete on public.shared_quizzes;
create policy shared_quizzes_delete on public.shared_quizzes for delete to authenticated using (owner = auth.uid());
grant select (code, title, deck, created_at, expires_at), delete on public.shared_quizzes to authenticated;

create or replace function public.share_quiz(p_title text, p_deck text, p_questions jsonb) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  new_code text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
begin
  if me is null then raise exception 'Sign in first.'; end if;
  delete from public.shared_quizzes where expires_at < now();
  if (select count(*) from public.shared_quizzes where owner = me) >= 20 then raise exception 'You have 20 shared quizzes. Delete one first.'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'A quiz needs a title.'; end if;
  insert into public.shared_quizzes (code, owner, title, deck, questions)
    values (new_code, me, left(trim(p_title), 80), left(coalesce(nullif(trim(p_deck), ''), 'General'), 40), p_questions);
  return new_code;
end;
$$;
revoke all on function public.share_quiz(text, text, jsonb) from public, anon;
grant execute on function public.share_quiz(text, text, jsonb) to authenticated;

create or replace function public.open_shared_quiz(p_code text) returns table (title text, deck text, questions jsonb, mine boolean)
language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  perform public.note_code_attempt();
  return query select q.title, q.deck, q.questions, q.owner = auth.uid()
    from public.shared_quizzes q where q.code = upper(trim(p_code)) and q.expires_at > now();
end;
$$;
revoke all on function public.open_shared_quiz(text) from public, anon;
grant execute on function public.open_shared_quiz(text) to authenticated;

-- 👎 on an AI answer: the question and the bad answer, so the tutor's prompts can be fixed. Each
-- person can add (up to 200), read and delete only their own; the app's maker reads them with the
-- service role in the dashboard. Never shown to anyone else.
create table if not exists public.ai_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  kind text not null default 'tutor' check (kind in ('tutor', 'coach')),
  question text not null default '' check (char_length(question) <= 1000),
  answer text not null check (char_length(answer) between 1 and 4000)
);
create index if not exists ai_feedback_user_idx on public.ai_feedback(user_id, created_at);
alter table public.ai_feedback enable row level security;
revoke all on public.ai_feedback from anon, authenticated;
grant select, insert, delete on public.ai_feedback to authenticated;
drop policy if exists ai_feedback_read on public.ai_feedback;
create policy ai_feedback_read on public.ai_feedback for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists ai_feedback_add on public.ai_feedback;
create policy ai_feedback_add on public.ai_feedback for insert to authenticated with check (user_id = (select auth.uid()));
create or replace function public.ai_feedback_cap() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.ai_feedback where user_id = new.user_id) >= 200 then
    raise exception 'You can save up to 200 bad answers.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
drop trigger if exists ai_feedback_cap on public.ai_feedback;
create trigger ai_feedback_cap before insert on public.ai_feedback for each row execute function public.ai_feedback_cap();
drop policy if exists ai_feedback_remove on public.ai_feedback;
create policy ai_feedback_remove on public.ai_feedback for delete to authenticated using (user_id = (select auth.uid()));

-- A private calendar link ("Subscribe in Google or Apple Calendar" on the Calendar page). The link holds a long
-- random code; anyone with it can read that person's calendar titles and times (and nothing else), so the person
-- can make a new code or turn the link off at any time. The calendar-feed function reads it with the service role.
create table if not exists public.calendar_feeds (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token text not null unique check (token ~ '^[a-f0-9]{48}$'),
  created_at timestamptz not null default now()
);
alter table public.calendar_feeds enable row level security;
revoke all on public.calendar_feeds from anon, authenticated;
grant select, delete on public.calendar_feeds to authenticated;
drop policy if exists calendar_feeds_own on public.calendar_feeds;
create policy calendar_feeds_own on public.calendar_feeds for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists calendar_feeds_remove on public.calendar_feeds;
create policy calendar_feeds_remove on public.calendar_feeds for delete to authenticated using (user_id = (select auth.uid()));

-- Your link's code: the one you have, or a new one (fresh = true makes a new code, so the old link stops working).
create or replace function public.calendar_feed_token(fresh boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  code text;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if not fresh then
    select token into code from public.calendar_feeds where user_id = me;
    if code is not null then return code; end if;
  end if;
  code := substr(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 1, 48);
  insert into public.calendar_feeds (user_id, token) values (me, code)
    on conflict (user_id) do update set token = excluded.token, created_at = now();
  return code;
end;
$$;
revoke all on function public.calendar_feed_token(boolean) from public, anon;
grant execute on function public.calendar_feed_token(boolean) to authenticated;

-- What the calendar-feed function serves for a code: that person's events (at most 2,000). Server only.
create or replace function public.calendar_feed_events(p_token text) returns table (event_id text, title text, event_type text, data jsonb)
language sql stable security definer set search_path = '' as $$
  select e.event_id, e.title, e.event_type, e.data
  from public.calendar_feeds f
  join public.calendar_events e on e.user_id = f.user_id
  where p_token ~ '^[a-f0-9]{48}$' and f.token = p_token
  order by e.event_date desc
  limit 2000;
$$;
revoke all on function public.calendar_feed_events(text) from public, anon, authenticated;

-- ===== Blocking and words that aren't allowed (December 2026) =====
-- Safe to run by itself on a database that already has the parts above, and safe to run again.
-- Who you've blocked. Only you can see your list; the other person isn't told.
create table if not exists public.blocked_people (
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  blocked uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner, blocked),
  check (owner <> blocked)
);
create index if not exists blocked_people_blocked_idx on public.blocked_people(blocked);
alter table public.blocked_people enable row level security;
create or replace function public.my_block_count() returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.blocked_people where owner = auth.uid();
$$;
revoke all on function public.my_block_count() from public, anon;
grant execute on function public.my_block_count() to authenticated;
drop policy if exists blocked_read on public.blocked_people;
create policy blocked_read on public.blocked_people for select to authenticated using (owner = (select auth.uid()));
drop policy if exists blocked_add on public.blocked_people;
create policy blocked_add on public.blocked_people for insert to authenticated with check (owner = (select auth.uid()) and public.my_block_count() < 200);
drop policy if exists blocked_remove on public.blocked_people;
create policy blocked_remove on public.blocked_people for delete to authenticated using (owner = (select auth.uid()));
revoke all on public.blocked_people from anon, authenticated;
grant select, insert, delete on public.blocked_people to authenticated;

-- True when either of you blocked the other. Not callable from the app: it would tell someone they're blocked.
create or replace function public.blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocked_people where (owner = a and blocked = b) or (owner = b and blocked = a));
$$;
revoke all on function public.blocked_between(uuid, uuid) from public, anon, authenticated;

-- Partners who blocked each other can't see scores or send cheers.
create or replace function public.is_partner(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.partnerships
    where (user_a = auth.uid() and user_b = other) or (user_b = auth.uid() and user_a = other))
    and not public.blocked_between(auth.uid(), other);
$$;
-- The same for shared requests. A group's leader still sees every request in the group, so blocking
-- the leader can't be used to hide a bad request from them.
create or replace function public.can_see_prayer(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.shared_prayers s where s.id = p and (
    s.owner = auth.uid()
    or (s.group_id is null and public.is_partner(s.owner))
    or (s.group_id is not null and public.is_group_member(s.group_id) and public.in_group(s.group_id, s.owner)
      and (public.is_group_leader(s.group_id) or not public.blocked_between(auth.uid(), s.owner)))));
$$;

-- The same short word list as js/clean-words.js (tests/rls.mjs checks that both agree).
create or replace function public.has_bad_words(words text) returns boolean
language sql immutable set search_path = '' as $$
  select translate(lower(regexp_replace(normalize(coalesce(words, ''), NFKD), '[\u0300-\u036f\u200b-\u200d]', '', 'g')), '013457@$', 'oieastas') ~ 'f+[._*-]*(u+|v+|[*])[._*-]*c+[._*-]*k+|\y(bull|horse|dumb|dip)?s+[._*-]*h+[._*-]*i+[._*-]*t+(s|y|ty|ting|ter|head|heads|hole|holes)?\y|\yb+[._*-]*i+[._*-]*t+[._*-]*c+[._*-]*h+(es|y|ing|ass)?\y|\yc+[._*-]*u+[._*-]*n+[._*-]*t+s?\y|\yn+[._*-]*i+[._*-]*g+[._*-]*g+[._*-]*(e+[._*-]*r+|a+h*|u+h+)s*\y|\y(fag|fags|faggot|faggots|kike|kikes|spic|spics|chink|chinks|wetback|wetbacks|tranny|trannies|retard|retards|retarded)\y|\y(asshole|assholes|dickhead|dickheads|cocksucker|cocksuckers|slut|sluts|slutty|pussy|pussies)\y|\y(kys|send nudes|kill (yourself|urself|yourselves)|go die)\y';
$$;
create or replace function public.keep_words_clean() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'shared_prayers' then
    if public.has_bad_words(new.body) then raise exception 'Some words are not allowed.'; end if;
    if public.has_bad_words(new.owner_name) then new.owner_name := ''; end if;
  elsif tg_table_name = 'groups' then
    if public.has_bad_words(new.name) or public.has_bad_words(new.note) then raise exception 'Some words are not allowed.'; end if;
  elsif tg_table_name = 'group_members' then
    if public.has_bad_words(new.display_name) then new.display_name := ''; end if;
  elsif tg_table_name = 'partnerships' then
    if public.has_bad_words(new.name_a) then new.name_a := ''; end if;
    if public.has_bad_words(new.name_b) then new.name_b := ''; end if;
  elsif tg_table_name = 'partner_invites' then
    if public.has_bad_words(new.inviter_name) then new.inviter_name := ''; end if;
  elsif tg_table_name = 'shared_quizzes' then
    if public.has_bad_words(new.title) or public.has_bad_words(new.deck) then raise exception 'Some words are not allowed.'; end if;
  end if;
  return new;
end;
$$;
revoke all on function public.keep_words_clean() from public, anon, authenticated;
do $$
declare spot text;
begin
  foreach spot in array array['shared_prayers', 'groups', 'group_members', 'partnerships', 'partner_invites', 'shared_quizzes'] loop
    execute format('drop trigger if exists keep_words_clean on public.%I', spot);
    -- Requests can't be edited after sharing, so marking an old one answered isn't checked again.
    execute format('create trigger keep_words_clean before %s on public.%I for each row execute function public.keep_words_clean()',
      case when spot = 'shared_prayers' then 'insert' else 'insert or update' end, spot);
  end loop;
end;
$$;

-- Sync: one small number per account that goes up whenever any of its synced rows change. The app reads it
-- before downloading the whole account (every page open, every return to the app, every 2 minutes) and skips
-- the download when it hasn't moved, so 50,000 people don't each pull their whole account all day.
-- Written only by the triggers below; a person can read their own.
create table if not exists public.sync_marks (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version bigint not null default 1,
  changed_at timestamptz not null default now()
);
alter table public.sync_marks enable row level security;
revoke all on public.sync_marks from anon, authenticated;
grant select on public.sync_marks to authenticated;
drop policy if exists sync_marks_own on public.sync_marks;
create policy sync_marks_own on public.sync_marks for select to authenticated using (user_id = auth.uid());

create or replace function public.bump_sync_mark() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    -- Only an update: while an account is being deleted its mark may already be gone, and inserting one
    -- for a user who no longer exists would stop the deletion.
    update public.sync_marks set version = version + 1, changed_at = now() where user_id in (select distinct user_id from gone);
  else
    insert into public.sync_marks (user_id) select distinct user_id from changed
      on conflict (user_id) do update set version = public.sync_marks.version + 1, changed_at = now();
  end if;
  return null;
end;
$$;
revoke all on function public.bump_sync_mark() from public, anon, authenticated;
do $$
declare spot text;
begin
  foreach spot in array array['profiles', 'settings', 'habits', 'habit_logs', 'workouts', 'workout_sessions', 'workout_posts',
    'calendar_events', 'goals', 'journal_entries', 'prayer_entries', 'prayer_requests', 'scripture_cards', 'gratitude_entries',
    'focus_sessions', 'focus_tasks', 'focus_garden', 'water_logs', 'prayer_time_logs', 'future_items'] loop
    execute format('drop trigger if exists sync_mark_insert on public.%I', spot);
    execute format('drop trigger if exists sync_mark_update on public.%I', spot);
    execute format('drop trigger if exists sync_mark_delete on public.%I', spot);
    execute format('create trigger sync_mark_insert after insert on public.%I referencing new table as changed for each statement execute function public.bump_sync_mark()', spot);
    execute format('create trigger sync_mark_update after update on public.%I referencing new table as changed for each statement execute function public.bump_sync_mark()', spot);
    execute format('create trigger sync_mark_delete after delete on public.%I referencing old table as gone for each statement execute function public.bump_sync_mark()', spot);
  end loop;
end;
$$;

-- Reminders already sent: only the last couple of days matter (a reminder is never sent twice for a day),
-- so older ones are cleared by send-reminders. The index keeps that quick.
create index if not exists reminder_sends_day_idx on public.reminder_sends(day);
