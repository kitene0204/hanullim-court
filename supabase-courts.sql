-- 코트콕 '코트' 탭: 대시보드에서 총무가 정한 월별 확정 코트를 읽기만 한다.
-- 대시보드 설정(hd_store의 config) 가운데 코트 날짜(days)만 꺼내 준다. 다른 자료는 나가지 않는다.
create or replace function public.hc_court_days() returns jsonb
language sql security definer set search_path = '' stable as $$
  select coalesce((select data->'days' from public.hd_store where id = 'config'), '{}'::jsonb)
$$;
revoke all on function public.hc_court_days() from public;
grant execute on function public.hc_court_days() to anon;
notify pgrst, 'reload schema';
