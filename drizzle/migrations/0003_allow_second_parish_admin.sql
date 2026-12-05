create or replace function public.assign_allowed_admin_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if lower(coalesce(new.email, '')) in ('zacpaul437@gmail.com', 'med3156987655@gmail.com') then
    insert into public.user_roles (user_id, role)
    values (new.id, 'admin')
    on conflict (user_id, role) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists assign_allowed_admin_role on auth.users;
create trigger assign_allowed_admin_role
after insert on auth.users
for each row execute function public.assign_allowed_admin_role();

revoke execute on function public.assign_allowed_admin_role() from public, anon, authenticated;