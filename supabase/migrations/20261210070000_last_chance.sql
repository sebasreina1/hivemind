-- FAKER v3: the faker's last chance. Contract: docs/FAKER.md → "v3".
-- lobby → clue → vote → guess (only if caught) → reveal

-- ============ phase 'guess' ============
alter table public.games drop constraint if exists games_phase_check;
alter table public.games add constraint games_phase_check
  check (phase in ('lobby', 'clue', 'vote', 'guess', 'reveal'));

-- ============ one place for round scoring ============
-- Builds last_result for the current round. p_apply = false: deltas are 0 and nothing is written
-- (used while the faker is guessing). p_apply = true: deltas are added to players.score.
-- Scoring: not caught → faker +200 (+100 if the AI accused someone else);
--          caught, not stolen → innocents who voted for the faker +100, faker +100 if the AI was wrong;
--          caught and stolen  → faker +250, innocents +0.
create or replace function private.build_result(p_game bigint, p_apply boolean, p_stolen boolean)
returns jsonb
language plpgsql
security invoker            -- only called from the security definer RPCs below
set search_path = ''
as $$
declare
  v_game  public.games;
  v_word  public.word_bank;
  v_faker uuid;
  v_faker_votes int;
  v_max_other int;
  v_caught boolean;
  v_ai uuid;
  v_deltas jsonb;
begin
  select * into v_game from public.games where id = p_game;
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

  -- {user_id: delta}
  select coalesce(jsonb_object_agg(p.user_id::text,
           case when not p_apply then 0
                when r.is_faker then
                  case when v_caught and p_stolen then 250
                       else (case when not v_caught then 200 else 0 end)
                          + (case when v_ai is not null and v_ai <> v_faker then 100 else 0 end) end
                when v_caught and p_stolen then 0
                when exists (select 1 from public.votes v where v.game_id = p_game and v.round = v_game.round
                               and v.voter_id = p.user_id and v.suspect_id = v_faker) then 100
                else 0 end), '{}'::jsonb)
    into v_deltas
  from public.players p
  join public.roles r on r.game_id = p.game_id and r.round = v_game.round and r.user_id = p.user_id
  where p.game_id = p_game;

  if p_apply then
    update public.players p set score = p.score + (v_deltas ->> p.user_id::text)::int
     where p.game_id = p_game and coalesce((v_deltas ->> p.user_id::text)::int, 0) <> 0;
  end if;

  return jsonb_build_object(
    'round', v_game.round,
    'word', v_word.word,
    'category', v_word.category,
    'faker', (select jsonb_build_object('user_id', p.user_id, 'name', p.name, 'color', p.color, 'is_bot', p.is_bot)
                from public.players p where p.game_id = p_game and p.user_id = v_faker),
    'caught', v_caught,
    'ai_suspect', (select jsonb_build_object('user_id', p.user_id, 'name', p.name)
                     from public.players p where p.game_id = p_game and p.user_id = v_ai),
    'ai_correct', coalesce(v_ai = v_faker, false),
    'clues', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', c.user_id, 'name', p.name, 'color', p.color, 'is_bot', p.is_bot, 'clue', c.clue,
               'similarity', c.similarity,
               'votes', (select count(*) from public.votes v
                          where v.game_id = p_game and v.round = v_game.round and v.suspect_id = c.user_id))
             order by c.similarity desc nulls last, c.id)
      from public.clues c join public.players p on p.game_id = c.game_id and p.user_id = c.user_id
      where c.game_id = p_game and c.round = v_game.round), '[]'::jsonb),
    'scores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', p.user_id, 'name', p.name, 'color', p.color, 'is_bot', p.is_bot, 'score', p.score,
               'delta', coalesce((v_deltas ->> p.user_id::text)::int, 0))
             order by p.score desc, p.joined_at)
      from public.players p where p.game_id = p_game), '[]'::jsonb)
  );
end $$;
revoke execute on function private.build_result(bigint, boolean, boolean) from public, anon, authenticated;

-- ============ reveal (changed): caught → 'guess' phase, scores not applied yet ============
create or replace function public.reveal(p_game bigint)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_game public.games;
  v_res  jsonb;
