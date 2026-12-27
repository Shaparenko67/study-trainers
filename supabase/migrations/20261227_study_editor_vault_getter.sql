-- Permanent server-only Vault key retrieval. No provisioning code or challenge values.
-- Prerequisite: the existing Supabase Vault extension is installed.
begin;
create or replace function study_editor_private.read_editor_key()
returns text language sql stable security definer set search_path='' as $$
  select decrypted_secret from vault.decrypted_secrets where name='study_editor_github_private_key_v1';
$$;
revoke all on function study_editor_private.read_editor_key() from public,anon,authenticated,service_role;
grant execute on function study_editor_private.read_editor_key() to postgres;
commit;
-- Only the built-in Edge database connection as postgres may call it.
-- Do not expose study_editor_private via the Data API or select/print the PEM.
