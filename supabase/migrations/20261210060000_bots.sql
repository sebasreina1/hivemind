-- FAKER v2: AI players (🤖) and solo games. Contract: docs/FAKER.md → "v2: AI players".
-- (Version 20261210060000: 20261210050000 is already taken by no_secret_word.)

-- ============ bots are players without an auth user ============
alter table public.players drop constraint if exists players_user_id_fkey;
alter table public.roles   drop constraint if exists roles_user_id_fkey;
alter table public.clues   drop constraint if exists clues_user_id_fkey;
alter table public.votes   drop constraint if exists votes_voter_id_fkey;
alter table public.votes   drop constraint if exists votes_suspect_id_fkey;
-- humans are still protected: RLS policies require user_id / voter_id = auth.uid(); bots are written
-- only by security definer RPCs and by service_role (the `bots` Edge Function).

alter table public.players add column if not exists is_bot boolean not null default false;

-- ============ clue vocabulary for bots (no client access) ============
create table if not exists public.clue_vocab (
  word      text primary key check (word ~ '^[a-z]+$'),
  embedding extensions.vector(384)
);
alter table public.clue_vocab enable row level security;
revoke all on public.clue_vocab from anon, authenticated;

-- ============ grants for the `bots` Edge Function (service_role) ============
grant select on public.clue_vocab, public.players, public.roles to service_role;
grant update (embedding) on public.clue_vocab to service_role;
grant insert (game_id, round, user_id, clue, similarity) on public.clues to service_role;

-- nearest vocab words to p_rank (the word for innocents, the category for fakers), excluding the
-- secret word, its plurals, substrings either way, and clues already given this round.
create or replace function public.bot_candidates(
  p_rank extensions.vector, p_word_vec extensions.vector, p_word text,
  p_game bigint, p_round int, p_k int default 5)
returns table (word text, similarity float)
language sql stable
security invoker
set search_path = ''
as $$
  select v.word, 1 - extensions.cosine_distance(v.embedding, p_word_vec)
  from public.clue_vocab v
  where v.embedding is not null
    and position(v.word in lower(p_word)) = 0
    and position(lower(p_word) in v.word) = 0
    and regexp_replace(v.word, '(es|s)$', '') <> regexp_replace(lower(p_word), '(es|s)$', '')
    and not exists (select 1 from public.clues c
                    where c.game_id = p_game and c.round = p_round and lower(c.clue) = v.word)
  order by extensions.cosine_distance(v.embedding, p_rank)
  limit greatest(1, least(p_k, 20));
$$;
revoke execute on function public.bot_candidates(extensions.vector, extensions.vector, text, bigint, int, int)
  from public, anon, authenticated;
grant execute on function public.bot_candidates(extensions.vector, extensions.vector, text, bigint, int, int)
  to service_role;

-- ============ private helper: add one bot (not exposed through the API) ============
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.add_bot(p_game bigint)
returns public.players
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_names  text[] := array['🤖 Byte','🤖 Pixel','🤖 Echo','🤖 Nova','🤖 Glitch','🤖 Sprocket'];
  v_colors text[] := array['#4cc3ff','#ff7ad9','#c6f432','#ffa24c','#9d8cff','#3ddc97'];
  v_i int;
  v_player public.players;
begin
  if (select count(*) from public.players where game_id = p_game and is_bot) >= 6 then
    raise exception 'Max 6 AI players' using errcode = 'P0001';
  end if;
  select i into v_i from generate_series(1, 6) i
   where not exists (select 1 from public.players p where p.game_id = p_game and p.name = v_names[i])
   order by random() limit 1;
  insert into public.players (game_id, user_id, name, color, is_bot)
  values (p_game, gen_random_uuid(), v_names[v_i], v_colors[v_i], true)
  returning * into v_player;
  return v_player;
end $$;
revoke execute on function private.add_bot(bigint) from public, anon, authenticated;

-- ============ RPCs ============
create or replace function public.add_bot(p_game bigint)
returns public.players
language plpgsql security definer set search_path = public, extensions
as $$
declare v_game public.games;
begin
  select * into v_game from public.games where id = p_game for update;
  if not found then raise exception 'No such game' using errcode = 'P0002'; end if;
  if v_game.host_id is distinct from auth.uid() then raise exception 'Only the host can do that' using errcode = '42501'; end if;
  if v_game.phase <> 'lobby' then raise exception 'Add AI players in the lobby' using errcode = 'P0001'; end if;
  return private.add_bot(p_game);
end $$;

