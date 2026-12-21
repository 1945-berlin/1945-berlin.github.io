// AI 테스트: AI끼리 대전해서 멈추거나 규칙 위반 없이 끝나는지
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../src/engine.js');
const AI = require('../src/ai.js');

function rng(seed) { let a = seed; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

test('AI 편성·배치는 항상 규칙에 맞는다 (모든 국가·특성)', () => {
  for (const [nation, d] of Object.entries(M.NATIONS)) for (const trait of d.traits) for (const side of M.SIDES) {
    for (const lv of [1, 2, 3, 4, 5]) {
      const c = AI.makeSetup('nations', side, lv, rng(7), { nation, trait });
      assert.deepEqual(M.validateSetup('nations', c, side), [], lv + '단계 ' + nation + ' ' + trait + ' ' + side);
    }
  }
  assert.deepEqual(M.validateSetup('vanilla', AI.makeSetup('vanilla', 'white', 1, rng(1)), 'white'), []);
});

test('무타구치 렌야 AI끼리 60판: 모두 승패가 난다', () => {
  const all = [];
  for (const [n, d] of Object.entries(M.NATIONS)) for (const t of d.traits) all.push([n, t]);
  for (let i = 0; i < 60; i++) {
    const r = rng(i + 1);
    const [wn, wt] = all[i % all.length];
    const [bn, bt] = all[(i * 7 + 3) % all.length];
    const g = M.createGame({ mode: 'nations', white: AI.makeSetup('nations', 'white', 1, r, { nation: wn, trait: wt }), black: AI.makeSetup('nations', 'black', 1, r, { nation: bn, trait: bt }) });
    let steps = 0;
    while (!g.winner && steps < 6000) { AI.step(g, AI.actor(g), 1, r); steps++; }
    assert.ok(g.winner, '게임 ' + i + ' (' + wt + ' vs ' + bt + ') 미종료');
  }
});

test('부됸니(2단계): 소련 인민의 군대, 전차 위주 편성, 끝까지 진행된다', () => {
  const c = AI.makeSetup('nations', 'black', 2, rng(3));
  assert.equal(c.nation, 'soviet');
  assert.equal(c.trait, 'SOV_PEOPLE');
  assert.ok(c.units.filter((u) => u.type === 'tank').length >= 10);
  for (let i = 0; i < 20; i++) {
    const r = rng(i + 500);
    const g = M.createGame({ mode: 'nations', white: AI.makeSetup('nations', 'white', i % 2 ? 1 : 2, r), black: AI.makeSetup('nations', 'black', 2, r) });
    let steps = 0;
    while (!g.winner && steps < 8000) { const s = AI.actor(g); AI.step(g, s, s === 'black' ? 2 : (i % 2 ? 1 : 2), r); steps++; }
    assert.ok(g.winner, '게임 ' + i + ' 미종료');
  }
});

test('맥아더(3단계): 미국 핵 2방, 기지 옆 수비병, 하위 단계 상대로 끝까지 진행된다', () => {
  const c = AI.makeSetup('nations', 'white', 3, rng(5));
  assert.equal(c.nation, 'usa');
  assert.equal(c.trait, 'USA_NUKE');
  const base = M.baseCells('white');
  const near = c.units.filter((u) => u.type === 'infantry' && base.some((b) => Math.max(Math.abs(b.x - u.x), Math.abs(b.y - u.y)) === 1));
  assert.ok(near.length >= 3);
  for (let i = 0; i < 20; i++) {
    const r = rng(i + 900);
    const opp = i % 2 ? 1 : 2;
    const g = M.createGame({ mode: 'nations', white: AI.makeSetup('nations', 'white', 3, r), black: AI.makeSetup('nations', 'black', opp, r) });
    let steps = 0;
    while (!g.winner && steps < 8000) { const s = AI.actor(g); AI.step(g, s, s === 'white' ? 3 : opp, r); steps++; }
    assert.ok(g.winner, '게임 ' + i + ' 미종료');
  }
});

test('야마시타(4단계): 국가 4종 선택·무작위, 맥아더 상대로 끝까지 진행된다', () => {
  const g4 = AI.general(4);
  for (const [n, t] of g4.choices) {
    const c = AI.makeSetup('nations', 'black', 4, rng(2), { trait: t });
    assert.equal(c.nation, n); assert.equal(c.trait, t);
    assert.deepEqual(M.validateSetup('nations', c, 'black'), []);
  }
  const seen = new Set();
  for (let i = 0; i < 40; i++) seen.add(AI.makeSetup('nations', 'white', 4, rng(i + 1)).trait);
  assert.equal(seen.size, 4, '무작위로 4종 모두 나온다');
  for (let i = 0; i < 12; i++) {
    const r = rng(i + 1300);
    const g = M.createGame({ mode: 'nations', white: AI.makeSetup('nations', 'white', 4, r), black: AI.makeSetup('nations', 'black', 3, r) });
    let steps = 0;
    while (!g.winner && steps < 8000) { const s = AI.actor(g); AI.step(g, s, s === 'white' ? 4 : 3, r); steps++; }
    assert.ok(g.winner, '게임 ' + i + ' 미종료');
  }
});

test('만슈타인(5단계): 독일 두 특성, 지휘 능력, 야마시타 상대로 끝까지 진행된다', () => {
  const g5 = AI.general(5);
  assert.ok(g5.ready && g5.stug && g5.command);
  for (const [n, t] of g5.choices) {
    const c = AI.makeSetup('nations', 'white', 5, rng(3), { trait: t });
    assert.equal(c.nation, 'germany'); assert.equal(c.trait, t); assert.equal(c.command, true);
    assert.deepEqual(M.validateSetup('nations', c, 'white'), []);
  }
  for (let i = 0; i < 4; i++) {
    const r = rng(i + 2100);
    const g = M.createGame({ mode: 'nations', white: AI.makeSetup('nations', 'white', i % 2 ? 4 : 5, r), black: AI.makeSetup('nations', 'black', i % 2 ? 5 : 4, r) });
    let steps = 0;
    while (!g.winner && steps < 8000) { const s = AI.actor(g); AI.step(g, s, (s === 'white') === (i % 2 === 0) ? 5 : 4, r); steps++; }
    assert.ok(g.winner, '게임 ' + i + ' 미종료');
  }
});
