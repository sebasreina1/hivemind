-- HIVEMIND: run this whole file once in Supabase Dashboard → SQL Editor.

create extension if not exists vector with schema extensions;

create table if not exists public.rounds (
  id          bigint generated always as identity primary key,
  prompt      text not null check (char_length(prompt) between 1 and 140),
  created_by  uuid default auth.uid() references auth.users on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists public.answers (
  id          bigint generated always as identity primary key,
  round_id    bigint not null references public.rounds on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  username    text not null check (char_length(username) between 1 and 24),
  color       text not null default '#f5b301',
  content     text not null check (char_length(content) between 1 and 80),
  embedding   extensions.vector(384),          -- gte-small, filled by the `embed` Edge Function
  created_at  timestamptz not null default now(),
  unique (round_id, user_id)                   -- one answer per player per round
);

alter table public.rounds  enable row level security;
alter table public.answers enable row level security;

drop policy if exists "read rounds" on public.rounds;
create policy "read rounds" on public.rounds for select to authenticated using (true);
drop policy if exists "start rounds" on public.rounds;
create policy "start rounds" on public.rounds for insert to authenticated with check (created_by = auth.uid());

drop policy if exists "read answers" on public.answers;
create policy "read answers" on public.answers for select to authenticated using (true);
drop policy if exists "insert own answer" on public.answers;
create policy "insert own answer" on public.answers for insert to authenticated with check (user_id = auth.uid());
-- no update/delete policies: only the Edge Function (service role) writes embeddings

do $$ begin alter publication supabase_realtime add table public.rounds;  exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.answers; exception when duplicate_object then null; end $$;

create index if not exists answers_round_idx on public.answers (round_id);

-- The hivemind: average all embeddings of a round (pgvector avg) and score each answer
-- by cosine similarity to that centroid. Closest = 👑 hivemind, farthest = 👽 weirdo.
create or replace function public.round_results(p_round_id bigint)
returns table (id bigint, similarity float)
language sql stable
set search_path = public, extensions
as $$
  with c as (
    select avg(embedding) as centroid
    from public.answers
    where round_id = p_round_id and embedding is not null
  )
  select a.id, 1 - (a.embedding <=> c.centroid) as similarity
  from public.answers a, c
  where a.round_id = p_round_id and a.embedding is not null
  order by similarity desc;
$$;

revoke execute on function public.round_results from anon, public;
grant execute on function public.round_results to authenticated;
