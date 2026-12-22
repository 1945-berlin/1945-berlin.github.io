// 규칙 엔진 테스트: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../src/engine.js');

const sq = (name) => ({ x: M.FILES.indexOf(name[0]), y: parseInt(name.slice(1), 10) - 1 });
const U = (type, name, special) => Object.assign({ type, special: !!special }, sq(name));
const at = (s, name) => { const c = sq(name); return M.unitAt(s, c.x, c.y); };

function game(white, black, opts = {}) {
  return M.createGame({
    mode: opts.mode || (white.trait || black.trait ? 'nations' : 'vanilla'),
    white: Object.assign({ nation: 'germany', trait: 'GER_DEF' }, white),
    black: Object.assign({ nation: 'germany', trait: 'GER_DEF' }, black),
  });
}
const vanilla = (w, b) => M.createGame({ mode: 'vanilla', white: { units: w }, black: { units: b } });

// 유닛을 테스트 위치로 바로 옮기는 도우미 (배치 구역 제약 없이 시나리오 구성)
function put(s, name, to) { const u = at(s, name); const c = sq(to); u.x = c.x; u.y = c.y; return u; }

test('보드 기지·배치 구역 좌표', () => {
  assert.ok(M.inBase('white', ...Object.values(sq('f1'))));
  assert.ok(M.inBase('white', ...Object.values(sq('h2'))));
  assert.ok(!M.inBase('white', ...Object.values(sq('e1'))));
  assert.ok(M.inBase('black', ...Object.values(sq('e15'))));
  assert.ok(M.inBase('black', ...Object.values(sq('g16'))));
  assert.ok(M.isDeployCell('white', ...Object.values(sq('a4'))));
  assert.ok(!M.isDeployCell('white', ...Object.values(sq('a5'))));
  assert.ok(!M.isDeployCell('white', ...Object.values(sq('g1'))), '기지 칸 배치 불가');
  assert.ok(M.isDeployCell('black', ...Object.values(sq('a13'))));
  assert.ok(M.isSpecialCell('black', ...Object.values(sq('c12'))));
  assert.ok(M.isSpecialCell('white', ...Object.values(sq('c5'))));
});

test('편성 비용·배치 검증', () => {
  const ok = M.validateSetup('vanilla', { units: [U('tank', 'a1'), U('artillery', 'b1')] }, 'white');
  assert.deepEqual(ok, []);
  const tooMuch = [];
  for (let i = 0; i < 16; i++) tooMuch.push(U('tank', M.FILES[i % 12] + (i < 12 ? 3 : 2)));
  assert.ok(M.validateSetup('vanilla', { units: tooMuch }, 'white').some((e) => e.includes('비용 초과')));
  assert.ok(M.validateSetup('vanilla', { units: [U('infantry', 'a5')] }, 'white').length > 0, '경계선 밖 배치 불가');
  assert.ok(M.validateSetup('vanilla', { units: [U('infantry', 'g2')] }, 'white').length > 0, '기지 배치 불가');
  assert.ok(M.validateSetup('nations', { nation: 'china', trait: 'CHN_WAVE', units: [U('tank', 'a1')] }, 'white').some((e) => e.includes('보병만')));
  const soviet = { nation: 'soviet', trait: 'SOV_PEOPLE', units: [U('infantry', 'a1')] };
  assert.ok(M.validateSetup('nations', soviet, 'white').some((e) => e.includes('6개')));
  for (let i = 0; i < 6; i++) soviet.units.push(U('infantry', M.FILES[i] + '5', true));
  assert.deepEqual(M.validateSetup('nations', soviet, 'white'), []);
});

test('기본 이동: 킹처럼 1칸, 점유 칸 불가', () => {
  const s = vanilla([U('infantry', 'b2'), U('infantry', 'c2')], [U('infantry', 'a16')]);
  const u = at(s, 'b2');
  const moves = M.legalMoves(s, u).map((c) => M.coordName(c.x, c.y)).sort();
  assert.deepEqual(moves, ['a1', 'a2', 'a3', 'b1', 'b3', 'c1', 'c3'].sort());
  assert.throws(() => M.move(s, u.id, sq('d2').x, sq('d2').y));
});

test('보병 공격, 확정 피해, 공격자는 제자리, HP 0이면 제거', () => {
  const s = vanilla([U('infantry', 'b2'), U('infantry', 'k1')], [U('infantry', 'a16'), U('tank', 'l16')]);
  put(s, 'a16', 'c3');
  const a = at(s, 'b2'); const t = at(s, 'c3');
  M.attack(s, a.id, t.id);
  assert.equal(t.hp, 1);
  assert.equal(M.coordName(a.x, a.y), 'b2');
  assert.equal(a.actionsLeft, 0);
});

