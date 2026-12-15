-- Run in the Supabase SQL Editor after the initial survey installation.
-- This publishes the top 20 usernames and averages, not raw responses.
begin;

create or replace function public.manual_study_leaderboard()
returns table (username text, average_ms numeric, correct_count integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  return query
  with latest as (
    select distinct on (r.session_id, r.question_index)
      r.session_id, r.question_index, r.status, r.elapsed_ms
    from public.manual_study_results r
    join public.manual_study_sessions s on s.id = r.session_id
    where s.question_index = 6 and r.question_index between 3 and 5 and not r.invalidated
    order by r.session_id, r.question_index, r.created_at desc, r.id desc
  ),
  eligible as (
    select s.id, s.username, avg(l.elapsed_ms) as average_ms
    from public.manual_study_sessions s
    join latest l on l.session_id = s.id
    where l.status = 'correct'
    group by s.id, s.username
    having count(*) = 3
  )
  select e.username, e.average_ms, 3::integer
  from eligible e
  order by e.average_ms, lower(e.username), e.id
  limit 20;
end;
$$;

revoke all on function public.manual_study_leaderboard() from public, anon, authenticated;
grant execute on function public.manual_study_leaderboard() to anon, authenticated;

commit;
