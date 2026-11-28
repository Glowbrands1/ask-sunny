-- ---------------------------------------------------------------------------
-- A SIGN-IN LINK REFUSED FOR THE MAILER'S HOURLY LIMIT IS NOT AN ATTEMPT.
--
-- Pau, 28 Nov 2026: "our Supabase has a limit of 2 invites per hour … we have
-- multiple people onboarding and we reach the limit. Make sure that the apps
-- check if it was sent or not … the code or the app or the automation will
-- resend the link once the cooldown period is over."
--
-- The hourly new-hire run already stops at the first rate-limit answer and
-- tries again the next hour, oldest hire first. But every refusal counted as
-- one of the person's MAX_AUTOMATIC_INVITE_ATTEMPTS (3): three hours in which
-- the limit was used up elsewhere (an admin's manual invites, a second hire)
-- and the person was handed to an admin without ever having been emailed.
--
-- `employee_access_record_invite` now records a refusal with error
-- `email_rate_limited` as before (status failed, the error, the time, the
-- audit row) but does not add it to `invite_attempts`. Every other failure
-- still counts. Nothing else changes: same signature, same grants.
--
-- The function body is the one in 20261006002000_woven_account_lifecycle.sql
-- (production's copy has the same logic, reformatted; checked 28 Nov 2026)
-- with only the `invite_attempts` line changed.
-- ---------------------------------------------------------------------------

create or replace function public.employee_access_record_invite(
  p_app_user_id uuid,
  p_outcome     text,
  p_error_code  text,
  p_set_by      text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  if p_outcome not in ('sent', 'failed') then
    raise exception 'record_invite_invalid_outcome' using errcode = 'invalid_parameter_value';
  end if;
  update public.employee_account_links
     set invite_delivery_status = p_outcome,
         invite_sent_at = case when p_outcome = 'sent' then now() else invite_sent_at end,
         invite_error = case when p_outcome = 'failed' then coalesce(nullif(p_error_code, ''), 'unknown') else null end,
         invite_attempts = invite_attempts
           + case when p_outcome = 'failed' and p_error_code = 'email_rate_limited' then 0 else 1 end,
         last_invite_attempt_at = now()
   where app_user_id = p_app_user_id and management = 'woven_linked';
  if not found then
    return false;
  end if;

  select u.email into v_email from public.app_users u where u.id = p_app_user_id;
  insert into public.app_user_audit (target_user_id, target_email, actor_user_id, actor_email, action, from_value, to_value)
  values (p_app_user_id, coalesce(v_email, ''), null, left(p_set_by, 120),
          case when p_outcome = 'sent' then 'invited' else 'invite_failed' end,
          null, case when p_outcome = 'failed' then coalesce(nullif(p_error_code, ''), 'unknown') else null end);
  return true;
end;
$$;
