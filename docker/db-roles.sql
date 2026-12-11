\getenv auth_password KFZ_AUTH_DB_PASSWORD
\getenv rest_password KFZ_REST_DB_PASSWORD

alter role supabase_auth_admin password :'auth_password';
alter role authenticator password :'rest_password';
