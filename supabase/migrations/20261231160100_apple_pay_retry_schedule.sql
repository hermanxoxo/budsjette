-- The URL and existing integration token are injected into Vault out of band.
-- This migration stores neither value in source control or migration history.
do $schedule$
declare
  current_job bigint;
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'budsjette_apple_pay_project_url')
     or not exists (select 1 from vault.decrypted_secrets where name = 'budsjette_apple_pay_integration_token') then
    raise exception 'Apple Pay retry Vault entries are missing';
  end if;

  select jobid into current_job from cron.job where jobname = 'budsjette-apple-pay-push-retry';
  if current_job is not null then perform cron.unschedule(current_job); end if;

  perform cron.schedule(
    'budsjette-apple-pay-push-retry',
    '* * * * *',
    $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'budsjette_apple_pay_project_url') || '/functions/v1/apple-pay',
        headers := jsonb_build_object(
          'content-type', 'application/json',
          'x-budsjette-integration-token',
          (select decrypted_secret from vault.decrypted_secrets where name = 'budsjette_apple_pay_integration_token')
        ),
        body := '{"action":"retry_pending_pushes"}'::jsonb,
        timeout_milliseconds := 10000
      );
    $job$
  );
end
$schedule$;
