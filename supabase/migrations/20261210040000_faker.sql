-- FAKER: social deduction. Contract: docs/FAKER.md (source of truth).
-- This project does NOT auto-grant table privileges, so every grant below is explicit.

-- ============ tables ============
create table if not exists public.word_bank (
  id        bigint generated always as identity primary key,
  word      text not null unique,
  category  text not null,
  embedding extensions.vector(384)
);

create table if not exists public.games (
  id            bigint generated always as identity primary key,
  pin           text not null unique check (pin ~ '^[A-Z]{4}$'),
  host_id       uuid not null default auth.uid() references auth.users on delete cascade,
  phase         text not null default 'lobby' check (phase in ('lobby','clue','vote','reveal')),
  round         int  not null default 0,
  word_id       bigint references public.word_bank,
  used_words    bigint[] not null default '{}',          -- words already played in this game
  phase_ends_at timestamptz,
  last_result   jsonb,
  created_at    timestamptz not null default now()
);

create table if not exists public.players (
  id        bigint generated always as identity primary key,
  game_id   bigint not null references public.games on delete cascade,
  user_id   uuid not null default auth.uid() references auth.users on delete cascade,
  name      text not null check (char_length(name) between 1 and 16 and btrim(name) <> ''),
  color     text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  score     int  not null default 0,
  joined_at timestamptz not null default now(),
  unique (game_id, user_id)
);

create table if not exists public.roles (
  game_id  bigint not null references public.games on delete cascade,
  round    int    not null,
  user_id  uuid   not null references auth.users on delete cascade,
  is_faker boolean not null default false,
  primary key (game_id, round, user_id)
);

create table if not exists public.clues (
  id         bigint generated always as identity primary key,
  game_id    bigint not null references public.games on delete cascade,
  round      int    not null,
  user_id    uuid   not null default auth.uid() references auth.users on delete cascade,
  clue       text   not null check (char_length(clue) between 1 and 24 and clue ~ '^\S+$'),
  similarity float,
  created_at timestamptz not null default now(),
  unique (game_id, round, user_id)
);

create table if not exists public.votes (
  game_id    bigint not null references public.games on delete cascade,
  round      int    not null,
  voter_id   uuid   not null default auth.uid() references auth.users on delete cascade,
  suspect_id uuid   not null references auth.users on delete cascade,
  primary key (game_id, round, voter_id)
);

create index if not exists games_host_idx     on public.games (host_id);
create index if not exists players_user_idx   on public.players (user_id);
create index if not exists roles_user_idx     on public.roles (user_id);
create index if not exists clues_user_idx     on public.clues (user_id);
create index if not exists votes_round_idx    on public.votes (game_id, round, suspect_id);
create index if not exists votes_voter_idx    on public.votes (voter_id);
create index if not exists votes_suspect_idx  on public.votes (suspect_id);
create index if not exists games_word_idx     on public.games (word_id);

-- ============ RLS ============
alter table public.word_bank enable row level security;
alter table public.games     enable row level security;
alter table public.players   enable row level security;
alter table public.roles     enable row level security;
alter table public.clues     enable row level security;
alter table public.votes     enable row level security;

drop policy if exists "read games" on public.games;
create policy "read games" on public.games for select to authenticated using (true);

drop policy if exists "read players" on public.players;
create policy "read players" on public.players for select to authenticated using (true);

drop policy if exists "read own role" on public.roles;
create policy "read own role" on public.roles for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "read clues" on public.clues;
create policy "read clues" on public.clues for select to authenticated using (true);

-- a clue: own row, game in 'clue' phase for this round, and the caller has a role this round
drop policy if exists "give clue" on public.clues;
create policy "give clue" on public.clues for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.games g where g.id = game_id and g.phase = 'clue' and g.round = clues.round)
  and exists (select 1 from public.roles r
              where r.game_id = clues.game_id and r.round = clues.round and r.user_id = (select auth.uid()))
);

drop policy if exists "read own vote" on public.votes;
create policy "read own vote" on public.votes for select to authenticated
  using (voter_id = (select auth.uid()));

