/* 현대전 체스 — AI 상대
 * 브라우저: window.MWC_AI, Node: module.exports
 * step()은 한 번 호출할 때 행동 하나만 한다(이동·공격·능력·대기 선택·턴 종료 중 하나).
 */
(function (root, factory) {
  const api = factory(typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.MWC);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MWC_AI = api;
})(typeof self !== 'undefined' ? self : this, function (M) {
  'use strict';

  // 지휘관(난이도) 목록. ready: 지금 상대할 수 있는지
  const GENERALS = [
    { level: 1, key: 'mutaguchi', name: '무타구치 렌야', nation: 'japan', style: '"일본인은 원래 초식동물이다. 풀을 뜯어 먹으며 진격하라."', img: '1_mutaguchi', ready: true },
    { level: 2, key: 'budyonny', name: '세묜 부됸니', nation: 'soviet', style: '', img: '2_budyonny', ready: false },
    { level: 3, key: 'macarthur', name: '더글러스 맥아더', nation: 'usa', style: '', img: '3_macarthur', ready: false },
    { level: 4, key: 'yamashita', name: '야마시타 도모유키', nation: 'japan', style: '', img: '4_yamashita', ready: false },
    { level: 5, key: 'manstein', name: '에리히 폰 만슈타인', nation: 'germany', style: '', img: '5_manstein', ready: false },
    { level: 6, key: 'yisunsin', name: '이순신', nation: null, style: '', img: '6_yisunsin', ready: false },
  ];
  const general = (level) => GENERALS.find((g) => g.level === level) || GENERALS[0];

  const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const fwd = (side) => (side === 'white' ? 1 : -1);

  // 누가 지금 입력해야 하는가 (대기 선택 포함)
  function actor(state) {
    if (state.winner) return null;
    const p = state.pending;
    if (p) {
      if (p.kind === 'duce') return p.queue[0].side;
      return p.side;
    }
    if (state.tempTurn) return state.tempTurn.side;
    return state.current;
  }

  // ---------- 편성·배치 ----------
  function makeSetup(mode, side, level, rng, opts) {
    rng = rng || Math.random;
    opts = opts || {};
    const g = general(level);
    let nation = null;
    let trait = null;
    if (mode === 'nations') {
      nation = opts.nation || g.nation || pick(Object.keys(M.NATIONS), rng);
      trait = opts.trait || pick(M.NATIONS[nation].traits, rng);
    }
    const budget = M.budgetOf(mode, nation);
    // 무타구치: 보병 위주 대군, 전차 조금, 포병 조금
    const roster = { infantry: 0, tank: 0, artillery: 0 };
    if (trait === 'CHN_WAVE') roster.infantry = budget;
    else {
      roster.tank = 4;
      roster.artillery = 2;
      roster.infantry = budget - roster.tank * M.UNIT_TYPES.tank.cost - roster.artillery * M.UNIT_TYPES.artillery.cost;
    }
    const units = [];
    const taken = new Set();
    // 앞 행(붉은 선 쪽)부터 채운다
    const rows = M.BOARD.deployRows[side].slice().sort((a, b) => (b - a) * fwd(side));
    if (trait === 'CHN_WAVE') rows.unshift(M.BOARD.specialRow[side]);
    const cells = [];
    for (const y of rows) for (const x of shuffle([...Array(M.COLS).keys()], rng)) if (M.isDeployCell(side, x, y, trait)) cells.push({ x, y });
    // 포병은 뒤쪽, 나머지는 앞쪽
    const order = [];
    for (let i = 0; i < roster.tank; i++) order.push('tank');
    for (let i = 0; i < roster.infantry; i++) order.push('infantry');
    const front = cells.slice();
    for (const type of order) {
      const c = front.shift();
      if (!c) break;
      taken.add(c.x + ',' + c.y);
      units.push({ type, x: c.x, y: c.y, special: false });
    }
    const back = cells.filter((c) => !taken.has(c.x + ',' + c.y)).reverse();
    for (let i = 0; i < roster.artillery; i++) {
      const c = back.shift();
      if (!c) break;
      taken.add(c.x + ',' + c.y);
      units.push({ type: 'artillery', x: c.x, y: c.y, special: false });
    }
    const grant = trait && M.SPECIAL_GRANTS[trait];
    if (grant) {
      const sp = shuffle([...Array(M.COLS).keys()], rng).map((x) => ({ x, y: M.BOARD.specialRow[side] }))
        .filter((c) => M.isSpecialCell(side, c.x, c.y) && !taken.has(c.x + ',' + c.y));
      for (let i = 0; i < grant.count; i++) {
        const c = sp.shift();
        taken.add(c.x + ',' + c.y);
        units.push({ type: grant.type, x: c.x, y: c.y, special: true });
      }
    }
    return { nation, trait, units };
  }

  // ---------- 대기 선택 처리 ----------
  function handlePending(state, side, rng) {
    const p = state.pending;
    if (p.kind === 'tea') {
      const hurt = M.unitsOf(state, side).filter((u) => u.hp < u.maxHp).sort((a, b) => a.hp - b.hp);
      M.teaHeal(state, hurt[0].id);
      return '티타임';
    }
    if (p.kind === 'duce') {
      const cells = M.duceCells(state, side).sort((a, b) => (b.y - a.y) * fwd(side));
      const c = cells[0];
      M.placeDuce(state, c.x, c.y);
      return '두체 실각 보병 배치';
    }
    if (p.kind === 'lastStand') {
      const o = M.lastStandOptions(state);
      const c = o.cells.length ? pick(o.cells, rng) : o.victims[0];
      M.lastStandSummon(state, c.x, c.y);
      return '최후의 저항 전차 소환';
    }
    return null;
  }

  // ---------- 능력 ----------
  function tryAbility(state, side) {
    const info = M.abilityInfo(state, side);
    if (!info || !info.usable) return null;
    const enemies = M.unitsOf(state, M.other(side));
    const value = (u) => M.UNIT_TYPES[u.type].cost * 10 + u.hp;
    if (info.trait === 'USA_NUKE') {
      const t = enemies.slice().sort((a, b) => value(b) - value(a)).slice(0, 2);
      const rest = enemies.filter((u) => !t.includes(u));
      let best = rest[0] || t[0];
      let bestN = -1;
      for (const c of rest) {
        const n = rest.filter((u) => Math.abs(u.x - c.x) + Math.abs(u.y - c.y) === 1).length;
        if (n > bestN) { bestN = n; best = c; }
      }
      M.useNuke(state, t.map((u) => u.id), { x: best.x, y: best.y });
      return '핵 2방';
    }
    if (info.trait === 'USA_GIANT') {
      const sorted = enemies.slice().sort((a, b) => a.hp - b.hp);
      const t = [];
      for (const u of sorted) {
        if (t.length >= 3) break;
        if (u.type === 'artillery' && t.some((q) => q.type === 'artillery')) continue;
        t.push(u);
      }
      M.useGiant(state, t.map((u) => u.id), M.giantCells(state, side).slice(0, 4));
      return '거인의 기상';
    }
    if (info.trait === 'GBR_SCOTS') { M.useScots(state); return '백파이프'; }
    return null;
  }

  // ---------- 1단계: 무타구치 렌야 (무지성 전진) ----------
  // 공격할 수 있어도 절반은 까먹고, 나머지는 무조건 앞으로. 활성화 수를 채우면 턴 종료.
  function mutaguchiAct(state, side, rng, unitFilter) {
    const mine = shuffle(M.unitsOf(state, side).filter((u) => M.canControl(state, u) && (!unitFilter || unitFilter(u))), rng);
    // 이미 활성화한 유닛을 먼저 쓴다(선택 수 낭비 방지)
    mine.sort((a, b) => (state.activated.includes(b.id) ? 1 : 0) - (state.activated.includes(a.id) ? 1 : 0));
    // 1) 공격 — 단, 절반은 적이 코앞에 있어도 까먹고 지나간다
    for (const u of mine) {
      const ts = M.legalTargets(state, u);
      if (ts.length && rng() < 0.5) {
        const t = ts.slice().sort((a, b) => a.hp - b.hp)[0];
        M.attack(state, u.id, t.id);
        return '공격';
      }
    }
    // 2) 전진
    let best = null;
    for (const u of mine) {
      for (const c of M.legalMoves(state, u)) {
        const gain = (c.y - u.y) * fwd(side);
        if (gain <= 0) continue;
        const score = gain + rng() * 0.5;
        if (!best || score > best.score) best = { u, c, score };
      }
    }
    if (best) { M.move(state, best.u.id, best.c.x, best.c.y); return '전진'; }
    return null;
  }

  function step(state, side, level, rng) {
    rng = rng || Math.random;
    if (state.winner || actor(state) !== side) return null;
    if (state.pending) return handlePending(state, side, rng);
    if (state.tempTurn) {
      const ids = state.tempTurn.unitIds;
      const did = mutaguchiAct(state, side, rng, (u) => ids.includes(u.id));
      if (did) return did;
      M.endTempTurn(state);
      return '임시 턴 종료';
    }
    const ab = tryAbility(state, side);
    if (ab) return ab;
    const did = mutaguchiAct(state, side, rng);
    if (did) return did;
    // 전진할 곳이 없는데 활성화 수가 모자라면 아무 행동이나 해서 채운다
    if (!M.canEndTurn(state)) {
      const free = shuffle(M.unitsOf(state, side).filter((u) => M.canControl(state, u)), rng);
      for (const u of free) {
        const mv = M.legalMoves(state, u);
        if (mv.length) { const c = pick(mv, rng); M.move(state, u.id, c.x, c.y); return '이동'; }
      }
    }
    if (M.canEndTurn(state)) { M.endTurn(state); return '턴 종료'; }
    throw new Error('AI가 할 수 있는 행동이 없습니다.');
  }

  return { GENERALS, general, actor, makeSetup, step };
});
