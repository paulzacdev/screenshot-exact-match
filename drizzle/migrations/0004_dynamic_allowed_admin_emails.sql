create table public.allowed_admin_emails (
  email text primary key,
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on public.allowed_admin_emails to authenticated;
grant all on public.allowed_admin_emails to service_role;

alter table public.allowed_admin_emails enable row level security;

create policy "admins manage allowed admin emails"
on public.allowed_admin_emails for all to authenticated
using ((select public.has_role((select auth.uid()), 'admin')))
with check ((select public.has_role((select auth.uid()), 'admin')));

create or replace function public.normalize_allowed_admin_email()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.email := lower(btrim(new.email));
  if new.email = '' then
    raise exception 'L adresse e-mail administrateur est requise';
  end if;
  return new;
end;
$$;

create trigger normalize_allowed_admin_email
before insert or update on public.allowed_admin_emails
for each row execute function public.normalize_allowed_admin_email();

create or replace function public.is_allowed_admin_email(_email text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.allowed_admin_emails
    where email = lower(btrim(coalesce(_email, '')))
  );
$$;

revoke execute on function public.is_allowed_admin_email(text) from public;
grant execute on function public.is_allowed_admin_email(text) to anon, authenticated, service_role;

create or replace function public.claim_admin_role()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  _user_id uuid := auth.uid();
  _email text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
begin
  if _user_id is null or not public.is_allowed_admin_email(_email) then
    return false;
  end if;
  insert into public.user_roles (user_id, role)
  values (_user_id, 'admin')
  on conflict (user_id, role) do nothing;
  return true;
end;
$$;

revoke execute on function public.claim_admin_role() from public, anon;
grant execute on function public.claim_admin_role() to authenticated, service_role;

create or replace function public.assign_allowed_admin_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_allowed_admin_email(new.email) then
    insert into public.user_roles (user_id, role)
    values (new.id, 'admin')
    on conflict (user_id, role) do nothing;
  end if;
  return new;
end;
$$;

create or replace function public.grant_admin_by_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_allowed_admin_email(new.email) then
    insert into public.user_roles (user_id, role)
    values (new.id, 'admin')
    on conflict (user_id, role) do nothing;
  end if;
  return new;
end;
$$;

create or replace function public.handle_first_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_allowed_admin_email(new.email) then
    insert into public.user_roles (user_id, role)
    values (new.id, 'admin')
    on conflict (user_id, role) do nothing;
  end if;
  return new;
end;
$$;

create or replace function public.revoke_removed_admin_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.user_roles
  where role = 'admin'
    and user_id in (select id from auth.users where lower(email) = old.email);
  return old;
end;
$$;

create trigger revoke_removed_admin_email
after delete or update of email on public.allowed_admin_emails
for each row execute function public.revoke_removed_admin_email();

insert into public.allowed_admin_emails (email)
values ('zacpaul437@gmail.com'), ('med3156987655@gmail.com')
on conflict (email) do nothing;

insert into public.user_roles (user_id, role)
select u.id, 'admin'
from auth.users u
join public.allowed_admin_emails a on a.email = lower(u.email)
on conflict (user_id, role) do nothing;

revoke execute on function public.assign_allowed_admin_role() from public, anon, authenticated;
revoke execute on function public.grant_admin_by_email() from public, anon, authenticated;
revoke execute on function public.handle_first_admin() from public, anon, authenticated;
revoke execute on function public.revoke_removed_admin_email() from public, anon, authenticated;
revoke execute on function public.normalize_allowed_admin_email() from public, anon, authenticated;