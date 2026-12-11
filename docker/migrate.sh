#!/bin/sh
set -eu
set -o pipefail

export PGCONNECT_TIMEOUT=5

# Apply each version once, with schema changes and the migration ledger in the same transaction.
{
  cat <<'SQL'
begin;
select pg_advisory_xact_lock(827341, 2);
create schema if not exists kfz_migrations;
revoke all on schema kfz_migrations from public, anon, authenticated;
create table if not exists kfz_migrations.applied (
  version text primary key,
  applied_at timestamptz not null default now()
);
SQL
  for path in /migrations/*.sql; do
    version=${path##*/}
    case "$version" in
      *[!A-Za-z0-9_.-]*) echo 'Ungültiger Migrationsdateiname.' >&2; exit 1 ;;
    esac
    cat <<SQL
select not exists (select 1 from kfz_migrations.applied where version = '$version') as needs_migration
\gset
\if :needs_migration
\i $path
insert into kfz_migrations.applied (version) values ('$version');
\endif
SQL
  done
  printf '%s\n' "notify pgrst, 'reload schema';" 'commit;'
} | psql -X -v ON_ERROR_STOP=1

# Other environments can run this image as a schema-only migration job.
if [ -z "${WORKSHOP_ADMIN_EMAIL:-}" ]; then
  exit 0
fi
: "${WORKSHOP_ADMIN_PASSWORD:?Missing WORKSHOP_ADMIN_PASSWORD}"

admin_id() {
  psql -XAt -v ON_ERROR_STOP=1 <<'SQL'
\getenv admin_email WORKSHOP_ADMIN_EMAIL
select id from auth.users where lower(email) = lower(:'admin_email');
SQL
}

if [ -z "$(admin_id)" ]; then
  # This token is short-lived, generated in the provisioning container and used only on the internal Auth API.
  base64url() { openssl base64 -A | tr '/+' '_-' | tr -d '='; }
  header=$(printf '%s' '{"alg":"HS256","typ":"JWT"}' | base64url)
  expiry=$(($(date +%s) + 300))
  claims=$(jq -nc --arg iss "$AUTH_JWT_ISSUER" --argjson exp "$expiry" \
    '{role:"service_role",aud:"authenticated",iss:$iss,exp:$exp}' | base64url)
  signature=$(printf '%s' "$header.$claims" | openssl dgst -sha256 -hmac "$JWT_SECRET" -binary | base64url)
  jq -n '{email: env.WORKSHOP_ADMIN_EMAIL, password: env.WORKSHOP_ADMIN_PASSWORD, email_confirm: true}' |
    curl --silent --show-error --fail --max-time 15 -o /dev/null \
      -H "Authorization: Bearer $header.$claims.$signature" \
      -H 'Content-Type: application/json' --data-binary @- "$AUTH_INTERNAL_URL/admin/users" ||
    [ -n "$(admin_id)" ]
fi

psql -X -v ON_ERROR_STOP=1 <<'SQL'
\getenv admin_email WORKSHOP_ADMIN_EMAIL
select id as admin_id from auth.users where lower(email) = lower(:'admin_email')
\gset
insert into workshop_private.admins (user_id) values (:'admin_id')
on conflict do nothing;
SQL
