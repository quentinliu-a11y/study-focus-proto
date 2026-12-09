/*
 * game.js — 周历、自习小游戏、简报、记录导出。
 * 所有“世界里会发生什么”（干扰时刻与内容、小测章节、点名）都来自 world.js 的种子生成；
 * 这里只处理玩家的操作和数值。数值都集中在 TUNE 里，README 里有解释。
 */
(function () {
  'use strict';
  var W = window.UAWorld;

  // ───────── 数值 ─────────
  var TUNE = {
    focusStart: 35,          // 每场自习的起始专注
    focusPlayBonus: 20,      // 上一次安排是“出去玩”：下一场起始专注加这么多
    focusTiredPenalty: 15,   // 开场体力 < 30：起始专注减这么多
    focusGain: 0.7,          // 写字时每秒 +（不受打扰一直写，约 95 秒从 35 升到 100）
    focusIdleLoss: 0.4,      // 停笔时每秒 −
    focusOpenCost: 18,       // 点开一次干扰，专注立刻 −
    speedBase: 1.5,          // 写字速度（字/秒）= speedBase + speedFocus × 专注/100
    speedFocus: 4.5,
    tiredSpeedMul: 0.5,      // 体力 < 15 时写字速度打折
    staminaWriteBase: 0.08,  // 写字时体力每秒 −（base + focus × 专注/100）
    staminaWriteFocus: 0.14,
    staminaIdle: 0.02,       // 停笔、看消息时体力每秒 −
    charsPerPoint: 24,       // 掌握度增量 = 字数 / 24 × (1 − 当前掌握度/120)
    masteryCap: 120,
    lectureGain: 6,          // 上高数课：这节课讲的那一章 +6
    staminaStart: 80,
    staminaCourse: 12,       // 上一节课 −12
    staminaRest: 30,         // 休息格 +30
    staminaPlay: 12,         // 出去玩 +12
    staminaSleep: 25,        // 睡一晚 +25
    absencePenalty: 5,       // 点名那节课不在：平时分 −5（不进小测成绩）
    bubbleLife: 7,           // 气泡 / 亮屏停留的游戏秒数
    sampleEvery: 2           // 专注曲线采样间隔（游戏秒）
  };

  // ───────── 参数 ─────────
  var params = new URLSearchParams(location.search);
  var $ = function (id) { return document.getElementById(id); };
  var G = null;           // 当前这一周
  var S = null;           // 当前这一场自习

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function r1(v) { return Math.round(v * 10) / 10; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fastScale(v) { return v === '2' ? 15 : (v === '1' || v === 'true' || v === true) ? 5 : 1; }

  // ───────── 画面缩放 ─────────
  function fit() {
    var s = Math.min(window.innerWidth / 1100, window.innerHeight / 680);
    $('stage').style.transform = 'scale(' + s + ')';
  }
  window.addEventListener('resize', fit);

  // ───────── 扁平小人（继承“打破规矩”最小验证：米白底、圆头、灰蓝上衣、脚下椭圆投影） ─────────
  var FIG = { skin: '#EADBC6', hair: '#2E2A26', shirt: '#6F7F91', shirtDark: '#5E6D7E', pants: '#3A3631', shadow: '#DCD3C0' };
  function figureFront(h) {
    return '<svg width="' + (h * 0.6) + '" height="' + h + '" viewBox="0 0 60 100">' +
      '<ellipse cx="30" cy="94" rx="20" ry="4.5" fill="' + FIG.shadow + '"/>' +
      '<rect x="21" y="62" width="8" height="31" fill="' + FIG.pants + '"/><rect x="31" y="62" width="8" height="31" fill="' + FIG.pants + '"/>' +
      '<path d="M16 66 L16 44 Q16 34 26 33 L34 33 Q44 34 44 44 L44 66 Z" fill="' + FIG.shirt + '"/>' +
      '<rect x="12" y="38" width="6" height="24" fill="' + FIG.shirtDark + '"/><rect x="42" y="38" width="6" height="24" fill="' + FIG.shirtDark + '"/>' +
      '<circle cx="15" cy="63" r="3" fill="' + FIG.skin + '"/><circle cx="45" cy="63" r="3" fill="' + FIG.skin + '"/>' +
      '<circle cx="30" cy="20" r="12" fill="' + FIG.skin + '"/>' +
      '<path d="M18 19 Q18 7 30 7 Q42 7 42 19 Q37 13 30 13 Q23 13 18 19 Z" fill="' + FIG.hair + '"/>' +
      '<circle cx="26" cy="21" r="1.1" fill="' + FIG.hair + '"/><circle cx="34" cy="21" r="1.1" fill="' + FIG.hair + '"/>' +
      '<path d="M27.5 26 L32.5 26" stroke="' + FIG.hair + '" stroke-width="1"/>' +
      '</svg>';
  }

  // 桌面：墙、桌面、后面的同学（只有轮廓色块）
  function drawDesk() {
    var s = '';
    s += '<rect x="0" y="0" width="1100" height="130" fill="#E7E0CF"/>';
    s += '<rect x="0" y="122" width="1100" height="8" fill="#CBC2AE"/>';
    // 远处的两排同学（柔边色块，不画脸）
    var heads = [[90, 96], [250, 100], [640, 98], [820, 94], [990, 100]];
    heads.forEach(function (p, i) {
      var col = ['#8C8577', '#7D8B9A', '#9A8A78', '#6F7F91', '#857C70'][i];
      s += '<path d="M' + (p[0] - 38) + ' 130 Q' + (p[0] - 36) + ' ' + (p[1] + 6) + ' ' + p[0] + ' ' + (p[1] + 4) + ' Q' + (p[0] + 36) + ' ' + (p[1] + 6) + ' ' + (p[0] + 38) + ' 130 Z" fill="' + col + '"/>';
      s += '<circle cx="' + p[0] + '" cy="' + (p[1] - 12) + '" r="17" fill="#3A3530"/>';
    });
    s += '<rect x="0" y="130" width="1100" height="494" fill="#C9B79C"/>';
    s += '<rect x="0" y="130" width="1100" height="6" fill="#B4A285"/>';
    // 桌面木纹（几条淡线）
    for (var i = 0; i < 6; i++) s += '<rect x="0" y="' + (190 + i * 78) + '" width="1100" height="1" fill="#BDAA8C"/>';
    $('deskSvg').innerHTML = s;

    // 前景：玩家的后脑勺和肩膀（越肩），右手和笔
    var f = '';
    f += '<g transform="translate(-60,70)">';
    f += '<path d="M-60 624 L-60 560 Q-40 470 90 452 L250 452 Q350 466 372 560 L380 624 Z" fill="' + FIG.shirt + '"/>';
    f += '<path d="M250 452 Q350 466 372 560 L380 624 L330 624 Q320 530 250 480 Z" fill="' + FIG.shirtDark + '"/>';
    f += '<rect x="140" y="420" width="56" height="46" fill="#DCC9AF"/>';
    f += '<circle cx="168" cy="372" r="86" fill="' + FIG.hair + '"/>';
    f += '<ellipse cx="86" cy="392" rx="12" ry="20" fill="#DCC9AF"/>';
    f += '</g>';
    // 右臂伸向纸面
    f += '<g class="pen"><path d="M760 624 L690 520 Q676 500 690 490 L716 480 L800 600 L812 624 Z" fill="' + FIG.shirt + '"/>';
    f += '<circle cx="690" cy="488" r="17" fill="' + FIG.skin + '"/>';
    f += '<rect x="676" y="436" width="5" height="54" fill="#22355B" transform="rotate(-22 678 490)"/></g>';
    $('fgSvg').innerHTML = f;
  }

  // ───────── 开始 ─────────
  function initStart() {
    $('seedInput').value = params.get('seed') || '1209';
    $('fastInput').checked = fastScale(params.get('fast')) > 1;
    $('startBtn').onclick = function () {
      var seed = $('seedInput').value.trim() || '1209';
      var f = params.get('fast');
      var scale = $('fastInput').checked ? (fastScale(f) > 1 ? fastScale(f) : 5) : 1;
      newWeek(seed, scale);
    };
  }

  function newWeek(seed, scale) {
    var world = W.generateWorld(seed);
    G = {
      seed: seed, scale: scale, world: world,
      cur: 0,
      plan: {},          // slot → 'study' | 'rest' | 'play'（空格，或翘掉的课）
      skipped: {},       // slot → true（翘课）
      done: {},          // slot → 实际发生了什么（用于周历显示）
      chapterOf: {},     // slot → 自习的章
      stamina: TUNE.staminaStart,
      mastery: JSON.parse(JSON.stringify(W.START_MASTERY)),
      playBonus: 0,
      intel: {},         // type → { firstSlot, count, text }
      absences: [],
      sessions: [],
      allInterruptions: [],
      planSnapshots: [],
      startedAt: new Date().toISOString()
    };
    $('start').classList.add('hidden');
    showWeek();
  }

  // ───────── 周历 ─────────
  function isCourse(slot) { return !!W.COURSES[slot]; }
  function activity(slot) {
    if (isCourse(slot) && !G.skipped[slot]) return 'course';
    return G.plan[slot] || null;
  }
  var ACT_NAME = { study: '自习', rest: '休息', play: '出去玩' };

  function showWeek() {
    hideAll();
    $('week').classList.remove('hidden');
    $('weekSeed').textContent = '种子 ' + G.seed + (G.scale > 1 ? ' · 快速模式' : '');
    renderGrid();
    renderSide();
  }

  function renderGrid() {
    var h = '<tr><th class="ph"></th>';
    W.DAYS.forEach(function (d) { h += '<th>' + d + '</th>'; });
    h += '</tr>';
    for (var p = 0; p < 3; p++) {
      h += '<tr><td class="ph">' + W.PERIODS[p] + '</td>';
      for (var d = 0; d < 5; d++) h += cellHtml(d * 3 + p);
      h += '</tr>';
    }
    $('grid').innerHTML = h;
    Array.prototype.forEach.call($('grid').querySelectorAll('[data-act]'), function (b) {
      b.onclick = function () {
        var slot = +b.dataset.slot;
        G.plan[slot] = G.plan[slot] === b.dataset.act ? null : b.dataset.act;
        renderGrid();
      };
    });
    Array.prototype.forEach.call($('grid').querySelectorAll('[data-skip]'), function (b) {
      b.onclick = function () {
        var slot = +b.dataset.skip;
        G.skipped[slot] = !G.skipped[slot];
        if (!G.skipped[slot]) delete G.plan[slot];
        renderGrid();
      };
    });
    var a = activity(G.cur);
    var name = W.slotName(G.cur);
    if (G.cur === W.QUIZ_SLOT) {
      $('nextHint').textContent = '周五上午：高数。';
      $('goBtn').textContent = '去上周五上午的课';
      $('goBtn').disabled = false;
    } else {
      var label = a === 'course' ? W.COURSES[G.cur].name : a ? ACT_NAME[a] : '';
      $('nextHint').textContent = a ? '接下来：' + name + ' · ' + label + '。之后的空格随时可以改。' : name + '还没安排：点格子里的“自习 / 休息 / 出去玩”。';
      $('goBtn').textContent = a ? '开始 ' + name : '先安排' + name;
      $('goBtn').disabled = !a;
    }
    $('goBtn').onclick = runSlot;
  }

  function cellHtml(slot) {
    var c = W.COURSES[slot];
    var cls = [];
    var inner = '';
    var past = slot < G.cur, cur = slot === G.cur;
    if (slot > W.QUIZ_SLOT) {
      return '<td class="off"><div class="cell-sub">（这一轮到周五上午为止）</div></td>';
    }
    if (c) cls.push('course');
    if (past) cls.push('past');
    if (cur) cls.push('cur');
    if (cur) inner += '<div class="cell-tag now">现在</div>';

    if (past) {
      inner += '<div class="cell-name' + (G.skipped[slot] ? ' skip' : '') + '">' + (c ? c.name : ACT_NAME[G.plan[slot]]) + '</div>';
      inner += '<div class="cell-sub' + (G.done[slot] && G.done[slot].red ? ' red' : '') + '">' + (G.done[slot] ? G.done[slot].text : '') + '</div>';
    } else if (c && c.quiz) {
      inner += '<div class="cell-name">高数</div>';
      if (G.intel.quizExists || G.intel.quizChapter) inner += '<div class="cell-sub">听说有随堂小测' + (G.intel.quizChapter ? '，考第 ' + G.world.quizChapter + ' 章' : '') + '</div>';
    } else if (c) {
      inner += '<div class="cell-name' + (G.skipped[slot] ? ' skip' : '') + '">' + c.name + '</div>';
      if (c.lecture) inner += '<div class="cell-sub">讲第 ' + c.lecture + ' 章</div>';
      if (G.intel.rollCall && G.world.rollCallSlot === slot) inner += '<div class="cell-sub red">听说要点名</div>';
      inner += '<button class="skip-link" data-skip="' + slot + '">' + (G.skipped[slot] ? '还是去上' : '翘课') + '</button>';
      if (G.skipped[slot]) inner += actButtons(slot);
    } else {
      inner += actButtons(slot);
    }
    return '<td class="' + cls.join(' ') + '">' + inner + '</td>';
  }

  function actButtons(slot) {
    var h = '<div class="cell-acts">';
    ['study', 'rest', 'play'].forEach(function (a) {
      h += '<button class="act ' + a + (G.plan[slot] === a ? ' on' : '') + '" data-slot="' + slot + '" data-act="' + a + '">' + ACT_NAME[a] + '</button>';
    });
    if (G.plan[slot] === 'study' && G.chapterOf[slot]) h += '';
    return h + '</div>';
  }

  function renderSide() {
    $('sideFig').innerHTML = figureFront(140);
    $('wStamina').style.width = clamp(G.stamina, 0, 100) + '%';
    $('wStaminaNum').textContent = Math.round(G.stamina) + ' / 100';
    var m = '';
    W.CHAPTERS.forEach(function (ch) {
      m += '<div class="ch-row"><span>第' + ch.n + '章 ' + ch.name + '</span><div class="meter"><div class="meter-fill blue" style="width:' + clamp(G.mastery[ch.n], 0, 100) + '%"></div></div><b>' + Math.round(G.mastery[ch.n]) + '</b></div>';
    });
    $('wMastery').innerHTML = m;
    var keys = W.INTEL_TYPES.filter(function (k) { return G.intel[k]; });
    $('wIntel').innerHTML = keys.length ? keys.map(function (k) {
      var it = G.intel[k];
      return '<div class="intel-item">' + esc(it.text) + '<div class="when">' + W.slotName(it.firstSlot) + '听到' + (it.count > 1 ? ' · 共 ' + it.count + ' 次' : '') + '</div></div>';
    }).join('') : '<div class="muted">还没有。</div>';
  }

  // ───────── 推进一格 ─────────
  function runSlot() {
    var slot = G.cur;
    G.planSnapshots.push({ atSlot: slot, atSlotName: W.slotName(slot), schedule: scheduleSnapshot() });
    if (slot === W.QUIZ_SLOT) return showQuiz();
    var a = activity(slot);
    if (!a) return;
    if (a === 'study') return pickChapter(slot);
    var lines = [], red = false, cellText = '';
    if (a === 'course') {
      var c = W.COURSES[slot];
      var s0 = G.stamina;
      G.stamina = clamp(G.stamina - TUNE.staminaCourse, 0, 100);
      lines.push('你去上了' + c.name + '。体力 ' + Math.round(s0) + ' → ' + Math.round(G.stamina) + '。');
      cellText = '已上';
      if (c.lecture) {
        var m0 = G.mastery[c.lecture];
        G.mastery[c.lecture] = Math.min(100, m0 + TUNE.lectureGain);
        lines.push('这节课讲第 ' + c.lecture + ' 章，掌握度 ' + Math.round(m0) + ' → ' + Math.round(G.mastery[c.lecture]) + '。');
      }
      if (G.world.rollCallSlot === slot) { lines.push('老师点了名。你在。'); cellText = '已上 · 点名了，你在'; }
    } else {
      var skippedCourse = isCourse(slot);
      if (skippedCourse) {
        if (G.world.rollCallSlot === slot) {
          G.absences.push({ slot: slot, slotName: W.slotName(slot), course: W.COURSES[slot].name });
          lines.push('你没去' + W.COURSES[slot].name + '。后来听说这节课点名了，记缺勤一次（平时分 −' + TUNE.absencePenalty + '）。');
          red = true; cellText = '翘了 · 点名了，记缺勤';
        } else {
          lines.push('你没去' + W.COURSES[slot].name + '。这节课没有点名。');
          cellText = '翘了 · 没点名';
        }
      }
      var s1 = G.stamina;
      if (a === 'rest') {
        G.stamina = clamp(G.stamina + TUNE.staminaRest, 0, 100);
        lines.push('休息了一阵。体力 ' + Math.round(s1) + ' → ' + Math.round(G.stamina) + '。');
        cellText = (cellText ? cellText + ' · ' : '') + '休息';
      } else if (a === 'play') {
        G.stamina = clamp(G.stamina + TUNE.staminaPlay, 0, 100);
        G.playBonus = TUNE.focusPlayBonus;
        lines.push('出去走了走，在镜湖边坐了一会儿。体力 ' + Math.round(s1) + ' → ' + Math.round(G.stamina) + '；下一场自习开头专注 +' + TUNE.focusPlayBonus + '。');
        cellText = (cellText ? cellText + ' · ' : '') + '出去玩';
      }
    }
    G.done[slot] = { text: cellText, red: red };
    finishSlot(W.slotName(slot), lines);
  }

  function finishSlot(title, lines, extraHtml) {
    var slot = G.cur;
    if (slot % 3 === 2) {
      var s0 = G.stamina;
      G.stamina = clamp(G.stamina + TUNE.staminaSleep, 0, 100);
      lines.push('睡了一晚。体力 ' + Math.round(s0) + ' → ' + Math.round(G.stamina) + '。');
    }
    G.cur++;
    modal('<div class="m-k">' + esc(title) + '</div>' + (extraHtml || '') +
      '<div class="m-body" style="margin-top:10px">' + lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') + '</div>' +
      '<div class="m-acts"><button class="btn btn-ink" id="mOk">回到周历</button></div>', extraHtml ? 'wide' : '');
    $('mOk').onclick = function () { closeModal(); showWeek(); };
  }

  // ───────── 自习：选章 ─────────
  function pickChapter(slot) {
    var h = '<div class="m-k">' + W.slotName(slot) + ' · 自习</div><h2 class="m-t">翻开教科书，这一场看哪一章？</h2><div class="chapters">';
    W.CHAPTERS.forEach(function (ch) {
      h += '<button class="chapter-btn" data-ch="' + ch.n + '"><span>第' + ch.n + '章</span><span>' + ch.name + '</span><div class="meter"><div class="meter-fill blue" style="width:' + clamp(G.mastery[ch.n], 0, 100) + '%"></div></div><span>' + Math.round(G.mastery[ch.n]) + '</span></button>';
    });
    h += '</div><div class="m-acts"><button class="btn" id="mBack">先不了，回周历</button></div>';
    modal(h);
    Array.prototype.forEach.call(document.querySelectorAll('.chapter-btn'), function (b) {
      b.onclick = function () { closeModal(); startStudy(slot, +b.dataset.ch); };
    });
    $('mBack').onclick = function () { closeModal(); G.planSnapshots.pop(); showWeek(); };
  }

  // ───────── 自习：桌面 ─────────
  function startStudy(slot, chapter) {
    hideAll();
    $('desk').classList.remove('hidden');
    G.chapterOf[slot] = chapter;
    var f0 = TUNE.focusStart + G.playBonus - (G.stamina < 30 ? TUNE.focusTiredPenalty : 0);
    G.playBonus = 0;
    S = {
      slot: slot, chapter: chapter,
      t: 0, last: null, done: false,
      focus: clamp(f0, 0, 100), focusStart: clamp(f0, 0, 100),
      stamina: G.stamina, staminaStart: G.stamina,
      chars: 0, shown: 0, writeTime: 0, focusSum: 0, focusN: 0,
      masteryBefore: G.mastery[chapter],
      items: G.world.interruptions[slot].map(function (it) { return Object.assign({}, it); }),
      next: 0, live: [],
      reading: null,
      samples: [], nextSample: 0,
      heard: [], opened: 0,
      held: { mouse: false, key: false }
    };
    S.items.forEach(function (it) { it.opened = false; it.openedAt = null; });
    $('hudSlot').textContent = W.slotName(slot) + ' · 自习 · 第' + chapter + '章 ' + W.CHAPTERS[chapter - 1].name;
    $('hudSeed').textContent = '种子 ' + G.seed + (G.scale > 1 ? ' · 快速 ×' + G.scale : '');
    $('bookCh').textContent = '第' + chapter + '章\n' + W.CHAPTERS[chapter - 1].name;
    $('bookCh').style.whiteSpace = 'pre-line';
    $('paperText').textContent = '';
    $('paperPage').textContent = '第 1 页';
    S.page = 1; S.pageStart = 0;
    $('bubbles').innerHTML = '';
    setPhone(null);
    $('tired').classList.add('hidden');
    sample();
    requestAnimationFrame(tick);
  }

  function writingNow() {
    return !S.done && !S.reading && (S.held.mouse || S.held.key) && S.stamina > 0;
  }

  function tick(ts) {
    if (!S || S.done) return;
    if (S.last === null) S.last = ts;
    var dtReal = Math.min(0.1, (ts - S.last) / 1000);
    S.last = ts;
    var dt = dtReal * G.scale;
    var D = W.SESSION_SECONDS;
    if (S.t + dt > D) dt = D - S.t;
    step(dt);
    render();
    if (S.t >= D - 1e-9) return endStudy();
    requestAnimationFrame(tick);
  }

  function step(dt) {
    var writing = writingNow();
    if (writing) {
      var spd = TUNE.speedBase + TUNE.speedFocus * S.focus / 100;
      if (S.stamina < 15) spd *= TUNE.tiredSpeedMul;
      S.chars += spd * dt;
      S.writeTime += dt;
      S.stamina -= (TUNE.staminaWriteBase + TUNE.staminaWriteFocus * S.focus / 100) * dt;
      S.focus += TUNE.focusGain * dt;
    } else {
      S.stamina -= TUNE.staminaIdle * dt;
      S.focus -= TUNE.focusIdleLoss * dt;
    }
    S.stamina = clamp(S.stamina, 0, 100);
    S.focus = clamp(S.focus, 0, 100);
    S.focusSum += S.focus * dt; S.focusN += dt;
    S.t += dt;
    S.writing = writing;
    // 干扰出现（按种子生成的时刻）
    while (S.next < S.items.length && S.items[S.next].t <= S.t) spawn(S.items[S.next++]);
    // 干扰消失
    S.live = S.live.filter(function (lv) {
      if (S.t - lv.item.t >= TUNE.bubbleLife) { removeLive(lv); return false; }
      if (S.t - lv.item.t >= TUNE.bubbleLife - 1.2 && lv.el) lv.el.classList.add('fade');
      return true;
    });
    while (S.t >= S.nextSample) sample();
  }

  function sample() {
    S.samples.push({ t: r1(S.nextSample), focus: r1(S.focus), stamina: r1(S.stamina), writing: !!S.writing, chars: Math.floor(S.chars) });
    S.nextSample += TUNE.sampleEvery;
  }

  var BUBBLE_SPOTS = [{ left: 40, top: 26 }, { left: 360, top: 14 }, { left: 700, top: 30 }, { left: 190, top: 150 }];
  function spawn(item) {
    var lv = { item: item, el: null };
    if (item.kind === 'bubble') {
      var used = S.live.filter(function (l) { return l.spot != null; }).map(function (l) { return l.spot; });
      var spot = item.index % BUBBLE_SPOTS.length;
      for (var k = 0; k < BUBBLE_SPOTS.length && used.indexOf(spot) >= 0; k++) spot = (spot + 1) % BUBBLE_SPOTS.length;
      lv.spot = spot;
      var el = document.createElement('div');
      el.className = 'bubble intr live';
      el.style.left = BUBBLE_SPOTS[spot].left + 'px';
      el.style.top = BUBBLE_SPOTS[spot].top + 'px';
      el.innerHTML = '<div class="who">' + esc(item.speaker) + '</div>' + esc(item.opening);
      el.dataset.id = item.id;
      el.onmousedown = function (e) { e.stopPropagation(); };
      el.onclick = function (e) { e.stopPropagation(); openItem(lv); };
      $('bubbles').appendChild(el);
      lv.el = el;
    } else {
      // 手机一次只亮一条：新消息顶掉旧的预览
      S.live.filter(function (l) { return l.item.kind === 'phone'; }).forEach(function (l) { l.gone = true; });
      S.live = S.live.filter(function (l) { return !l.gone; });
      lv.el = $('phoneScreen');
      setPhone(lv);
    }
    S.live.push(lv);
  }

  function setPhone(lv) {
    var ph = $('phone'), scr = $('phoneScreen');
    scr.classList.remove('fade');
    if (!lv) { ph.classList.remove('lit', 'intr', 'live'); scr.innerHTML = ''; ph.onclick = null; ph.dataset.id = ''; return; }
    ph.classList.add('lit', 'intr', 'live');
    ph.dataset.id = lv.item.id;
    scr.innerHTML = '<div class="phone-from">' + esc(lv.item.speaker) + '</div>' + esc(lv.item.opening);
    ph.onmousedown = function (e) { e.stopPropagation(); };
    ph.onclick = function (e) { e.stopPropagation(); openItem(lv); };
  }

  function removeLive(lv) {
    if (lv.item.kind === 'bubble') { if (lv.el && lv.el.parentNode) lv.el.parentNode.removeChild(lv.el); }
    else if ($('phone').dataset.id === lv.item.id) setPhone(null);
  }

  function openItem(lv) {
    if (S.reading || S.done) return;
    var it = lv.item;
    S.live = S.live.filter(function (l) { return l !== lv; });
    removeLive(lv);
    it.opened = true; it.openedAt = r1(S.t);
    S.opened++;
    S.focus = clamp(S.focus - TUNE.focusOpenCost, 0, 100);
    S.held.mouse = false; S.held.key = false;
    S.reading = it;
    if (it.intel) {
      S.heard.push({ intel: it.intel, text: it.text, t: it.openedAt });
      var rec = G.intel[it.intel];
      if (!rec) G.intel[it.intel] = { firstSlot: S.slot, count: 1, text: it.text };
      else rec.count++;
    }
    modal('<div class="m-k">' + esc(it.kind === 'bubble' ? it.speaker + '在说' : '手机 · ' + it.speaker) + '</div>' +
      '<div class="read-slip">' + esc(it.text) + '</div>' +
      '<div class="m-acts"><span class="muted" style="margin-right:auto;font-size:13px;align-self:center">专注 −' + TUNE.focusOpenCost + '　看消息时不写字，时间照走</span><button class="btn btn-ink" id="mOk">收起，接着写</button></div>');
    $('mOk').onclick = function () { closeModal(); S.reading = null; };
  }

  function render() {
    $('hudTime').style.width = (S.t / W.SESSION_SECONDS * 100) + '%';
    $('hudFocus').style.width = S.focus + '%';
    $('hudFocusNum').textContent = Math.round(S.focus);
    $('hudStamina').style.width = S.stamina + '%';
    $('hudStaminaNum').textContent = Math.round(S.stamina);
    var n = Math.floor(S.chars);
    $('hudChars').textContent = n + ' 字';
    if (n !== S.shown) {
      var src = W.NOTES[S.chapter];
      var PAGE = 300;
      if (n - S.pageStart > PAGE) { S.pageStart = n - ((n - S.pageStart) % PAGE); S.page = Math.floor(n / PAGE) + 1; $('paperPage').textContent = '第 ' + S.page + ' 页'; }
      var out = '';
      for (var i = S.pageStart; i < n; i++) out += src.charAt(i % src.length);
      $('paperText').textContent = out;
      S.shown = n;
    }
    $('scene').classList.toggle('writing', !!S.writing);
    $('tired').classList.toggle('hidden', S.stamina > 0);
  }

  function endStudy() {
    S.done = true;
    S.live.forEach(removeLive); S.live = [];
    if (S.reading) { closeModal(); S.reading = null; }
    sample();
    var chars = Math.floor(S.chars);
    var m0 = G.mastery[S.chapter];
    var gain = chars / TUNE.charsPerPoint * (1 - m0 / TUNE.masteryCap);
    G.mastery[S.chapter] = Math.min(100, m0 + gain);
    G.stamina = S.stamina;
    var D = W.SESSION_SECONDS;
    var rec = {
      slot: S.slot, slotName: W.slotName(S.slot), chapter: S.chapter,
      sessionSeconds: D, timeScale: G.scale,
      chars: chars, writeSeconds: r1(S.writeTime),
      charsPerMinute: r1(chars / (D / 60)),
      masteryBefore: r1(m0), masteryAfter: r1(G.mastery[S.chapter]),
      focusStart: r1(S.focusStart), focusEnd: r1(S.focus), focusMean: r1(S.focusSum / Math.max(1e-9, S.focusN)),
      staminaStart: r1(S.staminaStart), staminaEnd: r1(S.stamina),
      sampleEvery: TUNE.sampleEvery,
      focusCurve: S.samples,
      interruptions: S.items.map(logItem),
      heard: S.heard
    };
    G.sessions.push(rec);
    S.items.forEach(function (it) { G.allInterruptions.push(logItem(it)); });
    G.done[S.slot] = { text: '第' + S.chapter + '章 · ' + chars + ' 字' };
    hideAll();
    $('week').classList.remove('hidden');
    renderGrid(); renderSide();

    var heardLine;
    if (!S.opened) heardLine = '<div class="heard-line muted">这一场没有点开任何消息。</div>';
    else if (!S.heard.length) heardLine = '<div class="heard-line muted">点开了 ' + S.opened + ' 条，都是闲聊。</div>';
    else heardLine = S.heard.map(function (h) { return '<div class="heard-line">“' + esc(h.text) + '”</div>'; }).join('') +
      (S.opened > S.heard.length ? '<div class="heard-line muted" style="font-size:13px">另有 ' + (S.opened - S.heard.length) + ' 条是闲聊。</div>' : '');
    var html = '<h2 class="m-t">自习结束 · 第' + S.chapter + '章 ' + W.CHAPTERS[S.chapter - 1].name + '</h2>' +
      '<div class="kv" style="margin-top:14px">' +
      '<div>学习效率</div><div>' + rec.charsPerMinute + ' 字 / 分钟（写字时间 ' + Math.round(S.writeTime / D * 100) + '%，平均专注 ' + Math.round(rec.focusMean) + '）</div>' +
      '<div>写了</div><div>' + chars + ' 字</div>' +
      '<div>第' + S.chapter + '章掌握度</div><div>' + Math.round(m0) + ' → ' + Math.round(G.mastery[S.chapter]) + '（+' + Math.round(G.mastery[S.chapter] - m0) + '）</div>' +
      '<div>体力</div><div>' + Math.round(S.staminaStart) + ' → ' + Math.round(S.stamina) + '</div>' +
      '<div>专注</div><div>' + Math.round(S.focusStart) + ' → ' + Math.round(S.focus) + '</div>' +
      '<div>干扰</div><div>出现 ' + S.items.length + ' 次，点开 ' + S.opened + ' 次</div>' +
      '</div>' + spark(S.samples, S.items) +
      '<div class="heard"><div class="heard-h">听到的消息</div>' + heardLine + '</div>';
    finishSlot(W.slotName(S.slot) + ' · 自习简报', [], html);
  }

  function logItem(it) {
    return {
      id: it.id, slot: it.slot, slotName: W.slotName(it.slot), index: it.index,
      t: it.t, frac: it.frac, kind: it.kind, category: it.category, intel: it.intel,
      speaker: it.speaker, opening: it.opening, text: it.text,
      opened: !!it.opened, openedAt: it.openedAt
    };
  }

  // 专注曲线小图：横轴时间，竖线标出干扰（实线 = 点开，虚线 = 没点）
  function spark(samples, items) {
    var w = 690, h = 70, D = W.SESSION_SECONDS;
    var pts = samples.map(function (s) { return (s.t / D * w).toFixed(1) + ',' + (h - s.focus / 100 * h).toFixed(1); }).join(' ');
    var marks = items.map(function (it) {
      var x = (it.t / D * w).toFixed(1);
      return '<line x1="' + x + '" y1="0" x2="' + x + '" y2="' + h + '" stroke="' + (it.opened ? '#B3261E' : '#CBC2AE') + '" stroke-width="1" ' + (it.opened ? '' : 'stroke-dasharray="3 3"') + '/>';
    }).join('');
    return '<svg class="spark" width="' + w + '" height="' + (h + 16) + '" viewBox="0 0 ' + w + ' ' + (h + 16) + '">' +
      '<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="none" stroke="#CBC2AE"/>' + marks +
      '<polyline points="' + pts + '" fill="none" stroke="#22355B" stroke-width="1.5"/>' +
      '<text x="0" y="' + (h + 13) + '" font-size="11" fill="#524C42">专注曲线（红线：点开的干扰；虚线：没点的）</text></svg>';
  }

  // ───────── 周五小测 ─────────
  function showQuiz() {
    var ch = G.world.quizChapter;
    var m = G.mastery[ch];
    var score = Math.round(m);   // 小测成绩 = 被考那一章的掌握度，四舍五入，不加随机数
    G.quiz = { slot: W.QUIZ_SLOT, chapter: ch, chapterName: W.CHAPTERS[ch - 1].name, mastery: r1(m), score: score };
    G.done[W.QUIZ_SLOT] = { text: '小测 ' + score + ' 分' };
    G.cur = W.QUIZ_SLOT + 1;
    G.finishedAt = new Date().toISOString();
    hideAll();
    $('week').classList.remove('hidden');
    renderGrid(); renderSide();
    $('goBtn').disabled = true; $('goBtn').textContent = '这一周结束了'; $('nextHint').textContent = '';

    var known = !!(G.intel.quizExists || G.intel.quizChapter);
    var intro = known ? '周五上午的高数，果然是随堂小测。' : '周五上午的高数，老师一进门就发卷子：随堂小测。';
    var intelRows = W.INTEL_TYPES.map(function (k) {
      var it = G.intel[k];
      return '<tr><td>' + W.INTEL_LABEL[k] + '</td><td>' + (it ? W.slotName(it.firstSlot) + '第一次听到' + (it.count > 1 ? '，共听到 ' + it.count + ' 次' : '') : '<span class="muted">没听到</span>') + '</td></tr>';
    }).join('');
    var opened = G.allInterruptions.filter(function (x) { return x.opened; }).length;
    var mastRows = W.CHAPTERS.map(function (c) { return '<td' + (c.n === ch ? ' style="color:#B3261E"' : '') + '>' + Math.round(G.mastery[c.n]) + '</td>'; }).join('');
    var html = '<div class="m-k">周五上午 · 小测简报</div><h2 class="m-t">' + intro + '</h2>' +
      '<div style="display:flex;gap:30px;align-items:flex-end;margin:16px 0 8px"><div class="big-score">' + score + '<small>/ 100</small></div>' +
      '<div class="m-body">考的是第' + ch + '章 ' + W.CHAPTERS[ch - 1].name + '。<br>成绩 = 这一章的掌握度（' + r1(m) + '）四舍五入。</div></div>' +
      '<table class="sum"><tr><th>各章掌握度</th>' + W.CHAPTERS.map(function (c) { return '<th>第' + c.n + '章</th>'; }).join('') + '</tr><tr><td></td>' + mastRows + '</tr></table>' +
      '<div class="heard"><div class="heard-h">这一周拿到的情报</div><table class="sum">' + intelRows + '</table></div>' +
      '<div class="m-body" style="margin-top:10px"><p>这一周自习 ' + G.sessions.length + ' 场，遇到干扰 ' + G.allInterruptions.length + ' 次，点开 ' + opened + ' 次。' +
      (G.absences.length ? '缺勤 ' + G.absences.length + ' 次（' + G.absences.map(function (a) { return a.slotName + a.course; }).join('、') + '），平时分 −' + (TUNE.absencePenalty * G.absences.length) + '（不计入小测）。' : '没有缺勤记录。') + '</p></div>' +
      '<div class="m-acts"><button class="btn" id="mAgain">同一种子再玩一遍</button><button class="btn" id="mClose">看周历</button><button class="btn btn-ink" id="mExport">导出记录（JSON）</button></div>';
    modal(html, 'wide');
    $('mExport').onclick = exportLog;
    $('mClose').onclick = closeModal;
    $('mAgain').onclick = function () { closeModal(); newWeek(G.seed, G.scale); };
  }

  // ───────── 记录 ─────────
  function scheduleSnapshot() {
    var out = [];
    for (var s = 0; s <= W.QUIZ_SLOT; s++) {
      var c = W.COURSES[s];
      out.push({
        slot: s, slotName: W.slotName(s),
        course: c ? c.name : null,
        skipped: !!G.skipped[s],
        activity: s === W.QUIZ_SLOT ? 'quiz' : (activity(s) || null),
        chapter: G.chapterOf[s] || null
      });
    }
    return out;
  }

  function buildLog() {
    return {
      format: 'ua-study-focus-log/1',
      seed: G.seed,
      timeScale: G.scale,
      sessionSeconds: W.SESSION_SECONDS,
      startedAt: G.startedAt,
      exportedAt: new Date().toISOString(),
      finished: !!G.quiz,
      tuning: TUNE,
      world: { quizChapter: G.world.quizChapter, rollCallSlot: G.world.rollCallSlot, rollCallSlotName: W.slotName(G.world.rollCallSlot) },
      schedule: scheduleSnapshot(),
      planSnapshots: G.planSnapshots,
      interruptions: G.allInterruptions,
      sessions: G.sessions,
      intel: W.INTEL_TYPES.map(function (k) {
        var it = G.intel[k];
        return { type: k, label: W.INTEL_LABEL[k], heard: !!it, firstSlot: it ? it.firstSlot : null, firstSlotName: it ? W.slotName(it.firstSlot) : null, count: it ? it.count : 0 };
      }),
      absences: G.absences,
      finalStamina: r1(G.stamina),
      finalMastery: G.mastery,
      quiz: G.quiz || null
    };
  }

  function exportLog() {
    var data = JSON.stringify(buildLog(), null, 2);
    var blob = new Blob([data], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'study-focus-seed' + G.seed + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ───────── 弹层 / 输入 ─────────
  function modal(html, cls) {
    $('modalBox').className = 'modal-box' + (cls ? ' ' + cls : '');
    $('modalBox').innerHTML = html;
    $('modal').classList.remove('hidden');
  }
  function closeModal() { $('modal').classList.add('hidden'); }
  function hideAll() { ['start', 'week', 'desk'].forEach(function (id) { $(id).classList.add('hidden'); }); }

  $('scene').addEventListener('mousedown', function (e) { if (S && !S.done && e.button === 0) { S.held.mouse = true; e.preventDefault(); } });
  window.addEventListener('mouseup', function () { if (S) S.held.mouse = false; });
  $('scene').addEventListener('touchstart', function (e) { if (S && !S.done) { S.held.mouse = true; e.preventDefault(); } }, { passive: false });
  window.addEventListener('touchend', function () { if (S) S.held.mouse = false; });
  window.addEventListener('keydown', function (e) {
    if (e.code !== 'Space' || !S || S.done || $('desk').classList.contains('hidden')) return;
    e.preventDefault();
    if (!S.reading) S.held.key = true;
  });
  window.addEventListener('keyup', function (e) { if (e.code === 'Space' && S) S.held.key = false; });
  window.addEventListener('blur', function () { if (S) { S.held.mouse = false; S.held.key = false; } });
  $('exportBtn1').onclick = exportLog;

  // 给自动化测试读状态用（不影响玩法）
  window.UAProto = { get G() { return G; }, get S() { return S; }, buildLog: function () { return buildLog(); }, TUNE: TUNE };

  fit();
  drawDesk();
  initStart();
})();
