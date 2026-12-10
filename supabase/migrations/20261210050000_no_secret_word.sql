-- FAKER issue #6: a clue may not be the secret word, contain it, or be a plural/singular of it.
-- Only for innocents: rejecting the faker would let them probe guesses until one is "rejected"
-- (an oracle for the secret word). A faker who guesses the word just gets lucky.
-- BEFORE INSERT trigger: rejected rows are never written, so the player can simply try again
-- (the unique (game_id, round, user_id) slot stays free). Clients cannot bypass it.

create or replace function public.clues_no_secret_word()
returns trigger
language plpgsql
security definer          -- word_bank is unreadable by players; this only reads the round's word
set search_path = ''
as $$
declare
  v_word text;
  v_clue text := lower(btrim(new.clue));
  stem   text;
  cstem  text;
begin
  -- the word for this player's round: via roles (the caller must have a role) → games → word_bank
  select lower(w.word) into v_word
    from public.roles r
    join public.games g on g.id = r.game_id and g.round = r.round
    join public.word_bank w on w.id = g.word_id
   where r.game_id = new.game_id and r.round = new.round and r.user_id = new.user_id
     and not r.is_faker;

  if v_word is null then return new; end if;   -- faker, or no role (RLS "give clue" rejects that anyway)

  stem  := regexp_replace(v_word, '(es|s)$', '');
  cstem := regexp_replace(v_clue, '(es|s)$', '');

  if v_clue = v_word                                  -- exact (any case)
     or position(v_word in v_clue) > 0                -- contains it: lifeguards, superpizza
     or v_clue in (v_word || 's', v_word || 'es')     -- plurals
     or (length(stem) >= 3 and cstem = stem)          -- singular of a plural word: scissor ↔ scissors
  then
    raise exception 'No saying the word! 🤫' using errcode = 'P0001', hint = 'secret_word';
  end if;
  return new;
end $$;

revoke execute on function public.clues_no_secret_word() from public, anon, authenticated;

drop trigger if exists clues_no_secret_word on public.clues;
create trigger clues_no_secret_word before insert on public.clues
  for each row execute function public.clues_no_secret_word();
