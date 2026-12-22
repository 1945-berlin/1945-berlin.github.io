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
    { level: 2, key: 'budyonny', name: '세묜 부됸니', nation: 'soviet', trait: 'SOV_PEOPLE', style: '"전차는 쓸모없다."', img: '2_budyonny', ready: true, cavalry: true },
    { level: 3, key: 'macarthur', name: '더글러스 맥아더', nation: 'usa', trait: 'USA_NUKE', style: '"노병은 죽지 않는다. 다만 사라질 뿐이다."', img: '3_macarthur', ready: true, amphibious: true },
    { level: 4, key: 'yamashita', name: '야마시타 도모유키', nation: null, style: '"예스냐, 노냐?"', img: '4_yamashita', ready: true, bonusBudget: 8,
      choices: [['germany', 'GER_DEF'], ['germany', 'GER_BLITZ'], ['japan', 'JPN_INF'], ['italy', 'ITA_BERS']] },
    { level: 5, key: 'manstein', name: '에리히 폰 만슈타인', nation: 'germany', style: '"전쟁은 졌다고 생각할 때까지 지는 것이 아니다."', img: '5_manstein', ready: true,
      stug: true, command: true, choices: [['germany', 'GER_DEF'], ['germany', 'GER_BLITZ']] },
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
    if (mode === 'nations' && g.choices && !opts.nation) {
      const ch = (opts.trait && g.choices.find((c) => c[1] === opts.trait)) || pick(g.choices, rng);
      nation = ch[0]; trait = ch[1];
    } else if (mode === 'nations') {
      nation = opts.nation || g.nation || pick(Object.keys(M.NATIONS), rng);
      trait = opts.trait || (!opts.nation && g.trait) || pick(M.NATIONS[nation].traits, rng);
    }
    const budget = M.budgetOf(mode, nation) + M.extraBudget(g);
    // 무타구치: 보병 위주 대군, 전차 조금, 포병 조금
    const roster = { infantry: 0, tank: 0, artillery: 0 };
    if (trait === 'CHN_WAVE') roster.infantry = budget;
    else if (g.key === 'budyonny') {
      // 기병(전차) 위주, 포병은 마지못해 1문
      roster.artillery = 1;
      roster.tank = Math.floor((budget - 2 - 6) / 2);
      roster.infantry = budget - roster.tank * 2 - roster.artillery * 2;
    } else if (g.key === 'yamashita' || g.key === 'manstein') {
      const plan = opts.plan || (g.key === 'manstein' && MAN.plans[trait]) || { GER_DEF: [11, 1], GER_BLITZ: [11, 1], JPN_INF: [3, 2], ITA_BERS: [6, 3] }[trait] || [6, 3];
      roster.tank = plan[0];
      roster.artillery = plan[1];
      roster.infantry = budget - roster.tank * 2 - roster.artillery * 2;
    } else if (g.key === 'macarthur') {
      roster.tank = 6;
      roster.artillery = 3;
      roster.infantry = budget - roster.tank * 2 - roster.artillery * 2;
    } else {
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
    if ((g.key === 'macarthur' || g.key === 'yamashita' || g.key === 'manstein') && trait !== 'CHN_WAVE') {
      const r = macarthurPlace(side, nation, trait, roster, cells, rng);
      r.command = !!g.command;
      r.bonusBudget = g.bonusBudget || 0;
      return r;
    }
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
    return { nation, trait, units, cavalry: !!g.cavalry, command: !!g.command, bonusBudget: g.bonusBudget || 0 };
  }

  // 맥아더 배치: 기지 옆 수비 보병 3, 전차는 양 측면 앞줄, 포병은 뒤 중앙
  function macarthurPlace(side, nation, trait, roster, cells, rng) {
    const units = [];
    const taken = new Set();
    const put = (type, c, special) => { taken.add(c.x + ',' + c.y); units.push({ type, x: c.x, y: c.y, special: !!special }); };
    const free = () => cells.filter((c) => !taken.has(c.x + ',' + c.y));
    const myBase = M.baseCells(side);
    const dBase = (c) => myBase.reduce((m, b) => Math.min(m, Math.max(Math.abs(b.x - c.x), Math.abs(b.y - c.y))), 99);
    let inf = roster.infantry;
    for (const c of shuffle(free().filter((c) => dBase(c) === 1), rng).slice(0, Math.min(3, inf))) { put('infantry', c); inf--; }
    const frontRank = (c) => (c.y - M.BOARD.deployRows[side][0]) * fwd(side);
    const flank = (c) => Math.min(c.x, M.COLS - 1 - c.x);
    for (let i = 0; i < roster.tank; i++) {
      const c = free().sort((a, b) => flank(a) - flank(b) || frontRank(b) - frontRank(a) || rng() - 0.5)[0];
      if (c) put('tank', c);
    }
    for (let i = 0; i < roster.artillery; i++) {
      const c = free().sort((a, b) => frontRank(a) - frontRank(b) || Math.abs(a.x - 5.5) - Math.abs(b.x - 5.5))[0];
      if (c) put('artillery', c);
    }
    for (let i = 0; i < inf; i++) {
      const c = free().sort((a, b) => frontRank(b) - frontRank(a) || rng() - 0.5)[0];
      if (c) put('infantry', c);
    }
    const grant = trait && M.SPECIAL_GRANTS[trait];
    if (grant) {
      const sp = shuffle([...Array(M.COLS).keys()], rng).map((x) => ({ x, y: M.BOARD.specialRow[side] }))
        .filter((c) => M.isSpecialCell(side, c.x, c.y) && !taken.has(c.x + ',' + c.y));
      for (let i = 0; i < grant.count; i++) put(grant.type, sp.shift(), true);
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

  // ---------- 2단계: 세묜 부됸니 (돌격만 아는 기병대장) ----------
  // 공격 기회는 절대 안 놓치고(잡을 수 있는 적부터), 전차(기병)부터 적에게 돌격. 포병은 움직이지 않음. 수비 없음.
  function budyonnyAct(state, side, rng, unitFilter) {
    const mine = shuffle(M.unitsOf(state, side).filter((u) => M.canControl(state, u) && (!unitFilter || unitFilter(u))), rng);
    const enemies = M.unitsOf(state, M.other(side));
    const order = { tank: 0, banzai: 1, bersaglieri: 1, infantry: 2, artillery: 3 };
    mine.sort((a, b) => (state.activated.includes(b.id) ? 1 : 0) - (state.activated.includes(a.id) ? 1 : 0) || order[a.type] - order[b.type]);
    // 1) 공격: 잡을 수 있는 적 > HP 낮은 적. 포병은 제자리에서 쏘기만 한다
    let bestAtk = null;
    for (const u of mine) {
      for (const t of M.legalTargets(state, u)) {
        const kill = t.hp <= u.atk ? 1 : 0;
        const score = kill * 100 + (10 - t.hp) * 5 + (u.type === 'tank' ? 3 : 0) + rng();
        if (!bestAtk || score > bestAtk.score) bestAtk = { u, t, score };
      }
    }
    if (bestAtk) { M.attack(state, bestAtk.u.id, bestAtk.t.id); return '돌격 공격'; }
    // 2) 돌격: 가장 가까운 적에게 다가간다. 전차가 우선
    // 목표: 적 유닛 또는 적 기지(기병 돌격의 최종 목표)
    const goals = enemies.map((e) => ({ x: e.x, y: e.y })).concat(M.baseCells(M.other(side)));
    const eb = M.baseCells(M.other(side));
    const bdist = (x, y) => eb.reduce((m, e) => Math.min(m, Math.max(Math.abs(e.x - x), Math.abs(e.y - y))), 99);
    const dist = (x, y) => goals.reduce((m, e) => Math.min(m, Math.max(Math.abs(e.x - x), Math.abs(e.y - y))), 99);
    let best = null;
    for (const u of mine) {
      if (u.type === 'artillery') continue;
      const d0 = dist(u.x, u.y);
      for (const c of M.legalMoves(state, u)) {
        const closer = d0 - dist(c.x, c.y);
        const gain = (c.y - u.y) * fwd(side);
        if (closer <= 0 && gain <= 0) continue;
        const intoBase = M.inBase(M.other(side), c.x, c.y) ? 20 : 0;
        const baseCloser = u.type === 'tank' ? bdist(u.x, u.y) - bdist(c.x, c.y) : 0; // 기병은 적 기지로 질주
        const score = intoBase + closer * 3 + baseCloser * 2 + gain + (u.type === 'tank' ? 4 : 0) + rng() * 0.5;
        if (!best || score > best.score) best = { u, c, score };
      }
    }
    if (best) { M.move(state, best.u.id, best.c.x, best.c.y); return '돌격'; }
    return null;
  }

  // ---------- 3단계: 더글러스 맥아더 (우회 상륙, 한 수 앞, 과신) ----------
  const VALUE = { infantry: 2, tank: 4, artillery: 3, banzai: 2, bersaglieri: 6 };
  const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const MAC = { garrison: 2, overconfident: 1.4, dangerW: 0.6, density: 0.5, blunder: 0.45, window: 8, artMove: 3 };

  // 다음 상대 턴에 각 칸이 받을 수 있는 피해(대략)
  function threatMap(state, side) {
    const map = new Float32Array(M.COLS * M.ROWS);
    const armor = new Float32Array(M.COLS * M.ROWS); // 전차·베르살리에리가 받는 피해 (포병 -1)
    const kill = new Uint8Array(M.COLS * M.ROWS);
    const foe = M.other(side);
    const foeTurn = state.players[foe].turnCount;
    for (const e of M.unitsOf(state, foe)) {
      const A = e.maxActions;
      // 방열 중이라 다음 턴에 못 쏘는 포병은 위협 아님
      if (e.type === 'artillery' && e.movedTurn != null && e.movedTurn >= foeTurn) continue;
      for (let y = 0; y < M.ROWS; y++) for (let x = 0; x < M.COLS; x++) {
        const d = Math.max(Math.abs(e.x - x), Math.abs(e.y - y));
        if (d === 0) continue;
        let hits = 0;
        if (e.type === 'artillery') {
          if (M.artilleryReach(x - e.x, y - e.y, M.traitOf(state, foe) === 'SOV_GOD')) hits = 1;
        } else if (d <= A) hits = A - (d - 1);
        if (!hits) continue;
        if (e.type === 'banzai') kill[y * M.COLS + x] = 1;
        else {
          map[y * M.COLS + x] += hits * e.atk;
          armor[y * M.COLS + x] += hits * (e.type === 'artillery' ? e.atk - 1 : e.atk);
        }
      }
    }
    return {
      at: (x, y, u) => (u && ((u.type === 'tank' && !u.cavalry) || u.type === 'bersaglieri') ? armor : map)[y * M.COLS + x],
      kills: (x, y) => kill[y * M.COLS + x] === 1,
    };
  }

  // 4단계 야마시타: 실수가 적고, 과신하지 않으며, 다음 행동으로 잡을 수 있는 자리를 노린다
  const YAM = { garrison: 3, overconfident: 99, dangerW: 0.6, density: 0.3, blunder: 0.05, window: 3, setup: 1, hunt: 0.3, artMove: 3, rush: 6, artHunt: 4, look: 8, lookW: 3 };
  function macarthurAct(state, side, rng, unitFilter) { return tacticalAct(state, side, rng, unitFilter, MAC); }
  function yamashitaAct(state, side, rng, unitFilter) { return tacticalAct(state, side, rng, unitFilter, YAM); }
  function tacticalAct(state, side, rng, unitFilter, P) {
    const foe = M.other(side);
    const mine = M.unitsOf(state, side);
    const enemies = M.unitsOf(state, foe);
    const ctrl = mine.filter((u) => M.canControl(state, u) && (!unitFilter || unitFilter(u)));
    if (!ctrl.length) return null;
    const threat = threatMap(state, side);
    const myBase = M.baseCells(side);
    const foeBase = M.baseCells(foe);
    const dSet = (c, set) => set.reduce((m, b) => Math.min(m, cheb(b, c)), 99);
    // 적이 거의 남지 않으면(끝내기) 수비를 풀고 사냥에 나선다
    const endgame = enemies.length <= 3;
    const overconfident = (P.hunt && endgame) || mine.length >= enemies.length * P.overconfident;
    const dangerW = overconfident ? P.dangerW / 2 : P.dangerW;
    const raiders = enemies.filter((e) => dSet(e, myBase) <= 3);
    const garrison = mine.filter((u) => u.type !== 'tank' && dSet(u, myBase) <= 2);
    // 다음 턴에 기지로 뛰어들 수 있는 적(돌격 대비)
    const rushers = P.rush ? enemies.filter((e) => dSet(e, myBase) <= e.maxActions + 1) : [];
    const foeArt = P.artHunt ? enemies.filter((e) => e.type === 'artillery') : [];
    const insideNow = mine.filter((m) => M.inBase(side, m.x, m.y)).length;
    const danger = (u, x, y) => {
      if (threat.kills(x, y)) return VALUE[u.type] * 2;
      const t = threat.at(x, y, u) * 0.6;
      return t >= u.hp ? VALUE[u.type] * 1.5 : t * 0.5;
    };
    const density = (x, y) => enemies.filter((e) => Math.max(Math.abs(e.x - x), Math.abs(e.y - y)) <= 2).length;
    let best = null;
    const all = [];
    const consider = (score, act) => { all.push({ score, act }); if (!best || score > best.score) best = { score, act }; };
    for (const u of ctrl) {
      const bonus = state.activated.includes(u.id) ? 0.3 : 0;
      // 공격
      for (const t of M.legalTargets(state, u)) {
        const dmg = u.type === 'banzai' ? t.hp : M.hitDamage(u, t);
        let sc = dmg >= t.hp ? VALUE[t.type] * 3 + 2 : (dmg / t.hp) * VALUE[t.type] * 1.5;
        if (u.type === 'banzai') sc -= VALUE.banzai * 2;
        if (raiders.includes(t)) sc += 4;
        if (P.artHunt && t.type === 'artillery') sc += P.artHunt; // 포병은 보이는 대로 먼저 잡는다
        if (P.goal && P.goal.storm && M.inBase(foe, t.x, t.y)) sc += 6; // 기지 수비병 제거
        if (P.rush && rushers.includes(t)) sc += P.rush * (dmg >= t.hp ? 2 : 1);
        consider(sc + bonus + rng() * 0.1, (st) => M.attack(st, u.id, t.id));
      }
      // 이동
      const here = danger(u, u.x, u.y);
      const inFoeBase = M.inBase(foe, u.x, u.y);
      const isGarrison = garrison.includes(u);
      for (const c of M.legalMoves(state, u)) {
        let sc = 0;
        const prog = dSet(u, foeBase) - dSet(c, foeBase);
        sc += prog * (u.type === 'tank' ? 1.6 : u.type === 'artillery' ? 0.4 : 1);
        if (P.screen && u.type === 'infantry') {
          // 보병이 전차 앞에 서서 먼저 맞는다(보전 합동)
          sc += prog * P.screen;
          const myTanks = mine.filter((m) => m.type === 'tank');
          const fw = side === 'white' ? 1 : -1;
          if (myTanks.some((t) => Math.abs(t.x - c.x) <= 1 && (c.y - t.y) * fw >= 1 && (c.y - t.y) * fw <= 2)) sc += P.screen;
        }
        if (enemies.length) {
          const hunt = dSet(u, enemies) - dSet(c, enemies);
          sc += hunt * (P.hunt ? (endgame ? 2 : P.hunt) : 0) * (u.type === 'artillery' && dSet(c, enemies) < 2 ? -1 : 1);
        }
        sc -= density(c.x, c.y) * P.density * (u.type === 'tank' ? 1 : 0.5); // 단단한 적 무리는 건너뛴다
        sc += (here - danger(u, c.x, c.y)) * dangerW * 2 * (P.screen && u.type === 'tank' ? 1 + P.screen * 0.5 : 1);
        if (M.inBase(foe, c.x, c.y)) sc += 6;
        if (inFoeBase && !M.inBase(foe, c.x, c.y)) sc -= 8;
        if (rushers.length && u.type !== 'artillery') {
          // 돌격해 오는 적이 있으면 기지 안을 채워 둔다(아군이 한 명이라도 있으면 점령 불가)
          const fromIn = M.inBase(side, u.x, u.y), toIn = M.inBase(side, c.x, c.y);
          if (!fromIn && toIn && insideNow < 2) sc += P.rush;
          if (fromIn && !toIn && insideNow <= 2) sc -= P.rush;
          if (!fromIn && insideNow < 2 && dSet(u, myBase) <= 3) sc += (dSet(u, myBase) - dSet(c, myBase)) * P.rush / 3;
        }
        if (P.artHunt && u.type !== 'artillery' && foeArt.length) {
          // 포병 사냥: 포병은 인접 8칸을 못 쏘므로 붙으면 안전하고 다음에 잡을 수 있다.
          // 방금 움직여 방열 중인 포병은 더 좋은 먹잇감
          const ready = (a) => !(a.movedTurn != null && a.movedTurn >= state.players[foe].turnCount);
          const adj = foeArt.filter((a) => cheb(a, c) === 1 && !M.wallBlocks(state, side, c, a));
          if (adj.length) sc += P.artHunt * (adj.some((a) => !ready(a)) ? 1.3 : 1) * (u.type === 'tank' || u.type === 'bersaglieri' ? 1 : 0.6);
          else {
            const d0 = dSet(u, foeArt), d1 = dSet(c, foeArt);
            if (d0 <= 5) sc += (d0 - d1) * P.artHunt * 0.3;
          }
        }
        if (P.goal && P.goal.hold && !P.goal.units.includes(u.type)) {
          // 집결 중엔 나머지 병력은 적 포병 사거리 밖에서 기다린다
          sc -= prog * (u.type === 'tank' ? 1.6 : u.type === 'artillery' ? 0.4 : 1);
          sc += (here - danger(u, c.x, c.y)) * 4;
        }
        if (P.goal && P.goal.units.includes(u.type)) {
          // 작전 목표(집결지·돌파 지점)로 모인다
          sc += (dSet(u, P.goal.cells) - dSet(c, P.goal.cells)) * P.goal.w;
          if (P.goal.bold) sc -= (here - danger(u, c.x, c.y)) * dangerW * 2 * (1 - P.goal.bold); // 돌격 중엔 피해를 덜 겁낸다
        }
        if (P.setup && u.type !== 'artillery' && u.actionsLeft > 1) {
          // 이동 후 남은 행동으로 잡을 수 있는 적 옆으로
          const prey = enemies.filter((e) => cheb(e, c) === 1 && e.hp <= u.atk && !M.wallBlocks(state, side, c, e));
          if (prey.length) sc += Math.max(...prey.map((e) => VALUE[e.type])) * 1.5 * P.setup;
        }
        if (u.type === 'artillery') {
          // 움직이면 방열이 걸려 다음 자기 턴까지 못 쏜다: 적 바로 앞(2~3칸)보다
          // 사거리 바로 바깥(4~5칸)에 자리 잡고, 적이 다가오면 쏜다
          const dn = enemies.length ? dSet(c, enemies) : 99;
          if (dn >= 4 && dn <= 5) sc += 1.5;
          else if (dn >= 2 && dn <= 3) sc -= 0.5;
          // 쏠 수 있는 포병은 함부로 움직이지 않는다
          if (P.artMove && M.artilleryReady(state, u) && enemies.some((e) => cheb(e, u) <= 5)) sc -= P.artMove;
          // 이미 방열 중인 포병을 또 움직이면 방열이 처음부터 다시 걸린다
          if (P.artMove && !M.artilleryReady(state, u)) sc -= P.artMove * 0.7;
        }
        if (raiders.length && dSet(u, myBase) <= 5) {
          const dr0 = dSet(u, raiders), dr1 = dSet(c, raiders);
          sc += (dr0 - dr1) * 2.5;
        } else if (isGarrison && !overconfident && garrison.length <= P.garrison + 1 && dSet(c, myBase) > 2) sc -= 10;
        consider(sc + bonus + rng() * 0.2, (st) => M.move(st, u.id, c.x, c.y));
      }
    }
    if (P.dry) return { best, all };
    if (!best) return null;
    if (best.score < 0.2 && M.canEndTurn(state) && !state.tempTurn) return null;
    if (P.rec) { P.rec.push(best.act); best.act(state); return '작전'; }
    // 과신에서 오는 실수: 가끔 최선이 아닌 그럴듯한 수를 둔다
    if (rng() < P.blunder) {
      const ok = all.filter((a) => a.score > best.score - P.window);
      if (ok.length) { pick(ok, rng).act(state); return '작전'; }
    }
    // 한 수 앞 보기: 상위 후보를 실제로 둬 보고, 그 뒤 판세(병력·다음 턴 피해·기지 안전)로 다시 고른다
    if (P.look) {
      const top = all.slice().sort((a, b) => b.score - a.score).slice(0, P.look);
      const log = state.log, events = state.events;
      state.log = []; state.events = [];
      const base = evalPos(state, side);
      let pickA = best, pickV = -Infinity;
      for (const a of top) {
        const st = structuredClone(state);
        try { a.act(st); } catch (e) { continue; }
        const v = st.winner === side ? 1e6 : st.winner && st.winner !== 'draw' ? -1e6 : (evalPos(st, side) - base) * P.lookW + a.score;
        if (v > pickV) { pickV = v; pickA = a; }
      }
      state.log = log; state.events = events;
      pickA.act(state);
      return '작전';
    }
    best.act(state);
    return '작전';
  }

  // 판세 평가: 남은 병력 가치 - 상대 다음 턴에 잃을 것으로 보이는 가치 + 기지 안전
  function evalPos(state, side) {
    const foe = M.other(side);
    const mine = M.unitsOf(state, side), enemies = M.unitsOf(state, foe);
    const worth = (u) => VALUE[u.type] * (0.5 + 0.5 * u.hp / u.maxHp);
    let v = 0;
    for (const u of mine) v += worth(u);
    for (const e of enemies) v -= worth(e);
    const threat = threatMap(state, side);
    for (const u of mine) {
      if (threat.kills(u.x, u.y)) { v -= VALUE[u.type] * 0.8; continue; }
      const t = threat.at(u.x, u.y, u) * 0.6;
      v -= t >= u.hp ? VALUE[u.type] * 0.7 : t * 0.4;
    }
    const myBase = M.baseCells(side);
    const dB = (e) => myBase.reduce((m, b) => Math.min(m, cheb(b, e)), 99);
    const inside = mine.filter((m) => M.inBase(side, m.x, m.y)).length;
    const rush = enemies.filter((e) => dB(e) <= e.maxActions).length;
    if (rush && inside === 0) v -= 8 + rush * 2;
    else if (rush && inside === 1) v -= rush;
    return v;
  }

  // ---------- 5단계: 에리히 폰 만슈타인 (턴 단위 계획 + 상대 응수까지 내다보기) ----------
  // 매 턴 처음에 후보 첫 수 K개마다 "내 턴 끝까지 + 상대 턴 전체"를 머릿속으로 끝까지 둬 보고,
  // 상대 응수 뒤의 판세가 가장 좋은 계획을 골라 그대로 실행한다. 실수는 하지 않는다.
  const GREEDY = Object.assign({}, YAM, { blunder: 0, look: 0 });
  const MAN = { K: 40, myW: 0.6, foeW: 0.8, steps: 80, replan: false, siege: true, calmTurns: 3, massRatio: 0.7, bold: 0.6, depth2: false, plans: {}, screen: 1 };
  const planCache = new WeakMap();
  function greedyAct(rec, strat) {
    const P = Object.assign({}, GREEDY, { rec, goal: strat ? strat.goal : null, screen: MAN.screen });
    return (state, side, rng, unitFilter) => tacticalAct(state, side, rng, unitFilter, P);
  }
  const GREEDY_ACT = (state, side, rng, unitFilter) => tacticalAct(state, side, rng, unitFilter, GREEDY);
  function cloneState(state) {
    const log = state.log, events = state.events;
    state.log = []; state.events = [];
    const c = structuredClone(state);
    state.log = log; state.events = events;
    return c;
  }
  // 상대 턴이 끝나고 내 차례가 왔을 때의 판세
  function evalTurn(state, side, strat) {
    if (state.winner) return state.winner === side ? 1e6 : state.winner === 'draw' ? 0 : -1e6;
    let sv = 0;
    if (strat) {
      for (const u of M.unitsOf(state, side)) if (strat.goal.units.includes(u.type)) sv -= strat.goal.cells.reduce((m, b) => Math.min(m, cheb(b, u)), 99) * strat.evalW;
    }
    const foe = M.other(side);
    const mine = M.unitsOf(state, side), enemies = M.unitsOf(state, foe);
    const worth = (u) => VALUE[u.type] * (0.5 + 0.5 * u.hp / u.maxHp);
    let v = 0;
    for (const u of mine) v += worth(u);
    for (const e of enemies) v -= worth(e);
    const exposure = (units, tm, w) => {
      let x = 0;
      for (const u of units) {
        if (tm.kills(u.x, u.y)) { x += VALUE[u.type] * 0.8; continue; }
        const t = tm.at(u.x, u.y, u) * 0.6;
        x += t >= u.hp ? VALUE[u.type] * 0.7 : t * 0.4;
      }
      return x * w;
    };
    // 다음에 움직이는 쪽의 위협이 더 현실적이다
    const myNext = state.current === side;
    v -= exposure(mine, threatMap(state, side), myNext ? MAN.myW : MAN.foeW);
    v += exposure(enemies, threatMap(state, foe), myNext ? MAN.foeW : MAN.myW);
    // 기지: 내 기지는 지키고, 상대 기지는 노린다
    const base = (sd) => M.baseCells(sd);
    const dB = (u, sd) => base(sd).reduce((m, b) => Math.min(m, cheb(b, u)), 99);
    const insideMine = mine.filter((m) => M.inBase(side, m.x, m.y)).length;
    const insideFoe = enemies.filter((m) => M.inBase(foe, m.x, m.y)).length;
    const rushMe = enemies.filter((e) => dB(e, side) <= e.maxActions).length;
    const rushFoe = mine.filter((u) => dB(u, foe) <= u.maxActions).length;
    if (rushMe && insideMine === 0) v -= 10 + rushMe * 2; else if (rushMe && insideMine === 1) v -= rushMe;
    if (rushFoe && insideFoe === 0) v += 6 + rushFoe * 2; else if (rushFoe && insideFoe === 1) v += rushFoe * 0.8;
    for (const u of mine) if (u.type !== 'artillery') v += Math.max(0, 12 - dB(u, foe)) * 0.05;
    return v + sv;
  }
  // 상대가 자기 진영에 틀어박혀(포병 벽·몸빵) 나오지 않으면: 약한 측면 하나를 골라
  // 사거리 밖 집결지에 전차를 모은 뒤, 충분히 모이면 한꺼번에 돌파한다(중점 공격)
  const stratMemo = new WeakMap();
  function strategy(state, side) {
    const foe = M.other(side);
    const enemies = M.unitsOf(state, foe), mine = M.unitsOf(state, side);
    const tanks = mine.filter((u) => u.type === 'tank' || u.type === 'bersaglieri');
    const foeHalf = (e) => (foe === 'black' ? e.y >= 8 : e.y <= 7);
    const memo = stratMemo.get(state) || { calm: 0, phase: null, flank: null, last: -1 };
    stratMemo.set(state, memo);
    if (memo.last !== state.globalTurn) {
      memo.last = state.globalTurn;
      memo.calm = enemies.every(foeHalf) ? memo.calm + 1 : 0;
    }
    if (memo.calm < MAN.calmTurns || state.players[side].turnCount < 4) { memo.phase = null; return null; }
    // 오래 버티기만 하면(교착) 남은 병력 전부로 기지 수비병을 노린다
    if (memo.calm >= MAN.calmTurns * 3 || (tanks.length < 3 && mine.length >= enemies.length)) {
      return { phase: 'storm', goal: { cells: M.baseCells(foe), units: ['tank', 'bersaglieri', 'infantry', 'banzai'], w: 2, bold: 0.85, storm: true }, evalW: 0.4 };
    }
    const arts = enemies.filter((e) => e.type === 'artillery');
    // 돌파 지점 후보: 양 측면 + (마지노선이 서 있으면) 가운데 구멍. 그 근처 적 HP 합이 가장 작은 곳
    const lanes = { L: [0, 1, 2], R: [9, 10, 11] };
    const mag = [state.maginot, state.maginot2].find((m) => m && m.side === foe && m.active);
    if (mag) lanes.C = [5, 6];
    const laneHp = (cols) => enemies.filter((e) => cols.some((x) => Math.abs(e.x - x) <= 1)).reduce((t, e) => t + e.hp + (e.type === 'artillery' ? 1 : 0), 0) / cols.length;
    if (!memo.flank || !lanes[memo.flank]) memo.flank = Object.keys(lanes).sort((a, b) => laneHp(lanes[a]) - laneHp(lanes[b]))[0];
    const fx = lanes[memo.flank];
    // 집결지: 측면 열에서 적 포병 사거리(3칸)와 적 유닛 2칸 밖인 가장 적에 가까운 행
    const dir = side === 'white' ? 1 : -1;
    let stageY = side === 'white' ? 4 : 11;
    for (let y = side === 'white' ? 4 : 11; y >= 0 && y < M.ROWS; y += dir) {
      const ok = fx.every((x) => arts.every((a) => cheb(a, { x, y }) >= 4) && enemies.every((e) => cheb(e, { x, y }) >= 3));
      if (!ok) break;
      stageY = y;
    }
    const stage = [];
    for (const x of fx) for (const dy of [0, -dir]) stage.push({ x, y: stageY + dy });
    const near = tanks.filter((t) => stage.reduce((m, b) => Math.min(m, cheb(b, t)), 99) <= 2).length;
    if (memo.phase !== 'assault' && near >= Math.max(3, Math.ceil(tanks.length * MAN.massRatio))) memo.phase = 'assault';
    else if (memo.phase === 'assault' && tanks.length < 3) memo.phase = 'stage';
    else if (!memo.phase) memo.phase = 'stage';
    if (memo.phase === 'stage') return { phase: 'stage', goal: { cells: stage, units: ['tank', 'bersaglieri'], w: 1.2, hold: true }, evalW: 0.25 };
    // 돌파: 측면을 따라 적 포병과 기지로
    const targets = arts.length ? arts.map((a) => ({ x: a.x, y: a.y })) : M.baseCells(foe);
    const goalCells = targets.concat(M.baseCells(foe));
    return { phase: 'assault', goal: { cells: goalCells, units: ['tank', 'bersaglieri'], w: 1.5, bold: MAN.bold }, evalW: 0.3 };
  }
  function planTurn(state, side, rng) {
    const strat = MAN.siege ? strategy(state, side) : null;
    const dry = tacticalAct(state, side, rng, null, Object.assign({}, GREEDY, { dry: true, goal: strat ? strat.goal : null, screen: MAN.screen }));
    if (!dry || !dry.best) return null;
    const top = dry.all.slice().sort((a, b) => b.score - a.score).slice(0, MAN.K);
    let bestPlan = null, bestV = -Infinity;
    for (const first of top) {
      const st = cloneState(state);
      try { first.act(st); } catch (e) { continue; }
      const rec = [first];
      const mineAct = greedyAct(rec, strat);
      let n = 0;
      while (!st.winner && actor(st) === side && n++ < MAN.steps) {
        if (!stepWith(st, side, mineAct, rng)) break;
      }
      const foe = M.other(side);
      n = 0;
      while (!st.winner && actor(st) === foe && n++ < MAN.steps) {
        if (!stepWith(st, foe, GREEDY_ACT, rng)) break;
      }
      if (MAN.depth2) {
        // 상대 응수 뒤 내 다음 턴까지 탐욕적으로 이어 본다
        n = 0;
        const nextAct = greedyAct(null, strat);
        while (!st.winner && actor(st) === side && n++ < MAN.steps) {
          if (!stepWith(st, side, nextAct, rng)) break;
        }
      }
      const v = evalTurn(st, side, strat) + first.score * 0.05;
      if (v > bestV) { bestV = v; bestPlan = rec; }
    }
    return bestPlan;
  }
  function mansteinAct(state, side, rng, unitFilter) {
    if (unitFilter) return GREEDY_ACT(state, side, rng, unitFilter);
    const key = side + ':' + state.globalTurn + (MAN.replan ? ':' + state.activated.length + ':' + M.unitsOf(state, side).reduce((t, u) => t + u.actionsLeft, 0) : '');
    let c = planCache.get(state);
    if (!c || c.key !== key) {
      const plan = planTurn(state, side, rng);
      if (!plan) return null;
      c = { key, plan, i: 0 };
      planCache.set(state, c);
    }
    while (c.i < c.plan.length) {
      const a = c.plan[c.i++];
      try { a.act(state); return '작전'; } catch (e) {
        // 계획이 어긋나면 남은 부분을 새로 세운다
        const plan = planTurn(state, side, rng);
        if (!plan) return null;
        c.plan = plan; c.i = 0;
      }
    }
    return null;
  }

  const ACTS = { 1: mutaguchiAct, 2: budyonnyAct, 3: macarthurAct, 4: yamashitaAct, 5: mansteinAct };

  function step(state, side, level, rng) {
    return stepWith(state, side, ACTS[level] || mutaguchiAct, rng);
  }

  function stepWith(state, side, act, rng) {
    rng = rng || Math.random;
    if (state.winner || actor(state) !== side) return null;
    if (state.pending) return handlePending(state, side, rng);
    if (state.tempTurn) {
      const ids = state.tempTurn.unitIds;
      const did = act(state, side, rng, (u) => ids.includes(u.id));
      if (did) return did;
      M.endTempTurn(state);
      return '임시 턴 종료';
    }
    const ab = tryAbility(state, side);
    if (ab) return ab;
    const did = act(state, side, rng);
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

  return { GENERALS, general, actor, makeSetup, step, _tune: { MAN, GREEDY, YAM, MAC } };
});