test('포병: 7×7 안 24칸, 인접 불가, 차단 없음 (전차에는 피해 1)', () => {
  const s = vanilla([U('artillery', 'b2'), U('infantry', 'k1')], [U('tank', 'a16'), U('infantry', 'l16'), U('infantry', 'k16')]);
  const art = at(s, 'b2');
  put(s, 'a16', 'e3'); // 거리 3 (3,1)
  put(s, 'l16', 'c3'); // 인접
  put(s, 'k16', 'f2'); // 거리 4
  assert.ok(M.canAttackTarget(s, art, at(s, 'e3')));
  assert.ok(!M.canAttackTarget(s, art, at(s, 'c3')), '일반 포병은 인접 공격 불가');
  assert.ok(!M.canAttackTarget(s, art, at(s, 'f2')));
  M.attack(s, art.id, at(s, 'e3').id);
  assert.equal(at(s, 'e3').hp, 2, '전차 HP 3 - (2-1)');
});

test('전차 행동 2회: 공격→이동, 3개 선택 제한과 중복 선택 불가', () => {
  const s = vanilla(
    [U('tank', 'a1'), U('infantry', 'b1'), U('infantry', 'c1'), U('infantry', 'd1')],
    [U('infantry', 'a16'), U('infantry', 'b16')],
  );
  put(s, 'a16', 'a2'); put(s, 'b16', 'l9');
  const tank = at(s, 'a1');
  // 보병들이 막고 있으니 공격 후 이동
  M.attack(s, tank.id, at(s, 'a2').id);
  M.move(s, tank.id, sq('b2').x, sq('b2').y);
  assert.equal(tank.actionsLeft, 0);
  assert.equal(at(s, 'a2').hp, 1);
  assert.throws(() => M.move(s, tank.id, 2, 2), '행동을 다 쓰면 더 행동 불가');
});

test('턴당 활성화 수: 4개를 다 쓰기 전엔 턴 종료 불가, 5번째 유닛 불가', () => {
  const s = vanilla(
    [U('infantry', 'a1'), U('infantry', 'b1'), U('infantry', 'c1'), U('infantry', 'd1'), U('infantry', 'e1')],
    [U('infantry', 'a16')],
  );
  const mv = (name, to) => { const c = sq(to); M.move(s, at(s, name).id, c.x, c.y); };
  assert.equal(M.canEndTurn(s), false);
  mv('a1', 'a2'); mv('b1', 'b2');
  assert.equal(M.canEndTurn(s), false);
  mv('c1', 'c2');
  assert.equal(M.canEndTurn(s), false);
  mv('d1', 'd2');
  assert.equal(M.canEndTurn(s), true);
  assert.equal(M.canControl(s, at(s, 'e1')), false, '5번째 유닛은 선택 불가');
  M.endTurn(s);
  assert.equal(s.current, 'black');
  // 흑색은 유닛이 1개뿐이므로 1개만 활성화하면 된다
  assert.equal(M.requiredActivations(s), 1);
});

test('유닛 사이를 오가며 행동 가능', () => {
  const s = vanilla([U('tank', 'a1'), U('tank', 'c1')], [U('infantry', 'a16')]);
  const t1 = at(s, 'a1'); const t2 = at(s, 'c1');
  M.move(s, t1.id, 0, 1);
  M.move(s, t2.id, 2, 1);
  M.move(s, t1.id, 0, 2);
  assert.equal(t1.actionsLeft, 0);
});

test('전멸 즉시 승리', () => {
  const s = vanilla([U('infantry', 'b2')], [U('infantry', 'a16')]);
  put(s, 'a16', 'b3');
  const t = at(s, 'b3'); t.hp = 1;
  M.attack(s, at(s, 'b2').id, t.id);
  assert.equal(s.winner, 'white');
});

test('기지 점령은 턴 종료 시 판정, 기지 안에 방어군이 있으면 불성립', () => {
  const s = vanilla([U('infantry', 'a1'), U('infantry', 'b1')], [U('infantry', 'a16'), U('infantry', 'l16')]);
  put(s, 'a1', 'f14');
  put(s, 'l16', 'g16');
  M.move(s, at(s, 'f14').id, sq('f15').x, sq('f15').y);
  M.move(s, at(s, 'b1').id, 1, 1);
  M.endTurn(s);
  assert.equal(s.winner, null, '흑색 유닛이 기지 안에 있음');
  // 흑색 기지 방어군 제거 후 점령
  const s2 = vanilla([U('infantry', 'a1')], [U('infantry', 'a16')]);
  put(s2, 'a1', 'f14');
  M.move(s2, at(s2, 'f14').id, sq('f15').x, sq('f15').y);
  assert.equal(s2.winner, null, '이동 즉시가 아니라 턴 종료 시 판정');
  M.endTurn(s2);
  assert.equal(s2.winner, 'white');
});

test('바닐라 모드는 국가 특성이 없음', () => {
  const s = M.createGame({ mode: 'vanilla', white: { nation: 'germany', trait: 'GER_BLITZ', units: [U('tank', 'a1')] }, black: { units: [U('infantry', 'a16')] } });
  assert.equal(at(s, 'a1').maxActions, 2);
  assert.equal(M.abilityInfo(s, 'white'), null);
});

test('독일: 기동방어 HP 4, 전격전 행동 3', () => {
  const a = game({ nation: 'germany', trait: 'GER_DEF', units: [U('tank', 'a1')] }, { units: [U('infantry', 'a16')] });
  assert.equal(at(a, 'a1').hp, 4);
  const b = game({ nation: 'germany', trait: 'GER_BLITZ', units: [U('tank', 'a1')] }, { units: [U('infantry', 'a16')] });
  assert.equal(at(b, 'a1').maxActions, 3);
});

