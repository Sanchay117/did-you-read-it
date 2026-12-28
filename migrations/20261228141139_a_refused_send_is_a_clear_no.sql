-- Sending something that was already sent, deleted, or isn't yours used to answer
-- like a crash (500). Now it answers "conflict" (409), so the app can explain it.

create or replace function public.send_document(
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
      raise sqlstate 'PT409' using message = 'There is no draft to send here.';
    end if;
    return stamped;
  end
  $$;
