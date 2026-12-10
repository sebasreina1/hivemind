-- HIVEMIND review fixes (supabase-postgres-best-practices). Run after 20261210010000_hardening.sql.
-- Idempotent. Does not edit merged migrations.

-- 1. Trigger functions: SECURITY INVOKER + empty search_path (skill: avoid SECURITY DEFINER in public).
--    Both only read public.rounds, which authenticated players may already SELECT (policy "read rounds").
create or replace function public.rounds_rate_limit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select count(*) from public.rounds
      where created_by = (select auth.uid()) and created_at > now() - interval '1 minute') >= 3 then
    raise exception 'Slow down 🐝 max 3 rounds per minute' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.rounds where created_at > now() - interval '5 seconds') then
    raise exception 'A round just started 🐝 answer it first' using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function public.answers_round_open()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (select 1 from public.rounds
                 where id = new.round_id and created_at > now() - interval '15 minutes') then
    raise exception 'This round is closed 🐝' using errcode = 'P0001';
  end if;
  return new;
end $$;

revoke execute on function public.rounds_rate_limit()  from public, anon, authenticated;
revoke execute on function public.answers_round_open() from public, anon, authenticated;

-- 2. RLS: evaluate auth.uid() once per statement, not once per row (security-rls-performance).
drop policy if exists "start rounds" on public.rounds;
create policy "start rounds" on public.rounds for insert to authenticated
  with check (created_by = (select auth.uid()));

drop policy if exists "insert own answer" on public.answers;
create policy "insert own answer" on public.answers for insert to authenticated
  with check (user_id = (select auth.uid()));

-- Realtime policies: same topic check, wrapped. Only enforced for channels joined with private: true.
drop policy if exists "hive members receive" on realtime.messages;
create policy "hive members receive" on realtime.messages
  for select to authenticated
  using ((select realtime.topic()) = 'hive' and extension in ('broadcast', 'presence'));

drop policy if exists "hive members send" on realtime.messages;
create policy "hive members send" on realtime.messages
  for insert to authenticated
  with check ((select realtime.topic()) = 'hive' and extension in ('broadcast', 'presence'));

-- 3. Indexes: FK answers.user_id (auth.users delete cascade, hall_of_fame group by).
--    answers_round_idx is redundant: unique (round_id, user_id) already leads with round_id.
create index if not exists answers_user_id_idx on public.answers (user_id);
drop index if exists public.answers_round_idx;

-- 4. hall_of_fame: same rule as the UI awards (👑/👽 only for rounds with 3+ embedded answers).
create or replace function public.hall_of_fame(p_limit int default 10)
returns table (user_id uuid, username text, color text, kings int, weirdos int, answers int)
language sql
stable
security invoker
set search_path = ''
as $$
  with c as (
    select round_id, extensions.avg(embedding) as centroid
    from public.answers
    where embedding is not null
    group by round_id
    having count(*) >= 3
  ), s as (
    select a.user_id, a.username, a.color, a.created_at,
           row_number() over (partition by a.round_id
                              order by extensions.cosine_distance(a.embedding, c.centroid) asc,  a.id) as best,
           row_number() over (partition by a.round_id
                              order by extensions.cosine_distance(a.embedding, c.centroid) desc, a.id) as worst
    from public.answers a
    join c using (round_id)
    where a.embedding is not null
  )
  select s.user_id,
         (array_agg(s.username order by s.created_at desc))[1],
         (array_agg(s.color    order by s.created_at desc))[1],
         (count(*) filter (where s.best = 1))::int,
         (count(*) filter (where s.worst = 1))::int,
         count(*)::int
  from s
  group by s.user_id
  order by 4 desc, 5 desc, 6 desc
  limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;

revoke execute on function public.hall_of_fame(int) from public, anon;
grant execute on function public.hall_of_fame(int) to authenticated;
