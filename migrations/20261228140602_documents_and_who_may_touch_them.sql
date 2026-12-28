-- Did you read it?
--
-- One row per document. The row starts when someone opens their document to read
-- it, and it is finished once, when they send it.
--
-- Two promises live in this file, not in the app:
--   1. A draft is private. Only its sender can see that it exists.
--   2. Once it is sent, nobody can change it. Not even its sender.
--
-- There are no accounts. The sender's browser makes up a secret and keeps it.
-- We store only a fingerprint of that secret, and the rules compare the two.


-- What a visitor is holding ---------------------------------------------------
-- A visitor can hold two things: the id from a link, and a sender's secret.
-- The four functions at the bottom put them here for the length of one request,
-- and the rules read them. The web API can't reach this schema.

create schema private;
grant usage on schema private to anon;

create function private.held_id() returns uuid
  language sql stable security invoker set search_path = ''
  as $$ select nullif(current_setting('visitor.id', true), '')::uuid $$;

create function private.held_secret_hash() returns text
  language sql stable security invoker set search_path = ''
  as $$ select encode(sha256(convert_to(nullif(current_setting('visitor.secret', true), ''), 'UTF8')), 'hex') $$;

create function private.hold(id uuid, secret text) returns void
  language sql volatile security invoker set search_path = ''
  as $$ select set_config('visitor.id', id::text, true), set_config('visitor.secret', coalesce(secret, ''), true) $$;

grant execute on function private.held_id(), private.held_secret_hash(), private.hold(uuid, text) to anon;


-- Checks a sent row has to pass ------------------------------------------------

create function private.total(seconds integer[]) returns bigint
  language sql immutable security invoker set search_path = ''
  as $$ select coalesce(sum(s), 0) from unnest(seconds) as s $$;

-- True when the kept sections are real ones, in order, with no repeats.
create function private.picks_from(kept integer[], how_many integer) returns boolean
  language sql immutable security invoker set search_path = ''
  as $$
    select coalesce(bool_and(k is not null and k >= 0 and k < how_many and (before is null or k > before)), false)
    from (select k, lag(k) over (order by place) as before from unnest(kept) with ordinality as t(k, place)) as sections
  $$;

grant execute on function private.total(integer[]), private.picks_from(integer[], integer) to anon;


-- The table --------------------------------------------------------------------

create table public.documents (
  -- The id in the link. Random, so it can't be guessed.
  id          uuid primary key,

  -- A fingerprint (SHA-256) of the sender's secret.
  sender_hash text not null,

  -- Our clock, never the sender's.
  opened_at   timestamptz not null default now(),
  sent_at     timestamptz,

  -- One fingerprint per section, taken before the reading starts. They are made
  -- with the key in the link, so they tell us nothing about the text. The reader's
  -- browser checks them, so a changed text can't borrow an old time.
  prints      text[] not null,

  -- Filled in once, when it is sent.
  kept        integer[],               -- which of those sections were sent
  timed       boolean not null default true,
  seconds     integer[],               -- the time on each of them, empty if the sender left it out
  body        text,                    -- the document, locked in the sender's browser

  constraint sender_hash_looks_right check (sender_hash ~ '^[0-9a-f]{64}$'),
  constraint one_to_eighty_sections  check (cardinality(prints) between 1 and 80),
  constraint prints_are_short        check (length(array_to_string(prints, '', '?')) <= 80 * 32),
  constraint body_has_a_limit        check (length(body) <= 700000),

  constraint sent_means_complete check (
    sent_at is null or (body is not null and kept is not null and cardinality(kept) > 0)
  ),
  constraint kept_sections_were_there_at_the_start check (
    sent_at is null or private.picks_from(kept, cardinality(prints))
  ),
  constraint one_time_per_section check (
    sent_at is null
    or (timed and seconds is not null and cardinality(seconds) = cardinality(kept) and array_position(seconds, null) is null)
    or (not timed and seconds is null)
  ),
  constraint no_negative_time check (0 <= all (seconds)),

  -- Nobody can claim 20 minutes after 1. The ten seconds are for a slow connection.
  constraint time_fits_our_clock check (
    sent_at is null or private.total(seconds) <= extract(epoch from sent_at - opened_at) + 10
  )
);


-- Sending happens once --------------------------------------------------------
-- This runs for every role, ours included.