test('소련 전쟁의 신: 십자 추가 피해(적만), 인접 공격 허용·십자 없음', () => {
  const s = game({ nation: 'soviet', trait: 'SOV_GOD', units: [U('artillery', 'a1'), U('infantry', 'l1')] },
    { units: [U('tank', 'a16'), U('infantry', 'b16'), U('infantry', 'c16'), U('infantry', 'd16'), U('infantry', 'j16')] });
  put(s, 'a16', 'd2'); // 대상 거리 3 (3,1)
  put(s, 'b16', 'd3'); // 위 (적)
  put(s, 'c16', 'e3'); // 대각선 (제외)
  put(s, 'd16', 'b5'); // 다른 곳
  put(s, 'l1', 'c2'); // 왼쪽 (아군, 피해 없음)
  const art = at(s, 'a1');
  const prev = M.previewAttack(s, art, at(s, 'd2'));
  assert.deepEqual(prev.map((p) => [p.at, p.dmg]), [['d2', 1], ['d3', 1]], '대상이 전차라 주 피해 1');
  M.attack(s, art.id, at(s, 'd2').id);
  assert.equal(at(s, 'd2').hp, 3);
  assert.equal(at(s, 'd3').hp, 1);
  assert.equal(at(s, 'e3').hp, 2);
  assert.equal(at(s, 'c2').hp, 2);
  const s2 = game({ nation: 'soviet', trait: 'SOV_GOD', units: [U('artillery', 'a1')] }, { units: [U('infantry', 'a16'), U('infantry', 'b16')] });
  put(s2, 'a16', 'b2'); put(s2, 'b16', 'b3');
  const prev2 = M.previewAttack(s2, at(s2, 'a1'), at(s2, 'b2'));
  assert.equal(prev2.length, 1, '인접 공격은 십자 피해 없음');
});

test('소련 인민의 군대: 선택 5개, 무료 보병 6개', () => {
  const units = [U('infantry', 'a1')];
  for (let i = 0; i < 6; i++) units.push(U('infantry', M.FILES[i] + '5', true));
  const s = game({ nation: 'soviet', trait: 'SOV_PEOPLE', units }, { units: [U('infantry', 'a16')] });
  assert.equal(M.maxSelect(s, 'white'), 5);
  assert.equal(M.unitsOf(s, 'white').length, 7);
});

test('일본: 보병의 본령 행동 2회 / 자돌폭뢰 즉사·자폭', () => {
  const a = game({ nation: 'japan', trait: 'JPN_INF', units: [U('infantry', 'a1')] }, { units: [U('infantry', 'a16')] });
  assert.equal(at(a, 'a1').maxActions, 2);
  const units = [U('infantry', 'a1'), U('banzai', 'a5', true), U('banzai', 'b5', true), U('banzai', 'c5', true)];
  const s = game({ nation: 'japan', trait: 'JPN_BANZAI', units }, { units: [U('tank', 'a16'), U('infantry', 'l16')], nation: 'germany', trait: 'GER_DEF' });
  put(s, 'a16', 'a6');
  const bz = at(s, 'a5');
  assert.equal(bz.atk, 1);
  M.attack(s, bz.id, at(s, 'a6').id);
  assert.equal(at(s, 'a6'), null, 'HP 4 전차도 즉시 제거');
  assert.equal(at(s, 'a5'), null, '자돌폭뢰도 제거');
});

test('자돌폭뢰로 마지막 유닛끼리 동시 제거 → 무승부', () => {
  const units = [U('banzai', 'a5', true), U('banzai', 'b5', true), U('banzai', 'c5', true), U('infantry', 'l1')];
  const s = game({ nation: 'japan', trait: 'JPN_BANZAI', units }, { units: [U('infantry', 'a16')] });
  s.units = s.units.filter((u) => u.type === 'banzai' && u.x === 0 || u.side === 'black');
  put(s, 'a16', 'a6');
  M.attack(s, at(s, 'a5').id, at(s, 'a6').id);
  assert.equal(s.winner, 'draw');
});

function passTurns(s, n) {
  for (let i = 0; i < n; i++) {
    // 아무 유닛이나 활성화 의무를 채운 뒤 종료
    let guard = 0;
    while (!M.canEndTurn(s) && guard++ < 10) {
      const u = M.unitsOf(s, s.current).find((x) => M.canControl(s, x) && !s.activated.includes(x.id) && M.legalMoves(s, x).length);
      const c = M.legalMoves(s, u)[0];
      M.move(s, u.id, c.x, c.y);
    }
    M.endTurn(s);
  }
}

