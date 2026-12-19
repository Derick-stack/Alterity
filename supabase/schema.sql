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
