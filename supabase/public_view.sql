-- Public view (kollektive-kugel.de, no login): "Panels laden" without a session.
-- Run once in Supabase → SQL Editor, after setup.sql. Safe to run again.
--
-- Anyone with the link can call these two functions. They return only the panel
-- code and the small sphere texture (512 px JPEG) of each design: no student IDs,
-- no full-size PNG. Like list_designs / design_textures, only designs whose
-- panel still belongs to the uploader count.
--
-- To make the designs private again:
--   revoke execute on function public.public_designs() from anon;
--   revoke execute on function public.public_design_textures(text[]) from anon;

create or replace function public.public_designs()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('status', 'ok', 'designs', coalesce((
    select jsonb_agg(jsonb_build_object('code', t.code, 'ico_face', t.ico_face,
                                        'sub_face', t.sub_face, 'updated_at', d.updated_at))
    from public.designs d
    join public.tiles t on t.code = d.code and t.student_id = d.student_id
  ), '[]'::jsonb));
$$;

create or replace function public.public_design_textures(p_codes text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(cardinality(p_codes), 0) > 30 then
    return jsonb_build_object('status', 'too_many');
  end if;
  return jsonb_build_object('status', 'ok', 'textures', coalesce((
    select jsonb_agg(jsonb_build_object('code', t.code, 'ico_face', t.ico_face,
                                        'sub_face', t.sub_face, 'updated_at', d.updated_at,
                                        'texture', translate(encode(d.texture, 'base64'), E'\n', '')))
    from public.designs d
    join public.tiles t on t.code = d.code and t.student_id = d.student_id
    where d.code = any (p_codes)
  ), '[]'::jsonb));
end;
$$;

revoke all on function public.public_designs()                from public, anon, authenticated;
revoke all on function public.public_design_textures(text[])  from public, anon, authenticated;
grant execute on function public.public_designs()             to anon;
grant execute on function public.public_design_textures(text[]) to anon;