begin
  select * into v_game from public.games where id = p_game for update;
  if not found then raise exception 'No such game' using errcode = 'P0002'; end if;
  if v_game.host_id is distinct from auth.uid() then raise exception 'Only the host can do that' using errcode = '42501'; end if;
  if v_game.phase in ('guess', 'reveal') then return v_game.last_result; end if;   -- idempotent
  if v_game.phase not in ('clue', 'vote') then raise exception 'No round to reveal' using errcode = 'P0001'; end if;

  -- bot votes: innocent bot → lowest-similarity clue that isn't its own; faker bot → lowest innocent
  insert into public.votes (game_id, round, voter_id, suspect_id)
  select p_game, v_game.round, b.user_id, s.user_id
  from public.players b
  join public.roles r on r.game_id = p_game and r.round = v_game.round and r.user_id = b.user_id
  cross join lateral (
    select c.user_id from public.clues c
    where c.game_id = p_game and c.round = v_game.round and c.user_id <> b.user_id and c.similarity is not null
    order by c.similarity asc, c.id limit 1
  ) s
  where b.game_id = p_game and b.is_bot
    and not exists (select 1 from public.votes v
                    where v.game_id = p_game and v.round = v_game.round and v.voter_id = b.user_id)
  on conflict do nothing;

  v_res := private.build_result(p_game, false, false);
  if (v_res ->> 'caught')::boolean then
    v_res := v_res || jsonb_build_object('guess', jsonb_build_object('pending', true), 'stolen', false);
    update public.games set phase = 'guess', phase_ends_at = now() + interval '20 seconds', last_result = v_res
     where id = p_game;
  else
    v_res := private.build_result(p_game, true, false) || jsonb_build_object('guess', null, 'stolen', false);
    update public.games set phase = 'reveal', phase_ends_at = null, last_result = v_res where id = p_game;
  end if;
  return v_res;
end $$;

-- ============ faker_guess ============
create or replace function public.faker_guess(p_game bigint, p_guess text)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_game   public.games;
  v_faker  uuid;
  v_is_bot boolean;
  v_word   text;
  v_guess  text := lower(btrim(coalesce(p_guess, '')));
  v_by     text;
  v_ok     boolean;
  v_res    jsonb;
begin
  select * into v_game from public.games where id = p_game for update;
  if not found then raise exception 'No such game' using errcode = 'P0002'; end if;
  if v_game.phase <> 'guess' then raise exception 'No guess to make right now' using errcode = 'P0001'; end if;
  if char_length(v_guess) not between 1 and 40 then raise exception 'Guess one word' using errcode = 'P0001'; end if;

  select r.user_id, p.is_bot into v_faker, v_is_bot
    from public.roles r join public.players p on p.game_id = r.game_id and p.user_id = r.user_id
   where r.game_id = p_game and r.round = v_game.round and r.is_faker;

  if not v_is_bot and auth.uid() = v_faker then
    v_by := 'human';
  elsif v_is_bot and (auth.uid() = v_game.host_id
                      or coalesce(auth.jwt() ->> 'role', '') = 'service_role') then
    v_by := 'bot';
  else
    raise exception 'Only the faker can guess' using errcode = '42501';
  end if;

  select lower(word) into v_word from public.word_bank where id = v_game.word_id;
  v_ok := regexp_replace(v_guess, '(es|s)$', '') = regexp_replace(v_word, '(es|s)$', '');

  v_res := private.build_result(p_game, true, v_ok)
        || jsonb_build_object('guess', jsonb_build_object('word', btrim(p_guess), 'correct', v_ok, 'by', v_by),
                              'stolen', v_ok);
  update public.games set phase = 'reveal', phase_ends_at = null, last_result = v_res where id = p_game;
  return v_res;
end $$;

-- ============ skip_guess (timer ran out) ============
create or replace function public.skip_guess(p_game bigint)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_game public.games;
  v_res  jsonb;
begin
  select * into v_game from public.games where id = p_game for update;
  if not found then raise exception 'No such game' using errcode = 'P0002'; end if;
  if v_game.host_id is distinct from auth.uid() then raise exception 'Only the host can do that' using errcode = '42501'; end if;
  if v_game.phase = 'reveal' then return v_game.last_result; end if;     -- idempotent (guess just landed)
  if v_game.phase <> 'guess' then raise exception 'No guess to skip' using errcode = 'P0001'; end if;
  v_res := private.build_result(p_game, true, false)
        || jsonb_build_object('guess', jsonb_build_object('timeout', true), 'stolen', false);
  update public.games set phase = 'reveal', phase_ends_at = null, last_result = v_res where id = p_game;
  return v_res;
end $$;

-- start_round must also accept a new round after 'reveal' only (unchanged), so 'guess' blocks it. ✔

-- ============ bot guess helper (service_role only) ============
create or replace function public.bot_guess_word(p_vec extensions.vector, p_category text)
returns text
language sql stable
security invoker
set search_path = ''
as $$
  select w.word from public.word_bank w
  where w.category = p_category and w.embedding is not null
  order by extensions.cosine_distance(w.embedding, p_vec)
  limit 1;
$$;

revoke execute on function public.faker_guess(bigint, text)                     from public, anon;
revoke execute on function public.skip_guess(bigint)                            from public, anon;
revoke execute on function public.bot_guess_word(extensions.vector, text)       from public, anon, authenticated;
grant  execute on function public.faker_guess(bigint, text)                     to authenticated, service_role;
grant  execute on function public.skip_guess(bigint)                            to authenticated;
grant  execute on function public.bot_guess_word(extensions.vector, text)       to service_role;
