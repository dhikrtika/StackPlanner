-- Run BEFORE the app version that calls get_project goes live (0003 comes after it).
-- Adds a way to open one canvas by its exact id. The old table read keeps working for now.
create function public.get_project(project_id text)
returns table (data jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select p.data from public.projects as p where p.id = project_id;
$$;

-- New functions are open to everyone by default; only anon needs this one.
revoke all on function public.get_project(text) from public, authenticated;
grant execute on function public.get_project(text) to anon;

-- Tell the Supabase API about the new function.
notify pgrst, 'reload schema';
