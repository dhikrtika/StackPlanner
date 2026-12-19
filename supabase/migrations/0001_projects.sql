-- Share links. Anyone (anon) may create and read a project; nobody may change or delete one.
create table public.projects (
  id         text primary key
             check (id ~ '^[A-Za-z0-9]{8}$'),
  data       jsonb not null
             check (jsonb_typeof(data) = 'object'
                    and octet_length(data::text) <= 102400),
  version    int not null default 1 check (version >= 1),
  created_at timestamptz not null default now()
);

-- RLS on: with no policy, everything is denied.
alter table public.projects enable row level security;

-- Anonymous visitors may only INSERT and SELECT.
create policy "anon can insert projects"
  on public.projects for insert to anon
  with check (true);

create policy "anon can read projects"
  on public.projects for select to anon
  using (true);

-- Second layer: table privileges match the policies.
revoke all on public.projects from anon, authenticated;
grant select, insert on public.projects to anon;