-- a vote: own row, 'vote' phase for this round, voter played this round, suspect is someone else in it
drop policy if exists "cast vote" on public.votes;
create policy "cast vote" on public.votes for insert to authenticated with check (
  voter_id = (select auth.uid())
  and suspect_id <> (select auth.uid())
  and exists (select 1 from public.games g where g.id = game_id and g.phase = 'vote' and g.round = votes.round)
  and exists (select 1 from public.roles r
              where r.game_id = votes.game_id and r.round = votes.round and r.user_id = (select auth.uid()))
  and exists (select 1 from public.players p where p.game_id = votes.game_id and p.user_id = votes.suspect_id)
);
-- word_bank: no policies, no grants. Unreadable by clients.

-- ============ grants (explicit: no auto-grants on this project) ============
revoke all on public.word_bank, public.games, public.players, public.roles, public.clues, public.votes from anon, authenticated;
grant select on public.games, public.players, public.roles, public.clues, public.votes to authenticated;
grant insert (game_id, round, clue)       on public.clues to authenticated;
grant insert (game_id, round, suspect_id) on public.votes to authenticated;
-- Edge Function `clue` (service_role): read what it needs, write only the two embedding outputs
grant select on public.word_bank, public.games, public.clues to service_role;
grant update (embedding)  on public.word_bank to service_role;
grant update (similarity) on public.clues     to service_role;

-- ============ Realtime ============
do $$ begin alter publication supabase_realtime add table public.games;   exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.players; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.clues;   exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.votes;   exception when duplicate_object then null; end $$;

-- ============ RPCs (security definer, check auth.uid()) ============
create or replace function public.create_game()
returns public.games
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_pin text;
  v_game public.games;
begin
  if v_uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if (select count(*) from public.games where host_id = v_uid and created_at > now() - interval '1 minute') >= 5 then
    raise exception 'Slow down: too many games' using errcode = 'P0001';
  end if;
  loop
    v_pin := (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + floor(random() * 24)::int, 1), '')
              from generate_series(1, 4));
    begin
      insert into public.games (pin, host_id) values (v_pin, v_uid) returning * into v_game;
      return v_game;
    exception when unique_violation then
      -- PIN taken: try another
    end;
  end loop;
end $$;

create or replace function public.join_game(p_pin text, p_name text, p_color text)
returns public.players
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.games;
  v_player public.players;
begin
  if v_uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select * into v_game from public.games where pin = upper(btrim(p_pin));
  if not found then raise exception 'No game with that PIN' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.players where game_id = v_game.id and user_id = v_uid)
     and (select count(*) from public.players where game_id = v_game.id) >= 30 then
    raise exception 'Game is full' using errcode = 'P0001';
  end if;
  -- any phase: late joiners are spectators until the next start_round gives them a role
  insert into public.players (game_id, user_id, name, color)
  values (v_game.id, v_uid, btrim(p_name), p_color)
  on conflict (game_id, user_id) do update set name = excluded.name, color = excluded.color
  returning * into v_player;
  return v_player;
end $$;

create or replace function public.start_round(p_game bigint)
returns public.games
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_game public.games;
  v_word bigint;
  v_faker uuid;
begin
  select * into v_game from public.games where id = p_game for update;
  if not found then raise exception 'No such game' using errcode = 'P0002'; end if;
  if v_game.host_id is distinct from auth.uid() then raise exception 'Only the host can do that' using errcode = '42501'; end if;
  if v_game.phase not in ('lobby', 'reveal') then raise exception 'A round is already running' using errcode = 'P0001'; end if;
  if (select count(*) from public.players where game_id = p_game) < 3 then
    raise exception 'Need at least 3 players' using errcode = 'P0001';
  end if;

  select id into v_word from public.word_bank
   where id <> all (v_game.used_words) order by random() limit 1;
  if v_word is null then                      -- every word played: start over
    select id into v_word from public.word_bank order by random() limit 1;
    v_game.used_words := '{}';
  end if;
  select user_id into v_faker from public.players where game_id = p_game order by random() limit 1;

  insert into public.roles (game_id, round, user_id, is_faker)
  select p_game, v_game.round + 1, p.user_id, p.user_id = v_faker
  from public.players p where p.game_id = p_game;

  update public.games
     set round = v_game.round + 1, word_id = v_word, used_words = v_game.used_words || v_word,
         phase = 'clue', phase_ends_at = now() + interval '45 seconds', last_result = null
   where id = p_game
  returning * into v_game;
  return v_game;
