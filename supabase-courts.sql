-- 코트콕 '코트 확인': 대시보드와 함께 쓰는 월별 확정 코트를 읽고, 총무만 고친다.
-- 대시보드 설정(hd_store의 config) 가운데 코트 날짜(days)만 꺼내 준다. 다른 자료는 나가지 않는다.
create or replace function public.hc_court_days() returns jsonb
language sql security definer set search_path = '' stable as $$
  select coalesce((select data->'days' from public.hd_store where id = 'config'), '{}'::jsonb)
$$;
revoke all on function public.hc_court_days() from public;
grant execute on function public.hc_court_days() to anon;
-- 코트콕에서 총무가 고치기: 총무로 들어왔을 때만, 날짜 하나의 코트 하나만 바꾼다.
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
-- 운영 화면은 대시보드 총무 비밀번호로 연다. 비밀번호는 hc_admin_login에서만 확인하고(틀린 횟수는 hd_role이 셈),
-- 맞으면 12시간짜리 출입증을 준다. 다른 hc_admin_* 함수의 p_pin에는 이 출입증이 들어간다.
-- 대시보드에서 총무 비밀번호를 바꾸면 전에 준 출입증은 모두 못 쓰게 된다.
create table if not exists public.hc_session (token_hash text primary key, admin_hash text not null, until timestamptz not null);
alter table public.hc_session enable row level security;
revoke all on public.hc_session from anon, authenticated;
create or replace function public.hc_pin_ok(p text) returns boolean
language sql security definer set search_path = '' stable as $$
  select exists (select 1 from public.hc_session s join public.hd_secret a on a.id = 'admin' and a.pw_hash = s.admin_hash
    where s.until > now() and s.token_hash = encode(sha256(convert_to(coalesce(p, ''), 'UTF8')), 'hex'))
