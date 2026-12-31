-- 코트콕 '코트 확인': 대시보드와 함께 쓰는 월별 확정 코트를 읽고, 총무만 고친다.
-- 대시보드 설정(hd_store의 config) 가운데 코트 날짜(days)만 꺼내 준다. 다른 자료는 나가지 않는다.
create or replace function public.hc_court_days() returns jsonb
language sql security definer set search_path = '' stable as $$
  select coalesce((select data->'days' from public.hd_store where id = 'config'), '{}'::jsonb)
$$;
revoke all on function public.hc_court_days() from public;
grant execute on function public.hc_court_days() to anon;
-- 코트콕에서 총무가 고치기: 운영자 번호가 맞을 때만, 날짜 하나의 코트 하나만 바꾼다.
-- p_time이 null이면 적어 둔 것을 지워 기본으로 돌린다. 설정의 다른 자료는 그대로 둔다.
create or replace function public.hc_admin_set_court(p_pin text, p_day text, p_court text, p_time text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d jsonb; days jsonb; one jsonb;
begin
  if not public.hc_pin_ok(p_pin) then raise exception 'bad pin'; end if;
  if p_day !~ '^20[0-9]{2}-[01][0-9]-[0-3][0-9]$' or p_court not in ('1','2','3','8','9','10') or length(p_time) > 12 then raise exception 'bad value'; end if;
  select data into d from public.hd_store where id = 'config' for update;
  if d is null then raise exception 'no config'; end if;
  days := coalesce(d->'days', '{}'::jsonb);
  one := coalesce(days->p_day, '{}'::jsonb);
  one := case when p_time is null then one - p_court else one || jsonb_build_object(p_court, p_time) end;
  days := case when one = '{}'::jsonb then days - p_day else days || jsonb_build_object(p_day, one) end;
  update public.hd_store set data = d || jsonb_build_object('days', days) where id = 'config';
  return days;
end $$;
revoke all on function public.hc_admin_set_court(text, text, text, text) from public;
grant execute on function public.hc_admin_set_court(text, text, text, text) to anon;
notify pgrst, 'reload schema';