end $$;

create or replace function public.my_role(p_game bigint)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  v_game public.games;
  v_faker boolean;
  v_word public.word_bank;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select * into v_game from public.games where id = p_game;
  if not found then raise exception 'No such game' using errcode = 'P0002'; end if;
  select is_faker into v_faker from public.roles
   where game_id = p_game and round = v_game.round and user_id = auth.uid();
  select * into v_word from public.word_bank where id = v_game.word_id;
  return jsonb_build_object(
    'round',     v_game.round,
    'spectator', v_faker is null,
    'is_faker',  coalesce(v_faker, false),
    'word',      case when v_faker is false then v_word.word end,   -- null for the faker and spectators
    'category',  case when v_faker is not null then v_word.category end
  );
end $$;

create or replace function public.start_vote(p_game bigint)
returns public.games
language plpgsql security definer set search_path = public, extensions
as $$
declare v_game public.games;
begin
  select * into v_game from public.games where id = p_game for update;
  if not found then raise exception 'No such game' using errcode = 'P0002'; end if;
  if v_game.host_id is distinct from auth.uid() then raise exception 'Only the host can do that' using errcode = '42501'; end if;
  if v_game.phase = 'vote' then return v_game; end if;          -- idempotent (timer + button)
  if v_game.phase <> 'clue' then raise exception 'Not in the clue phase' using errcode = 'P0001'; end if;
  update public.games set phase = 'vote', phase_ends_at = now() + interval '30 seconds'
   where id = p_game returning * into v_game;
  return v_game;
end $$;

create or replace function public.reveal(p_game bigint)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_game public.games;
  v_word public.word_bank;
  v_faker uuid;
  v_faker_votes int;
  v_max_other int;
  v_caught boolean;
  v_ai uuid;
  v_result jsonb;
begin
  select * into v_game from public.games where id = p_game for update;
  if not found then raise exception 'No such game' using errcode = 'P0002'; end if;
  if v_game.host_id is distinct from auth.uid() then raise exception 'Only the host can do that' using errcode = '42501'; end if;
  if v_game.phase = 'reveal' then return v_game.last_result; end if;   -- idempotent: never score twice
  if v_game.phase not in ('clue', 'vote') then raise exception 'No round to reveal' using errcode = 'P0001'; end if;

  select * into v_word from public.word_bank where id = v_game.word_id;
  select user_id into v_faker from public.roles where game_id = p_game and round = v_game.round and is_faker;

  select count(*) into v_faker_votes from public.votes
   where game_id = p_game and round = v_game.round and suspect_id = v_faker;
  select coalesce(max(n), 0) into v_max_other from (
    select count(*) n from public.votes
     where game_id = p_game and round = v_game.round and suspect_id <> v_faker group by suspect_id) t;
  v_caught := v_faker_votes > 0 and v_faker_votes > v_max_other;

  select user_id into v_ai from public.clues
   where game_id = p_game and round = v_game.round and similarity is not null
   order by similarity asc, id limit 1;

  -- deltas: +100 per innocent who voted for the faker; faker +200 if not caught, +100 if the AI accused someone else
  create temp table _delta on commit drop as
  select p.user_id,
         (case when r.is_faker then
                 (case when not v_caught then 200 else 0 end)
               + (case when v_ai is not null and v_ai <> v_faker then 100 else 0 end)
               else
                 (case when exists (select 1 from public.votes v where v.game_id = p_game and v.round = v_game.round
                                      and v.voter_id = p.user_id and v.suspect_id = v_faker) then 100 else 0 end)
          end) as delta
  from public.players p
  join public.roles r on r.game_id = p.game_id and r.round = v_game.round and r.user_id = p.user_id
  where p.game_id = p_game;

  update public.players p set score = p.score + d.delta
    from _delta d where p.game_id = p_game and p.user_id = d.user_id and d.delta <> 0;

  v_result := jsonb_build_object(
    'round', v_game.round,
    'word', v_word.word,
    'category', v_word.category,
    'faker', (select jsonb_build_object('user_id', p.user_id, 'name', p.name, 'color', p.color)
                from public.players p where p.game_id = p_game and p.user_id = v_faker),
    'caught', v_caught,
    'ai_suspect', (select jsonb_build_object('user_id', p.user_id, 'name', p.name)
                     from public.players p where p.game_id = p_game and p.user_id = v_ai),
    'ai_correct', coalesce(v_ai = v_faker, false),
    'clues', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', c.user_id, 'name', p.name, 'color', p.color, 'clue', c.clue,
               'similarity', c.similarity,
               'votes', (select count(*) from public.votes v
                          where v.game_id = p_game and v.round = v_game.round and v.suspect_id = c.user_id))
             order by c.similarity desc nulls last, c.id)
      from public.clues c join public.players p on p.game_id = c.game_id and p.user_id = c.user_id
      where c.game_id = p_game and c.round = v_game.round), '[]'::jsonb),
    'scores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', p.user_id, 'name', p.name, 'color', p.color, 'score', p.score,
               'delta', coalesce(d.delta, 0))
             order by p.score desc, p.joined_at)
      from public.players p left join _delta d on d.user_id = p.user_id
      where p.game_id = p_game), '[]'::jsonb)
  );

  update public.games set phase = 'reveal', phase_ends_at = null, last_result = v_result where id = p_game;
  return v_result;