$$;
revoke all on function public.hc_pin_ok(text) from public, anon;
create or replace function public.hc_admin_login(p_pw text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a text := public.hd_role(p_pw); t text;
begin
  if a <> 'admin' then return jsonb_build_object('ok', false, 'why', a); end if;
  t := encode(extensions.gen_random_bytes(32), 'hex');
  delete from public.hc_session where until < now();
  insert into public.hc_session select encode(sha256(convert_to(t, 'UTF8')), 'hex'), pw_hash, now() + interval '12 hours' from public.hd_secret where id = 'admin';
  return jsonb_build_object('ok', true, 'token', t);
end $$;
revoke all on function public.hc_admin_login(text) from public;
grant execute on function public.hc_admin_login(text) to anon;
-- 코트 담당 비밀번호(hd_secret의 'court'): 코트콕에서만 총무처럼 쓴다. 대시보드는 열리지 않는다.
create or replace function public.hc_pin_ok(p text) returns boolean
language sql security definer set search_path = '' stable as $$
  select exists (select 1 from public.hc_session s join public.hd_secret a on a.id in ('admin', 'court') and a.pw_hash = s.admin_hash
    where s.until > now() and s.token_hash = encode(sha256(convert_to(coalesce(p, ''), 'UTF8')), 'hex'))
$$;
revoke all on function public.hc_pin_ok(text) from public, anon;
create or replace function public.hc_admin_login(p_pw text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a text; t text; h text; pw text := trim(coalesce(p_pw, ''));
begin
  -- 틀린 횟수가 넘었으면 코트 담당 비밀번호도 잠시 막는다
  if exists (select 1 from public.hd_secret where id = 'admin' and fails >= 30 and fail_since >= now() - interval '10 minutes') then
    return jsonb_build_object('ok', false, 'why', 'wait');
  end if;
  select c.pw_hash into h from public.hd_secret c where c.id = 'court' and c.pw_hash = extensions.crypt(pw, c.pw_hash)
    and not exists (select 1 from public.hd_secret m where m.id = 'member' and m.pw_hash = extensions.crypt(pw, m.pw_hash));
  if h is null then
    a := public.hd_role(p_pw);
    if a <> 'admin' then return jsonb_build_object('ok', false, 'why', a); end if;
    select pw_hash into h from public.hd_secret where id = 'admin';
  end if;
  t := encode(extensions.gen_random_bytes(32), 'hex');
  delete from public.hc_session where until < now();
  insert into public.hc_session values (encode(sha256(convert_to(t, 'UTF8')), 'hex'), h, now() + interval '12 hours');
  return jsonb_build_object('ok', true, 'token', t);
end $$;
revoke all on function public.hc_admin_login(text) from public;
grant execute on function public.hc_admin_login(text) to anon;
-- 코트 담당 비밀번호 정하기·바꾸기: 운영 화면에 들어온 사람만. 총무·회원 비밀번호와 같으면 거절하고 틀린 횟수로 센다(알아맞히기 막기).
create or replace function public.hc_admin_set_court_pw(p_pin text, p_new text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n text := trim(coalesce(p_new, '')); h text; t text;
begin
  if not public.hc_pin_ok(p_pin) then raise exception 'bad pin'; end if;
  if length(n) < 6 then return jsonb_build_object('ok', false, 'why', 'short'); end if;
  update public.hd_secret set fails = 0, fail_since = now() where id = 'admin' and fail_since < now() - interval '10 minutes';
  if exists (select 1 from public.hd_secret where id = 'admin' and fails >= 30) then return jsonb_build_object('ok', false, 'why', 'wait'); end if;
  if exists (select 1 from public.hd_secret where id in ('admin', 'member') and pw_hash = extensions.crypt(n, pw_hash)) then
    update public.hd_secret set fails = fails + 1 where id = 'admin';
    return jsonb_build_object('ok', false, 'why', 'dup');
  end if;
  h := extensions.crypt(n, extensions.gen_salt('bf'));
  insert into public.hd_secret (id, pw_hash) values ('court', h) on conflict (id) do update set pw_hash = excluded.pw_hash;
  -- 지금 코트 담당으로 들어와 있었다면 출입증이 끊기지 않게 새 비밀번호에 다시 묶는다
  t := encode(sha256(convert_to(p_pin, 'UTF8')), 'hex');
  update public.hc_session s set admin_hash = h where s.token_hash = t
    and not exists (select 1 from public.hd_secret a where a.id = 'admin' and a.pw_hash = s.admin_hash);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.hc_admin_set_court_pw(text, text) from public;
grant execute on function public.hc_admin_set_court_pw(text, text) to anon;
-- 클럽별 월례대회 날짜. 기본은 앱이 계산하고, 바꾼 달만 설정의 meets에 적는다(0 = 그달은 안 함).
create or replace function public.hc_court_meets() returns jsonb
language sql security definer set search_path = '' stable as $$
  select coalesce((select data->'meets' from public.hd_store where id = 'config'), '{}'::jsonb)
$$;
revoke all on function public.hc_court_meets() from public;
grant execute on function public.hc_court_meets() to anon;
create or replace function public.hc_admin_set_meet(p_pin text, p_ym text, p_club text, p_day int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d jsonb; meets jsonb; one jsonb;
begin
  if not public.hc_pin_ok(p_pin) then raise exception 'bad pin'; end if;
  if p_ym !~ '^20[0-9]{2}-[01][0-9]$' or p_club not in ('isun','green','chil','hanul','c21') or p_day not between 0 and 31 then raise exception 'bad value'; end if;
  select data into d from public.hd_store where id = 'config' for update;
  if d is null then raise exception 'no config'; end if;
  meets := coalesce(d->'meets', '{}'::jsonb);
  one := coalesce(meets->p_ym, '{}'::jsonb);
  one := case when p_day is null then one - p_club else one || jsonb_build_object(p_club, p_day) end;
  meets := case when one = '{}'::jsonb then meets - p_ym else meets || jsonb_build_object(p_ym, one) end;
  update public.hd_store set data = d || jsonb_build_object('meets', meets) where id = 'config';
  return meets;
end $$;
revoke all on function public.hc_admin_set_meet(text, text, text, int) from public;
grant execute on function public.hc_admin_set_meet(text, text, text, int) to anon;
-- 코트 안내 상자 글(세 줄). 반년(예: 2027-1, 2027-2)마다 따로 두고, 없으면 앱의 기본 글.
create or replace function public.hc_court_notice() returns jsonb
language sql security definer set search_path = '' stable as $$
  select coalesce((select data->'notice' from public.hd_store where id = 'config'), '{}'::jsonb)
$$;
revoke all on function public.hc_court_notice() from public;
grant execute on function public.hc_court_notice() to anon;
create or replace function public.hc_admin_set_notice(p_pin text, p_half text, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d jsonb; n jsonb;
begin
  if not public.hc_pin_ok(p_pin) then raise exception 'bad pin'; end if;
  if p_half !~ '^20[0-9]{2}-[12]$' then raise exception 'bad value'; end if;
  if p_lines is not null then
    if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) <> 3
      or exists (select 1 from jsonb_array_elements(p_lines) e where jsonb_typeof(e) <> 'string' or length(e #>> '{}') > 60) then
      raise exception 'bad value';
    end if;
  end if;
  select data into d from public.hd_store where id = 'config' for update;
  if d is null then raise exception 'no config'; end if;
  n := coalesce(d->'notice', '{}'::jsonb);
  n := case when p_lines is null then n - p_half else n || jsonb_build_object(p_half, p_lines) end;
  update public.hd_store set data = d || jsonb_build_object('notice', n) where id = 'config';
  return n;
end $$;
revoke all on function public.hc_admin_set_notice(text, text, jsonb) from public;
grant execute on function public.hc_admin_set_notice(text, text, jsonb) to anon;
notify pgrst, 'reload schema';
