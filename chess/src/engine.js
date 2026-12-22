/*
 * 현대전 체스 (Modern Warfare Chess) — 규칙 엔진
 * 화면과 분리된 순수 로직. 브라우저에서는 window.MWC, Node에서는 require()로 사용한다.
 * 좌표: x 0~11 (a~l), y 0~15 (1~16행). 백색은 아래(y 작은 쪽), 흑색은 위.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MWC = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const COLS = 12;
  const ROWS = 16;
  const FILES = 'abcdefghijkl';
  const SIDES = ['white', 'black'];
  const other = (s) => (s === 'white' ? 'black' : 'white');

  // ---- 보드 구조 (사용자 보드 이미지 기준, 흑백 비대칭) ----
  const BOARD = {
    base: {
      white: { x0: 5, x1: 7, y0: 0, y1: 1 }, // f1~h2
      black: { x0: 4, x1: 6, y0: 14, y1: 15 }, // e15~g16
    },
    // 붉은 소환 경계선: 백색 4·5행 사이, 흑색 12·13행 사이
    deployRows: { white: [0, 1, 2, 3], black: [12, 13, 14, 15] },
    // 붉은 선 바로 앞 한 행 (특수 유닛 배치)
    specialRow: { white: 4, black: 11 },
    // 마지노선 녹색 영역 d·e, h·i (2026-12-21: 가운데 f·g 2칸은 뚫림), 벽은 적 쪽 변
    maginot: {
      white: { cols: [3, 4, 7, 8], y: 4, wallY: 5, segs: [[3, 5], [7, 9]] },
      black: { cols: [3, 4, 7, 8], y: 11, wallY: 11, segs: [[3, 5], [7, 9]] },
    },
    // 마지노선 무효화: 적이 프랑스 붉은 선을 넘어(배치 구역 안으로) 들어오는 순간
    maginotBreak: { white: (y) => y <= 3, black: (y) => y >= 12 },
  };

  const UNIT_TYPES = {
    infantry: { name: '보병', cost: 1, hp: 2, atk: 1, actions: 1 },
    tank: { name: '전차', cost: 2, hp: 3, atk: 1, actions: 2 },
    artillery: { name: '포병', cost: 2, hp: 1, atk: 2, actions: 1 },
    banzai: { name: '자돌폭뢰', cost: 0, hp: 1, atk: 1, actions: 2 },
    bersaglieri: { name: '베르살리에리', cost: 0, hp: 5, atk: 2, actions: 2 },
  };

  const NATIONS = {
    germany: { name: '독일', budget: 30, traits: ['GER_DEF', 'GER_BLITZ'] },
    soviet: { name: '소련', budget: 30, traits: ['SOV_GOD', 'SOV_PEOPLE'] },
    japan: { name: '일본', budget: 30, traits: ['JPN_INF', 'JPN_BANZAI'] },
    usa: { name: '미국', budget: 30, traits: ['USA_NUKE', 'USA_GIANT'] },
    france: { name: '프랑스', budget: 30, traits: ['FRA_MAGINOT', 'FRA_LAST'] },
    italy: { name: '이탈리아', budget: 30, traits: ['ITA_BERS', 'ITA_DUCE'] },
    uk: { name: '영국', budget: 30, traits: ['GBR_SCOTS', 'GBR_TEA'] },
    china: { name: '중국', budget: 50, traits: ['CHN_WAVE'] },
  };

  const TRAITS = {
    GER_DEF: { name: '기동방어', desc: '모든 독일 전차의 HP가 3에서 4로 증가한다.' },
    GER_BLITZ: { name: '전격전', desc: '모든 독일 전차의 턴당 행동 횟수가 2회에서 3회로 증가한다.' },
    SOV_GOD: { name: '전쟁의 신', desc: '포병이 2칸 이상 떨어진 적을 공격하면 대상의 상하좌우 4칸에 있는 적에게 1 추가 피해(아군 제외). 포병 사거리에 정십자 2칸과 바로 옆 대각선 4칸이 추가되며, 바로 옆 공격은 추가 피해가 없다. 마지노선은 추가 피해도 막는다.' },
    SOV_PEOPLE: { name: '우리는 인민의 군대', desc: '턴당 선택 가능 유닛이 5개. 게임 시작 시 무료 보병 6개를 붉은 선 바로 앞 행에 배치한다.' },
    JPN_INF: { name: '보병의 본령', desc: '모든 일본 보병의 행동 횟수가 1회에서 2회로 증가한다.' },
    JPN_BANZAI: { name: '자돌폭뢰', desc: '특수 보병 3개(HP 1, 공격력 1, 행동 2회) 지급. 공격하면 대상을 HP와 관계없이 제거하고 자신도 제거된다.' },
    USA_NUKE: { name: '핵 2방', desc: '미국의 12번째 턴부터 1회. 보드 어디든 적 2개를 즉시 제거하고, 지정한 칸의 상하좌우 4칸에 있는 적에게 1 피해(중심 칸·대각선·아군 제외).' },
    USA_GIANT: { name: '거인의 기상', desc: '미국의 10번째 턴부터 1회. 적 최대 3개에 1 피해(포병은 최대 1개만 선택 가능). HP 2 전차 최대 4대를 미국 기지 바깥 둘레에 소환하며 바로 행동할 수 있다.' },
    FRA_MAGINOT: { name: '마지노선', desc: '프랑스 진영 녹색 영역의 적 쪽 변에 벽(d·e, h·i 2칸씩, 가운데 f·g는 뚫림). 적은 벽을 넘어 이동·공격·포격·십자 피해를 할 수 없고 프랑스는 자유롭다. 적이 프랑스 붉은 선을 넘어오는 순간 영구 무효가 되고, 녹색 영역 안의 프랑스 병력은 증발한다.' },
    FRA_LAST: { name: '최후의 저항', desc: '1회. 빈 프랑스 기지에 적이 들어오거나 프랑스 유닛이 전멸하면 즉시 임시 턴을 얻어 HP 1 전차 3대를 기지 주변에 소환하고 그 전차들로 행동한다. 빈 칸이 없으면 기지 안 최저 HP 적을 제거하고 그 자리에 소환. 임시 턴 후에도 점령 상태거나 전멸 상태면 패배.' },
    ITA_BERS: { name: '베르살리에리', desc: '특수 보병 1개(HP 5, 공격력 2, 행동 2회) 지급. 기습: 행동 2회를 이동·공격 어떤 조합으로든 쓴다.' },
    ITA_DUCE: { name: '두체 실각', desc: '이탈리아 유닛이 4개 이하이면 이탈리아의 다음 턴 시작 때 1회 발동. 양쪽 모두 자기 기지 주변 한 칸 이내에 보병 3개를 소환(공간이 부족하면 가능한 만큼).' },
    GBR_SCOTS: { name: '용감한 스코틀랜드인', desc: '1회. 자기 턴 중 언제든 사용하면 상대의 다음 턴 전체를 건너뛴다.' },
    GBR_TEA: { name: '티타임', desc: '영국 턴 시작 시 HP가 깎인 아군 하나를 골라 HP 1 회복(필수). 2턴에 1회: 회복한 다음 자기 턴은 쉰다. 잔여 유닛이 4개 이하이면 발동하지 않는다.' },
    CHN_WAVE: { name: '인민 웨이브', desc: '시작 비용 50, 보병만 편성, 모든 중국 보병 HP 1, 턴당 선택 가능 유닛 6개, 붉은 선 바로 앞 한 행에도 배치 가능.' },
  };

  const SPECIAL_GRANTS = {
    SOV_PEOPLE: { type: 'infantry', count: 6 },
    JPN_BANZAI: { type: 'banzai', count: 3 },
    ITA_BERS: { type: 'bersaglieri', count: 1 },
  };

  // ---- 유틸 ----
  const inBounds = (x, y) => x >= 0 && x < COLS && y >= 0 && y < ROWS;
  const coordName = (x, y) => FILES[x] + (y + 1);
  const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const DIRS8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
  const DIRS4 = [[0, -1], [-1, 0], [1, 0], [0, 1]];

  function inBase(side, x, y) {
    const b = BOARD.base[side];
    return x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
  }
  function baseCells(side) {
    const b = BOARD.base[side];
    const out = [];
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) out.push({ x, y });
    return out;
  }
  // 기지 바깥 둘레 한 칸 (8방향)
  function baseRing(side) {
    const b = BOARD.base[side];
    const out = [];
    for (let y = b.y0 - 1; y <= b.y1 + 1; y++)
      for (let x = b.x0 - 1; x <= b.x1 + 1; x++)
        if (inBounds(x, y) && !inBase(side, x, y)) out.push({ x, y });
    return out;
  }
  function isDeployCell(side, x, y, trait) {
    if (trait === 'CHN_WAVE' && y === BOARD.specialRow[side] && inBounds(x, y)) return true;
    return BOARD.deployRows[side].includes(y) && inBounds(x, y) && !inBase(side, x, y);
  }
  function isSpecialCell(side, x, y) {
    return y === BOARD.specialRow[side] && inBounds(x, y);
  }

  function traitOf(state, side) {
    return state.mode === 'nations' ? state.players[side].trait : null;
  }

  function unitStats(type, trait) {
    const t = UNIT_TYPES[type];
    let hp = t.hp, atk = t.atk, actions = t.actions;
    if (type === 'tank' && trait === 'GER_DEF') hp = 4;
    if (type === 'tank' && trait === 'GER_BLITZ') actions = 3;
    if (type === 'infantry' && trait === 'JPN_INF') actions = 2;
    if (type === 'infantry' && trait === 'CHN_WAVE') hp = 1;
    return { hp, atk, actions };
  }

  function maxSelect(state, side) {
    const t = traitOf(state, side);
    const p = state.players && state.players[side];
    const bonus = (p && p.command ? COMMAND_PASSIVE : 0) + (commandActive(state, side) ? COMMAND_BONUS : 0);
    if (t === 'SOV_PEOPLE') return 5 + bonus;
    if (t === 'CHN_WAVE') return 6 + bonus;
    return 4 + bonus;
  }

  // 장군 특수 능력(만슈타인 '지휘'): 자기 턴 8번째마다 그 턴 하나만 선택 유닛 +2,
  // 그리고 시작 비용 +6 (2026-12-22 버프). 패시브로 매 턴 선택 유닛 +1 (2026-12-22 2차 버프)
  const COMMAND_PASSIVE = 1;
  const COMMAND_EVERY = 8;
  const COMMAND_BONUS = 2;
  const COMMAND_BUDGET = 6;
  function commandActive(state, side) {
    const p = state.players && state.players[side];
    return !!(p && p.command && p.turnCount > 0 && p.turnCount % COMMAND_EVERY === 0 && state.current === side);
  }

  // 장군별 시작 비용 보너스: 만슈타인(지휘) +6, 그 밖의 장군은 cfg.bonusBudget(야마시타 +8)
  function extraBudget(cfg) {
    const b = Math.max(0, Math.min(20, Math.floor(Number(cfg && cfg.bonusBudget) || 0)));
    return (cfg && cfg.command ? COMMAND_BUDGET : 0) + b;
  }

  function budgetOf(mode, nation) {
    if (mode !== 'nations') return 30;
    return NATIONS[nation].budget;
  }

  function unitAt(state, x, y) {
    return state.units.find((u) => u.x === x && u.y === y) || null;
  }
  function getUnit(state, id) {
    return state.units.find((u) => u.id === id) || null;
  }
  function unitsOf(state, side) {
    return state.units.filter((u) => u.side === side);
  }

  function log(state, msg) {
    state.log.push(msg);
    if (state.log.length > 300) state.log.shift();
  }

  function addUnit(state, side, type, x, y, origin, override) {
    const st = unitStats(type, traitOf(state, side));
    const u = {
      id: state.nextId++,
      side, type, x, y,
      hp: st.hp, maxHp: st.hp, atk: st.atk,
      maxActions: st.actions, actionsLeft: st.actions,
      origin: origin || 'roster',
    };
    if (type === 'tank' && state.players[side] && state.players[side].cavalry) u.cavalry = true;
    if (override) Object.assign(u, override);
    state.units.push(u);
    return u;
  }

  // ---- 게임 생성 ----
  /**
   * config = { mode: 'vanilla'|'nations',
   *   white: { name, nation, trait, units:[{type,x,y}] }, black: {...} }
   * units: 편성 유닛(일반 배치 구역)과 무료 특수 유닛(특수 배치 행)을 모두 포함.
   */
  function validateSetup(mode, cfg, side) {
    const errors = [];
    const nations = mode === 'nations';
    if (nations) {
      if (!NATIONS[cfg.nation]) errors.push('국가를 선택해야 합니다.');
      else if (!NATIONS[cfg.nation].traits.includes(cfg.trait)) errors.push('특성을 선택해야 합니다.');
    }
    const trait = nations ? cfg.trait : null;
    const budget = budgetOf(mode, cfg.nation) + extraBudget(cfg);
    const grant = trait && SPECIAL_GRANTS[trait];
    const units = cfg.units || [];
    const occupied = new Set();
    let cost = 0;
    let specialCount = 0;
    for (const u of units) {
      if (!UNIT_TYPES[u.type]) { errors.push('알 수 없는 병종'); continue; }
      const key = u.x + ',' + u.y;
      if (occupied.has(key)) errors.push(coordName(u.x, u.y) + ': 이미 유닛이 있습니다.');
      occupied.add(key);
      if (u.special) {
        specialCount++;
        if (!grant || grant.type !== u.type) errors.push('지급되지 않은 특수 유닛입니다.');
        if (!isSpecialCell(side, u.x, u.y)) errors.push(coordName(u.x, u.y) + ': 특수 유닛은 붉은 선 바로 앞 행에만 배치합니다.');
      } else {
        if (u.type === 'banzai' || u.type === 'bersaglieri') errors.push('특수 유닛은 편성할 수 없습니다.');
        if (trait === 'CHN_WAVE' && u.type !== 'infantry') errors.push('중국은 보병만 편성할 수 있습니다.');
        cost += UNIT_TYPES[u.type].cost;
        if (!isDeployCell(side, u.x, u.y, trait)) errors.push(coordName(u.x, u.y) + ': 일반 배치 구역이 아닙니다.');
      }
    }
    if (cost > budget) errors.push('비용 초과: ' + cost + '/' + budget);
    const need = grant ? grant.count : 0;
    if (specialCount !== need) errors.push('무료 특수 유닛 ' + need + '개를 모두 배치해야 합니다.');
    if (units.length === 0) errors.push('유닛이 하나 이상 있어야 합니다.');
    return errors;
  }

  function createGame(config) {
    const mode = config.mode === 'nations' ? 'nations' : 'vanilla';
    const state = {
      mode,
      phase: 'play',
      players: {},
      units: [],
      nextId: 1,
      current: 'white',
      globalTurn: 0,
      activated: [],
      abilityUsed: { white: false, black: false },
      maginot: null,
      skipNext: null,
      pending: null,
      tempTurn: null,
      drawOffer: { white: false, black: false },
      winner: null,
      reason: '',
      log: [],
      events: [],
    };
    for (const side of SIDES) {
      const c = config[side];
      const errs = validateSetup(mode, c, side);
      if (errs.length) throw new Error((side === 'white' ? '백색' : '흑색') + ': ' + errs.join(' / '));
      state.players[side] = {
        name: c.name || (side === 'white' ? '백색' : '흑색'),
        nation: mode === 'nations' ? c.nation : null,
        trait: mode === 'nations' ? c.trait : null,
        budget: budgetOf(mode, c.nation) + extraBudget(c),
        turnCount: 0,
        cavalry: !!c.cavalry, // 부됸니: 전차가 기병이라 포병 피해 감소 없음
        command: !!c.command, // 만슈타인: 매 턴 선택 유닛 +1, 8턴마다 그 턴 +2 더
      };
    }
    for (const side of SIDES) {
      for (const u of config[side].units) addUnit(state, side, u.type, u.x, u.y, u.special ? 'free' : 'roster');
    }
    // 마지노선: 두 플레이어가 모두 프랑스·마지노선을 고를 수 있으므로 최대 두 개
    for (const side of SIDES) {
      if (traitOf(state, side) === 'FRA_MAGINOT') {
        const m = { side, active: true, broken: false };
        if (!state.maginot) state.maginot = m;
        else state.maginot2 = m;
      }
    }
    log(state, '게임 시작. 백색 선공.');
    startTurn(state, 'white');
    return state;
  }

  // ---- 마지노선 ----
  // 벽은 칸 사이의 선분. 두 칸 중심을 잇는 선분이 벽(닫힌 선분)과 만나면 차단한다.
  // 벽 끝 모서리를 대각선으로 지나는 이동·공격도 차단한다.
  function walls(state) {
    const out = [];
    if (state.maginot && state.maginot.active) out.push(state.maginot);
    if (state.maginot2 && state.maginot2.active) out.push(state.maginot2);
    return out;
  }
  function crossesWallOf(m, a, b) {
    const w = BOARD.maginot[m.side];
    const ay = a.y + 0.5, by = b.y + 0.5, W = w.wallY;
    if ((ay - W) * (by - W) >= 0) return false;
    const t = (W - ay) / (by - ay);
    const X = a.x + 0.5 + t * (b.x - a.x);
    return w.segs.some(([x0, x1]) => X >= x0 - 1e-9 && X <= x1 + 1e-9);
  }
  function wallBlocks(state, side, a, b) {
    return walls(state).some((m) => m.side !== side && crossesWallOf(m, a, b));
  }
  function checkMaginotBreaks(state) {
    for (const m of [state.maginot, state.maginot2]) {
      if (!m || !m.active) continue;
      const test = BOARD.maginotBreak[m.side];
      if (state.units.some((u) => u.side !== m.side && test(u.y))) {
        m.active = false;
        m.broken = true;
        log(state, (m.side === 'white' ? '백색' : '흑색') + ' 마지노선이 무효화되었습니다 (영구).');
        // 마지노선(녹색 영역) 안에 있던 프랑스 병력은 증발한다
        const g = BOARD.maginot[m.side];
        const gone = state.units.filter((u) => u.side === m.side && u.y === g.y && g.cols.includes(u.x));
        for (const u of gone) log(state, '마지노선 붕괴: ' + UNIT_TYPES[u.type].name + ' 증발 (' + coordName(u.x, u.y) + ')');
        if (gone.length) {
          state.units = state.units.filter((u) => !gone.includes(u));
          state.events.push({ kind: 'maginotCollapse', side: m.side, count: gone.length });
          checkAnnihilation(state);
        }
      }
    }
  }

  // ---- 판정 ----
  function actingSide(state) {
    return state.tempTurn ? state.tempTurn.side : state.current;
  }

  function finish(state, winner, reason) {
    if (state.winner) return;
    state.winner = winner;
    state.reason = reason;
    state.phase = 'over';
    state.pending = null;
    log(state, winner === 'draw' ? '무승부: ' + reason : (winner === 'white' ? '백색' : '흑색') + ' 승리: ' + reason);
  }

  function checkAnnihilation(state) {
    if (state.winner) return true;
    const w = unitsOf(state, 'white').length;
    const b = unitsOf(state, 'black').length;
    // 프랑스 최후의 저항: 아군이 전멸해도 (미사용이면) 패배 대신 발동
    for (const fr of SIDES) {
      if ((fr === 'white' ? w : b) !== 0) continue;
      if (traitOf(state, fr) !== 'FRA_LAST' || state.abilityUsed[fr] || state.tempTurn || state.pending) continue;
      const foe = other(fr);
      if ((foe === 'white' ? w : b) === 0) { finish(state, fr, sideName(foe) + ' 전멸 (프랑스는 최후의 저항으로 버팀)'); return true; }
      state.abilityUsed[fr] = true;
      log(state, '최후의 저항 발동! 프랑스가 전멸했지만 임시 턴을 얻습니다.');
      state.pending = { kind: 'lastStand', side: fr, remaining: LAST_STAND_TANKS, tanks: [] };
      return false;
    }
    if (w === 0 && b === 0) { finish(state, 'draw', '양쪽 동시 전멸'); return true; }
    if (b === 0) { finish(state, 'white', '흑색 전멸'); return true; }
    if (w === 0) { finish(state, 'black', '백색 전멸'); return true; }
    return false;
  }

  function baseOccupiedBy(state, side) {
    // side의 기지를 상대가 점령 중인지
    const inside = state.units.filter((u) => inBase(side, u.x, u.y));
    return inside.length > 0 && inside.every((u) => u.side !== side);
  }

  function checkBaseCapture(state) {
    if (state.winner) return true;
    const wLost = baseOccupiedBy(state, 'white');
    const bLost = baseOccupiedBy(state, 'black');
    if (wLost && bLost) { finish(state, 'draw', '양쪽 기지 동시 점령'); return true; }
    if (bLost) { finish(state, 'white', '흑색 기지 점령'); return true; }
    if (wLost) { finish(state, 'black', '백색 기지 점령'); return true; }
    return false;
  }

  // 피해 일괄 처리: [{unit, dmg}] 또는 kill:true
  function resolveDamage(state, hits) {
    for (const h of hits) {
      if (!state.units.includes(h.unit)) continue;
      if (h.kill) h.unit.hp = 0;
      else h.unit.hp -= h.dmg;
    }
    const dead = state.units.filter((u) => u.hp <= 0);
    if (dead.length) {
      state.units = state.units.filter((u) => u.hp > 0);
      for (const d of dead) log(state, (d.side === 'white' ? '백색 ' : '흑색 ') + UNIT_TYPES[d.type].name + ' 제거 (' + coordName(d.x, d.y) + ')');
      state.activated = state.activated.filter((id) => getUnit(state, id));
    }
    checkAnnihilation(state);
  }

  // ---- 이동/공격 판정 ----
  function legalMoves(state, unit) {
    const out = [];
    for (const [dx, dy] of DIRS8) {
      const x = unit.x + dx, y = unit.y + dy;
      if (!inBounds(x, y) || unitAt(state, x, y)) continue;
      if (wallBlocks(state, unit.side, unit, { x, y })) continue;
      out.push({ x, y });
    }
    return out;
  }

  // 포병 방열: 이동한 포병은 다음 자기 턴이 끝날 때까지 공격할 수 없다
  function artilleryReady(state, unit) {
    if (unit.type !== 'artillery' || unit.movedTurn == null) return true;
    return state.players[unit.side].turnCount > unit.movedTurn + 1;
  }
  // 포병이 전차·베르살리에리에 주는 피해는 1 줄어든다
  function hitDamage(unit, target) {
    if (unit.type === 'artillery' && ((target.type === 'tank' && !target.cavalry) || target.type === 'bersaglieri')) return Math.max(0, unit.atk - 1);
    return unit.atk;
  }

  // 포병 사거리 (2026-12-21 패치): 7×7 안에서
  //  일반: 거리 2~3칸 중 정십자 2칸(상하좌우로 두 칸)과 네 귀퉁이(3,3)·(2,3)·(3,2)를 뺀 24칸
  //  전쟁의 신: 일반 범위 + 정십자 2칸 + 바로 옆 대각선 4칸 (바로 옆 상하좌우는 불가)
  function artilleryReach(dx, dy, god) {
    const ax = Math.abs(dx), ay = Math.abs(dy);
    const d = Math.max(ax, ay);
    if (d === 0 || d > 3) return false;
    if (ax + ay >= 5) return false; // 귀퉁이 (3,3) (2,3) (3,2)
    if (d === 1) return god && ax === 1 && ay === 1;
    if ((ax === 2 && ay === 0) || (ax === 0 && ay === 2)) return god;
    return true;
  }

  function canAttackTarget(state, unit, target) {
    if (!target || target.side === unit.side) return false;
    if (!artilleryReady(state, unit)) return false;
    const d = cheb(unit, target);
    if (unit.type === 'artillery') {
      if (!artilleryReach(target.x - unit.x, target.y - unit.y, traitOf(state, unit.side) === 'SOV_GOD')) return false;
    } else if (d !== 1) return false;
    if (wallBlocks(state, unit.side, unit, target)) return false;
    return true;
  }

  // 공격 범위: 적이 있다면 공격할 수 있는 모든 칸 (빈 칸 포함)
  function attackRange(state, unit) {
    const out = [];
    if (!artilleryReady(state, unit)) return out;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const d = Math.max(Math.abs(unit.x - x), Math.abs(unit.y - y));
        if (d === 0) continue;
        if (unit.type === 'artillery') {
          if (!artilleryReach(x - unit.x, y - unit.y, traitOf(state, unit.side) === 'SOV_GOD')) continue;
        } else if (d !== 1) continue;
        if (wallBlocks(state, unit.side, unit, { x, y })) continue;
        const occ = unitAt(state, x, y);
        if (occ && occ.side === unit.side) continue;
        out.push({ x, y });
      }
    }
    return out;
  }

  function legalTargets(state, unit) {
    return state.units.filter((t) => canAttackTarget(state, unit, t));
  }

  function attackHits(state, unit, target) {
    if (unit.type === 'banzai') return [{ unit: target, kill: true }, { unit, kill: true }];
    const hits = [{ unit: target, dmg: hitDamage(unit, target) }];
    if (unit.type === 'artillery' && traitOf(state, unit.side) === 'SOV_GOD' && cheb(unit, target) >= 2) {
      for (const [dx, dy] of DIRS4) {
        const n = unitAt(state, target.x + dx, target.y + dy);
        if (n && n.side !== unit.side && !wallBlocks(state, unit.side, target, n)) hits.push({ unit: n, dmg: 1 });
      }
    }
    return hits;
  }

  function previewAttack(state, unit, target) {
    return attackHits(state, unit, target).map((h) => ({
      id: h.unit.id,
      side: h.unit.side,
      type: h.unit.type,
      at: coordName(h.unit.x, h.unit.y),
      dmg: h.kill ? 'kill' : h.dmg,
      hpAfter: h.kill ? 0 : Math.max(0, h.unit.hp - h.dmg),
    }));
  }

  function hasOptions(state, unit) {
    return legalMoves(state, unit).length > 0 || legalTargets(state, unit).length > 0;
  }

  // 지금 이 유닛을 조작할 수 있는가
  function canControl(state, unit) {
    if (!unit || state.winner || state.pending) return false;
    if (state.tempTurn) return state.tempTurn.unitIds.includes(unit.id) && unit.actionsLeft > 0;
    if (unit.side !== state.current) return false;
    if (unit.actionsLeft <= 0) return false;
    if (state.activated.includes(unit.id)) return true;
    return state.activated.length < maxSelect(state, unit.side);
  }

  function spendAction(state, unit) {
    if (!state.tempTurn && !state.activated.includes(unit.id)) state.activated.push(unit.id);
    unit.actionsLeft -= 1;
  }

  function afterAction(state) {
    if (state.winner) return;
    checkMaginotBreaks(state);
    checkLastStand(state);
  }

  function move(state, unitId, x, y) {
    const u = getUnit(state, unitId);
    if (!canControl(state, u)) throw new Error('이 유닛은 지금 행동할 수 없습니다.');
    if (!legalMoves(state, u).some((c) => c.x === x && c.y === y)) throw new Error('이동할 수 없는 칸입니다.');
    spendAction(state, u);
    const from = coordName(u.x, u.y);
    u.x = x; u.y = y;
    if (u.type === 'artillery') u.movedTurn = state.players[u.side].turnCount;
    log(state, sideName(u.side) + ' ' + UNIT_TYPES[u.type].name + ' 이동 ' + from + '→' + coordName(x, y));
    afterAction(state);
    return state;
  }

  function attack(state, unitId, targetId) {
    const u = getUnit(state, unitId);
    const t = getUnit(state, targetId);
    if (!canControl(state, u)) throw new Error('이 유닛은 지금 행동할 수 없습니다.');
    if (!canAttackTarget(state, u, t)) throw new Error('공격할 수 없는 대상입니다.');
    spendAction(state, u);
    log(state, sideName(u.side) + ' ' + UNIT_TYPES[u.type].name + ' ' + coordName(u.x, u.y) + ' → ' + coordName(t.x, t.y) + ' 공격');
    resolveDamage(state, attackHits(state, u, t));
    afterAction(state);
    return state;
  }

  function sideName(s) { return s === 'white' ? '백색' : '흑색'; }

  // ---- 턴 ----
  function requiredActivations(state) {
    const side = state.current;
    const n = maxSelect(state, side);
    const extra = unitsOf(state, side).filter((u) => !state.activated.includes(u.id) && u.actionsLeft > 0 && hasOptions(state, u)).length;
    return Math.min(n, state.activated.length + extra);
  }

  function canEndTurn(state) {
    if (state.winner || state.pending || state.tempTurn) return false;
    return state.activated.length >= requiredActivations(state);
  }

  function startTurn(state, side) {
    state.current = side;
    state.globalTurn += 1;
    state.players[side].turnCount += 1;
    state.activated = [];
    for (const u of unitsOf(state, side)) u.actionsLeft = u.maxActions;
    if (state.skipNext === side) {
      state.skipNext = null;
      log(state, sideName(side) + ' 턴이 백파이프 연주로 건너뛰어졌습니다.');
      state.events.push({ kind: 'skipped', side });
      // 스킵된 턴도 턴 종료 판정은 정상 수행
      if (checkBaseCapture(state)) return;
      startTurn(state, other(side));
      return;
    }
    log(state, sideName(side) + ' 턴 시작 (' + sideName(side) + ' ' + state.players[side].turnCount + '번째 턴)');
    if (commandActive(state, side)) {
      log(state, '장군 특수 능력 발동: 이번 턴 움직일 수 있는 유닛 +' + COMMAND_BONUS);
      state.events.push({ kind: 'command', side });
    }
    // 턴 시작 특성
    const trait = traitOf(state, side);
    if (trait === 'ITA_DUCE' && !state.abilityUsed[side] && unitsOf(state, side).length <= 4) {
      state.abilityUsed[side] = true;
      log(state, '두체 실각 발동! 양쪽에 보병이 소환됩니다.');
      state.pending = { kind: 'duce', queue: [{ side, remaining: 3 }, { side: other(side), remaining: 3 }] };
      advanceDuce(state);
      if (state.pending) return;
    }
    beginTea(state);
    if (!state.pending) checkStalemate(state);
  }

  function beginTea(state) {
    const side = state.current;
    if (traitOf(state, side) !== 'GBR_TEA') return;
    const mine = unitsOf(state, side);
    if (mine.length <= 4) return;
    if (!mine.some((u) => u.hp < u.maxHp)) return;
    // 2턴에 1회: 회복한 다음 자기 턴은 쉰다
    const last = state.teaLast && state.teaLast[side];
    if (last != null && state.players[side].turnCount - last < 2) return;
    state.pending = { kind: 'tea', side };
  }

  function teaHeal(state, unitId) {
    if (!state.pending || state.pending.kind !== 'tea') throw new Error('티타임 차례가 아닙니다.');
    const u = getUnit(state, unitId);
    if (!u || u.side !== state.pending.side) throw new Error('아군 유닛을 골라야 합니다.');
    if (u.hp >= u.maxHp) throw new Error('최대 HP인 유닛은 고를 수 없습니다.');
    u.hp = Math.min(u.maxHp, u.hp + 1);
    state.teaLast = state.teaLast || {};
    state.teaLast[u.side] = state.players[u.side].turnCount;
    log(state, '티타임: ' + UNIT_TYPES[u.type].name + ' (' + coordName(u.x, u.y) + ') HP 1 회복');
    state.pending = null;
    checkStalemate(state);
    return state;
  }

  function checkStalemate(state) {
    if (state.winner) return;
    const any = (side) => unitsOf(state, side).some((u) => hasOptions(state, u));
    if (!any('white') && !any('black')) finish(state, 'draw', '양쪽 모두 행동 불가 (교착)');
  }

  function endTurn(state) {
    if (!canEndTurn(state)) throw new Error('아직 턴을 끝낼 수 없습니다. 활성화해야 할 유닛: ' + requiredActivations(state) + '개');
    log(state, sideName(state.current) + ' 턴 종료');
    if (checkBaseCapture(state)) return state;
    startTurn(state, other(state.current));
    return state;
  }

  // ---- 두체 실각 ----
  function duceCells(state, side) {
    const cells = baseCells(side).concat(baseRing(side));
    return cells.filter((c) => !unitAt(state, c.x, c.y));
  }
  function advanceDuce(state) {
    const p = state.pending;
    while (p.queue.length && (p.queue[0].remaining <= 0 || duceCells(state, p.queue[0].side).length === 0)) p.queue.shift();
    if (!p.queue.length) {
      state.pending = null;
      beginTea(state);
      if (!state.pending) checkStalemate(state);
    }
  }
  function placeDuce(state, x, y) {
    const p = state.pending;
    if (!p || p.kind !== 'duce') throw new Error('두체 실각 배치 차례가 아닙니다.');
    const cur = p.queue[0];
    if (!duceCells(state, cur.side).some((c) => c.x === x && c.y === y)) throw new Error('자기 기지 주변 한 칸 이내의 빈 칸이어야 합니다.');
    addUnit(state, cur.side, 'infantry', x, y, 'summon');
    cur.remaining -= 1;
    log(state, '두체 실각: ' + sideName(cur.side) + ' 보병 소환 ' + coordName(x, y));
    checkMaginotBreaks(state);
    advanceDuce(state);
    return state;
  }

  // ---- 최후의 저항 ----
  const LAST_STAND_TANKS = 3;
  function checkLastStand(state) {
    if (state.winner || state.tempTurn || state.pending) return;
    for (const fr of SIDES) {
      if (traitOf(state, fr) !== 'FRA_LAST' || state.abilityUsed[fr]) continue;
      if (state.current === fr) continue; // 적의 진입에 반응
      if (!baseOccupiedBy(state, fr)) continue;
      state.abilityUsed[fr] = true;
      log(state, '최후의 저항 발동! 프랑스가 임시 턴을 얻습니다.');
      state.pending = { kind: 'lastStand', side: fr, remaining: LAST_STAND_TANKS, tanks: [] };
      return;
    }
  }
  function lastStandOptions(state) {
    const fr = state.pending.side;
    const cells = baseCells(fr).concat(baseRing(fr)).filter((c) => !unitAt(state, c.x, c.y));
    if (cells.length) return { cells, victims: [] };
    const enemies = state.units.filter((u) => u.side !== fr && inBase(fr, u.x, u.y));
    const minHp = Math.min(...enemies.map((u) => u.hp));
    return { cells: [], victims: enemies.filter((u) => u.hp === minHp) };
  }
  function lastStandSummon(state, x, y) {
    const p = state.pending;
    if (!p || p.kind !== 'lastStand') throw new Error('최후의 저항 차례가 아닙니다.');
    const opt = lastStandOptions(state);
    if (opt.cells.length) {
      if (!opt.cells.some((c) => c.x === x && c.y === y)) throw new Error('기지 주변 한 칸 이내의 빈 칸이어야 합니다.');
    } else {
      const v = opt.victims.find((u) => u.x === x && u.y === y);
      if (!v) throw new Error('기지 안의 최저 HP 적 유닛을 골라야 합니다.');
      state.units = state.units.filter((u) => u !== v);
      log(state, '최후의 저항: 기지 안의 적 ' + UNIT_TYPES[v.type].name + ' 제거 (' + coordName(x, y) + ')');
      if (checkAnnihilation(state)) return state;
    }
    const tank = addUnit(state, p.side, 'tank', x, y, 'summon', { hp: 1, maxHp: 1, maxActions: 2, actionsLeft: 2 });
    if (p.remaining == null) p.remaining = LAST_STAND_TANKS;
    if (!p.tanks) p.tanks = [];
    p.tanks.push(tank.id);
    p.remaining -= 1;
    log(state, '최후의 저항: HP 1 전차 소환 ' + coordName(x, y) + ' (' + p.tanks.length + '/' + LAST_STAND_TANKS + ')');
    if (p.remaining <= 0) startLastStandTurn(state);
    else {
      const o = lastStandOptions(state);
      if (!o.cells.length && !o.victims.length) startLastStandTurn(state); // 더 놓을 곳이 없으면 소환 종료
    }
    return state;
  }
  function startLastStandTurn(state) {
    const p = state.pending;
    state.pending = null;
    state.tempTurn = { side: p.side, unitIds: (p.tanks || []).slice() };
    if (!state.tempTurn.unitIds.length) endTempTurn(state);
  }
  function endTempTurn(state) {
    if (!state.tempTurn) throw new Error('임시 턴이 아닙니다.');
    const fr = state.tempTurn.side;
    state.tempTurn = null;
    log(state, '최후의 저항 임시 턴 종료');
    if (checkAnnihilation(state)) return state;
    if (baseOccupiedBy(state, fr)) {
      finish(state, other(fr), '최후의 저항 후에도 기지 점령');
      return state;
    }
    return state;
  }

  // ---- 능력 ----
  function abilityInfo(state, side) {
    const trait = traitOf(state, side);
    if (!trait) return null;
    const p = state.players[side];
    const used = state.abilityUsed[side];
    const info = { trait, name: TRAITS[trait].name, desc: TRAITS[trait].desc, status: 'passive', usable: false, turnsLeft: null };
    const mine = state.current === side && !state.tempTurn && !state.pending && !state.winner;
    if (trait === 'USA_NUKE' || trait === 'USA_GIANT') {
      const need = trait === 'USA_NUKE' ? 12 : 10;
      // 현재 미국 턴이면 그 턴 기준, 아니면 다음 미국 턴 기준
      const nextTurn = state.current === side ? p.turnCount : p.turnCount + 1;
      info.turnsLeft = Math.max(0, need - nextTurn);
      if (used) info.status = 'used';
      else if (p.turnCount >= need && state.current === side) { info.status = 'available'; info.usable = mine; }
      else info.status = 'locked';
    } else if (trait === 'GBR_SCOTS') {
      if (used) info.status = state.skipNext ? 'active' : 'used';
      else { info.status = 'available'; info.usable = mine; }
    } else if (trait === 'FRA_MAGINOT') {
      const m = [state.maginot, state.maginot2].find((x) => x && x.side === side);
      info.status = m && m.active ? 'active' : 'used';
    } else if (trait === 'FRA_LAST') {
      info.status = state.tempTurn && state.tempTurn.side === side ? 'active' : used ? 'used' : 'locked';
    } else if (trait === 'ITA_DUCE') {
      info.status = used ? 'used' : 'locked';
    } else if (trait === 'GBR_TEA') {
      info.status = state.pending && state.pending.kind === 'tea' && state.pending.side === side ? 'active' : 'passive';
    }
    return info;
  }

  function requireAbility(state, side, trait) {
    const info = abilityInfo(state, side);
    if (!info || info.trait !== trait || !info.usable) throw new Error('지금은 이 능력을 쓸 수 없습니다.');
  }

  function useNuke(state, targetIds, center) {
    const side = state.current;
    requireAbility(state, side, 'USA_NUKE');
    const enemies = unitsOf(state, other(side));
    const ids = Array.from(new Set(targetIds || []));
    if (ids.length !== Math.min(2, enemies.length)) throw new Error('적 유닛 2개를 골라야 합니다.');
    const targets = ids.map((id) => getUnit(state, id));
    if (targets.some((t) => !t || t.side === side)) throw new Error('적 유닛만 고를 수 있습니다.');
    if (!center || !inBounds(center.x, center.y)) throw new Error('십자 피해 중심 칸을 골라야 합니다.');
    state.abilityUsed[side] = true;
    const hits = targets.map((t) => ({ unit: t, kill: true }));
    for (const [dx, dy] of DIRS4) {
      const n = unitAt(state, center.x + dx, center.y + dy);
      if (n && n.side !== side && !targets.includes(n) && !wallBlocks(state, side, center, n)) hits.push({ unit: n, dmg: 1 });
    }
    log(state, '핵 2방! 중심 ' + coordName(center.x, center.y));
    resolveDamage(state, hits);
    afterAction(state);
    return state;
  }

  function giantCells(state, side) {
    return baseRing(side).filter((c) => !unitAt(state, c.x, c.y));
  }

  function useGiant(state, targetIds, cells) {
    const side = state.current;
    requireAbility(state, side, 'USA_GIANT');
    const ids = Array.from(new Set(targetIds || []));
    if (ids.length > 3) throw new Error('적 유닛은 최대 3개까지 고를 수 있습니다.');
    const enemies = unitsOf(state, other(side));
    if (ids.length !== Math.min(3, enemies.length)) throw new Error('적 유닛 ' + Math.min(3, enemies.length) + '개를 골라야 합니다.');
    const targets = ids.map((id) => getUnit(state, id));
    if (targets.some((t) => !t || t.side === side)) throw new Error('적 유닛만 고를 수 있습니다.');
    if (targets.filter((t) => t.type === 'artillery').length > 1) throw new Error('포병은 최대 1개만 고를 수 있습니다.');
    state.abilityUsed[side] = true;
    log(state, '거인의 기상!');
    resolveDamage(state, targets.map((t) => ({ unit: t, dmg: 1 })));
    if (state.winner) return state;
    const avail = giantCells(state, side);
    const need = Math.min(4, avail.length);
    const list = cells || [];
    const uniq = new Set(list.map((c) => c.x + ',' + c.y));
    if (list.length !== need || uniq.size !== need || !list.every((c) => avail.some((a) => a.x === c.x && a.y === c.y))) {
      // 피해로 칸이 비어 선택이 바뀐 경우를 위해 가능한 칸만 사용
      const valid = list.filter((c) => avail.some((a) => a.x === c.x && a.y === c.y));
      const seen = new Set();
      const final = [];
      for (const c of valid.concat(avail)) {
        const k = c.x + ',' + c.y;
        if (!seen.has(k) && final.length < need) { seen.add(k); final.push(c); }
      }
      list.length = 0; list.push(...final);
    }
    for (const c of list) {
      addUnit(state, side, 'tank', c.x, c.y, 'summon', { hp: 2, maxHp: 2, maxActions: 2, actionsLeft: 2 });
      log(state, '거인의 기상: 전차 소환 ' + coordName(c.x, c.y));
    }
    afterAction(state);
    return state;
  }

  function useScots(state) {
    const side = state.current;
    requireAbility(state, side, 'GBR_SCOTS');
    state.abilityUsed[side] = true;
    state.skipNext = other(side);
    log(state, '용감한 스코틀랜드인! 상대의 다음 턴을 건너뜁니다.');
    return state;
  }

  // ---- 무승부 제안 / 항복 ----
  function offerDraw(state, side) {
    if (state.winner) return state;
    state.drawOffer[side] = !state.drawOffer[side];
    if (state.drawOffer.white && state.drawOffer.black) finish(state, 'draw', '합의 무승부');
    return state;
  }
  function surrender(state, side) {
    if (state.winner) return state;
    finish(state, other(side), sideName(side) + ' 항복');
    return state;
  }

  return {
    COMMAND_EVERY, COMMAND_BONUS, COMMAND_BUDGET, COMMAND_PASSIVE, extraBudget, commandActive, artilleryReach,
    COLS, ROWS, FILES, SIDES, BOARD, UNIT_TYPES, NATIONS, TRAITS, SPECIAL_GRANTS,
    other, coordName, inBase, baseCells, baseRing, isDeployCell, isSpecialCell,
    unitStats, maxSelect, budgetOf, unitAt, getUnit, unitsOf, traitOf, sideName,
    validateSetup, createGame, legalMoves, legalTargets, attackRange, canAttackTarget, previewAttack,
    canControl, move, attack, endTurn, canEndTurn, requiredActivations, actingSide,
    teaHeal, placeDuce, duceCells, lastStandOptions, lastStandSummon, endTempTurn,
    abilityInfo, useNuke, useGiant, giantCells, useScots, offerDraw, surrender,
    wallBlocks, baseOccupiedBy, hasOptions, artilleryReady, hitDamage,
  };
});