end $$;

-- RPCs: authenticated only (anonymous players carry the authenticated role)
revoke execute on function public.create_game()                 from public, anon;
revoke execute on function public.join_game(text, text, text)   from public, anon;
revoke execute on function public.start_round(bigint)           from public, anon;
revoke execute on function public.my_role(bigint)               from public, anon;
revoke execute on function public.start_vote(bigint)            from public, anon;
revoke execute on function public.reveal(bigint)                from public, anon;
grant execute on function public.create_game()                  to authenticated;
grant execute on function public.join_game(text, text, text)    to authenticated;
grant execute on function public.start_round(bigint)            to authenticated;
grant execute on function public.my_role(bigint)                to authenticated;
grant execute on function public.start_vote(bigint)             to authenticated;
grant execute on function public.reveal(bigint)                 to authenticated;

-- ============ seed: 60 everyday words ============
insert into public.word_bank (word, category) values
  ('pizza','food'),('banana','food'),('pancake','food'),('sushi','food'),('popcorn','food'),
  ('chocolate','food'),('taco','food'),('cheese','food'),('soup','food'),('donut','food'),
  ('elephant','animals'),('penguin','animals'),('giraffe','animals'),('octopus','animals'),('kangaroo','animals'),
  ('owl','animals'),('shark','animals'),('rabbit','animals'),('snake','animals'),('camel','animals'),
  ('beach','places'),('airport','places'),('library','places'),('hospital','places'),('museum','places'),
  ('jungle','places'),('supermarket','places'),('volcano','places'),('castle','places'),('desert','places'),
  ('dentist','jobs'),('pilot','jobs'),('chef','jobs'),('firefighter','jobs'),('teacher','jobs'),
  ('astronaut','jobs'),('farmer','jobs'),('plumber','jobs'),('detective','jobs'),('lifeguard','jobs'),
  ('umbrella','objects'),('toothbrush','objects'),('candle','objects'),('ladder','objects'),('mirror','objects'),
  ('backpack','objects'),('scissors','objects'),('pillow','objects'),('telescope','objects'),('balloon','objects'),
  ('soccer','sports'),('tennis','sports'),('surfing','sports'),('boxing','sports'),('skiing','sports'),
  ('golf','sports'),('bowling','sports'),('karate','sports'),('basketball','sports'),('swimming','sports')
on conflict (word) do nothing;