create or replace function public.remove_bot(p_game bigint, p_player bigint)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare v_game public.games;
begin
  select * into v_game from public.games where id = p_game for update;
  if not found then raise exception 'No such game' using errcode = 'P0002'; end if;
  if v_game.host_id is distinct from auth.uid() then raise exception 'Only the host can do that' using errcode = '42501'; end if;
  if v_game.phase <> 'lobby' then raise exception 'Remove AI players in the lobby' using errcode = 'P0001'; end if;
  delete from public.players where id = p_player and game_id = p_game and is_bot;
  if not found then raise exception 'No such AI player' using errcode = 'P0002'; end if;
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
  if not exists (select 1 from public.players where game_id = p_game and not is_bot) then
    raise exception 'Need at least 1 human player' using errcode = 'P0001';
  end if;
  while (select count(*) from public.players where game_id = p_game) < 3 loop
    perform private.add_bot(p_game);                 -- solo / duo games: fill the table with AI players
  end loop;

  select id into v_word from public.word_bank
   where id <> all (v_game.used_words) order by random() limit 1;
  if v_word is null then
    select id into v_word from public.word_bank order by random() limit 1;
    v_game.used_words := '{}';
  end if;
  -- the faker is random among humans AND bots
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

  -- bot votes: innocent bot → lowest-similarity clue that isn't its own;
  --            faker bot    → innocent with the lowest similarity (i.e. anyone but itself)
  insert into public.votes (game_id, round, voter_id, suspect_id)
  select p_game, v_game.round, b.user_id, s.user_id
  from public.players b
  join public.roles r on r.game_id = p_game and r.round = v_game.round and r.user_id = b.user_id
  cross join lateral (
    select c.user_id from public.clues c
    where c.game_id = p_game and c.round = v_game.round and c.user_id <> b.user_id
      and c.similarity is not null
    order by c.similarity asc, c.id
    limit 1
  ) s
  where b.game_id = p_game and b.is_bot
    and not exists (select 1 from public.votes v
                    where v.game_id = p_game and v.round = v_game.round and v.voter_id = b.user_id)
  on conflict do nothing;

  select count(*) into v_faker_votes from public.votes
   where game_id = p_game and round = v_game.round and suspect_id = v_faker;
  select coalesce(max(n), 0) into v_max_other from (
    select count(*) n from public.votes
     where game_id = p_game and round = v_game.round and suspect_id <> v_faker group by suspect_id) t;
  v_caught := v_faker_votes > 0 and v_faker_votes > v_max_other;

  select user_id into v_ai from public.clues
   where game_id = p_game and round = v_game.round and similarity is not null
   order by similarity asc, id limit 1;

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
               'delta', coalesce(d.delta, 0))
             order by p.score desc, p.joined_at)
      from public.players p left join _delta d on d.user_id = p.user_id
      where p.game_id = p_game), '[]'::jsonb)
  );

  update public.games set phase = 'reveal', phase_ends_at = null, last_result = v_result where id = p_game;
  return v_result;
end $$;

revoke execute on function public.add_bot(bigint)            from public, anon;
revoke execute on function public.remove_bot(bigint, bigint) from public, anon;
grant  execute on function public.add_bot(bigint)            to authenticated;
grant  execute on function public.remove_bot(bigint, bigint) to authenticated;

-- ============ seed: ~330 one-word hints ============
insert into public.clue_vocab (word) select unnest(array[
  -- adjectives
  'hot','cold','sweet','salty','sour','bitter','spicy','crunchy','soft','hard','wet','dry','loud','quiet',
  'round','square','sharp','heavy','light','tall','small','big','tiny','huge','fast','slow','fluffy','furry',
  'slimy','shiny','bright','dark','colorful','striped','spotted','wild','tame','cute','scary','funny','brave',
  'strong','weak','old','young','fresh','rotten','sticky','smooth','rough','frozen','warm','golden','silver',
  'wooden','metal','plastic','glass','paper','electric','noisy','smelly','tasty','healthy','greasy','creamy',
  'juicy','fancy','cheap','expensive','dangerous','safe','lazy','busy','sleepy','happy','angry','calm','deep',
  'high','flat','long','short','narrow','wide','empty','full','famous','secret','green','red','yellow','white',
  'black','orange','pink','blue','brown','clean','dirty','hollow','sparkly','giant','fierce','gentle',
  -- places
  'kitchen','ocean','sea','river','lake','mountain','forest','city','farm','school','office','park','garden',
  'zoo','circus','stadium','gym','pool','island','cave','space','sky','moon','sun','arctic','restaurant',
  'bakery','bank','prison','church','hotel','road','bridge','tower','ship','train','station','market','mall',
  'home','bathroom','bedroom','street','field','court','ring','tropics','africa','italy','japan','mexico',
  -- actions
  'run','swim','fly','jump','climb','dance','sing','eat','drink','cook','bake','cut','kick','throw','catch',
  'hit','drive','ride','walk','sleep','read','write','paint','build','fix','clean','wash','break','shout',
  'laugh','cry','fight','hunt','dig','grow','melt','burn','float','sink','spin','roll','bounce','slide',
  'shoot','score','win','race','chase','hide','teach','heal','rescue','protect','explore','travel','splash',
  'chew','bite','sniff','squeeze','pour','fry','punch','dive','glide',
  -- objects
  'ball','net','rope','stick','knife','fork','spoon','plate','cup','bowl','bottle','box','bag','hat','shoe',
  'glove','helmet','mask','coat','shirt','key','lock','door','window','wall','roof','chair','table','bed',
  'lamp','clock','phone','camera','computer','screen','wheel','engine','car','bike','boat','plane','rocket',
  'book','pen','brush','soap','towel','tool','hammer','nail','wire','button','card','ticket','map','coin',
  'money','gift','toy','racket','board','string','glasses','string','sword','flag','whistle','trophy','medal',
  -- nature & stuff
  'water','fire','ice','snow','rain','wind','sand','stone','rock','tree','leaf','flower','grass','wood',
  'feather','fur','scales','wing','tail','horn','egg','milk','bread','sugar','salt','meat','fruit',
  'vegetable','rice','oil','honey','cream','butter','sauce','tomato','dough','teeth','claws','beak','paws',
  'trunk','stripes','spots','shell','nest','jungle','wave','sunshine','smoke','steam','light','air',
  -- people & ideas
  'uniform','team','music','party','holiday','summer','winter','night','morning','birthday','danger',
  'adventure','science','history','king','queen','baby','friend','family','emergency','help','job',
  'money','work','game','sport','fun','dream','magic','mystery','danger','hero','star','circle'
]) on conflict (word) do nothing;