test('미국 핵 2방: 12번째 자기 턴부터, 남은 턴 표시, 2개 제거 + 십자 피해, 1회', () => {
  const s = game({ nation: 'usa', trait: 'USA_NUKE', units: [U('infantry', 'a1')] },
    { units: [U('tank', 'a16'), U('tank', 'b16'), U('infantry', 'k16'), U('infantry', 'l16'), U('infantry', 'j16')] });
  assert.equal(M.abilityInfo(s, 'white').turnsLeft, 11);
  passTurns(s, 2 * 10);
  assert.equal(M.abilityInfo(s, 'white').status, 'locked', '11번째 턴엔 아직 못 씀');
  passTurns(s, 2);
  assert.equal(s.players.white.turnCount, 12);
  const info = M.abilityInfo(s, 'white');
  assert.equal(info.status, 'available');
  const infs = M.unitsOf(s, 'black').filter((u) => u.type === 'infantry');
  [['f9', infs[0]], ['e8', infs[1]], ['g7', infs[2]]].forEach(([n, u]) => { const c = sq(n); u.x = c.x; u.y = c.y; });
  const t1 = M.unitsOf(s, 'black').find((u) => u.type === 'tank');
  const t2 = M.unitsOf(s, 'black').filter((u) => u.type === 'tank')[1];
  M.useNuke(s, [t1.id, t2.id], sq('f8'));
  assert.equal(M.unitsOf(s, 'black').filter((u) => u.type === 'tank').length, 0);
  assert.equal(at(s, 'f9').hp, 1);
  assert.equal(at(s, 'e8').hp, 1);
  assert.equal(at(s, 'g7').hp, 2, '대각선은 피해 없음');
  assert.throws(() => M.useNuke(s, [at(s, 'f9').id], sq('a8')));
});

test('미국 거인의 기상: 포병 2개 선택 불가, 전차 4대 소환·즉시 행동', () => {
  const s = game({ nation: 'usa', trait: 'USA_GIANT', units: [U('infantry', 'a1')] },
    { units: [U('artillery', 'a16'), U('artillery', 'b16'), U('infantry', 'c16'), U('infantry', 'd16')] });
  assert.equal(M.abilityInfo(s, 'white').turnsLeft, 9);
  passTurns(s, 18);
  assert.equal(s.players.white.turnCount, 10);
  assert.equal(M.abilityInfo(s, 'white').status, 'available');
  const arts = M.unitsOf(s, 'black').filter((u) => u.type === 'artillery');
  const infs = M.unitsOf(s, 'black').filter((u) => u.type === 'infantry');
  assert.throws(() => M.useGiant(s, [arts[0].id, arts[1].id, infs[0].id], []), /포병/);
  const cells = M.giantCells(s, 'white').slice(0, 4);
  M.useGiant(s, [arts[0].id, infs[0].id, infs[1].id], cells);
  const tanks = M.unitsOf(s, 'white').filter((u) => u.type === 'tank');
  assert.equal(tanks.length, 4);
  assert.ok(tanks.every((t) => t.hp === 2 && t.maxHp === 2 && t.actionsLeft === 2));
  assert.equal(M.unitsOf(s, 'black').filter((u) => u.type === 'artillery').length, 1);
});

function franceMaginot(blackUnits) {
  return game({ nation: 'france', trait: 'FRA_MAGINOT', units: [U('infantry', 'e3'), U('artillery', 'a1')] }, { units: blackUnits });
}

test('마지노선: 적 이동·공격·포격 차단, 프랑스는 통과', () => {
  const s = franceMaginot([U('infantry', 'a16'), U('artillery', 'b16'), U('infantry', 'l16')]);
  put(s, 'a16', 'e6'); // 벽(5·6행 사이) 바로 위
  put(s, 'e3', 'e5');
  put(s, 'b16', 'e8');
  s.current = 'black'; s.activated = [];
  for (const u of M.unitsOf(s, 'black')) u.actionsLeft = u.maxActions;
  const inf = at(s, 'e6');
  const moves = M.legalMoves(s, inf).map((c) => M.coordName(c.x, c.y));
  assert.ok(!moves.includes('e5') && !moves.includes('d5') && !moves.includes('f5'));
  assert.ok(!M.canAttackTarget(s, inf, at(s, 'e5')), '벽 너머 공격 불가');
  assert.ok(!M.canAttackTarget(s, at(s, 'e8'), at(s, 'e5')), '포격도 차단');
  // 모서리 대각선 c6→d5 차단
  put(s, 'e6', 'c6');
  assert.ok(!M.legalMoves(s, at(s, 'c6')).some((c) => M.coordName(c.x, c.y) === 'd5'));
  // 프랑스는 벽 너머로 공격·이동 가능
  put(s, 'c6', 'e6');
  assert.ok(M.canAttackTarget(s, at(s, 'e5'), at(s, 'e6')));
  assert.ok(M.legalMoves(s, at(s, 'e5')).length > 0);
});

test('마지노선 무효화: 적이 붉은 선을 넘어 4행에 들어오는 순간 영구 무효', () => {
  const s = franceMaginot([U('infantry', 'a16'), U('infantry', 'l16')]);
  put(s, 'a16', 'b5');
  M.move(s, at(s, 'e3').id, sq('e2').x, sq('e2').y);
  M.move(s, at(s, 'a1').id, sq('b1').x, sq('b1').y);
  M.endTurn(s);
  assert.equal(s.maginot.active, true);
  M.move(s, at(s, 'b5').id, sq('b4').x, sq('b4').y);
  assert.equal(s.maginot.active, false);
  assert.equal(s.maginot.broken, true);
});

