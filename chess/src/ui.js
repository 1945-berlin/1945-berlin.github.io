/* 현대전 체스 — 화면 (한 화면 2인 플레이) */
(function () {
  'use strict';
  const M = window.MWC;
  const app = document.getElementById('app');
  const modal = document.getElementById('modal');
  const toastEl = document.getElementById('toast');

  // ---------- DOM 도우미 ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.appendChild(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid);
    }
    return el;
  }
  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2600);
  }
  function tryRun(fn) {
    try { fn(); } catch (e) { toast(e.message); }
    render();
  }
  const sideKo = (s) => (s === 'white' ? '백색' : '흑색');

  // ---------- NATO 기호 ----------
  const SVGNS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    return el;
  }
  function unitSymbol(type, side, atk, hp) {
    const fg = side === 'white' ? '#111' : '#f5f5f5';
    const bg = side === 'white' ? '#ffffff' : '#1a1a1a';
    const s = svg('svg', { viewBox: '0 0 40 40', 'aria-label': M.UNIT_TYPES[type].name });
    // 프레임 (우군 사각형)
    s.appendChild(svg('rect', { x: 5, y: 4, width: 30, height: 20, fill: bg, stroke: side === 'white' ? '#111' : '#000', 'stroke-width': 1.6 }));
    const line = (x1, y1, x2, y2) => s.appendChild(svg('line', { x1, y1, x2, y2, stroke: fg, 'stroke-width': 1.6 }));
    if (type === 'infantry' || type === 'bersaglieri') { line(5, 4, 35, 24); line(5, 24, 35, 4); }
    if (type === 'tank') s.appendChild(svg('ellipse', { cx: 20, cy: 14, rx: 10, ry: 5.5, fill: 'none', stroke: fg, 'stroke-width': 1.6 }));
    if (type === 'artillery') s.appendChild(svg('circle', { cx: 20, cy: 14, r: 3.6, fill: fg }));
    if (type === 'banzai') { line(5, 24, 20, 4); line(20, 4, 35, 24); } // 대전차: 뒤집힌 V
    if (type === 'bersaglieri') s.appendChild(svg('polygon', { points: '15,24 20,17 25,24', fill: fg })); // 산악: 아래쪽 삼각형
    // 공격력(좌하), 현재 HP(우하)
    const badge = (x, val, label) => {
      s.appendChild(svg('rect', { x, y: 27, width: 14, height: 12, rx: 3, fill: bg, stroke: side === 'white' ? '#111' : '#000', 'stroke-width': 1 }));
      const t = svg('text', { x: x + 7, y: 36.5, 'text-anchor': 'middle', 'font-size': 10, 'font-weight': 700, fill: fg });
      t.textContent = val;
      const title = svg('title'); title.textContent = label + ' ' + val; t.appendChild(title);
      s.appendChild(t);
    };
    badge(4, atk, '공격력');
    badge(22, hp, 'HP');
    return s;
  }

  // ---------- 상태 ----------
  const fresh = () => ({
    screen: 'title',
    mode: 'nations',
    names: { p1: '플레이어 1', p2: '플레이어 2' },
    chooser: null,
    sides: { white: null, black: null }, // 이름
    cfg: { white: emptyCfg(), black: emptyCfg() },
    setupSide: 'white',
    traySel: null,
    game: null,
    sel: null,
    target: null,
    ability: null,
  });
  function emptyCfg() { return { nation: null, trait: null, roster: { infantry: 0, tank: 0, artillery: 0 }, placed: [] }; }
  let S = fresh();

  document.getElementById('btn-restart').addEventListener('click', () => {
    if (S.screen !== 'title' && !confirm('진행 중인 게임을 버리고 새로 시작할까요?')) return;
    S = fresh(); render();
  });
  document.getElementById('btn-rules').addEventListener('click', showRules);
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.add('hidden'); });

  function showRules() {
    const sheet = h('div', { class: 'sheet' },
      h('h2', { text: '국가별 특성' }),
      Object.entries(M.NATIONS).map(([key, n]) => h('div', { class: 'card', style: 'margin-bottom:8px' },
        h('h3', { text: n.name + ' (시작 비용 ' + n.budget + ')' }),
        n.traits.map((t) => h('div', { class: 'trait-opt' }, h('b', { text: M.TRAITS[t].name + ': ' }), M.TRAITS[t].desc)))),
      h('h3', { text: '기본 규칙 요약' }),
      h('ul', null,
        h('li', { text: '보병(비용1·HP2·공1·행동1), 전차(2·3·1·2), 포병(2·1·2·1, 7×7 범위, 인접 불가).' }),
        h('li', { text: '모든 유닛은 킹처럼 8방향 1칸 이동. 이동·공격 각각 행동 1회.' }),
        h('li', { text: '한 턴에 서로 다른 유닛 3개를 반드시 활성화(행동 가능한 유닛이 적으면 그만큼).' }),
        h('li', { text: '승리: 적 전멸(즉시) 또는 턴 종료 시 적 기지 점령(기지 안에 적이 없고 내 유닛만 있음).' })),
      h('button', { class: 'primary', onclick: () => modal.classList.add('hidden') }, '닫기'));
    modal.replaceChildren(sheet);
    modal.classList.remove('hidden');
  }

  // ---------- 렌더 ----------
  function render() {
    const fn = SCREENS[S.screen];
    app.replaceChildren(fn());
  }

  const SCREENS = {
    title() {
      const nameInput = (key) => h('input', { value: S.names[key], maxlength: 16, oninput: (e) => { S.names[key] = e.target.value || (key === 'p1' ? '플레이어 1' : '플레이어 2'); } });
      return h('div', { class: 'screen' },
        h('h2', { text: '새 게임' }),
        h('p', { class: 'muted', text: '한 화면에서 두 사람이 번갈아 두는 2인용 턴제 전략 게임입니다.' }),
        h('div', { class: 'row' }, h('label', null, '플레이어 1 ', nameInput('p1')), h('label', null, '플레이어 2 ', nameInput('p2'))),
        h('h3', { text: '게임 모드' }),
        h('div', { class: 'choice-grid' },
          modeCard('vanilla', '바닐라 모드', '국가 특성과 특수 능력 없이 기본 병종과 기본 규칙만 사용합니다. 시작 비용은 양쪽 30.'),
          modeCard('nations', '국가 특성 모드', '플레이어마다 국가 하나와 그 국가의 특성 하나를 고릅니다.')),
        h('div', { class: 'row' }, h('button', {
          class: 'primary big', onclick: () => {
            S.chooser = Math.random() < 0.5 ? 'p1' : 'p2';
            S.screen = 'color'; render();
          },
        }, '시작')));
    },
    color() {
      const name = S.names[S.chooser];
      const pick = (side) => {
        const otherKey = S.chooser === 'p1' ? 'p2' : 'p1';
        S.sides[side] = name;
        S.sides[M.other(side)] = S.names[otherKey];
        S.setupSide = 'white';
        S.screen = S.mode === 'nations' ? 'nation' : 'handoff';
        render();
      };
      return h('div', { class: 'screen' },
        h('h2', { text: '진영 선택' }),
        h('p', { class: 'big' }, '무작위로 ', h('b', { text: name }), ' 님이 먼저 진영을 고릅니다.'),
        h('p', { class: 'muted', text: '백색이 선공합니다. 다른 플레이어는 남은 색을 받습니다.' }),
        h('div', { class: 'row' },
          h('button', { class: 'primary', onclick: () => pick('white') }, '백색 (선공)'),
          h('button', { onclick: () => pick('black') }, '흑색')));
    },
    nation() {
      const side = S.setupSide;
      const cfg = S.cfg[side];
      const cards = Object.entries(M.NATIONS).map(([key, n]) => h('div', { class: 'card' + (cfg.nation === key ? ' selected' : '') },
        h('h3', { text: n.name + ' · 비용 ' + n.budget }),
        n.traits.map((t) => h('label', { class: 'trait-opt' },
          h('input', {
            type: 'radio', name: 'trait', checked: cfg.nation === key && cfg.trait === t,
            onchange: () => { cfg.nation = key; cfg.trait = t; render(); },
          }), ' ', h('b', { text: M.TRAITS[t].name }), h('br'), h('span', { class: 'muted', text: M.TRAITS[t].desc })))));
      return h('div', { class: 'screen' },
        h('h2', null, h('span', { class: 'chip ' + side, text: sideKo(side) }), ' ', S.sides[side], ' 님: 국가와 특성 선택'),
        h('div', { class: 'choice-grid' }, cards),
        h('div', { class: 'row' }, h('button', {
          class: 'primary', disabled: !cfg.trait, onclick: () => {
            if (side === 'white') { S.setupSide = 'black'; }
            else { S.setupSide = 'white'; S.screen = 'handoff'; }
            render();
          },
        }, '확인')));
    },
    handoff() {
      const side = S.setupSide;
      return h('div', { class: 'screen' },
        h('h2', null, h('span', { class: 'chip ' + side, text: sideKo(side) }), ' ', S.sides[side], ' 님 차례'),
        h('p', { class: 'big', text: '상대에게 화면이 보이지 않게 한 뒤 시작하세요. 병력 편성과 배치는 게임 시작 전까지 상대에게 공개되지 않습니다.' }),
        h('button', { class: 'primary', onclick: () => { S.screen = 'roster'; render(); } }, '편성 시작'));
    },
    roster() {
      const side = S.setupSide;
      const cfg = S.cfg[side];
      const trait = S.mode === 'nations' ? cfg.trait : null;
      const budget = M.budgetOf(S.mode, cfg.nation);
      const r = cfg.roster;
      const spent = r.infantry * 1 + r.tank * 2 + r.artillery * 2;
      const grant = trait && M.SPECIAL_GRANTS[trait];
      const counter = (type) => {
        const cost = M.UNIT_TYPES[type].cost;
        const banned = trait === 'CHN_WAVE' && type !== 'infantry';
        const st = M.unitStats(type, trait);
        return h('div', { class: 'card counter' },
          h('div', { style: 'width:46px;height:46px;position:relative' }, h('div', { class: 'unit' }, unitSymbol(type, side, st.atk, st.hp))),
          h('div', { style: 'flex:1' }, h('b', { text: M.UNIT_TYPES[type].name }), h('div', { class: 'muted', text: '비용 ' + cost + ' · HP ' + st.hp + ' · 공격 ' + st.atk + ' · 행동 ' + st.actions })),
          h('button', { disabled: banned || r[type] === 0, onclick: () => { r[type]--; render(); } }, '−'),
          h('b', { text: r[type] }),
          h('button', { disabled: banned || spent + cost > budget, onclick: () => { r[type]++; render(); } }, '+'));
      };
      return h('div', { class: 'screen' },
        h('h2', null, h('span', { class: 'chip ' + side, text: sideKo(side) }), ' ', S.sides[side], ' 님: 병력 편성'),
        h('p', { class: 'big', text: '사용 비용 ' + spent + ' / ' + budget + (trait ? ' · ' + M.NATIONS[cfg.nation].name + ' ' + M.TRAITS[trait].name : '') }),
        counter('infantry'), counter('tank'), counter('artillery'),
        grant ? h('p', { class: 'muted', text: '무료 지급: ' + M.UNIT_TYPES[grant.type].name + ' ' + grant.count + '개 (비용 없음, 붉은 선 바로 앞 행에 배치)' }) : null,
        h('div', { class: 'row' }, h('button', {
          class: 'primary', disabled: spent === 0 && !grant, onclick: () => {
            cfg.placed = [];
            S.traySel = null;
            S.screen = 'place'; render();
          },
        }, '배치하기')));
    },
    place() {
      const side = S.setupSide;
      const cfg = S.cfg[side];
      const trait = S.mode === 'nations' ? cfg.trait : null;
      const tray = trayItems(side);
      if (S.traySel != null && S.traySel >= tray.length) S.traySel = null;
      const sel = S.traySel != null ? tray[S.traySel] : null;
      const occupied = (x, y) => cfg.placed.find((p) => p.x === x && p.y === y);
      const valid = (x, y) => sel && !occupied(x, y) && (sel.special ? M.isSpecialCell(side, x, y) : M.isDeployCell(side, x, y));
      const board = buildBoard({
        showMaginot: S.mode === 'nations' && trait === 'FRA_MAGINOT' ? [{ side, active: true }] : [],
        cellClass: (x, y) => {
          const c = [];
          if (sel ? valid(x, y) : (M.isDeployCell(side, x, y))) c.push('zone');
          if (occupied(x, y) || valid(x, y)) c.push('clickable');
          return c;
        },
        unitAt: (x, y) => {
          const p = occupied(x, y);
          if (!p) return null;
          const st = M.unitStats(p.type, trait);
          return { type: p.type, side, atk: st.atk, hp: st.hp };
        },
        onClick: (x, y) => {
          const p = occupied(x, y);
          if (p) { cfg.placed = cfg.placed.filter((q) => q !== p); render(); return; }
          if (valid(x, y)) { cfg.placed.push({ type: sel.type, special: sel.special, x, y }); S.traySel = 0; render(); }
        },
      });
      const autoPlace = () => {
        for (const item of trayItems(side)) {
          for (let i = 0; i < 300; i++) {
            const y = item.special ? M.BOARD.specialRow[side] : M.BOARD.deployRows[side][Math.floor(Math.random() * M.BOARD.deployRows[side].length)];
            const x = Math.floor(Math.random() * 12);
            const ok = !occupied(x, y) && (item.special ? M.isSpecialCell(side, x, y) : M.isDeployCell(side, x, y));
            if (ok) { cfg.placed.push({ type: item.type, special: item.special, x, y }); break; }
          }
        }
        render();
      };
      const done = () => {
        const errs = M.validateSetup(S.mode, { nation: cfg.nation, trait: cfg.trait, units: cfg.placed }, side);
        if (errs.length) { toast(errs[0]); return; }
        if (side === 'white') { S.setupSide = 'black'; S.screen = 'handoff'; render(); return; }
        startGame();
      };
      return h('div', { class: 'game' },
        boardFrame(board),
        h('div', { class: 'panel' },
          h('div', { class: 'box' },
            h('h3', null, h('span', { class: 'chip ' + side, text: sideKo(side) }), ' ', S.sides[side], ' 님: 병력 배치'),
            h('p', { class: 'muted', text: '배치할 유닛을 고른 뒤 점선 칸을 누르세요. 놓은 유닛을 누르면 다시 대기열로 돌아갑니다. 일반 병력은 붉은 선 뒤 자기 진영(기지 제외), 무료 특수 유닛은 붉은 선 바로 앞 한 행에 놓습니다.' }),
            h('div', { class: 'tray' }, tray.map((it, i) => {
              const st = M.unitStats(it.type, trait);
              return h('div', { class: 'tray-item' + (i === S.traySel ? ' sel' : ''), title: M.UNIT_TYPES[it.type].name + (it.special ? ' (무료 특수)' : ''), onclick: () => { S.traySel = i; render(); } },
                h('div', { class: 'unit' }, unitSymbol(it.type, side, st.atk, st.hp)));
            })),
            tray.length === 0 ? h('p', { text: '모든 유닛을 배치했습니다.' }) : null,
            h('div', { class: 'btns', style: 'margin-top:8px' },
              h('button', { onclick: autoPlace, disabled: tray.length === 0 }, '남은 유닛 자동 배치'),
              h('button', { onclick: () => { cfg.placed = []; render(); } }, '모두 회수'),
              h('button', { onclick: () => { S.screen = 'roster'; render(); } }, '편성으로 돌아가기'),
              h('button', { class: 'primary', disabled: tray.length > 0, onclick: done }, side === 'white' ? '배치 완료 (흑색에게 넘기기)' : '배치 완료 (게임 시작)')))));
    },
    reveal() {
      return h('div', { class: 'screen' },
        h('h2', { text: '배치 완료' }),
        h('p', { class: 'big', text: '양쪽의 편성과 배치가 모두 공개됩니다. 백색이 선공합니다.' }),
        h('button', { class: 'primary', onclick: () => { S.screen = 'play'; render(); } }, '게임 시작'));
    },
    play() { return playScreen(); },
  };

  function modeCard(mode, title, desc) {
    return h('div', { class: 'card' + (S.mode === mode ? ' selected' : ''), style: 'cursor:pointer', onclick: () => { S.mode = mode; render(); } },
      h('h3', { text: title }), h('div', { class: 'muted', text: desc }));
  }

  function trayItems(side) {
    const cfg = S.cfg[side];
    const trait = S.mode === 'nations' ? cfg.trait : null;
    const need = [];
    for (const type of ['tank', 'artillery', 'infantry']) for (let i = 0; i < cfg.roster[type]; i++) need.push({ type, special: false });
    const grant = trait && M.SPECIAL_GRANTS[trait];
    if (grant) for (let i = 0; i < grant.count; i++) need.push({ type: grant.type, special: true });
    for (const p of cfg.placed) {
      const idx = need.findIndex((n) => n.type === p.type && n.special === !!p.special);
      if (idx >= 0) need.splice(idx, 1);
    }
    return need;
  }

  function startGame() {
    const cfgFor = (side) => ({
      name: S.sides[side],
      nation: S.mode === 'nations' ? S.cfg[side].nation : null,
      trait: S.mode === 'nations' ? S.cfg[side].trait : null,
      units: S.cfg[side].placed,
    });
    try {
      S.game = M.createGame({ mode: S.mode, white: cfgFor('white'), black: cfgFor('black') });
    } catch (e) { toast(e.message); return; }
    S.screen = 'reveal';
    render();
  }

  // ---------- 보드 ----------
  function buildBoard(opts) {
    const board = h('div', { class: 'board' });
    for (let y = M.ROWS - 1; y >= 0; y--) {
      for (let x = 0; x < M.COLS; x++) {
        const cls = ['cell', (x + y) % 2 === 0 ? 'd' : 'l'];
        if (M.inBase('white', x, y) || M.inBase('black', x, y)) cls.push('base');
        for (const m of opts.showMaginot || []) {
          const g = M.BOARD.maginot[m.side].cells;
          if (y === g.y && x >= g.x0 && x <= g.x1) { cls.push('mag'); if (!m.active) cls.push('broken'); }
        }
        cls.push(...(opts.cellClass ? opts.cellClass(x, y) : []));
        const cell = h('div', { class: cls.join(' '), title: M.coordName(x, y), onclick: () => opts.onClick && opts.onClick(x, y) });
        const u = opts.unitAt && opts.unitAt(x, y);
        if (u) {
          const wrap = h('div', { class: 'unit' + (u.spent ? ' spent' : '') }, unitSymbol(u.type, u.side, u.atk, u.hp));
          if (u.badge) wrap.appendChild(h('span', { class: 'act-dot', text: u.badge }));
          cell.appendChild(wrap);
        }
        board.appendChild(cell);
      }
    }
    const cs = 'var(--cs)';
    const hline = (cls, Y, x0, x1) => board.appendChild(h('div', { class: 'line ' + cls, style: `top:calc(${cs} * ${M.ROWS - Y});left:calc(${cs} * ${x0});width:calc(${cs} * ${x1 - x0})` }));
    hline('red', 4, 0, 12);
    hline('red', 12, 0, 12);
    for (const m of opts.showMaginot || []) {
      const w = M.BOARD.maginot[m.side];
      hline('wall' + (m.active ? '' : ' broken'), w.wallY, w.wx0, w.wx1);
    }
    return board;
  }
  function boardFrame(board) {
    const files = () => h('div', { class: 'files' }, M.FILES.split('').map((f) => h('div', { text: f })));
    const ranks = h('div', { class: 'ranks' });
    for (let y = M.ROWS; y >= 1; y--) ranks.appendChild(h('div', { text: y }));
    return h('div', { class: 'board-wrap' }, files(), h('div', { class: 'board-row' }, ranks, board), files());
  }

  // ---------- 플레이 화면 ----------
  function playScreen() {
    const g = S.game;
    const acting = M.actingSide(g);
    const selU = S.sel != null ? M.getUnit(g, S.sel) : null;
    if (S.sel != null && !selU) S.sel = null;
    const canAct = selU && M.canControl(g, selU);
    const moves = canAct ? M.legalMoves(g, selU) : [];
    const targets = canAct ? M.legalTargets(g, selU) : [];
    const range = selU && !g.winner ? M.attackRange(g, selU) : [];
    const tgt = S.target != null ? M.getUnit(g, S.target) : null;
    if (S.target != null && (!tgt || !targets.includes(tgt))) S.target = null;
    const preview = S.target != null ? M.previewAttack(g, selU, tgt) : [];
    const pend = g.pending;
    const ab = S.ability;

    // 대기 중 선택 가능한 칸
    let pendCells = [];
    if (pend && pend.kind === 'duce') pendCells = M.duceCells(g, pend.queue[0].side);
    if (pend && pend.kind === 'lastStand') {
      const o = M.lastStandOptions(g);
      pendCells = o.cells.length ? o.cells : o.victims.map((u) => ({ x: u.x, y: u.y }));
    }
    const inList = (list, x, y) => list.some((c) => c.x === x && c.y === y);

    const showMaginot = [g.maginot, g.maginot2].filter(Boolean).map((m) => ({ side: m.side, active: m.active }));
    const board = buildBoard({
      showMaginot,
      unitAt: (x, y) => {
        const u = M.unitAt(g, x, y);
        if (!u) return null;
        const mine = u.side === acting;
        const activated = g.activated.includes(u.id);
        return {
          type: u.type, side: u.side, atk: u.atk, hp: u.hp,
          spent: mine && !g.winner && u.actionsLeft === 0,
          badge: mine && (activated || (g.tempTurn && g.tempTurn.unitId === u.id)) && u.actionsLeft > 0 ? String(u.actionsLeft) : null,
        };
      },
      cellClass: (x, y) => {
        const c = [];
        const u = M.unitAt(g, x, y);
        if (selU && selU.x === x && selU.y === y) c.push('selected');
        if (inList(range, x, y) && !ab && !pend) c.push('range');
        if (inList(moves, x, y) && !ab && !pend) c.push('move', 'clickable');
        if (u && targets.includes(u) && !ab && !pend) c.push('target', 'clickable');
        if (preview.some((p) => { const q = M.getUnit(g, p.id); return q && q.x === x && q.y === y; })) c.push('splash');
        if (pend && pend.kind === 'tea' && u && u.side === pend.side && u.hp < u.maxHp) c.push('target', 'clickable');
        if (pendCells.length && inList(pendCells, x, y)) c.push('zone', 'clickable');
        if (ab) {
          if (ab.step === 'targets' && u && u.side !== acting) c.push('clickable');
          if (ab.targets.includes(u && u.id)) c.push('picked');
          if (ab.step === 'center') c.push('clickable');
          if (ab.center && ab.center.x === x && ab.center.y === y) c.push('picked');
          if (ab.center && Math.abs(ab.center.x - x) + Math.abs(ab.center.y - y) === 1) c.push('splash');
          if (ab.step === 'cells' && inList(M.giantCells(g, acting), x, y)) c.push('zone', 'clickable');
          if (inList(ab.cells, x, y)) c.push('picked');
        }
        if (u && u.side === acting && M.canControl(g, u) && !ab) c.push('clickable');
        return c;
      },
      onClick: (x, y) => onBoardClick(x, y, { moves, targets }),
    });

    return h('div', { class: 'game' }, boardFrame(board), sidePanel({ acting, selU, canAct, tgt, preview }));
  }

  function onBoardClick(x, y, ctx) {
    const g = S.game;
    if (g.winner) return;
    const u = M.unitAt(g, x, y);
    const pend = g.pending;
    if (pend) {
      if (pend.kind === 'tea' && u) return tryRun(() => M.teaHeal(g, u.id));
      if (pend.kind === 'duce') return tryRun(() => M.placeDuce(g, x, y));
      if (pend.kind === 'lastStand') return tryRun(() => M.lastStandSummon(g, x, y));
      return;
    }
    const ab = S.ability;
    if (ab) {
      const acting = M.actingSide(g);
      if (ab.step === 'targets' && u && u.side !== acting) {
        if (ab.targets.includes(u.id)) ab.targets = ab.targets.filter((i) => i !== u.id);
        else if (ab.targets.length < ab.max) {
          if (ab.kind === 'giant' && u.type === 'artillery' && ab.targets.some((i) => M.getUnit(g, i).type === 'artillery')) { toast('포병은 최대 1개만 고를 수 있습니다.'); return; }
          ab.targets.push(u.id);
        }
      } else if (ab.step === 'center') ab.center = { x, y };
      else if (ab.step === 'cells') {
        const k = ab.cells.findIndex((c) => c.x === x && c.y === y);
        if (k >= 0) ab.cells.splice(k, 1);
        else if (ab.cells.length < ab.cellMax && M.giantCells(g, acting).some((c) => c.x === x && c.y === y)) ab.cells.push({ x, y });
      }
      render();
      return;
    }
    const sel = S.sel != null ? M.getUnit(g, S.sel) : null;
    if (sel && ctx.moves.some((c) => c.x === x && c.y === y)) {
      S.target = null;
      return tryRun(() => M.move(g, sel.id, x, y));
    }
    if (sel && u && ctx.targets.includes(u)) { S.target = u.id; render(); return; }
    S.target = null;
    S.sel = u ? u.id : null;
    render();
  }

  function sidePanel({ acting, selU, canAct, tgt, preview }) {
    const g = S.game;
    const boxes = [];
    if (g.winner) {
      boxes.push(h('div', { class: 'box prompt' },
        h('div', { class: 'winner', text: g.winner === 'draw' ? '무승부' : sideKo(g.winner) + ' (' + g.players[g.winner].name + ') 승리!' }),
        h('div', { text: g.reason }),
        h('button', { class: 'primary', style: 'margin-top:8px', onclick: () => { S = fresh(); render(); } }, '새 게임')));
    }
    const p = g.players[g.current];
    boxes.push(h('div', { class: 'box' },
      h('div', { class: 'turn-banner' }, h('span', { class: 'chip ' + g.current, text: sideKo(g.current) }), ' ', p.name, ' 님의 턴'),
      h('div', { class: 'muted', text: '전체 ' + g.globalTurn + '턴 · ' + sideKo(g.current) + ' ' + p.turnCount + '번째 턴' }),
      g.tempTurn ? h('div', { class: 'prompt', style: 'padding:4px;margin-top:4px', text: '최후의 저항 임시 턴: ' + sideKo(g.tempTurn.side) + ' 소환 전차만 행동합니다.' }) : null,
      !g.tempTurn ? h('div', { text: '활성화한 유닛 ' + g.activated.length + ' / ' + M.maxSelect(g, g.current) + ' (이번 턴 필요 ' + M.requiredActivations(g) + ')' }) : null));

    // 대기 중인 선택
    const pend = g.pending;
    if (pend) {
      let msg = '';
      if (pend.kind === 'tea') msg = '티타임: HP를 1 회복할 아군 유닛을 고르세요.';
      if (pend.kind === 'duce') msg = '두체 실각: ' + sideKo(pend.queue[0].side) + '이(가) 자기 기지 주변에 보병을 놓을 칸을 고르세요. 남은 수 ' + pend.queue[0].remaining;
      if (pend.kind === 'lastStand') {
        const o = M.lastStandOptions(g);
        msg = o.cells.length ? '최후의 저항: HP 1 전차를 소환할 칸을 고르세요 (기지와 주변 한 칸).' : '최후의 저항: 빈 칸이 없습니다. 제거할 기지 안의 최저 HP 적 유닛을 고르세요.';
      }
      boxes.push(h('div', { class: 'box prompt' }, h('b', { text: msg })));
    }

    // 능력 선택 진행
    const ab = S.ability;
    if (ab) {
      const name = ab.kind === 'nuke' ? '핵 2방' : '거인의 기상';
      let body;
      if (ab.step === 'targets') {
        body = [h('div', { text: (ab.kind === 'nuke' ? '즉시 제거할' : '1 피해를 줄') + ' 적 유닛을 고르세요: ' + ab.targets.length + ' / ' + ab.max }),
          h('button', { class: 'primary', disabled: ab.targets.length !== ab.max, onclick: () => { ab.step = ab.kind === 'nuke' ? 'center' : 'cells'; render(); } }, '다음')];
      } else if (ab.step === 'center') {
        body = [h('div', { text: '십자 피해 중심 칸을 고르세요 (상하좌우 4칸의 적에게 1 피해).' }),
          h('button', { class: 'danger', disabled: !ab.center, onclick: () => { const a = S.ability; S.ability = null; tryRun(() => M.useNuke(S.game, a.targets, a.center)); } }, '핵 사용')];
      } else {
        body = [h('div', { text: '전차를 소환할 칸을 고르세요 (기지 바깥 둘레): ' + ab.cells.length + ' / ' + ab.cellMax }),
          h('button', { class: 'danger', disabled: ab.cells.length !== ab.cellMax, onclick: () => { const a = S.ability; S.ability = null; tryRun(() => M.useGiant(S.game, a.targets, a.cells)); } }, '거인의 기상 사용')];
      }
      boxes.push(h('div', { class: 'box prompt' }, h('h3', { text: name }), body, h('button', { onclick: () => { S.ability = null; render(); } }, '취소')));
    }

    // 선택된 유닛
    if (selU) {
      boxes.push(h('div', { class: 'box' },
        h('h3', null, '선택: ', h('span', { class: 'chip ' + selU.side, text: sideKo(selU.side) }), ' ', M.UNIT_TYPES[selU.type].name, ' (' + M.coordName(selU.x, selU.y) + ')'),
        h('div', { text: 'HP ' + selU.hp + ' / ' + selU.maxHp + ' · 공격력 ' + selU.atk + ' · 남은 행동 ' + selU.actionsLeft + ' / ' + selU.maxActions }),
        canAct ? h('div', { class: 'muted', text: '파란 점: 이동 가능 · 빨간 X: 공격 범위 · 빨간 테두리: 지금 공격할 수 있는 적' }) : h('div', { class: 'muted', text: '지금 행동할 수 없는 유닛입니다. 빨간 X는 이 유닛의 공격 범위입니다.' })));
    }
    if (tgt && preview.length) {
      boxes.push(h('div', { class: 'box prompt' },
        h('h3', { text: '공격 확인: ' + M.UNIT_TYPES[tgt.type].name + ' (' + M.coordName(tgt.x, tgt.y) + ')' }),
        h('ul', { class: 'preview' }, preview.map((q) => h('li', { text: (q.side === acting ? '아군 ' : '적 ') + M.UNIT_TYPES[q.type].name + ' ' + q.at + ': ' + (q.dmg === 'kill' ? '즉시 제거' : '피해 ' + q.dmg + ' → HP ' + q.hpAfter + (q.hpAfter === 0 ? ' (제거)' : '')) }))),
        h('div', { class: 'btns' },
          h('button', { class: 'danger', onclick: () => { const id = S.target; S.target = null; tryRun(() => M.attack(S.game, selU.id, id)); } }, '공격'),
          h('button', { onclick: () => { S.target = null; render(); } }, '취소'))));
    }

    // 플레이어 정보와 능력
    for (const side of M.SIDES) {
      const pl = g.players[side];
      const info = M.abilityInfo(g, side);
      const statusKo = { available: '사용 가능', locked: '조건 미충족', used: '사용함', active: '발동 중', passive: '상시 적용' };
      let btn = null;
      if (info && info.usable && !S.ability && !g.pending) {
        if (info.trait === 'USA_NUKE' || info.trait === 'USA_GIANT') {
          btn = h('button', {
            class: 'primary', onclick: () => {
              const enemies = M.unitsOf(g, M.other(side)).length;
              S.sel = null; S.target = null;
              S.ability = info.trait === 'USA_NUKE'
                ? { kind: 'nuke', step: 'targets', targets: [], max: Math.min(2, enemies), center: null, cells: [] }
                : { kind: 'giant', step: 'targets', targets: [], max: Math.min(3, enemies), center: null, cells: [], cellMax: Math.min(4, M.giantCells(g, side).length) };
              render();
            },
          }, info.name + ' 사용');
        } else if (info.trait === 'GBR_SCOTS') {
          btn = h('button', { class: 'primary', onclick: () => { if (confirm('백파이프를 연주해 상대의 다음 턴을 건너뛸까요? (1회)')) tryRun(() => M.useScots(g)); } }, '백파이프 연주');
        }
      }
      let extra = null;
      if (info && info.turnsLeft != null && info.status === 'locked') extra = h('div', { class: 'muted', text: info.name + '까지 ' + info.turnsLeft + '턴 남음 (' + sideKo(side) + ' 자기 턴 기준)' });
      boxes.push(h('div', { class: 'box' },
        h('h3', null, h('span', { class: 'chip ' + side, text: sideKo(side) }), ' ', pl.name, g.drawOffer[side] ? ' · 무승부 제안 중' : ''),
        h('div', { text: (pl.nation ? M.NATIONS[pl.nation].name + ' · ' + M.TRAITS[pl.trait].name : '바닐라') + ' · 잔여 유닛 ' + M.unitsOf(g, side).length + '개' }),
        info ? h('div', null, '특성 상태: ', h('span', { class: 'status ' + info.status, text: statusKo[info.status] })) : null,
        info ? h('div', { class: 'muted', text: info.desc }) : null,
        extra, btn));
    }

    // 턴 버튼
    if (!g.winner) {
      const cur = g.current;
      boxes.push(h('div', { class: 'box btns' },
        g.tempTurn
          ? h('button', { class: 'primary', onclick: () => tryRun(() => M.endTempTurn(g)) }, '임시 턴 종료')
          : h('button', { class: 'primary', disabled: !M.canEndTurn(g), title: M.canEndTurn(g) ? '' : '유닛을 더 활성화해야 합니다.', onclick: () => { S.sel = null; S.target = null; S.ability = null; tryRun(() => M.endTurn(g)); } }, '턴 종료'),
        h('button', { class: g.drawOffer[cur] ? 'on' : '', onclick: () => tryRun(() => M.offerDraw(g, cur)) }, g.drawOffer[cur] ? '무승부 제안 철회' : '무승부 제안'),
        h('button', { class: 'danger', onclick: () => { if (confirm(sideKo(cur) + ' 플레이어가 항복할까요?')) tryRun(() => M.surrender(g, cur)); } }, '항복')));
    }
    boxes.push(h('div', { class: 'box' }, h('h3', { text: '기록' }),
      h('div', { class: 'log' }, g.log.slice().reverse().map((l) => h('div', { text: l })))));
    return h('div', { class: 'panel' }, boxes);
  }

  render();
})();
