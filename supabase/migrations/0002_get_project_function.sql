-- Run BEFORE the app version that calls these functions goes live (0003 comes after it).
-- Adds a way to open or create one canvas per call. Direct table access keeps working for now.

-- Opens one canvas by its exact id. An unknown id gives no rows.
-- Keep "returns table": Supabase's GraphQL API, which can call a function many times
-- in one request, skips this return type and the void below.
create function public.get_project(project_id text)
returns table (data jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select p.data from public.projects as p where p.id = get_project.project_id;
$$;

-- Saves one canvas. The table's checks still apply, and nothing is returned.
create function public.create_project(project_id text, project_data jsonb, project_version int)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.projects (id, data, version)
  values (create_project.project_id, create_project.project_data, create_project.project_version);
$$;

-- New functions are open to everyone by default; only anon needs these.
revoke all on function public.get_project(text) from public, authenticated;
revoke all on function public.create_project(text, jsonb, int) from public, authenticated;
grant execute on function public.get_project(text) to anon;
grant execute on function public.create_project(text, jsonb, int) to anon;

-- Tell the Supabase API about the new functions.
notify pgrst, 'reload schema';