test('프랑스 최후의 저항: 빈 기지 진입 즉시 임시 턴, 전차 소환, 이후 상대 턴 재개', () => {
  const s = game({ nation: 'france', trait: 'FRA_LAST', units: [U('infantry', 'a1')] }, { units: [U('tank', 'a16'), U('infantry', 'l16')] });
  put(s, 'a16', 'f3');
  M.move(s, at(s, 'a1').id, 0, 1);
  M.endTurn(s);
  const tank = at(s, 'f3');
  M.move(s, tank.id, sq('f2').x, sq('f2').y);
  assert.equal(s.pending.kind, 'lastStand');
  const opt = M.lastStandOptions(s);
  assert.ok(opt.cells.length > 0);
  M.lastStandSummon(s, sq('g2').x, sq('g2').y);
  assert.ok(!s.tempTurn, '전차 3대를 모두 놓기 전에는 임시 턴 시작 전');
  M.lastStandSummon(s, sq('h1').x, sq('h1').y);
  M.lastStandSummon(s, sq('e1').x, sq('e1').y);
  assert.ok(s.tempTurn);
  assert.equal(s.tempTurn.unitIds.length, 3);
  assert.equal(M.unitsOf(s, 'white').filter((u) => u.type === 'tank').length, 3);
  const ft = at(s, 'g2');
  assert.equal(ft.hp, 1);
  assert.equal(ft.actionsLeft, 2);
  M.attack(s, ft.id, at(s, 'f2').id);
  M.endTempTurn(s);
  assert.equal(s.winner, null, '프랑스 유닛이 기지 안에 있으므로 패배 아님');
  assert.equal(s.current, 'black', '상대 턴 재개');
  assert.equal(tank.actionsLeft, 1, '중단된 전차의 남은 행동 유지');
});

test('최후의 저항: 빈 칸이 없으면 기지 안 최저 HP 적 제거 / 임시 턴 후에도 점령이면 즉시 패배', () => {
  const s = game({ nation: 'france', trait: 'FRA_LAST', units: [U('infantry', 'a1')] }, { units: [U('infantry', 'a16')] });
  s.units = s.units.filter((u) => u.side === 'white');
  for (const c of M.baseCells('white').concat(M.baseRing('white'))) {
    s.units.push({ id: s.nextId++, side: 'black', type: 'infantry', x: c.x, y: c.y, hp: 2, maxHp: 2, atk: 1, maxActions: 1, actionsLeft: 1 });
  }
  M.unitAt(s, sq('g1').x, sq('g1').y).hp = 1;
  M.unitAt(s, sq('h2').x, sq('h2').y).hp = 1;
  s.current = 'black';
  s.pending = { kind: 'lastStand', side: 'white' };
  const opt = M.lastStandOptions(s);
  assert.equal(opt.cells.length, 0);
  assert.deepEqual(opt.victims.map((u) => M.coordName(u.x, u.y)).sort(), ['g1', 'h2'], '최저 HP 후보 중 선택');
  assert.throws(() => M.lastStandSummon(s, sq('f1').x, sq('f1').y));
  M.lastStandSummon(s, sq('h2').x, sq('h2').y);
  assert.equal(at(s, 'h2').side, 'white');
  M.lastStandSummon(s, sq('g1').x, sq('g1').y); // 남은 최저 HP 적
  assert.ok(s.pending, '아직 1대 남음');
  M.lastStandSummon(s, sq('f1').x, sq('f1').y);
  assert.ok(s.tempTurn);
  M.endTempTurn(s);
  assert.equal(s.winner, null, '프랑스 전차가 기지 안에 있으므로 점령 아님');

  // 기지 밖에 소환 후 기지를 비워 두면 임시 턴 직후 패배
  const t = game({ nation: 'france', trait: 'FRA_LAST', units: [U('infantry', 'a1')] }, { units: [U('tank', 'a16'), U('infantry', 'l16')] });
  put(t, 'a16', 'f3');
  M.move(t, at(t, 'a1').id, 0, 1);
  M.endTurn(t);
  M.move(t, at(t, 'f3').id, sq('f2').x, sq('f2').y);
  for (const c of ['i3', 'e3', 'i1']) M.lastStandSummon(t, sq(c).x, sq(c).y);
  M.endTempTurn(t);
  assert.equal(t.winner, 'black');
});

