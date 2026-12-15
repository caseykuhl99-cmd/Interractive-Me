-- Run once in the Supabase SQL editor. Replace the owner email below first.
-- Do not put a service-role key in the website.
create extension if not exists pgcrypto;
create schema if not exists manual_study_private;
revoke all on schema manual_study_private from public, anon, authenticated;

create table manual_study_private.owners (email text primary key);
insert into manual_study_private.owners values ('REPLACE_WITH_OWNER_EMAIL');

create table public.manual_study_sessions (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique,
  username text not null,
  question_index integer not null default 0 check (question_index between 0 and 6),
  started_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index manual_study_username_unique on public.manual_study_sessions (lower(username));

create table public.manual_study_results (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.manual_study_sessions(id),
  question_index integer not null check (question_index between 0 and 5),
  status text not null check (status in ('correct', 'timeout', 'interrupted')),
  elapsed_ms integer check (elapsed_ms is null or elapsed_ms between 0 and 120000),
  invalidated boolean not null default false,
  created_at timestamptz not null default now(),
  constraint manual_study_results_check check (
    (invalidated and elapsed_ms is null) or
    (not invalidated and ((status = 'correct' and elapsed_ms is not null) or (status <> 'correct' and elapsed_ms is null)))
  )
);

alter table public.manual_study_sessions enable row level security;
alter table public.manual_study_results enable row level security;
revoke all on public.manual_study_sessions, public.manual_study_results from public, anon, authenticated;

create function public.manual_study_is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from manual_study_private.owners
    where lower(email) = lower(auth.jwt() ->> 'email'))
$$;
revoke all on function public.manual_study_is_owner() from public, anon;
grant execute on function public.manual_study_is_owner() to authenticated;

create policy "owner sessions" on public.manual_study_sessions for all to authenticated
  using (public.manual_study_is_owner()) with check (public.manual_study_is_owner());
create policy "owner results" on public.manual_study_results for all to authenticated
  using (public.manual_study_is_owner()) with check (public.manual_study_is_owner());
grant select, update, delete on public.manual_study_sessions, public.manual_study_results to authenticated;

create function public.study_action(p_action text, p_token uuid, p_name text default null, p_answer text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s public.manual_study_sessions%rowtype;
  elapsed integer;
  normalized text;
  expected text[];
  wrong boolean := false;
  restarted boolean := false;
  summaries jsonb;
begin
  if p_token is null then raise exception 'Missing session token'; end if;
  if p_action = 'join' then
    if p_name is null or p_name !~ '^[a-zA-Z0-9_-]{3,24}$' then raise exception 'Invalid username'; end if;
    begin
      insert into public.manual_study_sessions(token, username) values (p_token, p_name) returning * into s;
    exception when unique_violation then
      raise exception 'That username is already in use. Please choose another.';
    end;
  else
    select * into s from public.manual_study_sessions where token = p_token for update;
    if not found then raise exception 'This study session could not be found.'; end if;
  end if;

  if (p_action = 'interrupt' or (p_action = 'resume' and s.question_index < 6))
     and (s.question_index > 0 or s.started_at is not null) then
    update public.manual_study_results set elapsed_ms = null, invalidated = true
      where session_id = s.id and not invalidated and status <> 'interrupted';
    insert into public.manual_study_results(session_id, question_index, status)
      values (s.id, least(s.question_index, 5), 'interrupted');
    update public.manual_study_sessions set question_index = 0, started_at = null where id = s.id returning * into s;
    restarted := true;
  elsif p_action = 'start' then
    if s.question_index >= 6 then raise exception 'Study already completed'; end if;
    if s.started_at is null then
      update public.manual_study_sessions set started_at = clock_timestamp() where id = s.id returning * into s;
    end if;
  elsif p_action in ('answer', 'timeout') and s.started_at is not null then
    elapsed := greatest(0, floor(extract(epoch from (clock_timestamp() - s.started_at)) * 1000)::integer);
    if elapsed >= 120000 then
      insert into public.manual_study_results(session_id, question_index, status) values (s.id, s.question_index, 'timeout');
      update public.manual_study_sessions set question_index = question_index + 1, started_at = null where id = s.id returning * into s;
    elsif p_action = 'answer' then
      normalized := upper(regexp_replace(coalesce(p_answer, ''), '\s', '', 'g'));
      expected := case s.question_index
        when 0 then array['90A-2','691'] when 1 then array['300A-3','961']
        when 2 then array['90G-4','708'] when 3 then array['05-13','62']
        when 4 then array['08-3','441'] when 5 then array['05-285','334'] end;
      if normalized = any(expected) then
        insert into public.manual_study_results(session_id, question_index, status, elapsed_ms) values (s.id, s.question_index, 'correct', elapsed);
        update public.manual_study_sessions set question_index = question_index + 1, started_at = null where id = s.id returning * into s;
      else wrong := true; end if;
    end if;
  elsif p_action not in ('join', 'resume', 'interrupt', 'answer', 'timeout') then
    raise exception 'Unknown study action';
  end if;

  select jsonb_agg(jsonb_build_object('count', correct_count, 'average_ms', average_ms, 'under_60', under_60) order by round_no)
  into summaries from (
    select rounds.round_no, count(r.id) filter (where r.status = 'correct' and not r.invalidated) as correct_count,
      avg(r.elapsed_ms) filter (where r.status = 'correct' and not r.invalidated) as average_ms,
      count(r.id) filter (where r.status = 'correct' and not r.invalidated and r.elapsed_ms < 60000) as under_60
    from (values (0), (1)) as rounds(round_no)
    left join public.manual_study_results r on r.session_id = s.id and r.question_index / 3 = rounds.round_no
      and s.question_index >= (rounds.round_no + 1) * 3
    group by rounds.round_no
  ) totals;
  return jsonb_build_object('index', s.question_index, 'username', s.username, 'restarted', restarted, 'active', s.started_at is not null,
    'remaining_ms', case when s.started_at is null then null else greatest(0, 120000 - floor(extract(epoch from (clock_timestamp() - s.started_at)) * 1000)::integer) end,
    'summaries', summaries, 'wrong', wrong);
end $$;
revoke all on function public.study_action(text, uuid, text, text) from public;
grant execute on function public.study_action(text, uuid, text, text) to anon, authenticated;

-- Aggregate data is restricted to the study owner.
create function public.manual_study_aggregates() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.manual_study_is_owner() then
    raise exception 'Only the study owner can view aggregate results' using errcode = '42501';
  end if;
  return (select jsonb_agg(jsonb_build_object('round', round_no, 'correct_count', correct_count,
    'average_ms', average_ms, 'under_60', under_60, 'timeouts', timeouts, 'interrupted', interrupted) order by round_no)
  from (
    select rounds.round_no, count(r.id) filter (where r.status = 'correct' and not r.invalidated) as correct_count,
      avg(r.elapsed_ms) filter (where r.status = 'correct' and not r.invalidated) as average_ms,
      count(r.id) filter (where r.status = 'correct' and not r.invalidated and r.elapsed_ms < 60000) as under_60,
      count(r.id) filter (where r.status = 'timeout' and not r.invalidated) as timeouts,
      count(r.id) filter (where r.status = 'interrupted') as interrupted
    from (values (0), (1)) rounds(round_no)
    left join public.manual_study_results r on r.question_index / 3 = rounds.round_no
    group by rounds.round_no
  ) totals);
end;
$$;
revoke all on function public.manual_study_aggregates() from public, anon, authenticated;
grant execute on function public.manual_study_aggregates() to authenticated;