create function private.stamp_and_freeze() returns trigger
  language plpgsql security invoker set search_path = ''
  as $$
  begin
    if old.sent_at is not null then
      raise exception 'This was already sent, so it can''t be changed.' using errcode = 'restrict_violation';
    end if;
    new.id          := old.id;
    new.sender_hash := old.sender_hash;
    new.opened_at   := old.opened_at;
    new.prints      := old.prints;
    new.sent_at     := now();
    return new;
  end
  $$;

create trigger stamp_and_freeze before update on public.documents
  for each row execute function private.stamp_and_freeze();


-- Who may do what -------------------------------------------------------------

alter table public.documents enable row level security;

create policy "open it with the link, or if it is your own draft" on public.documents
  for select to anon
  using (
    id = (select private.held_id())
    and (sent_at is not null or sender_hash = (select private.held_secret_hash()))
  );

create policy "start your own draft" on public.documents
  for insert to anon
  with check (
    id = (select private.held_id())
    and sender_hash = (select private.held_secret_hash())
    and sent_at is null
  );

create policy "send your own draft, once" on public.documents
  for update to anon
  using (
    id = (select private.held_id())
    and sender_hash = (select private.held_secret_hash())
    and sent_at is null
  )
  with check (
    id = (select private.held_id())
    and sender_hash = (select private.held_secret_hash())
  );

create policy "delete your own" on public.documents
  for delete to anon
  using (
    id = (select private.held_id())
    and sender_hash = (select private.held_secret_hash())
  );

-- Column by column. The two clocks are missing on purpose: nobody can write them.
grant select (id, opened_at, sent_at, prints, kept, timed, seconds, body) on public.documents to anon;
grant insert (id, sender_hash, prints) on public.documents to anon;
grant update (kept, timed, seconds, body) on public.documents to anon;
grant delete on public.documents to anon;


-- The only four things the app can ask for ------------------------------------
-- They run with the visitor's own rights, so every rule above applies to them.

-- Starts the clock. Asking twice is fine: the first start time stays.
create function public.start_reading(id uuid, secret text, prints text[]) returns timestamptz
  language plpgsql volatile security invoker set search_path = ''
  as $$
  declare
    started timestamptz;
  begin
    if length(secret) < 20 then
      raise exception 'The secret is too short.' using errcode = 'check_violation';
    end if;
    perform private.hold(start_reading.id, start_reading.secret);

    select d.opened_at into started from public.documents d where d.id = start_reading.id and d.sent_at is null;
    if found then
      return started;
    end if;

    insert into public.documents (id, sender_hash, prints)
      values (start_reading.id, private.held_secret_hash(), start_reading.prints);
    select d.opened_at into started from public.documents d where d.id = start_reading.id;
    return started;
  end
  $$;

-- Sends a draft, and answers with the time we stamped on it.
create function public.send_document(
  id uuid, secret text, body text, kept integer[], timed boolean, seconds integer[] default null
) returns timestamptz
  language plpgsql volatile security invoker set search_path = ''
  as $$
  declare
    stamped timestamptz;
  begin
    perform private.hold(send_document.id, send_document.secret);
    update public.documents d
      set body = send_document.body, kept = send_document.kept,
          timed = send_document.timed, seconds = send_document.seconds
      where d.id = send_document.id and d.sent_at is null
      returning d.sent_at into stamped;
    if stamped is null then
      raise exception 'There is no draft to send here.' using errcode = 'no_data_found';
    end if;
    return stamped;
  end
  $$;

-- What someone with the link gets. A draft gives them nothing.
create function public.open_link(id uuid)
  returns table (opened_at timestamptz, sent_at timestamptz, prints text[], kept integer[], timed boolean, seconds integer[], body text)
  language plpgsql volatile security invoker set search_path = ''
  as $$
  begin
    perform private.hold(open_link.id, null);
    return query
      select d.opened_at, d.sent_at, d.prints, d.kept, d.timed, d.seconds, d.body
      from public.documents d
      where d.id = open_link.id and d.sent_at is not null;
  end
  $$;

-- Deletes a document for good. True if there was one to delete.
create function public.delete_document(id uuid, secret text) returns boolean
  language plpgsql volatile security invoker set search_path = ''
  as $$
  begin
    perform private.hold(delete_document.id, delete_document.secret);
    delete from public.documents d where d.id = delete_document.id;
    return found;
  end
  $$;

grant execute on function
  public.start_reading(uuid, text, text[]),
  public.send_document(uuid, text, text, integer[], boolean, integer[]),
  public.open_link(uuid),
  public.delete_document(uuid, text)
to anon;