test('이탈리아 베르살리에리 능력치, 두체 실각은 이탈리아 턴 시작에 양쪽 소환', () => {
  const s = game({ nation: 'italy', trait: 'ITA_BERS', units: [U('infantry', 'a1'), U('bersaglieri', 'a5', true)] }, { units: [U('infantry', 'a16')] });
  const b = at(s, 'a5');
  assert.deepEqual([b.hp, b.atk, b.maxActions], [5, 2, 2]);

  const d = game({ nation: 'italy', trait: 'ITA_DUCE', units: [U('infantry', 'a1'), U('infantry', 'b1')] },
    { nation: 'china', trait: 'CHN_WAVE', units: [U('infantry', 'a16')] });
  assert.equal(d.pending.kind, 'duce', '처음부터 4개 이하면 첫 턴에 발동');
  for (let i = 0; i < 3; i++) { const c = M.duceCells(d, 'white')[0]; M.placeDuce(d, c.x, c.y); }
  for (let i = 0; i < 3; i++) { const c = M.duceCells(d, 'black')[0]; M.placeDuce(d, c.x, c.y); }
  assert.equal(d.pending, null);
  assert.equal(M.unitsOf(d, 'white').length, 5);
  const chinese = M.unitsOf(d, 'black');
  assert.equal(chinese.length, 4);
  assert.ok(chinese.every((u) => u.hp === 1), '중국 측 소환 보병 HP 1');
  assert.equal(M.abilityInfo(d, 'white').status, 'used');
});

test('영국 스코틀랜드인: 상대 턴 스킵, 턴 수는 증가', () => {
  const s = game({ nation: 'uk', trait: 'GBR_SCOTS', units: [U('infantry', 'a1')] }, { units: [U('infantry', 'a16')] });
  M.useScots(s);
  M.move(s, at(s, 'a1').id, 0, 1);
  M.endTurn(s);
  assert.equal(s.current, 'white', '흑색 턴이 건너뛰어짐');
  assert.equal(s.players.black.turnCount, 1);
  assert.equal(s.players.white.turnCount, 2);
  assert.throws(() => M.useScots(s));
});

test('영국 티타임: 시작 시 필수 회복, 4개 이하이면 미발동', () => {
  const units = [U('infantry', 'a1'), U('infantry', 'b1'), U('infantry', 'c1'), U('infantry', 'd1'), U('tank', 'e1')];
  const s = game({ nation: 'uk', trait: 'GBR_TEA', units }, { units: [U('infantry', 'a16')] });
  assert.equal(s.pending, null, '모두 최대 HP면 미발동');
  passTurns(s, 1);
  at(s, 'e1').hp = 1;
  passTurns(s, 1);
  assert.equal(s.pending.kind, 'tea');
  assert.throws(() => M.teaHeal(s, at(s, 'a1').id), /최대 HP/);
  assert.equal(M.canControl(s, at(s, 'a1')), false, '회복 전에는 행동 불가');
  M.teaHeal(s, at(s, 'e1').id);
  assert.equal(at(s, 'e1').hp, 2);
  passTurns(s, 2);
  assert.equal(s.pending, null, '2턴에 1회: 바로 다음 자기 턴은 쉼');
  passTurns(s, 2);
  assert.equal(s.pending && s.pending.kind, 'tea', '그다음 자기 턴에 다시 회복');
  const small = game({ nation: 'uk', trait: 'GBR_TEA', units: [U('tank', 'a1'), U('infantry', 'b1')] }, { units: [U('infantry', 'a16')] });
  at(small, 'a1').hp = 1;
  passTurns(small, 2);
  assert.equal(small.pending, null);
});

test('중국 인민 웨이브: 비용 50, 보병 HP 1, 선택 6개', () => {
  const units = [];
  for (let i = 0; i < 12; i++) units.push(U('infantry', M.FILES[i] + '13'));
  for (let i = 0; i < 12; i++) units.push(U('infantry', M.FILES[i] + '14'));
  const s = game({ units: [U('infantry', 'a1')] }, { nation: 'china', trait: 'CHN_WAVE', units });
  assert.equal(s.players.black.budget, 50);
  assert.equal(M.maxSelect(s, 'black'), 6);
  assert.equal(M.maxSelect(s, 'white'), 4, '일반 국가 4개');
  assert.ok(M.unitsOf(s, 'black').every((u) => u.hp === 1));
});

test('무승부 합의와 항복', () => {
  const s = vanilla([U('infantry', 'a1')], [U('infantry', 'a16')]);
  M.offerDraw(s, 'white');
  assert.equal(s.winner, null);
  M.offerDraw(s, 'black');
  assert.equal(s.winner, 'draw');
  const t = vanilla([U('infantry', 'a1')], [U('infantry', 'a16')]);
  M.surrender(t, 'white');
  assert.equal(t.winner, 'black');
});

test('공격 범위 표시: 보병 인접 8칸, 포병 7×7에서 인접 제외, 아군 칸 제외', () => {
  const s = vanilla([U('infantry', 'b2'), U('artillery', 'h3'), U('infantry', 'c2')], [U('infantry', 'a16')]);
  const r1 = M.attackRange(s, at(s, 'b2')).map((c) => M.coordName(c.x, c.y));
  assert.equal(r1.length, 7, '보드 안 8칸 중 아군 c2 제외');
  assert.ok(!r1.includes('c2'));
  const r2 = M.attackRange(s, at(s, 'h3'));
  assert.equal(r2.length, 24 - 3, '24칸 중 보드 밖(아래 3칸) 제외');
});

