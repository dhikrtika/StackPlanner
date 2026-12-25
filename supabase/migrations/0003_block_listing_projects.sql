-- Run only AFTER the app version that calls get_project and create_project (0002) is live,
-- otherwise opening and sharing canvases breaks.
-- Closes the table to anon. Direct reads could list every canvas, and direct inserts
-- could test many ids at once to find out which ones exist.
drop policy "anon can read projects" on public.projects;
drop policy "anon can insert projects" on public.projects;
revoke all on public.projects from anon;

-- Undo: run this by hand ONLY if an older app version has to work again after a rollback.
-- WARNING: it reopens listing, so anyone with the public key can read every canvas.
--   create policy "anon can insert projects" on public.projects for insert to anon with check (true);
--   create policy "anon can read projects" on public.projects for select to anon using (true);
--   grant select, insert on public.projects to anon;
