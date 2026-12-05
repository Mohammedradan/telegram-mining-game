'use strict';
// #3 من تدقيق 2026-12-03 — تطابق الدخل السلبي client/server:
// العميل يضيف passiveGain()/10 كل 100ms داخل حلقة houseTick عبر creditGold، والخادم settlePassive
// فوق نافذة زمنية (حتى 8 ساعات + تداخل التعزيز). أي انحراف في معادلة طرفية يُسقط هذا الاختبار
// قبل أن يصل إلى اللاعب — نفس درس فجوة sell_ore التي سبقت وأُغلقت.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

// ---------- استخراج جانب الخادم ----------
function sliceFn(src, sig) {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, `server must keep ${sig}`);
  let depth = 0;
  let started = false;
  for (let j = i; j < src.length; j++) {
    const ch = src[j];
    if (ch === '{') { depth++; started = true; }
    else if (ch === '}') {
      depth--;
      if (started && depth === 0) return src.slice(i, j + 1);
    }
  }
  throw new Error(`unbalanced braces for ${sig}`);
}

function serverSettle() {
  const overlap = serverSrc.match(/const overlapSec = [^\n]+/);
  const cap = serverSrc.match(/const OFFLINE_CAP_SEC = [^\n]+/);
  const boostMs = serverSrc.match(/const BOOST_DURATION_MS = [^\n]+/);
  assert.ok(overlap && cap && boostMs, 'server passive constants must stay in server.js');
  const code = [overlap[0], cap[0], boostMs[0], sliceFn(serverSrc, 'function settlePassive(user, now)')].join('\n');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  assert.equal(typeof ctx.settlePassive, 'function', 'settlePassive is a top-level function declaration');
  return { settle: ctx.settlePassive, cap: Number(vm.runInContext('OFFLINE_CAP_SEC', ctx)) };
}

// ---------- استخراج جانب العميل ----------
function clientParts() {
  const boost = html.match(/const boostActive = \(\) =>[^\n]+/);
  const passive = html.match(/const passiveGain = \(\) =>[^\n]+/);
  const credit = html.match(/function creditGold\(amount\) \{[\s\S]{0,160}?\}/);
  assert.ok(boost && passive, 'boostActive/passiveGain must stay in index.html');
  assert.ok(credit, 'creditGold must stay in index.html');
  // سلك النبض: الحلقة نفسها تُشتق منها وتُئتمن عبر creditGold (الذهب + totalEarned معاً)
  const wiring = html.match(/const tick = passiveGain\(\) \/ 10;[^\n]*\n\s*creditGold\(tick\);/);
  assert.ok(wiring, 'the house loop must derive its tick from passiveGain()/10 and credit through creditGold');
  assert.match(credit[0], /state\.gold \+= amount;[\s\S]*state\.totalEarned \+= amount;/,
    'creditGold keeps gold and totalEarned in lockstep');
  return [boost[0] + ';', passive[0] + ';', credit[0]].join('\n');
}

function clientRun({ income, boostUntil, from, to, tickMs = 100 }) {
  const ctx = {
    state: { passiveIncome: income, boostUntil, gold: 0, totalEarned: 0 },
    now: from,
  };
  ctx.Date = { now: () => ctx.now };
  vm.createContext(ctx);
  vm.runInContext(clientParts(), ctx);
  for (let t = from + tickMs; t <= to; t += tickMs) {
    ctx.now = t;
    vm.runInContext('if (state.passiveIncome > 0) { creditGold(passiveGain() / 10); }', ctx);
  }
  return { gold: ctx.state.gold, totalEarned: ctx.state.totalEarned };
}

function serverRun({ income, boostUntil, from, to }) {
  const { settle } = serverSettle();
  const user = {
    state: { passiveIncome: income, boostUntil, gold: 0, totalEarned: 0 },
    sync: { settledAt: from },
  };
  settle(user, to);
  return { gold: user.state.gold, totalEarned: user.state.totalEarned };
}

// ---------- التطابق ----------
test('passive parity: no boost — client ticks equal server settle over the same window', () => {
  const w = { income: 600, boostUntil: 0, from: 1_000, to: 11_000 }; // 10 ثوانٍ بلا تعزيز
  const c = clientRun(w);
  const s = serverRun(w);
  assert.equal(c.gold, s.gold, `client ${c.gold} vs server ${s.gold}`);
  assert.equal(c.totalEarned, s.totalEarned, 'totalEarned mirrors gold on both sides');
  assert.equal(c.gold, 6_000, '600/s × 10s');
});

test('passive parity: a boost covering the whole window doubles both sides identically', () => {
  const w = { income: 600, boostUntil: 6_001, from: 1_000, to: 6_000 }; // التعزيز يغطي النافذة كلها
  const c = clientRun(w);
  const s = serverRun(w);
  assert.equal(c.gold, s.gold, `client ${c.gold} vs server ${s.gold}`);
  assert.equal(c.gold, 6_000, '600/s × 5s × 2');
});

test('passive parity: a boost that ended before the window changes nothing', () => {
  const w = { income: 600, boostUntil: 500, from: 1_000, to: 6_000 };
  const c = clientRun(w);
  const s = serverRun(w);
  assert.equal(c.gold, s.gold, `client ${c.gold} vs server ${s.gold}`);
  assert.equal(c.gold, 3_000, '600/s × 5s');
});

test('passive parity: partial boost never diverges by more than one 100ms tick (boundary rounding)', () => {
  const oneTick = 600 / 10; // أقصى انحراف مقبول: نبضة واحدة عند حدّ التعزيز
  const w = { income: 600, boostUntil: 3_500, from: 1_000, to: 6_000 };
  const c = clientRun(w);
  const s = serverRun(w);
  const drift = s.gold - c.gold;
  assert.ok(drift >= 0 && drift <= oneTick,
    `server ${s.gold} vs client ${c.gold} — drift ${drift} must stay within one tick (${oneTick})`);
  assert.equal(c.totalEarned, c.gold, 'client keeps the pair in lockstep even at boundaries');
  assert.equal(s.totalEarned, s.gold, 'server keeps the pair in lockstep');
});

test('passive parity: offline windows are capped at 8 hours on both sides', () => {
  const { cap } = serverSettle();
  assert.equal(cap, 8 * 3600, 'server OFFLINE_CAP_SEC');
  assert.match(html, /const offlineGain = Math\.min\(elapsedSec, 8 \* 3600\) \* state\.passiveIncome;/,
    'the client offline settlement keeps the same 8-hour cap');
});

test('passive parity: energy regenerates at the same rate — 0.3 per 100ms tick vs ENERGY_REGEN_PER_SEC', () => {
  const regen = Number((serverSrc.match(/const ENERGY_REGEN_PER_SEC = ([\d_.]+)/) || [])[1].replace(/_/g, ''));
  const perTick = Number((html.match(/state\.energy \+ ([\d.]+)\)/) || [])[1]);
  assert.ok(Number.isFinite(regen) && Number.isFinite(perTick), 'both constants must stay in source');
  assert.equal(perTick * 10, regen, `${perTick}/tick × 10 ticks/s must equal ${regen}/s`);
});

test('passive parity: settlePassive credits gold and totalEarned together, exactly like creditGold', () => {
  assert.match(serverSrc, /s\.gold \+= gain; s\.totalEarned \+= gain;/,
    'server settlePassive keeps the pair in lockstep');
  assert.match(html, /function creditGold\(amount\) \{\s*state\.gold \+= amount;\s*state\.totalEarned \+= amount;/,
    'client creditGold keeps the pair in lockstep');
});