test('중국 인민 웨이브: 붉은 선 바로 앞 한 행에도 일반 배치 가능', () => {
  assert.ok(M.isDeployCell('white', ...Object.values(sq('a5')), 'CHN_WAVE'));
  assert.ok(M.isDeployCell('black', ...Object.values(sq('a12')), 'CHN_WAVE'));
  assert.ok(!M.isDeployCell('white', ...Object.values(sq('a5')), 'SOV_PEOPLE'));
  assert.ok(!M.isDeployCell('white', ...Object.values(sq('a6')), 'CHN_WAVE'));
  const ok = M.validateSetup('nations', { nation: 'china', trait: 'CHN_WAVE', units: [{ type: 'infantry', x: 0, y: 4 }] }, 'white');
  assert.deepStrictEqual(ok, []);
});

test('최후의 저항: 프랑스가 전멸해도 발동, 전차 3대로 임시 턴 후 상대 턴 재개', () => {
  const s = game({ nation: 'france', trait: 'FRA_LAST', units: [U('infantry', 'a1')] }, { units: [U('tank', 'a16'), U('infantry', 'l16')] });
  M.move(s, at(s, 'a1').id, 0, 1);
  M.endTurn(s);
  const tank = put(s, 'a16', 'a3');
  at(s, 'a2').hp = 1;
  M.attack(s, tank.id, at(s, 'a2').id);
  assert.equal(M.unitsOf(s, 'white').length, 0);
  assert.equal(s.winner, null, '전멸했지만 최후의 저항으로 패배하지 않음');
  assert.equal(s.pending.kind, 'lastStand');
  for (const c of ['f1', 'g1', 'h1']) M.lastStandSummon(s, sq(c).x, sq(c).y);
  assert.equal(s.tempTurn.unitIds.length, 3);
  M.endTempTurn(s);
  assert.equal(s.winner, null);
  assert.equal(s.current, 'black');
  assert.equal(s.abilityUsed.white, true);
});

test('최후의 저항: 이미 쓴 뒤 전멸하면 그대로 패배', () => {
  const s = game({ nation: 'france', trait: 'FRA_LAST', units: [U('infantry', 'a1')] }, { units: [U('tank', 'a16'), U('infantry', 'l16')] });
  s.abilityUsed.white = true;
  M.move(s, at(s, 'a1').id, 0, 1);
  M.endTurn(s);
  const tank = put(s, 'a16', 'a3');
  at(s, 'a2').hp = 1;
  M.attack(s, tank.id, at(s, 'a2').id);
  assert.equal(s.winner, 'black');
});

test('포병: 전차·베르살리에리에는 피해 1 감소, 보병에는 그대로', () => {
  const s = vanilla([U('artillery', 'a1')], [U('tank', 'a16'), U('infantry', 'l16')]);
  const art = at(s, 'a1');
  const tank = put(s, 'a16', 'a4');
  const inf = put(s, 'l16', 'c4');
  assert.equal(M.previewAttack(s, art, tank)[0].dmg, 1);
  assert.equal(M.previewAttack(s, art, inf)[0].dmg, 2);
  M.attack(s, art.id, tank.id);
  assert.equal(tank.hp, 2);
  const b = game({ units: [U('artillery', 'a1')] }, { nation: 'italy', trait: 'ITA_BERS', units: [U('infantry', 'a16'), U('bersaglieri', 'a12', true)] });
  const bers = put(b, 'a12', 'a4');
  assert.equal(M.previewAttack(b, at(b, 'a1'), bers)[0].dmg, 1);
});

test('포병 방열: 이동한 포병은 다음 자기 턴이 끝날 때까지 공격 불가', () => {
  const s = vanilla([U('artillery', 'a1'), U('infantry', 'l1')], [U('infantry', 'a16'), U('infantry', 'l16')]);
  const art = at(s, 'a1');
  M.move(s, art.id, sq('a2').x, sq('a2').y);
  const foe = put(s, 'a16', 'a5'); // 사거리 안
  const turn = s.players.white.turnCount;
  s.players.white.turnCount = turn + 1; // 다음 자기 턴
  assert.equal(M.artilleryReady(s, art), false, '이동 다음 자기 턴: 방열 중');
  assert.equal(M.legalTargets(s, art).length, 0);
  assert.equal(M.attackRange(s, art).length, 0);
  s.players.white.turnCount = turn + 2; // 그다음 자기 턴
  assert.equal(M.artilleryReady(s, art), true, '그다음 자기 턴부터 공격 가능');
  assert.ok(M.legalTargets(s, art).includes(foe));
});

test('부됸니 기병(전차): 포병 피해 감소 없음', () => {
  const s = M.createGame({ mode: 'vanilla', white: { units: [U('artillery', 'a1')] }, black: { units: [U('tank', 'a16')], cavalry: true } });
  const tank = put(s, 'a16', 'a4');
  assert.equal(tank.cavalry, true);
  assert.equal(M.previewAttack(s, at(s, 'a1'), tank)[0].dmg, 2);
});

