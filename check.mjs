import { readFileSync } from 'node:fs';
import { spawn, execSync } from 'node:child_process';
let bad = 0; const ok = (c, m) => { console.log((c ? '통과 ' : '실패 ') + m); if (!c) bad++; };
for (const f of ['app.js', 'config.js', 'server.mjs']) { try { execSync(`node --check ${f}`); ok(true, `문법 ${f}`); } catch { ok(false, `문법 ${f}`); } }
// 명단 중복·개수
const sql = readFileSync('supabase.sql', 'utf8');
const names = [...sql.matchAll(/\('([가-힣]+)',(\d+)\)/g)].map((m) => m[1]);
ok(names.length === 62, `명단 ${names.length}명(62명이어야 함)`);
ok(new Set(names).size === names.length, '명단 중복 없음');
// :root 밖 색
const css = readFileSync('style.css', 'utf8');
const outside = css.replace(/:root\s*{[^}]*}/, '').replace(/\[data-theme='dark'\]\s*{[^}]*}/, '');
ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(outside), 'style.css 색은 :root 변수로만');
const js = readFileSync('app.js', 'utf8'); ok(!/#[0-9a-fA-F]{6}\b/.test(js), 'app.js 직접 쓴 색 없음');
// HTTP 200
const srv = spawn('node', ['server.mjs'], { env: { ...process.env, PORT: '5188' } });
await new Promise((r) => setTimeout(r, 800));
for (const p of ['/', '/style.css', '/app.js', '/config.js', '/favicon.svg', '/favicon-32x32.png', '/apple-touch-icon.png', '/og-image.png', '/icon-512.png']) {
  const r = await fetch('http://localhost:5188' + p); ok(r.status === 200, `HTTP ${r.status} ${p}`);
}
srv.kill(); console.log(bad ? `\n실패 ${bad}개` : '\n모두 통과'); process.exit(bad ? 1 : 0);
