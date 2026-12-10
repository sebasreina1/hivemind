-- HIVEMIND hardening (connections & security). Run after 20261210000000_init.sql.
-- Idempotent: safe to run twice in the SQL Editor.

-- 1. Column-level privileges: clients may only send the fields the game needs.
--    Without this, a player could INSERT their own `embedding` (fake vector) or backdate `created_at`.
revoke all on public.rounds, public.answers from anon;
revoke insert, update, delete, truncate on public.rounds, public.answers from authenticated;
grant select on public.rounds, public.answers to authenticated;
grant insert (prompt, created_by) on public.rounds to authenticated;
grant insert (round_id, username, color, content) on public.answers to authenticated;
-- user_id / created_by / created_at come from defaults; the RLS policies still require = auth.uid().

-- 2. Stricter input checks.
do $$ begin
  alter table public.answers add constraint answers_color_hex check (color ~ '^#[0-9a-fA-F]{6}$');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.answers add constraint answers_content_not_blank check (btrim(content) <> '');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.answers add constraint answers_username_not_blank check (btrim(username) <> '');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.rounds add constraint rounds_prompt_not_blank check (btrim(prompt) <> '');
exception when duplicate_object then null; end $$;

-- 3. Anti-spam: max 3 rounds per player per minute, and at most 1 new round every 5 s in total.
create index if not exists rounds_created_by_at_idx on public.rounds (created_by, created_at desc);
create index if not exists rounds_created_at_idx on public.rounds (created_at desc);

create or replace function public.rounds_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(*) from public.rounds
      where created_by = auth.uid() and created_at > now() - interval '1 minute') >= 3 then
    raise exception 'Slow down 🐝 max 3 rounds per minute' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.rounds where created_at > now() - interval '5 seconds') then
    raise exception 'A round just started 🐝 answer it first' using errcode = 'P0001';
  end if;
  return new;
end $$;

revoke execute on function public.rounds_rate_limit() from public, anon, authenticated;

drop trigger if exists rounds_rate_limit on public.rounds;
create trigger rounds_rate_limit before insert on public.rounds
  for each row execute function public.rounds_rate_limit();

-- 4. Answers only for rounds that are still open (last 15 minutes), so nobody floods old rounds.
create or replace function public.answers_round_open()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.rounds
                 where id = new.round_id and created_at > now() - interval '15 minutes') then
    raise exception 'This round is closed 🐝' using errcode = 'P0001';
  end if;
  return new;
end $$;

revoke execute on function public.answers_round_open() from public, anon, authenticated;

drop trigger if exists answers_round_open on public.answers;
create trigger answers_round_open before insert on public.answers
  for each row execute function public.answers_round_open();

-- 5. Realtime Broadcast/Presence authorization for the "hive" channel.
--    Only applies once the client joins with { config: { private: true } } (request in NOTES.md)
--    and "Allow public access" is turned off in Realtime settings.
drop policy if exists "hive members receive" on realtime.messages;
create policy "hive members receive" on realtime.messages
  for select to authenticated
  using (realtime.topic() = 'hive' and extension in ('broadcast', 'presence'));

drop policy if exists "hive members send" on realtime.messages;
create policy "hive members send" on realtime.messages
  for insert to authenticated
  with check (realtime.topic() = 'hive' and extension in ('broadcast', 'presence'));

-- 6. Hall of fame: 👑 / 👽 count per player across all rounds with at least 2 embedded answers.
create or replace function public.hall_of_fame(p_limit int default 10)
returns table (user_id uuid, username text, color text, kings int, weirdos int, answers int)
language sql
stable
set search_path = public, extensions
as $$
  with c as (
    select round_id, avg(embedding) as centroid
    from public.answers
    where embedding is not null
    group by round_id
    having count(*) >= 2
  ), s as (
    select a.user_id, a.username, a.color, a.created_at,
           row_number() over (partition by a.round_id order by a.embedding <=> c.centroid asc,  a.id) as best,
           row_number() over (partition by a.round_id order by a.embedding <=> c.centroid desc, a.id) as worst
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
