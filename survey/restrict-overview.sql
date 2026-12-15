-- Run once in the existing Supabase project's SQL Editor to restrict the overview.
begin;

create or replace function public.manual_study_aggregates() returns jsonb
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

commit;
