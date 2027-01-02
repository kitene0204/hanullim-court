import { SUPABASE_URL as U, SUPABASE_KEY as K, BUCKET, POLL_MS } from './config.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- 날짜 도우미 (한국 시간 기준) ---------- */
const kstNow = () => new Date(Date.now() + 9 * 3600 * 1000);
const nowYm = () => kstNow().toISOString().slice(0, 7);
// 예약 인증은 2027년 1월부터. 대시보드 '예약' 화면과 같은 달을 본다
const FIRST = '2027-01';
const baseYm = () => (nowYm() < FIRST ? FIRST : nowYm());
const askedYm = () => { const m = location.hash.match(/^#(\d{4}-(?:0[1-9]|1[0-2]))(?:-court)?$/)?.[1]; return m && m >= FIRST && m <= shiftYm(baseYm(), 1) ? m : baseYm(); };
const icon = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const ymParts = (ym) => ym.split('-').map(Number);
const ymLabel = (ym) => { const [y, m] = ymParts(ym); return `${y}년 ${m}월`; };
const shiftYm = (ym, d) => { const [y, m] = ymParts(ym); const t = new Date(Date.UTC(y, m - 1 + d, 1)); return t.toISOString().slice(0, 7); };
// 셋째 주 토요일(월례대회 날)
export function thirdSat(ym) {
  const [y, m] = ymParts(ym);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return 1 + ((6 - first + 7) % 7) + 14;
}
// 확정 코트: 대시보드 '코트' 화면과 같은 자료. 총무 비밀번호를 넣으면 여기서도 고칠 수 있다.
// 1·2·3번은 매일 쓰는 고정 코트, 8·9·10번은 확보한 날만
const COURTS = [1, 2, 3, 8, 9, 10];
const courtName = (c) => (c === 3 ? '야외 3번' : `${c}번`);
const HOURS = { '3타임': '14~18시', '4타임': '18~22시', '3·4타임': '14~22시' }; // 운동하는 시간 (대시보드 CourtDays.tsx에도 같은 값)
// 고정 코트와 끝나는 달. 바뀌면 여기와 대시보드 CourtDays.tsx의 FIXED를 같이 고친다.
const FIXED = { 1: { time: '3타임', until: '2027-06' }, 2: { time: '3타임', until: '2027-06' }, 3: { time: '4타임' } };
const baseOf = (day, c) => { const f = FIXED[c]; return f && (!f.until || day.slice(0, 7) <= f.until) ? f.time : ''; };
const courtsOf = (day) => COURTS.filter((c) => !FIXED[c] || baseOf(day, c));
// 클럽별 월례대회(모두 3타임): 기본은 몇째 주 무슨 요일인지로 계산. 대시보드 CourtDays.tsx에도 같은 값
const CLUBS = [
  { id: 'isun', name: '완산이순', dow: 5, nth: 1 }, { id: 'green', name: '그린', dow: 6, nth: 1 }, { id: 'chil', name: '칠성뜰', dow: 6, nth: 2 },
  { id: 'hanul', name: '한울림', dow: 6, nth: 3 }, { id: 'c21', name: '21세기', dow: 6, nth: 4 },
];
const meetBase = (ym, c) => 1 + ((c.dow - dowOf(`${ym}-01`) + 7) % 7) + (c.nth - 1) * 7;
const meetDay = (ym, c) => state.meets[ym]?.[c.id] ?? meetBase(ym, c); // 0 = 그달은 안 함
const meetsOn = (day) => CLUBS.filter((c) => meetDay(day.slice(0, 7), c) === Number(day.slice(8)));
// 달력 칸에는 4타임 코트만 보여 줌(3타임 1·2번은 매일 같아서 위에 한 번만 적음)
const SLOTS = ['4타임'];
const uses = (time, slot) => (slot === '3타임' ? /^3(·4)?타임$/.test(time) : time !== '' && time !== '3타임');
const EXTRA_TIME = '4타임'; // 추가 코트는 늘 4타임. 어느 면인지만 고른다
const COMBOS = ['8', '9', '10', '8·9', '8·10', '9·10', '8·9·10'];
const full = (t) => (HOURS[t] ? `${t}(${HOURS[t]})` : t);
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const dowOf = (day) => new Date(`${day}T00:00:00Z`).getUTCDay();
const dayLabel = (day) => `${Number(day.slice(5, 7))}/${Number(day.slice(8))}(${DOW[dowOf(day)]})`;
const daysIn = (ym) => { const [y, m] = ymParts(ym); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const dayId = (ym, d) => `${ym}-${String(d).padStart(2, '0')}`;
const fmtTime = (t) => new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

/* ---------- 서버 통신 (라이브러리 없이 fetch만) ---------- */
async function rest(path, opt = {}) {
  const r = await fetch(`${U}/rest/v1/${path}`, { ...opt, headers: { apikey: K, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
  const txt = await r.text();
  if (!r.ok) throw new Error(txt || r.statusText);
  return txt ? JSON.parse(txt) : null;
}
const rpc = (fn, args) => rest(`rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });
async function uploadFile(path, blob) {
  const r = await fetch(`${U}/storage/v1/object/${BUCKET}/${path}`, { method: 'POST', headers: { apikey: K, 'Content-Type': blob.type || 'image/jpeg', 'x-upsert': 'false' }, body: blob });
  if (!r.ok) throw new Error(await r.text());
}
const publicUrl = (path) => `${U}/storage/v1/object/public/${BUCKET}/${path}`;

/* ---------- 상태 ---------- */
const state = {
  view: /court$/.test(location.hash) ? 'court' : 'upload', ym: askedYm(), courts: {}, meets: {}, notice: {}, editNotice: false, courtsOk: false, day: null, year: ymParts(baseYm())[0],
  members: [], proofs: [], yearProofs: [], loaded: false, error: '',
  filter: 'all', sort: 'name',
  pick: localStorage.getItem('hc_me') ? Number(localStorage.getItem('hc_me')) : null, q: '', files: [], busy: false,
  pin: sessionStorage.getItem('hc_pin') || '', adminOk: false, adminProofs: [], adminYm: baseYm(),
};
const active = () => state.members.filter((m) => m.active);
const memberName = (id) => (state.members.find((m) => m.id === id) || { name: '?' }).name;

/* ---------- 불러오기 ---------- */
async function loadMembers() { state.members = await rest('hc_members?select=id,name,active,sort&order=sort.asc'); }
async function loadProofs() { state.proofs = await rest(`hc_status?select=id,member_id,ym,created_at,kakao,path&ym=eq.${state.ym}&order=created_at.asc`); }
async function loadCourts() {
  try { [state.courts, state.meets, state.notice] = await Promise.all([rpc('hc_court_days', {}), rpc('hc_court_meets', {}), rpc('hc_court_notice', {})]); state.courtsOk = true; } catch (e) { state.courtsOk = false; console.error(e); }
}
async function loadYear() { state.yearProofs = await rest(`hc_status?select=member_id,ym&ym=like.${state.year}-*&limit=5000`); }
async function loadAll() {
  try {
    await Promise.all([loadMembers(), loadProofs(), loadCourts(), state.view === 'stats' ? loadYear() : Promise.resolve()]);
    state.loaded = true; state.error = '';
  } catch (e) {
    state.error = '서버에 연결하지 못했어요. 인터넷을 확인해 주세요.';
    console.error(e);
  }
}

let lastSig = '';
const sigOf = () => JSON.stringify([state.proofs, state.yearProofs, state.courts, state.meets, state.notice, state.courtsOk, state.error]);
async function poll() {
  if (document.hidden) return;
  const before = lastSig;
  try {
    await Promise.all([loadProofs(), state.view === 'stats' ? loadYear() : state.view === 'court' ? loadCourts() : Promise.resolve()]);
    state.error = '';
  } catch (e) { state.error = '서버에 연결하지 못했어요. 인터넷을 확인해 주세요.'; }
  const sig = sigOf();
  if (sig !== before && state.view === 'court' && ['SELECT', 'INPUT'].includes(document.activeElement?.tagName)) return; // 고르는 중에는 화면을 바꾸지 않음
  if (sig !== before && ['status', 'stats', 'court'].includes(state.view)) { lastSig = sig; render(); }
  lastSig = sig;
}

/* ---------- 화면 그리기 ---------- */
const app = $('#app');
// 화면을 바꿀 때: 부드럽게 당겨지며 빛이 지나감
let revealTimer, lastHtml = '';
function reveal() {
  if (!state.loaded || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  clearTimeout(revealTimer);
  app.querySelector('.mp-fx-layer')?.remove();
  [...app.children].forEach((el, i) => { el.setAttribute('data-a', ''); el.style.setProperty('--mp-i', i); });
  app.insertAdjacentHTML('beforeend', '<div class="mp-fx-layer"><div class="mp-fx-beam"></div></div>');
  app.classList.remove('live'); void app.offsetWidth; // 연달아 눌러도 처음부터 다시
  app.classList.add('slide', 'live');
  revealTimer = setTimeout(() => { app.querySelector('.mp-fx-layer')?.remove(); app.classList.remove('live'); }, 1800);
}
function render() {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.view === state.view));
  const court = state.view === 'court'; $('.tabs').hidden = court;
  for (const [id, on] of [['#navBook', !court], ['#navCourt', court]]) on ? $(id).setAttribute('aria-current', 'page') : $(id).removeAttribute('aria-current');
  if (!state.loaded) { app.innerHTML = `<div class="card empty">${state.error ? esc(state.error) : '불러오는 중이에요…'}</div>`; return; }
  const v = { status: viewStatus, upload: viewUpload, court: viewCourt, stats: viewStats, admin: viewAdmin }[state.view];
  const y = window.scrollY;
  const html = (state.error ? `<div class="notice">${esc(state.error)}</div>` : '') + v();
  if (app.classList.contains('live') && html === lastHtml) return; // 효과 중에 같은 화면을 다시 그리지 않음
  app.innerHTML = lastHtml = html;
  window.scrollTo(0, y);
}

const submittedMap = () => { const m = new Map(); for (const p of state.proofs) { if (!m.has(p.member_id)) m.set(p.member_id, []); m.get(p.member_id).push(p); } return m; };

// booking: 그 달에 예약하는 것은 다음 달 코트라서 달 아래에 적어 준다
function monthBar(prefix, booking = true) {
  const cur = baseYm(); const ym = prefix === 'm' ? state.ym : state.adminYm;
  return `<div class="monthbar">
    <button class="btn" type="button" data-act="${prefix}-prev" aria-label="이전 달" ${ym <= FIRST ? 'disabled' : ''}>◀</button>
    <div class="label">${ymLabel(ym)}${booking ? `<small>${ymParts(shiftYm(ym, 1))[1]}월 코트 예약</small>` : ''}</div>
    <button class="btn" type="button" data-act="${prefix}-next" aria-label="다음 달" ${ym >= shiftYm(cur, 1) ? 'disabled' : ''}>▶</button>
  </div>`;
}

function viewStatus() {
  const act = active(); const sub = submittedMap();
  const done = act.filter((m) => sub.has(m.id)); const todo = act.filter((m) => !sub.has(m.id));
  const pct = act.length ? Math.round((done.length / act.length) * 100) : 0;
  const next = shiftYm(state.ym, 1); const d = thirdSat(next); const [, mo] = ymParts(next);
  const list = state.filter === 'done' ? done : state.filter === 'todo' ? todo : act;
  const chip = (m) => {
    const p = sub.get(m.id);
    return p
      ? `<button type="button" class="chip ok" data-act="photos" data-id="${m.id}"><b>${icon('check')}${esc(m.name)}</b><span>${p.every((x) => x.kakao) ? '톡 확인 · ' : ''}${fmtTime(p[0].created_at)}${p.length > 1 && !p.every((x) => x.kakao) ? ` · ${p.length}장` : ''}</span></button>`
      : `<button type="button" class="chip todo" data-act="goup" data-id="${m.id}"><b>${esc(m.name)}</b><span>아직이에요</span></button>`;
  };
  return `${monthBar('m')}
  <section class="card hero">
    <div class="big">${done.length}<small> / ${act.length}명</small></div>
    <div class="pct">${ymLabel(next)} 코트 예약 인증 ${pct}%</div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <div class="when">${mo}월 월례대회 ${mo}/${d}(토) · 5초마다 자동으로 새로 읽어요</div>
  </section>
  <div class="sec-title"><h3>회원별 현황</h3>
    <div class="row">
      <button type="button" class="btn small ${state.filter === 'all' ? 'primary' : ''}" data-act="filter" data-f="all">전체 ${act.length}</button>
      <button type="button" class="btn small ${state.filter === 'done' ? 'primary' : ''}" data-act="filter" data-f="done">올림 ${done.length}</button>
      <button type="button" class="btn small ${state.filter === 'todo' ? 'primary' : ''}" data-act="filter" data-f="todo">아직 ${todo.length}</button>
    </div>
  </div>
  ${list.length ? `<div class="chips">${list.map(chip).join('')}</div>` : '<div class="card empty muted">해당하는 회원이 없어요.</div>'}
  <div class="row" style="margin-top:14px">
    <button type="button" class="btn primary grow" data-act="share-shot">카톡으로 현황 사진 보내기</button>
  </div>
  <div class="row" style="margin-top:10px">
    <button type="button" class="btn accent grow" data-act="copy-todo" ${todo.length ? '' : 'disabled'}>${icon('copy')}아직 안 올린 분 명단 복사</button>
  </div>
  <p class="muted small">올린 분 이름을 누르면 인증샷이 보이고, 아직인 분을 누르면 올리기 화면이 열려요. 카톡 전송은 직접 해 주세요.</p>`;
}

// 현황을 한 장의 사진으로 그린다 (카톡에 보내기용)
function statusImage() {
  const act = active(); const sub = submittedMap();
  const n = act.filter((m) => sub.has(m.id)).length;
  const pct = act.length ? Math.round((n / act.length) * 100) : 0;
  const next = shiftYm(state.ym, 1); const d = thirdSat(next); const [, mo] = ymParts(next);
  const W = 1080, PAD = 30, COLS = 6, GAP = 10, CW = (W - PAD * 2 - GAP * (COLS - 1)) / COLS, CH = 92, TOP = 420;
  const c = document.createElement('canvas');
  c.width = W; c.height = TOP + Math.ceil(act.length / COLS) * (CH + GAP) + 80;
  const g = c.getContext('2d'); const font = getComputedStyle(document.body).fontFamily;
  const text = (t, x, y, size, color, weight = 700) => { g.font = `${weight} ${size}px ${font}`; g.fillStyle = color; g.textAlign = 'center'; g.fillText(t, x, y); };
  const box = (x, y, w, h, color, line) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, 14) : g.rect(x, y, w, h); g.fillStyle = color; g.fill(); if (line) { g.strokeStyle = line; g.lineWidth = 2; g.stroke(); } };
  g.textBaseline = 'middle';
  g.fillStyle = '#f1f4f2'; g.fillRect(0, 0, W, c.height);
  text(`한울림 ${ymLabel(state.ym)} · ${mo}월 코트 예약`, W / 2, 48, 44, '#14241c');
  box(PAD, 100, W - PAD * 2, 290, '#0f5c45');
  text(`${n} / ${act.length}명`, W / 2, 170, 76, '#ffffff');
  text(`${ymLabel(next)} 코트 예약 인증 ${pct}%`, W / 2, 248, 34, '#ffffff', 400);
  box(PAD + 24, 288, W - PAD * 2 - 48, 22, '#55897a');
  if (pct) box(PAD + 24, 288, (W - PAD * 2 - 48) * pct / 100, 22, '#dff23c');
  text(`${mo}월 월례대회 ${mo}/${d}(토)`, W / 2, 352, 32, '#ffffff', 400);
  act.forEach((m, i) => {
    const x = PAD + (i % COLS) * (CW + GAP), y = TOP + Math.floor(i / COLS) * (CH + GAP); const p = sub.get(m.id);
    box(x, y, CW, CH, p ? '#dfeee5' : '#ffffff', p ? '#0f5c45' : '#cfd8d3');
    text(`${p ? '✓ ' : ''}${m.name}`, x + CW / 2, y + 33, 32, p ? '#0f5c45' : '#14241c');
    text(p ? (p.every((z) => z.kakao) ? '톡 확인' : fmtTime(p[0].created_at)) : '아직이에요', x + CW / 2, y + 68, 22, p ? '#0f5c45' : '#55605a', 400);
  });
  const now = new Date();
  text(`${now.getMonth() + 1}월 ${now.getDate()}일 ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} 기준 · hanullim-court.vercel.app`, W / 2, c.height - 40, 28, '#55605a', 400);
  return c;
}

// 폰: 공유 창(카톡 → 방 고르기), PC: 사진을 복사해 두고 카톡에 Ctrl+V
async function shareShot() {
  await document.fonts.ready;
  const c = statusImage();
  const png = new Promise((ok) => c.toBlob(ok, 'image/png'));
  const phone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  try {
    if (phone) {
      const file = new File([await png], '코트예약현황.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; }
    } else {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      toast('사진을 복사했어요. 카톡 한울림 방에서 Ctrl+V 후 전송하세요.'); return;
    }
  } catch (err) { if (err.name === 'AbortError') return; console.warn(err); }
  // 공유·복사가 안 되는 곳(카톡 안 브라우저 등)에서는 사진을 띄워 준다
  const d = document.createElement('dialog');
  d.className = 'viewer';
  d.innerHTML = `<h3>${phone ? '사진을 길게 눌러 공유하세요' : '사진을 오른쪽 클릭해 복사하세요'}</h3><img src="${c.toDataURL('image/png')}" alt="코트 예약 현황"><div class="row"><button type="button" class="btn primary grow" data-v="close">닫기</button></div>`;
  d.addEventListener('click', (e) => { if (e.target.closest('[data-v]') || e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
}

// 현황에서 올린 분을 누르면 인증샷을 보여 준다
function showPhotos(id) {
  const name = esc(memberName(id));
  const all = (submittedMap().get(id) || []).filter((p) => !p.kakao);
  const shots = all.filter((p) => p.path); // 개인정보가 찍힌 사진은 서버에서 주소를 빼고 보낸다
  const d = document.createElement('dialog');
  d.className = 'viewer';
  d.innerHTML = `<h3>${name}님 인증샷</h3>
    ${shots.length ? shots.map((p) => `<a href="${publicUrl(p.path)}" target="_blank" rel="noopener"><img src="${publicUrl(p.path)}" alt="${name}님 인증샷"></a>`).join('') : (all.length ? '' : '<p class="muted">카톡으로 확인한 분이라 사진이 없어요.</p>')}
    ${all.length > shots.length ? '<p class="muted">개인정보가 찍힌 사진은 가려 두었어요.</p>' : ''}
    <div class="row"><button type="button" class="btn grow" data-v="more">더 올리기</button><button type="button" class="btn primary grow" data-v="close">닫기</button></div>`;
  d.addEventListener('click', (e) => {
    const v = e.target.closest('[data-v]')?.dataset.v;
    if (v === 'more') { state.pick = id; localStorage.setItem('hc_me', id); d.close(); goView('upload'); window.scrollTo(0, 0); }
    else if (v === 'close' || e.target === d) d.close();
  });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
}

function viewUpload() {
  const act = active(); const sub = submittedMap();
  const q = state.q.trim();
  const shown = act.filter((m) => !q || m.name.includes(q));
  const me = state.members.find((m) => m.id === state.pick);
  const mine = me ? (sub.get(me.id) || []) : [];
  const chips = shown.map((m) => `<button type="button" class="chip ${m.id === state.pick ? 'pick' : sub.has(m.id) ? 'ok' : ''}" data-act="pick" data-id="${m.id}"><b>${sub.has(m.id) ? icon('check') : ''}${esc(m.name)}</b></button>`).join('');
  return `${monthBar('m')}
  <section class="card">
    <h3>1. 내 이름을 골라요</h3>
    <input id="q" class="search" type="search" inputmode="search" placeholder="이름 검색 (예: 김)" value="${esc(state.q)}" autocomplete="off" style="margin-top:10px">
    <div class="chips" id="nameChips">${chips || '<div class="muted">찾는 이름이 없어요.</div>'}</div>
  </section>
  <section class="card" id="step2">
    <h3>2. 예약 화면을 스크린샷으로 올려요</h3>
    ${me ? `<p>${esc(me.name)}님, <b>${ymLabel(shiftYm(state.ym, 1))}</b> 코트 예약 인증이에요.</p>` : '<p class="muted">먼저 위에서 이름을 골라 주세요.</p>'}
    <p class="muted">올린 사진은 누구나 볼 수 있어요. 생년월일·전화번호·주소는 가리고 올려 주세요.</p>
    ${mine.length ? `<div class="notice">이미 ${mine.length}장 올리셨어요. 더 올려도 괜찮아요.</div>` : ''}
    <input id="file" type="file" accept="image/*" multiple hidden>
    <button type="button" class="drop" data-act="choose" ${me ? '' : 'disabled'}>${icon('smartphone')}<span>눌러서 스크린샷 고르기</span><span class="small muted">여러 장도 돼요</span></button>
    <div class="thumbs" id="thumbs">${state.files.map((f, i) => `<figure><img src="${f.url}" alt="고른 사진 ${i + 1}"><button type="button" class="x" data-act="rmfile" data-i="${i}" aria-label="빼기">✕</button></figure>`).join('')}</div>
    <button type="button" class="btn primary" style="width:100%" data-act="send" ${me && state.files.length && !state.busy ? '' : 'disabled'}>${state.busy ? '올리는 중…' : `인증샷 올리기${state.files.length ? ` (${state.files.length}장)` : ''}`}</button>
  </section>`;
}

const courtTime = (day, c) => state.courts[day]?.[c] ?? baseOf(day, c);
const extraOf = (day) => COURTS.filter((c) => !FIXED[c] && courtTime(day, c));
const oddsOf = (day) => courtsOf(day).filter((c) => FIXED[c] && courtTime(day, c) !== baseOf(day, c));
function baseText(day) {
  const by = new Map();
  for (const c of courtsOf(day).filter((x) => FIXED[x])) { const t = baseOf(day, c); by.set(t, [...(by.get(t) || []), c]); }
  return [...by].map(([t, cs]) => `${cs.length > 1 ? `${cs.join('·')}번` : courtName(cs[0])} ${full(t)}`);
}
// 같은 시간끼리 묶어서: "8·9번 18~22시, 10번 20~22시"
function extraText(day) {
  const by = new Map();
  for (const c of extraOf(day)) { const k = full(courtTime(day, c)); by.set(k, [...(by.get(k) || []), c]); }
  return [...by].map(([k, cs]) => `${cs.join('·')}번 ${k}`).join(', ');
}
const outText = (day) => oddsOf(day).map((c) => { const t = courtTime(day, c); return t ? `${courtName(c)}은 ${full(t)}만` : `${courtName(c)} 안 써요`; }).join(', ');
const monthDays = () => Array.from({ length: daysIn(state.ym) }, (_, i) => dayId(state.ym, i + 1));

// 다른 클럽에 보내는 월례대회 전날 안내(kitene0204.github.io/monthly와 같은 글)
const MEET_NAME = { isun: '이순클럽', green: '그린클럽', chil: '칠성뜰', hanul: '한울림', c21: '21세기' };
const meetMessage = (id) => {
  const n = meetDay(state.ym, CLUBS.find((c) => c.id === id));
  const when = `${ymParts(state.ym)[1]}월 ${n}일(${DOW[dowOf(dayId(state.ym, n))]}요일)`;
  return `[${MEET_NAME[id]} 월례대회 알림]\n\n${when}은 ${MEET_NAME[id]} 월례대회 입니다!\n14:00 - 17:50 정도 사용 예정입니다.\n운동 일정에 참고하셔요^^`;
};
// 안내 상자: 고친 글이 있으면 그 글, 없으면 고정 코트로 만든 기본 글. 반년마다 따로 저장
const halfKey = () => `${state.ym.slice(0, 4)}-${Number(state.ym.slice(5)) <= 6 ? 1 : 2}`;
const defaultLines = (day) => [...['3타임', '4타임'].map((t) => { const cs = COURTS.filter((c) => FIXED[c] && baseOf(day, c) === t); return cs.length ? `${full(t)} 야외 ${cs.join(',')}번 코트` : ''; }), '달력은 4타임 추가 코트입니다.'];
const bigNums = (s) => esc(s).replace(/(\d+(?:[,·]\d+)*)(?=\s*(타임|번))/g, '<em>$1</em>');
function noticeBox(day) {
  const lines = state.notice[halfKey()] || defaultLines(day);
  if (state.adminOk && state.editNotice) return `<section class="card base">
    ${lines.map((v, i) => `<input class="notice-input" id="notice${i}" maxlength="60" aria-label="안내 ${i + 1}번째 줄" value="${esc(v)}">`).join('')}
    <div class="notice-tools"><button type="button" class="btn accent small" data-act="notice-save">저장</button><button type="button" class="btn small" data-act="notice-reset">처음 글로</button><button type="button" class="btn small" data-act="notice-cancel">취소</button></div></section>`;
  return `<section class="card base">${lines.map((v, i) => (!v ? '' : i < 2 ? `<b class="l${i}"><span>${bigNums(v)}</span></b>` : `<span>${bigNums(v)}</span>`)).join('')}${state.adminOk ? '<button type="button" class="btn small" data-act="notice-edit">수정</button>' : ''}</section>`;
}
async function saveNotice(lines) {
  try {
    state.notice = await rpc('hc_admin_set_notice', { p_pin: state.pin, p_half: halfKey(), p_lines: lines });
    state.editNotice = false; toast('안내 글을 저장했어요.');
  } catch (e) {
    console.error(e);
    const still = await rpc('hc_admin_check', { p_pin: state.pin }).catch(() => true);
    if (still) toast('저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
    else { state.adminOk = false; state.askPin = true; toast('저장하지 못했어요. 비밀번호를 다시 넣어 주세요.'); }
  }
}
function courtMessage() {
  const days = monthDays(); const won = days.filter((d) => extraOf(d).length); const odd = days.filter(outText);
  return [`[🎾 한울림] ${ymParts(state.ym)[1]}월 코트 안내`, '', '✅ 매일 쓰는 코트', ...baseText(days[0]).map((t) => ` - ${t}`),
    ...(odd.length ? ['', '⚠️ 바뀐 날', ...odd.map((d) => ` - ${dayLabel(d)} ${outText(d)}`)] : []),
    ...(won.length ? ['', '✅ 추가로 확보한 코트', ...won.map((d) => ` - ${dayLabel(d)} ${extraText(d)}`)] : []),
    '', '달력으로 보기', `https://hanullim-court.vercel.app/#${state.ym}-court`].join('\n');
}

function viewCourt() {
  if (!state.courtsOk) return `${monthBar('m', false)}<div class="card empty">코트 달력을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</div>`;
  const today = kstNow().toISOString().slice(0, 10); const days = monthDays();   const day = days.includes(state.day) ? state.day : days.includes(today) ? today : days[0];
  const [, mo] = ymParts(state.ym); const won = days.filter((d) => extraOf(d).length); const odd = days.filter(outText);
  const cell = (d) => {
    const ex = extraOf(d); const out = outText(d); const w = dowOf(d);
    const say = [dayLabel(d), ...meetsOn(d).map((c) => `${c.name} 월례대회`), ex.length ? extraText(d) : '추가 코트 없음', out].filter(Boolean).join(', ');
    return `<button type="button" class="day ${ex.length ? 'has' : ''} ${d === day ? 'sel' : ''} ${d === today ? 'today' : ''}" data-act="day" data-day="${d}" aria-label="${esc(say)}" ${d === day ? 'aria-pressed="true"' : ''}>
      <span class="num ${w === 0 ? 'sun' : ''}">${Number(d.slice(8))}${meetsOn(d).map((c) => `<em class="${c.id === 'hanul' ? 'us' : ''}">${c.name} 월례대회</em>`).join('')}</span>
      ${SLOTS.map((s) => { const cs = COURTS.filter((c) => !FIXED[c] && uses(courtTime(d, c), s)); return cs.length ? `<span class="chips">${cs.map((c) => `<b class="c${c}">${c}<u>번</u></b>`).join('')}</span>` : ''; }).join('')}${oddsOf(d).map((c) => `<span class="ct off">${c}번 ${courtTime(d, c) ? '변경' : '쉼'}</span>`).join('')}</button>`;
  };
  const line = (c) => { const t = courtTime(day, c); return t ? `<li><b>${courtName(c)}</b><span>${esc(full(t))}</span></li>` : ''; };
  const picked = extraOf(day).join('·');
  const picker = `<label class="pick-row"><span>${full(EXTRA_TIME)}</span><select data-court-day="${day}"><option value="">코트 없음</option>${COMBOS.map((x) => `<option value="${x}" ${x === picked ? 'selected' : ''}>${x}번</option>`).join('')}</select></label>`;
  const tools = state.adminOk ? `<button type="button" class="btn small" data-act="logout">고치기 끝내기</button>`
    : state.askPin ? `<p class="muted">총무 또는 코트 담당 비밀번호를 넣으면 여기서 코트를 고칠 수 있어요.</p><div class="pin-row"><input id="pin" type="password" autocomplete="current-password" aria-label="비밀번호" placeholder="비밀번호"><button type="button" class="btn primary" data-act="login">들어가기</button></div>`
    : `<button type="button" class="btn small" data-act="ask-pin">총무·코트 담당 고치기</button>`;
  return `${monthBar('m', false)}
  ${noticeBox(day)}
  <div class="court-cols">
    <section class="cal" aria-label="${ymLabel(state.ym)} 코트 달력">${DOW.map((n, i) => `<span class="dow ${i ? '' : 'sun'}">${n}</span>`).join('')}${'<span></span>'.repeat(dowOf(days[0]))}${days.map(cell).join('')}</section>
    <div>
      <section class="card" id="dayCard"><h3>${dayLabel(day)}</h3>${meetsOn(day).length ? `<p class="meet-on">${meetsOn(day).map((c) => `${c.name} 월례대회`).join(', ')} · ${full('3타임')}</p>` : ''}
        ${state.adminOk ? `<p class="muted">당첨된 코트를 고르면 바로 저장돼요.</p>${picker}` : `<ul class="use">${courtsOf(day).map(line).join('') || '<li>쓰는 코트가 없어요.</li>'}</ul>`}
      </section>
      <section class="card"><h3>${mo}월 추가 코트</h3>
        ${won.length ? `<ul class="use">${won.map((d) => `<li><b>${dayLabel(d)}</b><span>${esc(extraText(d))}</span></li>`).join('')}</ul>` : '<p class="muted">정해지면 여기에 나와요.</p>'}
        ${odd.length ? `<ul class="use odd">${odd.map((d) => `<li><b>${dayLabel(d)}</b><span>${esc(outText(d))}</span></li>`).join('')}</ul>` : ''}
        ${state.adminOk ? '<button type="button" class="btn primary wide" data-act="copy-court">카톡 안내 문구 복사</button>' : ''}
      </section>
      <section class="card"><h3>${mo}월 월례대회</h3>
        <p class="muted">모두 ${full('3타임')}${state.adminOk ? '. 날짜를 바꾸면 바로 저장돼요.' : ''}</p>
        ${state.adminOk ? CLUBS.map((c) => `<div class="meet-row"><label class="pick-row"><span>${c.name}</span><select data-meet="${c.id}"><option value="0">이번 달은 안 해요</option>${days.map((d, i) => `<option value="${i + 1}" ${meetDay(state.ym, c) === i + 1 ? 'selected' : ''}>${dayLabel(d)}</option>`).join('')}</select></label><button type="button" class="btn small" data-act="copy-meet" data-club="${c.id}" ${meetDay(state.ym, c) ? '' : 'disabled'} aria-label="${c.name} 안내 문구 복사">복사</button></div>`).join('')
    : `<ul class="use">${CLUBS.map((c) => ({ c, n: meetDay(state.ym, c) })).sort((a, b) => a.n - b.n).map(({ c, n }) => `<li><b>${c.name}</b><span>${n ? dayLabel(days[n - 1]) : '이번 달은 안 해요'}</span></li>`).join('')}</ul>`}
      </section>
      <div class="court-tools">${tools}</div>
    </div>
  </div>`;
}

function viewStats() {
  const act = active(); const curYm = baseYm();
  const [cy, cm] = ymParts(curYm);
  const lastMonth = state.year < cy ? 12 : state.year === cy ? cm : 0;
  const set = new Set(state.yearProofs.map((p) => `${p.member_id}|${Number(p.ym.slice(5))}`));
  const rows = act.map((m) => {
    let n = 0; const cells = [];
    for (let k = 1; k <= 12; k++) {
      const ok = set.has(`${m.id}|${k}`);
      if (k > lastMonth) cells.push('<td class="dot-na">·</td>');
      else if (ok) { n++; cells.push('<td class="dot-ok">●</td>'); }
      else cells.push('<td class="dot-no">–</td>');
    }
    return { m, n, rate: lastMonth ? n / lastMonth : 0, cells };
  });
  if (state.sort === 'rate') rows.sort((a, b) => b.rate - a.rate || a.m.sort - b.m.sort);
  const foot = [];
  for (let k = 1; k <= 12; k++) {
    if (k > lastMonth) { foot.push('<td>·</td>'); continue; }
    const c = act.filter((m) => set.has(`${m.id}|${k}`)).length;
    foot.push(`<td>${c}</td>`);
  }
  const total = rows.reduce((s, r) => s + r.n, 0);
  const avg = lastMonth && act.length ? Math.round((total / (lastMonth * act.length)) * 100) : 0;
  return `<div class="monthbar">
    <button class="btn" type="button" data-act="y-prev" aria-label="이전 해" ${state.year <= ymParts(FIRST)[0] ? 'disabled' : ''}>◀</button>
    <div class="label">${state.year}년</div>
    <button class="btn" type="button" data-act="y-next" aria-label="다음 해" ${state.year >= cy ? 'disabled' : ''}>▶</button>
  </div>
  <section class="card"><h3>${state.year}년 평균 참여율 ${avg}%</h3>
    <p class="muted small" style="margin:6px 0 0">활동 회원 ${act.length}명 · ●=그달 인증샷 올림 · –=안 올림 · 휴면 회원은 빼요</p>
    <div class="row" style="margin-top:10px">
      <button type="button" class="btn small ${state.sort === 'name' ? 'primary' : ''}" data-act="sort" data-s="name">이름순</button>
      <button type="button" class="btn small ${state.sort === 'rate' ? 'primary' : ''}" data-act="sort" data-s="rate">참여율 높은 순</button>
    </div></section>
  <div class="scroll"><table class="grid">
    <thead><tr><th class="nm">이름</th>${Array.from({ length: 12 }, (_, i) => `<th>${i + 1}월</th>`).join('')}<th>횟수</th><th>참여율</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td class="nm">${esc(r.m.name)}</td>${r.cells.join('')}<td>${r.n}</td><td class="rate">${Math.round(r.rate * 100)}%</td></tr>`).join('')}</tbody>
    <tfoot><tr><td class="nm">올린 인원</td>${foot.join('')}<td></td><td></td></tr></tfoot>
  </table></div>`;
}

function viewAdmin() {
  if (!state.adminOk) {
    return `<section class="card"><h3>운영자 확인</h3>
      <p class="muted">사진 확인·삭제, 휴면 회원 관리는 총무 또는 코트 담당 비밀번호가 필요해요.</p>
      <div class="pin-row"><input id="pin" type="password" autocomplete="current-password" placeholder="비밀번호" aria-label="비밀번호"><button type="button" class="btn primary" data-act="login">들어가기</button></div></section>`;
  }
  const proofs = state.adminProofs;
  return `${monthBar('a')}
  <section class="card"><div class="sec-title"><h3>${ymLabel(state.adminYm)} 인증샷 ${proofs.length}장</h3><button type="button" class="btn small" data-act="logout">나가기</button></div>
    ${proofs.length ? `<div class="proofs">${proofs.map((p) => p.path === 'hc/kakao' ? `<div class="proof"><div class="kakao-box">톡으로 확인</div>
      <div class="meta"><b>${esc(memberName(p.member_id))}</b><span class="small muted">${fmtTime(p.created_at)}</span><button type="button" class="btn danger small" data-act="del" data-id="${p.id}">취소</button></div></div>` : `<div class="proof"><a href="${publicUrl(p.path)}" target="_blank" rel="noopener"><img loading="lazy" src="${publicUrl(p.path)}" alt="${esc(memberName(p.member_id))} 인증샷"></a>
      <div class="meta"><b>${esc(memberName(p.member_id))}</b><span class="small muted">${fmtTime(p.created_at)}</span><button type="button" class="btn danger small" data-act="del" data-id="${p.id}">삭제</button></div></div>`).join('')}</div>` : '<div class="empty muted">이 달에 올라온 사진이 없어요.</div>'}
  </section>
  <section class="card"><h3>톡으로 확인하기</h3>
    <p class="muted small">단톡방에 인증샷을 올린 분의 이름을 누르면 ${ymLabel(state.adminYm)} 인증으로 기록돼요. (잘못 눌렀으면 위에서 '취소')</p>
    <div class="chips">${active().filter((m) => !proofs.some((p) => p.member_id === m.id)).map((m) => `<button type="button" class="chip" data-act="kakao" data-id="${m.id}"><b>${esc(m.name)}</b><span>톡으로 확인</span></button>`).join('') || '<div class="muted">모두 올렸어요!</div>'}</div>
  </section>
  <section class="card"><h3>회원 관리</h3>
    <p class="muted small">휴면으로 바꾸면 현황·통계 인원에서 빠져요.</p>
    <div class="mlist">${state.members.map((m) => `<div class="mrow ${m.active ? '' : 'off'}"><span>${esc(m.name)}</span><button type="button" class="btn small" data-act="toggle" data-id="${m.id}">${m.active ? '휴면으로' : '활동으로'}</button></div>`).join('')}</div>
    <div class="pin-row" style="margin-top:12px"><input id="newName" placeholder="새 회원 이름" autocomplete="off"><button type="button" class="btn primary" data-act="addm">회원 추가</button></div>
  </section>
  <section class="card"><h3>코트 담당 비밀번호</h3>
    <p class="muted small">코트 담당이 코트콕에서만 쓰는 비밀번호예요. 여섯 글자 이상으로 정해 주세요. 바꾸면 전 것은 못 써요.</p>
    <div class="pin-row"><input id="courtPw" type="password" autocomplete="new-password" aria-label="새 코트 담당 비밀번호" placeholder="새 비밀번호"><button type="button" class="btn primary" data-act="court-pw">정하기</button></div>
  </section>`;
}

/* ---------- 작은 도구 ---------- */
let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600); }

async function shrink(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
  const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
  const s = Math.min(1, 1600 / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
}

function confetti() {
  const cv = $('#confetti'); const ctx = cv.getContext('2d');
  cv.width = innerWidth; cv.height = innerHeight;
  const cs = getComputedStyle(document.documentElement);
  const cols = ['--color-sub', '--color-accent', '--color-ok', '--color-todo'].map((v) => cs.getPropertyValue(v).trim());
  const ps = Array.from({ length: 90 }, () => ({ x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * 0.4, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 4, r: 4 + Math.random() * 5, c: cols[Math.floor(Math.random() * cols.length)] }));
  let f = 0;
  (function tick() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    ps.forEach((p) => { p.x += p.vx; p.y += p.vy; ctx.fillStyle = p.c; ctx.fillRect(p.x, p.y, p.r, p.r * 1.6); });
    if (++f < 120) requestAnimationFrame(tick); else ctx.clearRect(0, 0, cv.width, cv.height);
  })();
}

async function loadAdmin() {
  try { state.adminProofs = await rpc('hc_admin_proofs', { p_pin: state.pin, p_ym: state.adminYm }); } catch (e) { toast('다시 들어와 주세요.'); state.adminOk = false; }
}

/* ---------- 클릭·입력 처리 (이벤트 위임) ---------- */
function goView(v) {
  state.view = v;
  if (v === 'stats') loadYear().then(render).catch(() => {});
  if (v === 'court') loadCourts().then(render);
  if (v === 'admin' && state.adminOk) loadAdmin().then(render);
  app.classList.remove('live');
  render();
  reveal();
}
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => goView(b.dataset.view)));
$('#logo').addEventListener('click', () => { state.ym = baseYm(); state.filter = 'all'; goView('upload'); window.scrollTo(0, 0); loadProofs().then(render).catch(() => {}); });
$('#navBook').addEventListener('click', (e) => { e.preventDefault(); goView('upload'); window.scrollTo(0, 0); });
$('#navCourt').addEventListener('click', (e) => { e.preventDefault(); goView('court'); window.scrollTo(0, 0); });
$('#themeBtn').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  setTheme(next); localStorage.setItem('hc_look', next);
});
function setTheme(t) { document.documentElement.dataset.theme = t; $('#themeBtn use').setAttribute('href', t === 'dark' ? '#i-sun' : '#i-moon'); }
setTheme(localStorage.getItem('hc_look') || 'light'); // 대시보드처럼 밝은 화면이 기본

app.addEventListener('input', (e) => {
  if (e.target.id === 'q') {
    state.q = e.target.value;
    const act = active(); const sub = submittedMap();
    const shown = act.filter((m) => !state.q.trim() || m.name.includes(state.q.trim()));
    $('#nameChips').innerHTML = shown.map((m) => `<button type="button" class="chip ${m.id === state.pick ? 'pick' : sub.has(m.id) ? 'ok' : ''}" data-act="pick" data-id="${m.id}"><b>${sub.has(m.id) ? icon('check') : ''}${esc(m.name)}</b></button>`).join('') || '<div class="muted">찾는 이름이 없어요.</div>';
  }
});
app.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'pin') document.querySelector('[data-act=login]')?.click(); });
app.addEventListener('change', async (e) => {
  if (e.target.dataset.meet) { await saveMeet(e.target); return; }
  if (e.target.dataset.courtDay) { await saveCourt(e.target); return; }
  if (e.target.id === 'file') {
    for (const f of e.target.files) { if (f.type.startsWith('image/')) state.files.push({ file: f, url: URL.createObjectURL(f) }); }
    render();
    if (state.files.length) document.querySelector('[data-act=send]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
});

app.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act;
  try {
    if (a === 'm-prev' || a === 'm-next') { state.ym = shiftYm(state.ym, a === 'm-prev' ? -1 : 1); await Promise.all([loadProofs(), loadCourts()]); render(); }
    else if (a === 'day') { state.day = b.dataset.day; render(); document.querySelector(`[data-day="${state.day}"]`)?.focus({ preventScroll: true }); if (innerWidth < 900) $('#dayCard')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
    else if (a === 'a-prev' || a === 'a-next') { state.adminYm = shiftYm(state.adminYm, a === 'a-prev' ? -1 : 1); await loadAdmin(); render(); }
    else if (a === 'y-prev' || a === 'y-next') { state.year += a === 'y-prev' ? -1 : 1; await loadYear(); render(); }
    else if (a === 'filter') { state.filter = b.dataset.f; render(); }
    else if (a === 'sort') { state.sort = b.dataset.s; render(); }
    else if (a === 'photos') { showPhotos(Number(b.dataset.id)); }
    else if (a === 'goup') { state.pick = Number(b.dataset.id); localStorage.setItem('hc_me', state.pick); goView('upload'); window.scrollTo(0, 0); }
    else if (a === 'pick') { state.pick = Number(b.dataset.id); localStorage.setItem('hc_me', state.pick); render(); document.querySelector('#step2')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else if (a === 'choose') { $('#file').click(); }
    else if (a === 'rmfile') { const [x] = state.files.splice(Number(b.dataset.i), 1); URL.revokeObjectURL(x.url); render(); }
    else if (a === 'send') { await send(); }
    else if (a === 'share-shot') { await shareShot(); }
    else if (a === 'copy-todo') {
      const sub = submittedMap(); const names = active().filter((m) => !sub.has(m.id)).map((m) => m.name);
      const [, mo] = ymParts(shiftYm(state.ym, 1));
      const text = `[${mo}월 코트 예약 인증샷] 아직 올리지 않은 분 ${names.length}명\n${names.join(', ')}\n예약하신 분은 코트콕에 인증샷 올려 주세요!`;
      try { await navigator.clipboard.writeText(text); toast('복사했어요. 카톡에 붙여넣어 주세요.'); } catch { prompt('아래 글을 복사해 주세요', text); }
    }
    else if (a === 'login') {
      // 비밀번호는 여기서 한 번만 보내고, 그 뒤로는 12시간짜리 출입증(state.pin)을 쓴다
      const r = await rpc('hc_admin_login', { p_pw: $('#pin').value.trim() });
      if (r.ok) { state.pin = r.token; state.adminOk = true; state.askPin = false; sessionStorage.setItem('hc_pin', state.pin); await loadAdmin(); }
      else toast(LOGIN_WHY[r.why] || '비밀번호가 맞지 않아요.');
      render();
    }
    else if (a === 'ask-pin') { state.askPin = true; render(); $('#pin').focus(); }
    else if (a === 'copy-meet') { const text = meetMessage(b.dataset.club); try { await navigator.clipboard.writeText(text); toast('복사했어요. 카톡에 붙여넣어 주세요.'); } catch { prompt('아래 글을 복사해 주세요', text); } }
    else if (a === 'notice-edit' || a === 'notice-cancel') { state.editNotice = a === 'notice-edit'; render(); }
    else if (a === 'notice-save') { await saveNotice([0, 1, 2].map((i) => $(`#notice${i}`).value.trim())); lastSig = sigOf(); render(); }
    else if (a === 'notice-reset') { await saveNotice(null); lastSig = sigOf(); render(); }
    else if (a === 'copy-court') { const text = courtMessage(); try { await navigator.clipboard.writeText(text); toast('복사했어요. 카톡에 붙여넣어 주세요.'); } catch { prompt('아래 글을 복사해 주세요', text); } }
    else if (a === 'court-pw') {
      const r = await rpc('hc_admin_set_court_pw', { p_pin: state.pin, p_new: $('#courtPw').value });
      if (r.ok) $('#courtPw').value = '';
      toast(r.ok ? '코트 담당 비밀번호를 정했어요.' : COURT_PW_WHY[r.why] || '바꾸지 못했어요.');
    }
    else if (a === 'logout') { state.adminOk = false; state.pin = ''; sessionStorage.removeItem('hc_pin'); render(); }
    else if (a === 'del') { if (confirm('이 인증샷을 삭제할까요?')) { await rpc('hc_admin_delete', { p_pin: state.pin, p_id: b.dataset.id }); await loadAdmin(); toast('삭제했어요.'); render(); } }
    else if (a === 'kakao') { await rpc('hc_admin_kakao', { p_pin: state.pin, p_member: Number(b.dataset.id), p_ym: state.adminYm }); await Promise.all([loadAdmin(), loadProofs()]); toast(`${memberName(Number(b.dataset.id))}님을 톡으로 확인했어요.`); render(); }
    else if (a === 'toggle') { const m = state.members.find((x) => x.id === Number(b.dataset.id)); await rpc('hc_admin_set_active', { p_pin: state.pin, p_member: m.id, p_active: !m.active }); await loadMembers(); render(); }
    else if (a === 'addm') { const n = $('#newName').value.trim(); if (!n) return; await rpc('hc_admin_add_member', { p_pin: state.pin, p_name: n }); await loadMembers(); toast(`${n}님을 추가했어요.`); render(); }
  } catch (err) { console.error(err); toast('앗, 잘 안 됐어요. 잠시 뒤 다시 해 주세요.'); state.busy = false; render(); }
});

const LOGIN_WHY = { member: '회원용 비밀번호예요. 총무 또는 코트 담당 비밀번호를 넣어 주세요.', wait: '여러 번 틀려서 잠시 막혔어요. 10분 뒤에 다시 해 주세요.' };
const COURT_PW_WHY = { short: '여섯 글자 이상으로 정해 주세요.', dup: '다른 비밀번호로 정해 주세요.', wait: '여러 번 틀려서 잠시 막혔어요. 10분 뒤에 다시 해 주세요.' };
async function saveMeet(el) {
  const club = CLUBS.find((c) => c.id === el.dataset.meet); const n = Number(el.value);
  el.disabled = true;
  try {
    state.meets = await rpc('hc_admin_set_meet', { p_pin: state.pin, p_ym: state.ym, p_club: club.id, p_day: n === meetBase(state.ym, club) ? null : n });
    toast(`${club.name} 월례대회 ${n ? dayLabel(dayId(state.ym, n)) : '이번 달 안 함'}, 저장했어요.`);
  } catch (e) {
    console.error(e);
    const still = await rpc('hc_admin_check', { p_pin: state.pin }).catch(() => true);
    if (still) toast('저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
    else { state.adminOk = false; state.askPin = true; toast('저장하지 못했어요. 비밀번호를 다시 넣어 주세요.'); }
  }
  lastSig = sigOf(); render();
}

async function saveCourt(el) {
  const day = el.dataset.courtDay; const want = el.value ? el.value.split('·').map(Number) : []; const had = extraOf(day);
  el.disabled = true;
  try {
    for (const c of COURTS.filter((x) => !FIXED[x] && want.includes(x) !== had.includes(x))) { // 바뀐 코트만 저장
      state.courts = await rpc('hc_admin_set_court', { p_pin: state.pin, p_day: day, p_court: String(c), p_time: want.includes(c) ? EXTRA_TIME : null });
    }
    toast(`${dayLabel(day)} ${want.length ? extraText(day) : '추가 코트 없음'}, 저장했어요.`);
  } catch (e) {
    console.error(e);
    const still = await rpc('hc_admin_check', { p_pin: state.pin }).catch(() => true);
    if (still) toast('저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
    else { state.adminOk = false; state.askPin = true; toast('저장하지 못했어요. 비밀번호를 다시 넣어 주세요.'); }
  }
  lastSig = sigOf(); render();
}

async function send() {
  if (state.busy || !state.pick || !state.files.length) return;
  state.busy = true; render();
  const ym = state.ym;
  for (const f of state.files) {
    const blob = await shrink(f.file);
    const path = `hc/${ym}/${state.pick}-${crypto.randomUUID()}.jpg`;
    await uploadFile(path, blob);
    await rest('hc_proofs', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ member_id: state.pick, ym, path }) });
  }
  const n = state.files.length;
  state.files.forEach((f) => URL.revokeObjectURL(f.url)); state.files = []; state.busy = false;
  await loadProofs();
  confetti(); toast(`${memberName(state.pick)}님, ${n}장 올렸어요. 고마워요!`);
  state.view = 'status'; render(); window.scrollTo(0, 0);
}

/* ---------- 시작 ---------- */
(async () => {
  render();
  await loadAll();
  if (state.pin) { try { state.adminOk = await rpc('hc_admin_check', { p_pin: state.pin }); } catch { state.adminOk = false; } }
  lastSig = sigOf();
  render();
  reveal();
  setInterval(poll, POLL_MS);
  // 앱을 켜 둔 채 달이 바뀌면, 다시 볼 때 새 달로 넘어간다
let openedYm = baseYm();
document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (openedYm !== baseYm()) { location.replace(location.pathname); return; }
    poll();
  });
})();
