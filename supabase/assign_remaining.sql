-- Assign a panel to every student who hasn't drawn, after the draw has closed.
-- Paste into Supabase → SQL Editor → Run. Run it once; a second run only
-- picks up students added since.
--
-- Students are taken in random order. Each one gets a random free field in
-- the group (icosahedron face) with the fewest members at that moment, so the
-- smallest groups fill up first and the groups end up as even as possible.
-- All panels assigned here share one assigned_at, so they can be undone:
--   update tiles set student_id = null, assigned_at = null
--   where assigned_at = '<time from the result>';

do $$
declare
  v_now  timestamptz := now();
  v_id   text;
  v_code text;
begin
  -- Nobody can roll at the same time and race this script for a panel.
  lock table public.tiles in share row exclusive mode;

  for v_id in
    select s.student_id from public.students s
    where not exists (select 1 from public.tiles t where t.student_id = s.student_id)
    order by random()
  loop
    select t.code into v_code
    from public.tiles t
    where t.student_id is null
    order by (select count(*) from public.tiles m
              where m.ico_face = t.ico_face and m.student_id is not null),
             random()
    limit 1;

    if not found then
      raise notice 'No free panels left; % and later students got none.', v_id;
      exit;
    end if;

    update public.tiles set student_id = v_id, assigned_at = v_now where code = v_code;
  end loop;
end;
$$;

-- Result: members per group, and how many of them were assigned just now.
select ico_face as gruppe,
       count(student_id) as mitglieder,
       count(*) filter (where assigned_at = (select max(assigned_at) from public.tiles)) as neu,
       (select max(assigned_at) from public.tiles) as zugewiesen_um
from public.tiles
group by ico_face
order by ico_face;
