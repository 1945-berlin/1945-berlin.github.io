/* 현대전 체스 — 화면 (한 화면 2인 플레이) */
(function () {
  'use strict';
  const M = window.MWC;
  const AI = window.MWC_AI;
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
  const ASSET_V = '20261222c'; // 이미지 바꿀 때 올려서 브라우저 캐시 무효화
  const traitImg = (trait, cls) => (trait ? h('img', { class: 'trait-img ' + (cls || ''), src: 'src/traits/' + trait + '.jpg?v=' + ASSET_V, alt: M.TRAITS[trait].name }) : null);
  const flag = (nation, cls) => (nation ? h('img', { class: 'flag ' + (cls || ''), src: 'src/flags/' + nation + '.png?v=' + ASSET_V, alt: M.NATIONS[nation].name + ' 국기' }) : null);

  // 포병 사거리 그림 (7×7)
  function reachGrid(god, label) {
    const g = h('div', { class: 'reach' });
    for (let dy = 3; dy >= -3; dy--) for (let dx = -3; dx <= 3; dx++) {
      const c = dx === 0 && dy === 0 ? 'me' : M.artilleryReach(dx, dy, god) ? (god && !M.artilleryReach(dx, dy, false) ? 'god' : 'on') : '';
      g.appendChild(h('div', { class: 'r ' + c, text: c === 'me' ? '●' : c ? '×' : '' }));
    }
    return h('div', { class: 'reach-box' }, g, h('div', { class: 'muted', text: label + (god ? ' (노란 칸 추가)' : '') }));
  }

  // ---------- NATO 기호 ----------
  const SVGNS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    return el;
  }
  function unitSymbol(type, side, atk, hp, variant) {
    const fg = side === 'white' ? '#111' : '#f5f5f5';
    const bg = side === 'white' ? '#ffffff' : '#1a1a1a';
    const s = svg('svg', { viewBox: '0 0 40 40', 'aria-label': M.UNIT_TYPES[type].name });
    // 프레임 (우군 사각형)
    s.appendChild(svg('rect', { x: 5, y: 4, width: 30, height: 20, fill: bg, stroke: side === 'white' ? '#111' : '#000', 'stroke-width': 1.6 }));
    const line = (x1, y1, x2, y2) => s.appendChild(svg('line', { x1, y1, x2, y2, stroke: fg, 'stroke-width': 1.6 }));
    if (type === 'infantry' || type === 'bersaglieri') { line(5, 4, 35, 24); line(5, 24, 35, 4); }
    if (type === 'tank' && variant === 'cavalry') line(5, 24, 35, 4); // 기병: 왼쪽 아래→오른쪽 위 사선 하나
    else if (type === 'tank' && variant === 'amphibious') { // 수륙양용 전차: 타원 + 아래 물결선
      s.appendChild(svg('ellipse', { cx: 20, cy: 11.5, rx: 9, ry: 4.2, fill: 'none', stroke: fg, 'stroke-width': 1.6 }));
      s.appendChild(svg('path', { d: 'M8 20 q2 -2.6 4 0 t4 0 t4 0 t4 0 t4 0 t4 0', fill: 'none', stroke: fg, 'stroke-width': 1.4 }));
    } else if (type === 'tank' && variant === 'stug') { // 돌격포: 전차 타원 + 포병 점 (장갑 포병)
      s.appendChild(svg('ellipse', { cx: 20, cy: 14, rx: 10, ry: 5.5, fill: 'none', stroke: fg, 'stroke-width': 1.6 }));
      s.appendChild(svg('circle', { cx: 20, cy: 14, r: 2.6, fill: fg }));
    } else if (type === 'tank') s.appendChild(svg('ellipse', { cx: 20, cy: 14, rx: 10, ry: 5.5, fill: 'none', stroke: fg, 'stroke-width': 1.6 }));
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
    opp: 'human', // 'human' | 'ai'
    aiLevel: 1,
    aiPick: null, // 지휘관이 여러 국가를 다룰 때 사람이 고른 특성 (null = 무작위)
    aiSide: null,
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
      rulesContent(),
      h('button', { class: 'primary', onclick: () => modal.classList.add('hidden') }, '닫기'));
    modal.replaceChildren(sheet);
    modal.scrollTop = 0;
    modal.classList.remove('hidden');
  }

  // 규칙서 본문 (시작 전 규칙서 화면과 게임 중 팝업에서 함께 사용)
  function rulesContent() {
    const sec = (title, ...kids) => h('section', { class: 'rule-sec' }, h('h3', { text: title }), kids);
    const li = (...t) => h('li', null, ...t);
    const sym = (type, side) => {
      const st = M.UNIT_TYPES[type];
      return h('div', { class: 'sym' }, h('div', { class: 'unit' }, unitSymbol(type, side || 'white', st.atk, st.hp)));
    };
    const miniBoard = h('div', { class: 'mini-board' }, boardFrame(buildBoard({
      showMaginot: [{ side: 'white', active: true }, { side: 'black', active: true }],
      cellClass: (x, y) => (M.isDeployCell('white', x, y) || M.isDeployCell('black', x, y) ? ['deploy'] : (M.isSpecialCell('white', x, y) || M.isSpecialCell('black', x, y)) && (x < 3 || x > 8) ? ['special'] : []),
    })));
    const unitRow = (type) => {
      const t = M.UNIT_TYPES[type];
      const range = type === 'artillery' ? '7×7 안 24칸 (아래 그림)' : '인접 8칸';
      return h('tr', null, h('td', null, sym(type)), h('td', { text: t.name }), h('td', { text: type === 'banzai' || type === 'bersaglieri' ? '무료' : t.cost }),
        h('td', { text: t.hp }), h('td', { text: t.atk }), h('td', { text: t.actions }), h('td', { text: range }));
    };
    return h('div', { class: 'rules' },
      h('h2', { text: '현대전 체스 규칙서' }),
      h('p', { class: 'lead', text: '두 사람이 번갈아 병력을 움직여, 상대 병력을 모두 없애거나 상대 기지를 점령하면 이기는 턴제 전략 게임입니다. 확률 요소는 없고 모든 공격은 반드시 명중합니다.' }),
      sec('1. 이기는 방법',
        h('ul', null,
          li(h('b', { text: '전멸 승리' }), ': 상대의 마지막 유닛이 제거되는 즉시 승리합니다.'),
          li(h('b', { text: '기지 점령 승리' }), ': 턴을 마칠 때 상대 기지(분홍색 6칸) 안에 내 유닛이 한 칸 이상 있고 상대 유닛이 하나도 없으면 승리합니다. 양쪽 기지를 모두 확인합니다.'),
          li(h('b', { text: '무승부' }), ': 양쪽 동시 전멸, 양쪽 기지 동시 점령, 양쪽 모두 움직일 수 없는 교착, 두 사람 모두 무승부 제안 버튼을 누른 경우.'),
          li(h('b', { text: '항복' }), ': 항복 버튼을 누른 쪽이 집니다.'))),
      sec('2. 보드',
        h('div', { class: 'rule-flex' }, miniBoard,
          h('ul', null,
            li('가로 12칸(a~l) × 세로 16칸(1~16). 백색이 아래, 흑색이 위에서 시작하며 백색이 먼저 둡니다.'),
            li(h('b', { text: '기지' }), ': 백색 f1~h2, 흑색 e15~g16 (분홍색).'),
            li(h('b', { text: '붉은 선' }), ': 소환 경계선. 백색은 4·5행 사이, 흑색은 12·13행 사이.'),
            li(h('b', { text: '일반 배치 구역' }), ' (점선): 붉은 선 뒤 자기 진영, 기지 칸 제외. 백색 1~4행, 흑색 13~16행.'),
            li(h('b', { text: '특수 배치 행' }), ' (노란 칸과 녹색 칸이 있는 행): 붉은 선 바로 앞 한 행. 국가 특성으로 받은 무료 유닛만 놓습니다.'),
            li(h('b', { text: '녹색 영역' }), ': 프랑스가 마지노선을 고른 경우에만 나타나는 방어선 자리입니다.')))),
      sec('3. 게임 준비',
        h('ol', null,
          li('게임 모드 선택: ', h('b', { text: '바닐라' }), '(국가 특성 없음, 양쪽 비용 30) 또는 ', h('b', { text: '국가 특성' }), '.'),
          li('무작위로 뽑힌 플레이어가 백색·흑색 중 하나를 고르고, 다른 플레이어는 남은 색을 받습니다.'),
          li('국가 특성 모드라면 각자 국가 하나와 그 국가의 특성 하나를 고릅니다. 같은 국가를 골라도 됩니다.'),
          li('백색, 흑색 순서로 시작 비용 안에서 병력을 편성하고 배치합니다. 이때 상대 화면은 가려 주세요. 비용은 다 쓰지 않아도 됩니다.'),
          li('양쪽 배치가 끝나면 모든 유닛이 공개되고 백색부터 시작합니다.'))),
      sec('4. 병종',
        h('table', { class: 'rule-table' },
          h('thead', null, h('tr', null, ['기호', '병종', '비용', 'HP', '공격력', '행동', '공격 범위'].map((t) => h('th', { text: t })))),
          h('tbody', null, ['infantry', 'tank', 'artillery', 'banzai', 'bersaglieri'].map(unitRow))),
        h('p', { class: 'muted', text: '유닛 왼쪽 아래 숫자는 공격력, 오른쪽 아래 숫자는 현재 HP입니다. 흰색은 백색, 검은색은 흑색 유닛입니다. 자돌폭뢰(대전차 기호)와 베르살리에리(산악병 기호)는 국가 특성으로만 받습니다.' })),
      sec('5. 이동과 공격',
        h('ul', null,
          li('모든 유닛은 체스의 킹처럼 8방향으로 한 칸 움직입니다. 다른 유닛이 있는 칸으로는 갈 수 없습니다.'),
          li('이동 1번, 공격 1번이 각각 행동 1회를 씁니다. 행동이 2회 이상인 유닛은 이동·공격을 원하는 순서로 섞어 쓸 수 있고, 다 쓰지 않아도 됩니다.'),
          li('공격하면 공격력만큼 상대 HP가 줄고, 0 이하가 되면 바로 제거됩니다. 공격한 유닛은 제자리에 남습니다.'),
          li('포병은 자기를 중심으로 7×7 안의 정해진 24칸을 공격합니다(아래 그림). 중간에 유닛이 있어도 막히지 않습니다. 바로 옆 8칸, 상하좌우로 두 칸, 네 귀퉁이는 공격할 수 없습니다. 소련 전쟁의 신은 상하좌우 두 칸과 바로 옆 대각선 4칸도 공격합니다.'),
          h('div', { class: 'reach-wrap' }, reachGrid(false, '일반 포병'), reachGrid(true, '전쟁의 신')),
          li('포병이 전차와 베르살리에리에 주는 피해는 1 줄어듭니다. 단, AI 부됸니의 기병(전차)은 감소 없이 그대로 받습니다.'),
          li('포병은 이동하면 방열이 필요해서, 다음 자기 턴이 끝날 때까지 공격할 수 없습니다.'))),
      sec('6. 턴 진행',
        h('ol', null,
          li('턴이 시작되면 턴 시작 특성(티타임, 두체 실각)이 먼저 처리됩니다.'),
          li('서로 다른 유닛을 ', h('b', { text: '반드시 4개' }), ' 골라 행동합니다 (소련 인민의 군대 5개, 중국 6개). 유닛은 처음 행동하는 순간 선택된 것으로 칩니다.'),
          li('AI 만슈타인의 장군 특수 능력(지휘): 시작 비용이 6 더 많고, 매 턴 움직일 수 있는 유닛이 1개 더 많습니다(패시브). 그리고 만슈타인의 자기 턴 8번째마다(8, 16, 24…) 그 턴 하나만 2개 더 늘어납니다. 남은 유닛이 모자라면 그만큼만 움직입니다.'),
          li('AI 야마시타는 시작 비용이 8 더 많습니다.'),
          li('선택한 유닛끼리는 번갈아 움직여도 됩니다. 남은 유닛이 그보다 적거나 움직일 수 없는 유닛이 있으면 가능한 만큼만 하면 됩니다.'),
          li('다 했으면 직접 ', h('b', { text: '턴 종료' }), ' 버튼을 누릅니다. 필요한 수만큼 활성화하기 전에는 버튼이 눌리지 않습니다.'),
          li('턴 종료 때 기지 점령을 확인하고, 상대 턴으로 넘어갑니다.'))),
      sec('7. 국가 특성',
        h('p', { class: 'muted', text: '국가 특성 모드에서만 적용됩니다. 국가마다 특성 두 개 중 하나를 고릅니다(중국은 하나).' }),
        h('div', { class: 'choice-grid' }, Object.values(M.NATIONS).map((n) => h('div', { class: 'card' },
          h('h4', { text: n.name + ' · 시작 비용 ' + n.budget }),
          n.traits.map((t) => h('div', { class: 'trait-opt' }, h('b', { text: M.TRAITS[t].name + ': ' }), M.TRAITS[t].desc)))))),
      sec('8. 화면 보는 법',
        h('ul', null,
          li('유닛을 누르면 노란 테두리로 선택됩니다.'),
          li(h('b', { text: '파란 점' }), ': 이동할 수 있는 칸. 눌러서 이동합니다.'),
          li(h('b', { text: '빨간 X' }), ': 선택한 유닛의 공격 범위. 상대 유닛을 눌러도 그 유닛의 범위를 볼 수 있습니다.'),
          li(h('b', { text: '빨간 테두리' }), ': 지금 공격할 수 있는 적. 누르면 예상 피해가 나오고 공격 버튼으로 확정합니다.'),
          li(h('b', { text: '노란 숫자' }), ': 이번 턴에 활성화한 유닛의 남은 행동 수. 흐려진 유닛은 행동을 다 쓴 유닛입니다.'),
          li('특수 능력은 오른쪽 패널의 버튼으로 씁니다. 상태는 사용 가능, 조건 미충족, 사용함, 발동 중으로 표시되고, 미국 능력은 남은 턴 수도 보여 줍니다.'))));
  }

  // ---------- 렌더 ----------
  function render() {
    const fn = SCREENS[S.screen];
    app.replaceChildren(fn());
    scheduleAI();
  }

  const SCREENS = {
    title() {
      const nameInput = (key) => h('input', { value: S.names[key], maxlength: 16, oninput: (e) => { S.names[key] = e.target.value || (key === 'p1' ? '플레이어 1' : '플레이어 2'); } });
      return h('div', { class: 'screen' },
        h('h2', { text: '새 게임' }),
        h('p', { class: 'muted', text: '한 화면에서 두 사람이 번갈아 두거나, AI 지휘관과 대전하는 턴제 전략 게임입니다.' }),
        h('h3', { text: '상대' }),
        h('div', { class: 'choice-grid' },
          oppCard('human', '사람과 대전', '한 화면에서 두 사람이 번갈아 둡니다.'),
          oppCard('ai', 'AI와 대전', '역사 속 지휘관 AI를 골라 상대합니다.')),
        S.opp === 'ai' ? generalPicker() : null,
        h('div', { class: 'row' }, h('label', null, (S.opp === 'ai' ? '내 이름 ' : '플레이어 1 '), nameInput('p1')), S.opp === 'ai' ? null : h('label', null, '플레이어 2 ', nameInput('p2'))),
        h('h3', { text: '게임 모드' }),
        h('div', { class: 'choice-grid' },
          modeCard('vanilla', '바닐라 모드', '국가 특성과 특수 능력 없이 기본 병종과 기본 규칙만 사용합니다. 시작 비용은 양쪽 30.'),
          modeCard('nations', '국가 특성 모드', '플레이어마다 국가 하나와 그 국가의 특성 하나를 고릅니다.')),
        h('div', { class: 'row' },
          h('button', { class: 'big', onclick: () => { S.screen = 'rules'; render(); window.scrollTo(0, 0); } }, '규칙서 읽기'),
          h('button', { class: 'primary big', onclick: beginSetup }, '게임 시작')),
        h('p', { class: 'muted', text: '처음이라면 규칙서를 먼저 읽어 보세요. 게임 중에도 위의 규칙서 버튼으로 다시 볼 수 있어요.' }));
    },
    rules() {
      return h('div', { class: 'screen' }, rulesContent(),
        h('div', { class: 'row' },
          h('button', { onclick: () => { S.screen = 'title'; render(); } }, '처음 화면으로'),
          h('button', { class: 'primary big', onclick: () => { beginSetup(); window.scrollTo(0, 0); } }, '게임 시작')));
    },
    color() {
      const name = S.names[S.chooser];
      const pick = (side) => {
        const otherKey = S.chooser === 'p1' ? 'p2' : 'p1';
        S.sides[side] = name;
        if (S.opp === 'ai') {
          const g = AI.general(S.aiLevel);
          S.aiSide = M.other(side);
          S.sides[S.aiSide] = g.name;
          const c = AI.makeSetup(S.mode, S.aiSide, S.aiLevel, undefined, S.aiPick ? { trait: S.aiPick } : undefined);
          Object.assign(S.cfg[S.aiSide], { nation: c.nation, trait: c.trait, placed: c.units });
          S.setupSide = side;
          S.screen = S.mode === 'nations' ? 'nation' : 'roster';
        } else {
          S.sides[M.other(side)] = S.names[otherKey];
          S.setupSide = 'white';
          S.screen = S.mode === 'nations' ? 'nation' : 'handoff';
        }
        render();
      };
      return h('div', { class: 'screen' },
        h('h2', { text: '진영 선택' }),
        S.opp === 'ai'
          ? h('p', { class: 'big' }, h('b', { text: name }), ' 님, 진영을 고르세요. 상대는 ', h('b', { text: AI.general(S.aiLevel).name }), '입니다.')
          : h('p', { class: 'big' }, '무작위로 ', h('b', { text: name }), ' 님이 먼저 진영을 고릅니다.'),
        h('p', { class: 'muted', text: '백색이 선공합니다. 다른 플레이어는 남은 색을 받습니다.' }),
        h('div', { class: 'row' },
          h('button', { class: 'primary', onclick: () => pick('white') }, '백색 (선공)'),
          h('button', { onclick: () => pick('black') }, '흑색')));
    },
    nation() {
      const side = S.setupSide;
      const cfg = S.cfg[side];
      const title = (t) => h('h2', null, h('span', { class: 'chip ' + side, text: sideKo(side) }), ' ', S.sides[side], ' 님: ' + t);
      // 1단계: 국가 선택
      if (!cfg.nation) {
        const cards = Object.entries(M.NATIONS).map(([key, n]) => h('div', {
          class: 'card nation-pick', style: 'cursor:pointer', role: 'button', tabindex: 0,
          onclick: () => { cfg.nation = key; cfg.trait = null; render(); },
        },
          flag(key, 'big'),
          h('h3', { text: n.name }),
          h('div', { class: 'muted', text: '시작 비용 ' + n.budget + ' · 특성 ' + n.traits.length + '개' })));
        return h('div', { class: 'screen' },
          title('국가 선택'),
          h('p', { class: 'muted', text: '먼저 국가를 고르세요. 다음 화면에서 그 국가의 특성(능력)을 고릅니다.' }),
          h('div', { class: 'choice-grid' }, cards));
      }
      // 2단계: 고른 국가의 특성 선택
      const n = M.NATIONS[cfg.nation];
      const traitCards = n.traits.map((t) => h('div', {
        class: 'card' + (cfg.trait === t ? ' selected' : ''), style: 'cursor:pointer', role: 'radio', 'aria-checked': cfg.trait === t ? 'true' : 'false',
        onclick: () => { cfg.trait = t; render(); },
      }, traitImg(t, 'big'), h('h3', { text: M.TRAITS[t].name }), h('div', { class: 'muted', text: M.TRAITS[t].desc })));
      return h('div', { class: 'screen' },
        h('div', { class: 'nation-title' }, flag(cfg.nation, 'mid'), title(n.name + ' 특성 선택')),
        h('p', { class: 'muted', text: '시작 비용 ' + n.budget + '. 특성 하나를 고르세요.' }),
        h('div', { class: 'choice-grid' }, traitCards),
        h('div', { class: 'row' },
          h('button', { onclick: () => { cfg.nation = null; cfg.trait = null; render(); } }, '국가 다시 고르기'),
          h('button', {
            class: 'primary', disabled: !cfg.trait, onclick: () => {
              if (S.opp === 'ai') S.screen = 'roster';
              else if (side === 'white') { S.setupSide = 'black'; }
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
      const valid = (x, y) => sel && !occupied(x, y) && (sel.special ? M.isSpecialCell(side, x, y) : M.isDeployCell(side, x, y, trait));
      const board = buildBoard({
        showMaginot: S.mode === 'nations' && trait === 'FRA_MAGINOT' ? [{ side, active: true }] : [],
        cellClass: (x, y) => {
          const c = [];
          if (sel ? valid(x, y) : (M.isDeployCell(side, x, y, trait))) c.push('zone');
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
            const rows = M.BOARD.deployRows[side].concat(trait === 'CHN_WAVE' ? [M.BOARD.specialRow[side]] : []);
            const y = item.special ? M.BOARD.specialRow[side] : rows[Math.floor(Math.random() * rows.length)];
            const x = Math.floor(Math.random() * 12);
            const ok = !occupied(x, y) && (item.special ? M.isSpecialCell(side, x, y) : M.isDeployCell(side, x, y, trait));
            if (ok) { cfg.placed.push({ type: item.type, special: item.special, x, y }); break; }
          }
        }
        render();
      };
      const done = () => {
        const errs = M.validateSetup(S.mode, { nation: cfg.nation, trait: cfg.trait, units: cfg.placed }, side);
        if (errs.length) { toast(errs[0]); return; }
        if (side === 'white' && S.opp !== 'ai') { S.setupSide = 'black'; S.screen = 'handoff'; render(); return; }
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
              h('button', { class: 'primary', disabled: tray.length > 0, onclick: done }, side === 'white' && S.opp !== 'ai' ? '배치 완료 (흑색에게 넘기기)' : '배치 완료 (게임 시작)')))));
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

  function beginSetup() {
    if (S.opp === 'ai') S.chooser = 'p1';
    else S.chooser = Math.random() < 0.5 ? 'p1' : 'p2';
    S.screen = 'color';
    render();
  }
  function oppCard(opp, title, desc) {
    return h('div', { class: 'card' + (S.opp === opp ? ' selected' : ''), style: 'cursor:pointer', onclick: () => { S.opp = opp; render(); } },
      h('h3', { text: title }), h('div', { class: 'muted', text: desc }));
  }
  function portrait(g, cls) {
    return h('img', { class: 'portrait ' + (cls || ''), src: 'src/generals/' + g.img + '.jpg?v=' + ASSET_V, alt: g.name });
  }
  function generalPicker() {
    return h('div', null,
      h('h3', { text: 'AI 지휘관 (난이도)' }),
      h('div', { class: 'general-grid' }, AI.GENERALS.map((g) => h('div', {
        class: 'card general' + (S.aiLevel === g.level ? ' selected' : '') + (g.ready ? '' : ' locked'),
        style: g.ready ? 'cursor:pointer' : null,
        onclick: () => { if (!g.ready) { toast(g.name + ' AI는 아직 준비 중입니다.'); return; } if (S.aiLevel !== g.level) S.aiPick = null; S.aiLevel = g.level; render(); },
      },
        portrait(g),
        h('div', { class: 'lv', text: g.level + '단계' }),
        h('b', { text: g.name }),
        h('div', { class: 'muted', text: g.ready ? g.style : '준비 중' })))),
      aiNationPicker());
  }
  function aiNationPicker() {
    const g = AI.general(S.aiLevel);
    if (!g.choices || S.mode !== 'nations') return null;
    const opt = (trait, label, nation) => h('div', {
      class: 'card ai-nation' + (S.aiPick === trait ? ' selected' : ''), style: 'cursor:pointer',
      onclick: () => { S.aiPick = trait; render(); },
    }, nation ? flag(nation, 'small') : h('span', { class: 'dice', text: '🎲' }), h('b', { text: label }));
    return h('div', null,
      h('h3', { text: g.name + '의 국가' }),
      h('div', { class: 'ai-nation-grid' },
        opt(null, '무작위', null),
        g.choices.map(([n, t]) => opt(t, M.NATIONS[n].name + ' · ' + M.TRAITS[t].name, n))));
  }

  // ---------- AI 차례 자동 진행 ----------
  let aiTimer = null;
  function unitVariant(u) {
    if (S.opp !== 'ai' || u.side !== S.aiSide || u.type !== 'tank') return null;
    const g = AI.general(S.aiLevel);
    return g.cavalry ? 'cavalry' : g.amphibious ? 'amphibious' : g.stug ? 'stug' : null;
  }
  function unitName(u) { const v = unitVariant(u); return M.UNIT_TYPES[u.type].name + (v === 'cavalry' ? ' (기병)' : v === 'amphibious' ? ' (수륙양용)' : v === 'stug' ? ' (돌격포)' : ''); }
  function isAiActing(g) { return S.opp === 'ai' && g && !g.winner && AI.actor(g) === S.aiSide; }
  function scheduleAI() {
    const g = S.game;
    if (aiTimer || S.screen !== 'play' || !isAiActing(g)) return;
    aiTimer = setTimeout(() => {
      aiTimer = null;
      if (S.game !== g || !isAiActing(g)) return;
      try { AI.step(g, S.aiSide, S.aiLevel); }
      catch (e) {
        console.error(e);
        try { if (M.canEndTurn(g)) M.endTurn(g); else if (g.tempTurn) M.endTempTurn(g); } catch (e2) { console.error(e2); }
      }
      render();
    }, 450);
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
      cavalry: S.opp === 'ai' && side === S.aiSide && !!AI.general(S.aiLevel).cavalry, // 부됸니 기병
      command: S.opp === 'ai' && side === S.aiSide && !!AI.general(S.aiLevel).command, // 만슈타인 장군 특수 능력
      bonusBudget: S.opp === 'ai' && side === S.aiSide ? (AI.general(S.aiLevel).bonusBudget || 0) : 0, // 야마시타 시작 비용 +8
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
          const g = M.BOARD.maginot[m.side];
          if (y === g.y && g.cols.includes(x)) { cls.push('mag'); if (!m.active) cls.push('broken'); }
        }
        cls.push(...(opts.cellClass ? opts.cellClass(x, y) : []));
        const cell = h('div', { class: cls.join(' '), title: M.coordName(x, y), onclick: () => opts.onClick && opts.onClick(x, y) });
        const u = opts.unitAt && opts.unitAt(x, y);
        if (u) {
          const wrap = h('div', { class: 'unit' + (u.spent ? ' spent' : '') }, unitSymbol(u.type, u.side, u.atk, u.hp, u.variant));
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
      for (const [x0, x1] of w.segs) hline('wall' + (m.active ? '' : ' broken'), w.wallY, x0, x1);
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
          type: u.type, side: u.side, atk: u.atk, hp: u.hp, variant: unitVariant(u),
          spent: mine && !g.winner && u.actionsLeft === 0,
          badge: mine && (activated || (g.tempTurn && g.tempTurn.unitIds.includes(u.id))) && u.actionsLeft > 0 ? String(u.actionsLeft) : null,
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
    if (isAiActing(g)) return;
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
      h('div', { class: 'turn-banner' }, flag(p.nation, 'small'), h('span', { class: 'chip ' + g.current, text: sideKo(g.current) }), ' ', p.name, ' 님의 턴'),
      h('div', { class: 'muted', text: '전체 ' + g.globalTurn + '턴 · ' + sideKo(g.current) + ' ' + p.turnCount + '번째 턴' }),
      g.tempTurn ? h('div', { class: 'prompt', style: 'padding:4px;margin-top:4px', text: '최후의 저항 임시 턴: ' + sideKo(g.tempTurn.side) + ' 소환 전차들만 행동합니다.' }) : null,
      !g.tempTurn ? h('div', { text: '활성화한 유닛 ' + g.activated.length + ' / ' + M.maxSelect(g, g.current) + ' (이번 턴 필요 ' + M.requiredActivations(g) + ')' }) : null));

    // 대기 중인 선택
    const pend = g.pending;
    if (pend) {
      let msg = '';
      if (pend.kind === 'tea') msg = '티타임: HP를 1 회복할 아군 유닛을 고르세요.';
      if (pend.kind === 'duce') msg = '두체 실각: ' + sideKo(pend.queue[0].side) + '이(가) 자기 기지 주변에 보병을 놓을 칸을 고르세요. 남은 수 ' + pend.queue[0].remaining;
      if (pend.kind === 'lastStand') {
        const o = M.lastStandOptions(g);
        const left = pend.remaining == null ? 3 : pend.remaining;
        msg = o.cells.length ? '최후의 저항: HP 1 전차를 소환할 칸을 고르세요 (기지와 주변 한 칸, 남은 ' + left + '대).' : '최후의 저항: 빈 칸이 없습니다. 제거할 기지 안의 최저 HP 적 유닛을 고르세요.';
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
        h('h3', null, '선택: ', h('span', { class: 'chip ' + selU.side, text: sideKo(selU.side) }), ' ', unitName(selU), ' (' + M.coordName(selU.x, selU.y) + ')'),
        h('div', { text: 'HP ' + selU.hp + ' / ' + selU.maxHp + ' · 공격력 ' + selU.atk + ' · 남은 행동 ' + selU.actionsLeft + ' / ' + selU.maxActions }),
        !M.artilleryReady(g, selU) ? h('div', { class: 'prompt', style: 'padding:4px;margin:4px 0', text: '방열 중: 이동한 포병이라 다음 자기 턴이 끝날 때까지 공격할 수 없습니다.' }) : null,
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
      if (info && info.usable && !S.ability && !g.pending && side !== S.aiSide) {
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
        side === S.aiSide ? h('div', { class: 'ai-head' }, portrait(AI.general(S.aiLevel), 'small'), h('div', null, h('div', { class: 'lv', text: 'AI ' + S.aiLevel + '단계' }), h('b', { text: AI.general(S.aiLevel).name }))) : null,
        h('h3', null, flag(pl.nation, 'small'), h('span', { class: 'chip ' + side, text: sideKo(side) }), ' ', pl.name, g.drawOffer[side] ? ' · 무승부 제안 중' : ''),
        h('div', { text: (pl.nation ? M.NATIONS[pl.nation].name + ' · ' + M.TRAITS[pl.trait].name : '바닐라') + ' · 잔여 유닛 ' + M.unitsOf(g, side).length + '개' }),
        pl.command ? h('div', { class: 'muted' }, h('b', { text: '장군 특수 능력 · 지휘: ' }),
          '매 턴 움직일 수 있는 유닛 +' + M.COMMAND_PASSIVE + ' · ' + (M.commandActive(g, side) ? '이번 턴 발동 중 (+' + M.COMMAND_BONUS + ' 더)' : (M.COMMAND_EVERY - (pl.turnCount % M.COMMAND_EVERY)) + '턴 후 발동 (' + M.COMMAND_EVERY + '턴마다, 그 턴 +' + M.COMMAND_BONUS + ' 더)')) : null,
        info ? h('div', null, '특성 상태: ', h('span', { class: 'status ' + info.status, text: statusKo[info.status] })) : null,
        info ? h('div', { class: 'trait-row' }, traitImg(pl.trait, 'small'), h('div', { class: 'muted', text: info.desc })) : null,
        extra, btn));
    }

    // 턴 버튼
    if (!g.winner && isAiActing(g)) {
      boxes.push(h('div', { class: 'box prompt' }, h('b', { text: S.sides[S.aiSide] + ' 지휘 중…' })));
      const me = M.other(S.aiSide);
      boxes.push(h('div', { class: 'box btns' }, h('button', { class: 'danger', onclick: () => { if (confirm('항복할까요?')) tryRun(() => M.surrender(g, me)); } }, '항복')));
    } else if (!g.winner) {
      const cur = g.current;
      boxes.push(h('div', { class: 'box btns' },
        g.tempTurn
          ? h('button', { class: 'primary', onclick: () => tryRun(() => M.endTempTurn(g)) }, '임시 턴 종료')
          : h('button', { class: 'primary', disabled: !M.canEndTurn(g), title: M.canEndTurn(g) ? '' : '유닛을 더 활성화해야 합니다.', onclick: () => { S.sel = null; S.target = null; S.ability = null; tryRun(() => M.endTurn(g)); } }, '턴 종료'),
        S.opp === 'ai' ? null : h('button', { class: g.drawOffer[cur] ? 'on' : '', onclick: () => tryRun(() => M.offerDraw(g, cur)) }, g.drawOffer[cur] ? '무승부 제안 철회' : '무승부 제안'),
        h('button', { class: 'danger', onclick: () => { if (confirm(sideKo(cur) + ' 플레이어가 항복할까요?')) tryRun(() => M.surrender(g, cur)); } }, '항복')));
    }
    boxes.push(h('div', { class: 'box' }, h('h3', { text: '기록' }),
      h('div', { class: 'log' }, g.log.slice().reverse().map((l) => h('div', { text: l })))));
    return h('div', { class: 'panel' }, boxes);
  }

  render();
})();