test('장군 특수 능력(지휘): 패시브 +1, 자기 턴 8번째마다 그 턴만 +2 더, 모자라면 있는 만큼, 시작 비용 +6', () => {
  const five = [U('infantry', 'a1'), U('infantry', 'b1'), U('infantry', 'c1'), U('infantry', 'd1'), U('infantry', 'e1')];
  const s = M.createGame({ mode: 'vanilla', white: { units: five, command: true }, black: { units: [U('infantry', 'a16')] } });
  assert.equal(M.maxSelect(s, 'white'), 5);
  s.players.white.turnCount = 8;
  assert.equal(M.commandActive(s, 'white'), true);
  assert.equal(M.maxSelect(s, 'white'), 7);
  assert.equal(M.requiredActivations(s), 5, '유닛이 5개뿐이면 5개만');
  s.players.white.turnCount = 10;
  assert.equal(M.maxSelect(s, 'white'), 5);
  s.players.white.turnCount = 16;
  assert.equal(M.maxSelect(s, 'white'), 7);
  const n = M.createGame({ mode: 'vanilla', white: { units: [U('infantry', 'a1')] }, black: { units: [U('infantry', 'a16')] } });
  n.players.white.turnCount = 8;
  assert.equal(M.maxSelect(n, 'white'), 4, '능력이 없으면 그대로');
  assert.equal(s.players.white.budget, 36);
  const many = []; for (let x = 0; x < 12; x++) for (const y of [1, 2, 3, 4]) { const c = U('infantry', 'abcdefghijkl'[x] + y); if (M.isDeployCell('white', c.x, c.y)) many.push(c); }
  const cfg = { nation: 'germany', trait: 'GER_DEF', units: many.slice(0, 33).map((u) => u) };
  assert.ok(M.validateSetup('nations', Object.assign({ command: true }, cfg), 'white').length === 0, '만슈타인은 33도 가능');
  assert.ok(M.validateSetup('nations', cfg, 'white').length > 0, '일반은 30 초과 불가');
  const y = M.createGame({ mode: 'vanilla', white: { units: five, bonusBudget: 8 }, black: { units: [U('infantry', 'a16')] } });
  assert.equal(y.players.white.budget, 38, '야마시타 +8');
  assert.equal(M.maxSelect(y, 'white'), 4, '야마시타는 이동 수 그대로');
  assert.ok(M.validateSetup('nations', Object.assign({ bonusBudget: 8 }, { nation: 'germany', trait: 'GER_DEF', units: many.slice(0, 38) }), 'white').length === 0, '야마시타는 38까지');
});

test('마지노선 가운데 f·g 2칸은 뚫려 있고, d·e·h·i 벽은 막는다 (모서리 대각선도 차단)', () => {
  const s = franceMaginot([U('infantry', 'a16'), U('infantry', 'l16')]);
  const a = put(s, 'a16', 'f6');
  const b = put(s, 'l16', 'e6');
  s.current = 'black'; s.activated = [];
  const canGo = (u, to) => M.legalMoves(s, u).some((c) => c.x === sq(to).x && c.y === sq(to).y);
  assert.ok(canGo(a, 'f5'), '구멍(f)으로 통과');
  assert.ok(canGo(a, 'g5'), '구멍 안 대각선');
  assert.ok(!canGo(a, 'e5'), 'f→e 대각선은 벽 끝 모서리라 차단');
  assert.ok(!canGo(b, 'e5'), 'e열 벽');
  assert.ok(!canGo(b, 'd5'), 'd열 벽');
});

test('마지노선 붕괴: 녹색 영역 안의 프랑스 병력은 증발', () => {
  const s = game({ nation: 'france', trait: 'FRA_MAGINOT', units: [U('infantry', 'e3'), U('artillery', 'a1'), U('infantry', 'k3')] }, { units: [U('infantry', 'a16'), U('infantry', 'l16')] });
  const inGreen = put(s, 'e3', 'd5');
  const inHole = put(s, 'k3', 'f5'); // 뚫린 칸은 녹색 영역이 아님
  s.current = 'black'; s.activated = [];
  put(s, 'a16', 'a5');
  M.move(s, at(s, 'a5').id, sq('a4').x, sq('a4').y);
  assert.equal(s.maginot.active, false);
  assert.ok(!s.units.includes(inGreen), '녹색 영역 보병 증발');
  assert.ok(s.units.includes(inHole));
});

test('포병 사거리 패치: 귀퉁이·정십자 2칸 제외, 전쟁의 신은 정십자 2칸과 바로 옆 대각선 추가', () => {
  const R = M.artilleryReach;
  let n = 0, g = 0;
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { if (R(dx, dy, false)) n++; if (R(dx, dy, true)) g++; }
  assert.equal(n, 24);
  assert.equal(g, 32);
  for (const [dx, dy] of [[3, 3], [2, 3], [3, 2], [0, 2], [2, 0], [1, 0], [1, 1]]) assert.ok(!R(dx, dy, false), dx + ',' + dy);
  for (const [dx, dy] of [[0, 3], [3, 0], [1, 3], [3, 1], [2, 2], [1, 2], [2, 1]]) assert.ok(R(dx, dy, false), dx + ',' + dy);
  assert.ok(R(0, 2, true) && R(-2, 0, true) && R(1, 1, true) && R(-1, -1, true));
  assert.ok(!R(1, 0, true) && !R(0, -1, true) && !R(3, 3, true) && !R(2, 3, true));
});
