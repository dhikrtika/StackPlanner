-- Run only AFTER the app version that calls get_project (0002) is live, otherwise live links break.
-- Closes direct table reads, so a canvas can only be opened by someone who has its id.
drop policy "anon can read projects" on public.projects;
revoke select on public.projects from anon;
