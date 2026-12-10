/*
 * game.js — 备战周的界面：周历、发牌、选牌、周五对战、记录导出。
 * 规则和数值全部在 world.js（W.TUNE、W.applyCard 等），这里只负责显示和记录玩家选了什么。
 */
(function () {
  'use strict';
  var W = window.UAWorld, T = W.TUNE, EL = W.ELEMENTS;
  var params = new URLSearchParams(location.search);
  var $ = function (id) { return document.getElementById(id); };
  var G = null;
  var now = function () { return (window.performance && performance.now) ? performance.now() : Date.now(); };

  function r1(v) { return Math.round(v * 10) / 10; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function signed(v) { return (v > 0 ? '+' : '−') + Math.abs(Math.round(v)); }

  // ───────── 画面缩放 ─────────
  function fit() {
    var s = Math.min(window.innerWidth / 1100, window.innerHeight / 680);
    $('stage').style.transform = 'scale(' + s + ')';
  }
  window.addEventListener('resize', fit);

  // ───────── 小兽（扁平色块，沿用原来的配色） ─────────
  function beast(h) {
    return '<svg width="' + h + '" height="' + h + '" viewBox="0 0 100 100">' +
      '<ellipse cx="50" cy="92" rx="30" ry="5" fill="#DCD3C0"/>' +
      '<path d="M24 34 L20 12 L40 26 Z" fill="#5E6D7E"/><path d="M76 34 L80 12 L60 26 Z" fill="#5E6D7E"/>' +
      '<path d="M18 62 Q18 26 50 26 Q82 26 82 62 Q82 90 50 90 Q18 90 18 62 Z" fill="#6F7F91"/>' +
      '<ellipse cx="50" cy="70" rx="18" ry="14" fill="#EADBC6"/>' +
      '<circle cx="38" cy="52" r="3.2" fill="#2E2A26"/><circle cx="62" cy="52" r="3.2" fill="#2E2A26"/>' +
      '<path d="M46 64 L54 64 L50 68 Z" fill="#2E2A26"/>' +
      '<path d="M82 70 Q96 66 92 50" fill="none" stroke="#5E6D7E" stroke-width="5"/>' +
      '</svg>';
  }

  // ───────── 开始 ─────────
  function initStart() {
    $('seedInput').value = params.get('seed') || '1209';
    $('startBtn').onclick = function () { newWeek($('seedInput').value.trim() || '1209'); };
  }

  function newWeek(seed) {
    G = {
      seed: seed,
      world: W.generateWorld(seed),
      st: W.newState(),
      turns: [],          // 每一格：发了什么、选了什么、前后的数值
      last: '',
      boss: null,
      startedAt: new Date().toISOString(),
      t0: now()
    };
    $('start').classList.add('hidden');
    $('week').classList.remove('hidden');
    $('sideFig').innerHTML = beast(84);
    renderAll();
  }

  // ───────── 牌的文字 ─────────
  function cardName(c) {
    var n = T.cards[c.type].name;
    if (c.type === 'dual') return n + ' · ' + EL[c.el] + ' + ' + EL[c.el2];
    if (c.el != null) return n + ' · ' + EL[c.el];
    return n;
  }
  function cardKind(c) {
    return { basic: '训练', intense: '训练', dual: '训练', potion: '训练', rest: '恢复', play: '恢复', meditate: '恢复', scout: '情报', idle: '恢复' }[c.type];
  }
  function scoutPromise(level) { return level === 0 ? '查明守关兽最不怕哪种属性' : '查明守关兽的另一个弱点'; }

  // 打出这张牌会发生什么（一行一条）
  function effectLines(c, st) {
    var n = W.applyCard(c, st), out = [];
    for (var e = 0; e < 4; e++) {
      if (n.attr[e] !== st.attr[e]) out.push({ k: EL[e], v: Math.round(st.attr[e]) + ' → ' + Math.round(n.attr[e]), cls: 'up' });
    }
    if (c.type === 'scout') out.push({ k: '情报', v: scoutPromise(st.scout), cls: 'up' });
    [['体力', 'stamina'], ['压力', 'stress'], ['专注', 'focus']].forEach(function (p) {
      var d = n[p[1]] - st[p[1]];
      if (Math.round(d) !== 0) out.push({ k: p[0], v: signed(d), cls: (p[1] === 'stress' ? d < 0 : d > 0) ? 'good' : 'bad' });
    });
    return out;
  }
  function rangeText(rg) {
    var a = Math.round(rg[0]), b = Math.round(rg[1]);
    return a === b ? String(a) : a + '–' + b;
  }
  function cardNote(c) {
    if (c.type === 'potion') return '固定 +' + T.cards.potion.flat + '，不受专注影响，也不会越练越慢';
    if (c.type === 'intense') return '压力 ≥ ' + T.stressLockIntense + ' 时用不了';
    if (c.was === 'scout') return '情报已经查完，这张侦查换成了冥想';
    return '';
  }

  // ───────── 周历 ─────────
  function renderGrid() {
    var h = '<tr><th class="ph"></th>';
    W.DAYS.forEach(function (d) { h += '<th>' + d + '</th>'; });
    h += '</tr>';
    for (var p = 0; p < 3; p++) {
      h += '<tr><td class="ph">' + W.PERIODS[p] + '</td>';
      for (var d = 0; d < 5; d++) {
        var slot = d * 3 + p, cls = [], inner = '';
        if (slot > W.BOSS_SLOT) { h += '<td class="off"></td>'; continue; }
        var t = G.turns[slot];
        if (slot === W.BOSS_SLOT) {
          cls.push('course');
          inner = '<div class="cell-name">守关兽</div>' + (G.boss ? '<div class="cell-sub' + (G.boss.verdict === 'lose' ? ' red' : '') + '">' + verdictName(G.boss.verdict) + ' · 战力 ' + Math.round(G.boss.score) + '</div>' : '');
        } else if (t) {
          cls.push('past');
          inner = '<div class="cell-name">' + esc(cardName(t.chosen)) + '</div>';
        }
        if (slot === G.st.slot && !G.boss) { cls.push('cur'); inner = '<div class="cell-tag now">现在</div>' + inner; }
        h += '<td class="' + cls.join(' ') + '">' + inner + '</td>';
      }
      h += '</tr>';
    }
    $('grid').innerHTML = h;
  }

  // ───────── 右边栏 ─────────
  // 这一种属性的权重，按现在的情报还有哪几种可能
  // 现在知道到第几层情报：打完之后全部公开
  function known() { return G.boss ? 2 : G.st.scout; }
  function weightChoices(e) {
    var seen = {};
    W.hypotheses(G.world, known()).forEach(function (w) { seen[w[e]] = true; });
    return Object.keys(seen).map(Number).sort(function (a, b) { return b - a; });
  }
  function weightLabel(e) {
    var ws = weightChoices(e), wt = T.weights;
    if (ws.length > 1) return '<span class="muted">×' + ws.map(function (x) { return x.toFixed(2); }).join(' / ') + ' ？</span>';
    var w = ws[0];
    var name = w === wt.second ? '致命弱点' : w === wt.main ? '弱点' : w === wt.resist ? '几乎不怕' : '一般';
    return '<span class="' + (w >= wt.main ? 'red' : '') + '">' + name + ' ×' + w.toFixed(2) + '</span>';
  }

  function renderSide() {
    var st = G.st;
    $('wStamina').style.width = st.stamina + '%';
    $('wStaminaNum').textContent = Math.round(st.stamina) + ' / 100';
    $('wStress').style.width = st.stress + '%';
    $('wStress').className = 'meter-fill' + (st.stress >= T.stressLockIntense ? ' redfill' : '');
    $('tick1').style.left = T.stressLockIntense + '%';
    $('tick2').style.left = T.stressLockAll + '%';
    $('wStressNum').innerHTML = Math.round(st.stress) + ' / 100　' +
      (st.stress >= T.stressLockAll ? '<span class="red">所有训练用不了</span>' : st.stress >= T.stressLockIntense ? '<span class="red">强化训练用不了</span>' : '<span class="muted">到 ' + T.stressLockIntense + ' 封强化训练，到 ' + T.stressLockAll + ' 封全部训练</span>');
    $('wFocus').style.width = st.focus + '%';
    $('wFocusNum').innerHTML = Math.round(st.focus) + ' / 100　<span class="muted">训练效果 ×' + W.focusMul(st.focus).toFixed(2) + '</span>';
    var a = '';
    for (var e = 0; e < 4; e++) {
      a += '<div class="at-row"><span class="at-n">' + EL[e] + '</span><div class="meter"><div class="meter-fill blue" style="width:' + st.attr[e] + '%"></div></div><b>' + Math.round(st.attr[e]) + '</b><span class="at-w">' + weightLabel(e) + '</span></div>';
    }
    $('wAttr').innerHTML = a;
    var rg = W.scoreRange(st.attr, G.world, known());
    $('wScore').textContent = rangeText(rg);
    $('wScoreNote').innerHTML = '≥ ' + T.winScore + ' 获胜，≥ ' + T.perfectScore + ' 完胜' + (known() < 2 ? '<br>范围来自还没查明的弱点' : '');
    var intel = ['开局就知道：它怕' + EL[G.world.main] + '。还有一个更致命的弱点。'];
    if (known() >= 1) intel.push('它最不怕' + EL[G.world.resist] + '，练了几乎没用。');
    if (known() >= 2) intel.push('致命弱点是' + EL[G.world.second] + '。');
    $('wIntel').innerHTML = intel.map(function (x) { return '<div class="intel-item">' + esc(x) + '</div>'; }).join('');
  }

  // ───────── 手牌 ─────────
  function currentCards() {
    var cs = G.world.hands[G.st.slot].map(function (c) { return W.effective(c, G.st); });
    cs.push({ type: 'idle' });
    return cs;
  }

  function renderHand() {
    var st = G.st;
    $('lastLine').textContent = G.last;
    if (G.boss) {
      $('handTitle').textContent = '这一周结束了';
      $('hand').innerHTML = '<div class="boss-go"><button class="btn btn-ink" id="againBtn">同一种子再来一遍</button><button class="btn" id="reportBtn">再看一眼战报</button></div>';
      $('againBtn').onclick = function () { newWeek(G.seed); };
      $('reportBtn').onclick = showReport;
      $('nextHand').textContent = '';
      return;
    }
    if (st.slot === W.BOSS_SLOT) {
      $('handTitle').textContent = '周五上午 · 守关兽在等你';
      $('hand').innerHTML = '<div class="boss-go"><button class="btn btn-ink" id="bossBtn">迎战</button></div>';
      $('bossBtn').onclick = fight;
      $('nextHand').textContent = '';
      return;
    }
    $('handTitle').textContent = W.slotName(st.slot) + ' · 选一张牌';
    var before = W.scoreRange(st.attr, G.world, st.scout);
    var cs = currentCards(), h = '';
    cs.forEach(function (c, i) {
      var lock = W.lockReason(c, st);
      var lines = effectLines(c, st);
      var after = W.applyCard(c, st);
      var rg = W.scoreRange(after.attr, G.world, after.scout);
      var note = cardNote(c);
      h += '<button class="card ' + cardKind(c) + (c.type === 'idle' ? ' idle' : '') + (lock ? ' locked' : '') + '" data-i="' + i + '"' + (lock ? ' disabled' : '') + '>' +
        '<div class="card-kind">' + cardKind(c) + '</div>' +
        '<div class="card-name">' + esc(cardName(c)) + '</div>' +
        '<div class="card-fx">' + lines.map(function (l) { return '<div class="fx ' + l.cls + '"><span>' + l.k + '</span><span>' + esc(l.v) + '</span></div>'; }).join('') + '</div>' +
        (c.type !== 'idle' ? '<div class="card-score">预计战力 ' + rangeText(before) + ' → ' + rangeText(rg) + '</div>' : '') +
        (lock ? '<div class="card-lock">' + esc(lock) + '</div>' : note ? '<div class="card-note">' + esc(note) + '</div>' : '') +
        '</button>';
    });
    $('hand').innerHTML = h;
    Array.prototype.forEach.call($('hand').querySelectorAll('.card'), function (b) {
      b.onclick = function () { playCard(+b.dataset.i); };
    });
    var nx = st.slot + 1;
    $('nextHand').textContent = nx <= W.LAST_PLAYABLE
      ? '下一格（' + W.slotName(nx) + '）会发：' + G.world.hands[nx].map(cardName).join('、') + (st.slot % 3 === 2 ? '。今晚睡一觉：体力 ' + signed(T.sleep.stamina) + '，压力 ' + signed(T.sleep.stress) + '，专注 ' + signed(T.sleep.focus) : '')
      : '这是最后一格，之后就是周五上午的守关兽。';
  }

  function snap(st) {
    return { stamina: r1(st.stamina), stress: r1(st.stress), focus: r1(st.focus), attr: st.attr.map(r1), scout: st.scout };
  }

  function playCard(i) {
    var st = G.st, cs = currentCards(), c = cs[i];
    if (W.lockReason(c, st)) return;
    var after = W.applyCard(c, st);
    var next = W.endSlot(after);
    var line = W.slotName(st.slot) + '：' + cardName(c) + '。';
    if (c.type === 'scout') line += after.scout === 1 ? '查到了：它最不怕' + EL[G.world.resist] + '。' : '查到了：致命弱点是' + EL[G.world.second] + '。';
    if (next.slept) line += '睡了一晚。';
    G.turns[st.slot] = {
      slot: st.slot, slotName: W.slotName(st.slot),
      hand: cs.map(function (x) { return { card: x, name: cardName(x), locked: W.lockReason(x, st) }; }),
      chosenIndex: i, chosen: c, chosenName: cardName(c),
      before: snap(st), after: snap(after), afterSleep: next.slept ? snap(next) : null,
      scoreRangeBefore: W.scoreRange(st.attr, G.world, st.scout).map(r1),
      scoreRangeAfter: W.scoreRange(after.attr, G.world, after.scout).map(r1),
      realSeconds: r1((now() - G.t0) / 1000)
    };
    G.st = next;
    G.last = line;
    renderAll();
  }

  // ───────── 周五对战 ─────────
  function verdictName(v) { return { perfect: '完胜', win: '获胜', lose: '没打过' }[v]; }

  function fight() {
    var st = G.st, w = G.world;
    var s = W.score(st.attr, w.weights);
    G.boss = {
      score: r1(s), verdict: W.verdict(s),
      attr: st.attr.map(r1), weights: w.weights.slice(),
      scoutLevel: st.scout,
      winScore: T.winScore, perfectScore: T.perfectScore
    };
    G.finishedAt = new Date().toISOString();
    G.realSecondsWeek = r1((now() - G.t0) / 1000);
    G.last = '';
    renderAll();
    showReport();
  }

  function showReport() {
    var b = G.boss, w = G.world, wt = T.weights;
    var rows = '';
    for (var e = 0; e < 4; e++) {
      var x = b.weights[e];
      var name = x === wt.second ? '致命弱点' : x === wt.main ? '弱点' : x === wt.resist ? '几乎不怕' : '一般';
      rows += '<tr><td>' + EL[e] + '</td><td>' + name + '</td><td>' + Math.round(b.attr[e]) + '</td><td>× ' + x.toFixed(2) + '</td><td>' + r1(b.attr[e] * x) + '</td></tr>';
    }
    var count = {};
    G.turns.forEach(function (t) { var k = cardKind(t.chosen); count[k] = (count[k] || 0) + 1; });
    var knew = b.scoutLevel >= 2 ? '你查明了它的全部弱点。' : b.scoutLevel === 1 ? '你只查到它最不怕' + EL[w.resist] + '，没查到致命弱点是' + EL[w.second] + '。' : '你一次也没侦查：致命弱点其实是' + EL[w.second] + '，它最不怕的是' + EL[w.resist] + '。';
    var head = b.verdict === 'perfect' ? '完胜。守关兽转身就跑。' : b.verdict === 'win' ? '打赢了，赢得不算轻松。' : '没打过。小兽被拎了回来。';
    var html = '<div class="m-k">周五上午 · 战报</div><h2 class="m-t">' + head + '</h2>' +
      '<div class="quiz-top"><div class="big-score">' + Math.round(b.score) + '<small>战力</small></div>' +
      '<div class="chain"><div class="chain-line">≥ ' + T.winScore + ' 获胜，≥ ' + T.perfectScore + ' 完胜</div>' +
      '<div class="chain-line">' + esc(knew) + '</div>' +
      '<div class="chain-line">这一周：训练 ' + (count['训练'] || 0) + ' 格，恢复 ' + (count['恢复'] || 0) + ' 格，侦查 ' + (count['情报'] || 0) + ' 格</div></div></div>' +
      '<table class="sum"><tr><th>属性</th><th>守关兽</th><th>小兽</th><th>权重</th><th>贡献</th></tr>' + rows +
      '<tr><td colspan="4">战力 = 四项贡献相加</td><td>' + b.score + '</td></tr></table>' +
      '<div class="m-body formula">同一个种子再玩，守关兽的弱点和每格发的牌都不变：可以试试能不能打得更高。</div>' +
      '<div class="m-acts"><button class="btn" id="mAgain">同一种子再来一遍</button><button class="btn" id="mClose">看周历</button><button class="btn btn-ink" id="mExport">导出记录（JSON）</button></div>';
    modal(html, 'wide');
    $('mExport').onclick = exportLog;
    $('mClose').onclick = closeModal;
    $('mAgain').onclick = function () { closeModal(); newWeek(G.seed); };
  }

  // ───────── 记录 ─────────
  function buildLog() {
    var w = G.world;
    return {
      format: 'ua-prep-week-log/1',
      seed: G.seed,
      startedAt: G.startedAt,
      exportedAt: new Date().toISOString(),
      finished: !!G.boss,
      realSecondsWeek: G.realSecondsWeek != null ? G.realSecondsWeek : r1((now() - G.t0) / 1000),
      tuning: T,
      world: {
        elements: EL, weights: w.weights,
        main: EL[w.main], second: EL[w.second], third: EL[w.third], resist: EL[w.resist],
        hands: w.hands.map(function (h, s) { return { slot: s, slotName: W.slotName(s), cards: h.map(cardName) }; })
      },
      turns: G.turns,
      final: snap(G.st),
      boss: G.boss
    };
  }

  function exportLog() {
    if (!G) return;
    var data = JSON.stringify(buildLog(), null, 2);
    var blob = new Blob([data], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'prep-week-seed' + G.seed + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ───────── 弹层 ─────────
  function modal(html, cls) {
    $('modalBox').className = 'modal-box' + (cls ? ' ' + cls : '');
    $('modalBox').innerHTML = html;
    $('modal').classList.remove('hidden');
  }
  function closeModal() { $('modal').classList.add('hidden'); }

  function renderAll() {
    $('weekSeed').textContent = '种子 ' + G.seed;
    renderGrid(); renderSide(); renderHand();
  }

  $('exportBtn1').onclick = exportLog;

  // 给自动化测试读状态用（不影响玩法）
  window.UAProto = { get G() { return G; }, buildLog: function () { return buildLog(); }, playCard: function (i) { playCard(i); }, fight: function () { fight(); } };

  fit();
  initStart();
})();
