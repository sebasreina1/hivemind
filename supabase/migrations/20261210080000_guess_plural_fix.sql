-- FAKER v3 fix: faker_guess matched plurals wrongly for words ending in s (octopus, tennis).
-- Same function as 20261210070000, only the comparison changes.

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
  -- exact, or a plural of the word, or the singular of a plural word. (Stripping a trailing 's' from both
  -- sides broke words that end in s: "octopus" → "octopu".)
  v_ok := v_guess = v_word
       or v_guess in (v_word || 's', v_word || 'es')
       or v_word  in (v_guess || 's', v_guess || 'es');

  v_res := private.build_result(p_game, true, v_ok)
        || jsonb_build_object('guess', jsonb_build_object('word', btrim(p_guess), 'correct', v_ok, 'by', v_by),
                              'stolen', v_ok);
  update public.games set phase = 'reveal', phase_ends_at = null, last_result = v_res where id = p_game;
  return v_res;
end $$;
