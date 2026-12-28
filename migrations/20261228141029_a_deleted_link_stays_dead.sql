-- The first version let the sender's browser pick the id in the link. That left a
-- way around "once it is sent, nobody can change it": delete the document, read it
-- again, and send a better time under the same link.
--
-- Now we pick the id. A deleted link can never open anything again.

drop function public.start_reading(uuid, text, text[]);

create function public.start_reading(secret text, prints text[])
  returns table (id uuid, opened_at timestamptz)
  language plpgsql volatile security invoker set search_path = ''
  as $$
  declare
    new_id constant uuid := gen_random_uuid();
  begin
    if coalesce(length(start_reading.secret), 0) < 20 then
      raise exception 'The secret is too short.' using errcode = 'check_violation';
    end if;
    perform private.hold(new_id, start_reading.secret);
    return query
      insert into public.documents as d (id, sender_hash, prints)
        values (new_id, private.held_secret_hash(), start_reading.prints)
        returning d.id, d.opened_at;
  end
  $$;

grant execute on function public.start_reading(text, text[]) to anon;
