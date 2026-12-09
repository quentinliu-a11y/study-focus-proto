/*
 * game.js — 周历、自习小游戏、认真学、简报、记录导出。
 * 所有“世界里会发生什么”（干扰时刻与内容、小测章节和节、点名）都来自 world.js 的种子生成；
 * 这里只处理玩家的操作和数值。数值都集中在 TUNE 里，README 里有解释。
 */
(function () {
  'use strict';
  var W = window.UAWorld;

  // ───────── 数值 ─────────
  var TUNE = {
    focusStart: 35,          // 每场自习的起始专注
    focusPlayBonus: 20,      // 上一次安排是“出去玩”：下一场普通自习起始专注加这么多
    focusTiredPenalty: 15,   // 开场体力 < 30：起始专注减这么多
    focusGain: 3,            // 写字时每秒 +（不受打扰一直写，约 22 秒从 35 升到 100）
    focusIdleLoss: 0.8,      // 停笔（看消息）时每秒 −
    focusOpenCost: 12,       // 点开一次干扰，专注立刻 −（第一轮 18）
    // 学习效率（第三轮）：eff = √(max(专注,10)/50) × √(max(体力,10)/50) × √(max(100−压力,10)/50)，三项都是 50 时 eff = 1
    effRef: 50,              // 每一项除以 50
    effFloor: 10,            // 每一项的下限（压力那一项是 100−压力 不低于 10）：效率最低约 0.09
    effExp: 0.5,             // 三项共用的指数（开根号）
    speedEff: 7.5,           // 普通自习写字速度（字/秒）= speedEff × eff，每一帧用当时的数值算；= 第二轮专注 50 时的速度
    speedBase: 3,            // 第二轮的写字速度 speedBase + speedFocus × 专注/100。第三轮普通自习不再用，
    speedFocus: 9,           //   只留给认真学当基准（“同一时长普通自习、全程专注 100”= (3 + 9) × 36 字）
    staminaWriteBase: 0.2,   // 写字时体力每秒 −（base + focus × 专注/100）
    staminaWriteFocus: 0.4,
    staminaIdle: 0.08,       // 停笔、看消息时体力每秒 −
    charsPerPoint: 13,       // 掌握度增量 = 字数 / 13 × (1 − 当前掌握度/120)
    masteryCap: 120,
    lectureGain: 14,         // 上高数课：这节课讲的那一章 +14（第一轮 +6）
    staminaStart: 80,
    staminaCourse: 12,       // 上一节课 −12
    staminaRest: 15,         // 休息格 +15（第一轮 +30）
    staminaPlay: 6,          // 出去玩 +6（第一轮 +12）
    staminaSleep: 25,        // 睡一晚 +25
    absencePenalty: 5,       // 点名那节课不在：平时分 −5（不进小测成绩）
    bubbleLifeReal: 3.5,     // 气泡 / 亮屏停留的现实秒数（不随 ?fast 缩短）
    sampleEvery: 0.5,        // 专注曲线采样间隔（游戏秒）
    // 认真学：以“同一时长的普通自习、全程专注 100”为基准
    deepGainMul: 1.5,        // 写的字数（也就是掌握度增长）× 1.5
    deepStaminaMul: 2,       // 体力消耗 × 2
    deepSectionMul: 1.3,     // 听说“只考某一节”后选这一节：掌握度增长再 × 1.3
    deepAnimReal: 1.6,       // 画面上纸写满的现实秒数（?fast 下按倍率缩短）
    sheetBonus: 8,           // 手写公式纸：抄的正好是被考那一章时，小测 +8
    sheetStamina: 4,         // 抄公式纸 −4 体力
    // 压力 0–100（第三轮）。翘课没被点名抓到压力不变
    stressStart: 30,         // 开局
    stressCourse: 2,         // 上一节课 +2
    stressStudy: 4,          // 一场普通自习 +4（结束时结算）
    stressDeep: 8,           // 一场认真学 +8
    stressSheet: 2,          // 抄公式纸 +2
    stressCaught: 6,         // 翘课被点名抓到 +6
    stressRest: -3,          // 休息 −3
    stressPlay: -12,         // 出去玩 −12
    stressSleep: -5,         // 睡一晚 −5
    focusQuiet: 70,          // 专注 ≥ 70：远处同学的轮廓变淡（代替“环境声变小”，本轮没有音频）
    quizCoefKnown: 1.15,     // 小测成绩 = 被考那一章的掌握度 × 系数：听到过考哪一章 ×1.15
    quizCoefUnknown: 0.9,    //                                     没听到 ×0.9
    // 干扰里的消息（传给 world.js 生成，同种子同数值结果完全一样）
    quizWeightByDay: [0.10, 0.20, 0.35, 0.50],   // 每条打断是小测消息（考哪章 / 只考哪一节 / 公式纸）的概率：周一、周二、周三、周四
    rollCallChance: 0.10     // 后面还有点名课时，每条打断是点名消息的概率（点名课前一格另有必出的一条）
  };

  // ───────── 参数 ─────────
  var params = new URLSearchParams(location.search);
  var $ = function (id) { return document.getElementById(id); };
  var G = null;           // 当前这一周
  var S = null;           // 当前这一场自习
  var now = function () { return (window.performance && performance.now) ? performance.now() : Date.now(); };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function r1(v) { return Math.round(v * 10) / 10; }
  function r2(v) { return Math.round(v * 100) / 100; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  // ?fast= 只给自动化测试用：1 = ×5，2 = ×15；不写 = 现实时间
  function fastScale(v) { return v === '2' ? 15 : (v === '1' || v === 'true') ? 5 : 1; }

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
    var heads = [[90, 96], [250, 100], [640, 98], [820, 94], [990, 100]];
    s += '<g class="classmates">';
    heads.forEach(function (p, i) {
      var col = ['#8C8577', '#7D8B9A', '#9A8A78', '#6F7F91', '#857C70'][i];
      s += '<path d="M' + (p[0] - 38) + ' 130 Q' + (p[0] - 36) + ' ' + (p[1] + 6) + ' ' + p[0] + ' ' + (p[1] + 4) + ' Q' + (p[0] + 36) + ' ' + (p[1] + 6) + ' ' + (p[0] + 38) + ' 130 Z" fill="' + col + '"/>';
      s += '<circle cx="' + p[0] + '" cy="' + (p[1] - 12) + '" r="17" fill="#3A3530"/>';
    });
    s += '</g>';
    s += '<rect x="0" y="130" width="1100" height="494" fill="#C9B79C"/>';
    s += '<rect x="0" y="130" width="1100" height="6" fill="#B4A285"/>';
    for (var i = 0; i < 6; i++) s += '<rect x="0" y="' + (190 + i * 78) + '" width="1100" height="1" fill="#BDAA8C"/>';
    $('deskSvg').innerHTML = s;

    var f = '';
    f += '<g transform="translate(-60,70)">';
    f += '<path d="M-60 624 L-60 560 Q-40 470 90 452 L250 452 Q350 466 372 560 L380 624 Z" fill="' + FIG.shirt + '"/>';
    f += '<path d="M250 452 Q350 466 372 560 L380 624 L330 624 Q320 530 250 480 Z" fill="' + FIG.shirtDark + '"/>';
    f += '<rect x="140" y="420" width="56" height="46" fill="#DCC9AF"/>';
    f += '<circle cx="168" cy="372" r="86" fill="' + FIG.hair + '"/>';
    f += '<ellipse cx="86" cy="392" rx="12" ry="20" fill="#DCC9AF"/>';
    f += '</g>';
    f += '<g class="pen"><path d="M760 624 L690 520 Q676 500 690 490 L716 480 L800 600 L812 624 Z" fill="' + FIG.shirt + '"/>';
    f += '<circle cx="690" cy="488" r="17" fill="' + FIG.skin + '"/>';
    f += '<rect x="676" y="436" width="5" height="54" fill="#22355B" transform="rotate(-22 678 490)"/></g>';
    $('fgSvg').innerHTML = f;
  }

  // ───────── 开始 ─────────
  function initStart() {
    $('seedInput').value = params.get('seed') || '1209';
    $('startBtn').onclick = function () {
      var seed = $('seedInput').value.trim() || '1209';
      newWeek(seed, fastScale(params.get('fast')));
    };
  }

  function newWeek(seed, scale) {
    var world = W.generateWorld(seed, { quizWeightByDay: TUNE.quizWeightByDay, rollCallChance: TUNE.rollCallChance });
    G = {
      seed: seed, scale: scale, world: world,
      cur: 0,
      plan: {},          // slot → 'study' | 'deep' | 'sheet' | 'rest' | 'play'（空格，或翘掉的课）
      skipped: {},       // slot → true（翘课）
      done: {},          // slot → 实际发生了什么（用于周历显示）
      chapterOf: {},     // slot → 自习 / 认真学 / 抄公式纸的章
      sectionOf: {},     // slot → 认真学选的节（只有听说“只考某一节”之后才可能有）
      stamina: TUNE.staminaStart,
      stress: TUNE.stressStart,
      mastery: JSON.parse(JSON.stringify(W.START_MASTERY)),
      playBonus: 0,
      intel: {},         // key（quizChapter / quizSection / formulaSheet / rollCall:<slot>）→ { firstSlot, count, text }
      deep: { unlocked: false, unlockedBy: null, firstShownSlot: null, firstPlannedSlot: null, firstChosenSlot: null },
      sheet: null,       // { slot, chapter }
      absences: [],
      sessions: [],
      lectures: [],      // 上过的高数课：{ slot, chapter, before, after }
      allInterruptions: [],
      planSnapshots: [],
      startedAt: new Date().toISOString(),
      t0: now()
    };
    $('start').classList.add('hidden');
    showWeek();
  }

  // ───────── 情报 ─────────
  function intelKey(it) { return it.intel === 'rollCall' ? 'rollCall:' + it.rollCallSlot : it.intel; }
  function intelKeys() {
    return ['quizChapter', 'quizSection', 'formulaSheet'].concat(G.world.rollCallSlots.map(function (s) { return 'rollCall:' + s; }));
  }
  function intelLabel(key) {
    if (key.indexOf('rollCall:') === 0) { var s = +key.split(':')[1]; return W.slotName(s) + W.COURSES[s].name + '会点名'; }
    return W.INTEL_LABEL[key];
  }
  function knowsChapter() { return !!(G.intel.quizChapter || G.intel.quizSection); }

  // ───────── 周历 ─────────
  function isCourse(slot) { return !!W.COURSES[slot]; }
  function activity(slot) {
    if (isCourse(slot) && !G.skipped[slot]) return 'course';
    return G.plan[slot] || null;
  }
  var ACT_NAME = { study: '自习', deep: '认真学', sheet: '抄公式纸', rest: '休息', play: '出去玩' };

  function showWeek() {
    hideAll();
    $('week').classList.remove('hidden');
    $('weekSeed').textContent = '种子 ' + G.seed + (G.scale > 1 ? ' · 快速 ×' + G.scale : '');
    renderGrid();
    renderSide();
  }

  function availableActs() {
    var a = ['study'];
    if (G.deep.unlocked) a.push('deep');
    if (G.intel.formulaSheet && !G.sheet) a.push('sheet');
    return a.concat(['rest', 'play']);
  }

  function renderGrid() {
    if (G.deep.unlocked && G.deep.firstShownSlot === null && G.cur <= W.LAST_PLAYABLE) G.deep.firstShownSlot = G.cur;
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
        var slot = +b.dataset.slot, act = b.dataset.act;
        G.plan[slot] = G.plan[slot] === act ? null : act;
        if (G.plan[slot] === 'sheet') {   // 公式纸只用抄一次
          Object.keys(G.plan).forEach(function (k) { if (+k !== slot && G.plan[k] === 'sheet') G.plan[k] = null; });
        }
        if (G.plan[slot] === 'deep' && G.deep.firstPlannedSlot === null) G.deep.firstPlannedSlot = slot;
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
    } else if (G.cur > W.QUIZ_SLOT) {
      return;
    } else {
      var label = a === 'course' ? W.COURSES[G.cur].name : a ? ACT_NAME[a] : '';
      $('nextHint').textContent = a ? '接下来：' + name + ' · ' + label + '。之后的空格随时可以改。' : name + '还没安排：点格子里的选项。';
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
      var w = G.world;
      if (G.intel.quizSection) inner += '<div class="cell-sub">听说有随堂小测，只考第 ' + w.quizChapter + ' 章第 ' + w.quizSection + ' 节</div>';
      else if (G.intel.quizChapter) inner += '<div class="cell-sub">听说有随堂小测，考第 ' + w.quizChapter + ' 章</div>';
      if (G.intel.formulaSheet) inner += '<div class="cell-sub">' + (G.sheet ? '公式纸抄好了（第 ' + G.sheet.chapter + ' 章）' : '听说可以带一张手写公式纸') + '</div>';
    } else if (c) {
      inner += '<div class="cell-name' + (G.skipped[slot] ? ' skip' : '') + '">' + c.name + '</div>';
      if (c.lecture) inner += '<div class="cell-sub">讲第 ' + c.lecture + ' 章</div>';
      if (G.intel['rollCall:' + slot]) inner += '<div class="cell-sub red">听说要点名</div>';
      inner += '<button class="skip-link" data-skip="' + slot + '">' + (G.skipped[slot] ? '还是去上' : '翘课') + '</button>';
      if (G.skipped[slot]) inner += actButtons(slot);
    } else {
      inner += actButtons(slot);
    }
    return '<td class="' + cls.join(' ') + '">' + inner + '</td>';
  }

  function actButtons(slot) {
    var h = '<div class="cell-acts">';
    availableActs().forEach(function (a) {
      h += '<button class="act ' + a + (G.plan[slot] === a ? ' on' : '') + '" data-slot="' + slot + '" data-act="' + a + '">' + ACT_NAME[a] + '</button>';
    });
    return h + '</div>';
  }

  function renderSide() {
    $('sideFig').innerHTML = figureFront(140);
    $('wStamina').style.width = clamp(G.stamina, 0, 100) + '%';
    $('wStaminaNum').textContent = Math.round(G.stamina) + ' / 100';
    $('wStress').style.width = clamp(G.stress, 0, 100) + '%';
    $('wStressNum').textContent = Math.round(G.stress) + ' / 100';
    var m = '';
    W.CHAPTERS.forEach(function (ch) {
      m += '<div class="ch-row"><span>第' + ch.n + '章 ' + ch.name + '</span><div class="meter"><div class="meter-fill blue" style="width:' + clamp(G.mastery[ch.n], 0, 100) + '%"></div></div><b>' + Math.round(G.mastery[ch.n]) + '</b></div>';
    });
    $('wMastery').innerHTML = m;
    var keys = intelKeys().filter(function (k) { return G.intel[k]; });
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
    if (a === 'study') return pickChapter(slot, 'study');
    if (a === 'deep') return pickChapter(slot, 'deep');
    if (a === 'sheet') return pickChapter(slot, 'sheet');
    var lines = [], red = false, cellText = '';
    if (a === 'course') {
      var c = W.COURSES[slot];
      var s0 = G.stamina;
      G.stamina = clamp(G.stamina - TUNE.staminaCourse, 0, 100);
      lines.push('你去上了' + c.name + '。体力 ' + Math.round(s0) + ' → ' + Math.round(G.stamina) + '。' + addStress(TUNE.stressCourse));
      cellText = '已上';
      if (c.lecture) {
        var m0 = G.mastery[c.lecture];
        G.mastery[c.lecture] = Math.min(100, m0 + TUNE.lectureGain);
        G.lectures.push({ slot: slot, slotName: W.slotName(slot), chapter: c.lecture, before: r1(m0), after: r1(G.mastery[c.lecture]) });
        lines.push('这节课讲第 ' + c.lecture + ' 章，掌握度 ' + Math.round(m0) + ' → ' + Math.round(G.mastery[c.lecture]) + '。');
      }
      if (isRollCall(slot)) { lines.push('老师点了名。你在。'); cellText = '已上 · 点名了，你在'; }
    } else {
      skipLines(slot, lines);
      if (G.done[slot]) { red = G.done[slot].red; cellText = G.done[slot].text; }
      var s1 = G.stamina;
      if (a === 'rest') {
        G.stamina = clamp(G.stamina + TUNE.staminaRest, 0, 100);
        lines.push('休息了一阵。体力 ' + Math.round(s1) + ' → ' + Math.round(G.stamina) + '。' + addStress(TUNE.stressRest));
        cellText = (cellText ? cellText + ' · ' : '') + '休息';
      } else if (a === 'play') {
        G.stamina = clamp(G.stamina + TUNE.staminaPlay, 0, 100);
        G.playBonus = TUNE.focusPlayBonus;
        lines.push('出去走了走，在镜湖边坐了一会儿。体力 ' + Math.round(s1) + ' → ' + Math.round(G.stamina) + '。' + addStress(TUNE.stressPlay) + '下一场普通自习开头专注 +' + TUNE.focusPlayBonus + '。');
        cellText = (cellText ? cellText + ' · ' : '') + '出去玩';
      }
    }
    G.done[slot] = { text: cellText, red: red };
    finishSlot(W.slotName(slot), lines);
  }

  function isRollCall(slot) { return G.world.rollCallSlots.indexOf(slot) >= 0; }

  // 翘了课的格子：先交代点名的后果（写进 G.done[slot]，由调用方接着往后补）
  function skipLines(slot, lines) {
    if (!isCourse(slot)) return;
    var name = W.COURSES[slot].name;
    if (isRollCall(slot)) {
      G.absences.push({ slot: slot, slotName: W.slotName(slot), course: name });
      lines.push('你没去' + name + '。后来听说这节课点名了，记缺勤一次（平时分 −' + TUNE.absencePenalty + '）。' + addStress(TUNE.stressCaught));
      G.done[slot] = { text: '翘了 · 点名了，记缺勤', red: true };
    } else {
      lines.push('你没去' + name + '。这节课没有点名。');
      G.done[slot] = { text: '翘了 · 没点名', red: false };
    }
  }

  function finishSlot(title, lines, extraHtml) {
    var slot = G.cur;
    if (slot % 3 === 2) {
      var s0 = G.stamina;
      G.stamina = clamp(G.stamina + TUNE.staminaSleep, 0, 100);
      lines.push('睡了一晚。体力 ' + Math.round(s0) + ' → ' + Math.round(G.stamina) + '。' + addStress(TUNE.stressSleep));
    }
    G.cur++;
    hideAll();
    $('week').classList.remove('hidden');
    renderGrid(); renderSide();
    modal('<div class="m-k">' + esc(title) + '</div>' + (extraHtml || '') +
      (lines.length ? '<div class="m-body" style="margin-top:10px">' + lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') + '</div>' : '') +
      '<div class="m-acts"><button class="btn btn-ink" id="mOk">回到周历</button></div>', extraHtml ? 'wide' : '');
    $('mOk').onclick = function () { closeModal(); showWeek(); };
  }

  // ───────── 选章（自习 / 认真学 / 抄公式纸） ─────────
  // 学习效率的一项：(max(x, 10) / 50) ^ 0.5
  function effTerm(x) { return Math.pow(Math.max(x, TUNE.effFloor) / TUNE.effRef, TUNE.effExp); }
  function eff(focus, stamina, stress) { return effTerm(focus) * effTerm(stamina) * effTerm(100 - stress); }
  // 改压力，返回一句“压力 a → b。”（和体力的写法一样）
  function addStress(d) {
    var s0 = G.stress;
    G.stress = clamp(G.stress + d, 0, 100);
    return '压力 ' + Math.round(s0) + ' → ' + Math.round(G.stress) + '。';
  }

  function deepCost() { return TUNE.deepStaminaMul * (TUNE.staminaWriteBase + TUNE.staminaWriteFocus) * W.SESSION_SECONDS; }

  function pickChapter(slot, mode) {
    var title = { study: '翻开教科书，这一场看哪一章？', deep: '把手机扣过去，认真学哪一章？', sheet: '公式纸抄哪一章？' }[mode];
    var h = '<div class="m-k">' + W.slotName(slot) + ' · ' + ACT_NAME[mode] + '</div><h2 class="m-t">' + title + '</h2>';
    if (mode === 'deep') {
      var cost = deepCost();
      h += '<div class="m-body" style="margin-top:8px">这一格没有任何干扰，也听不到任何消息。体力约 −' + Math.round(cost) + '（现在 ' + Math.round(G.stamina) + '）' +
        (G.stamina < cost ? '：<span style="color:#B3261E">体力不够，只能学到一部分。</span>' : '。') + '</div>';
    }
    if (mode === 'sheet') h += '<div class="m-body" style="margin-top:8px">A4 一面，自己手抄。体力 −' + TUNE.sheetStamina + '。</div>';
    h += '<div class="chapters">';
    if (mode === 'deep' && G.intel.quizSection) {
      var w = G.world;
      h += '<button class="chapter-btn" data-ch="' + w.quizChapter + '" data-sec="' + w.quizSection + '"><span>第' + w.quizChapter + '章 §' + w.quizSection + '</span><span>' + W.SECTIONS[w.quizChapter][w.quizSection - 1] + '（听说只考这一节）</span><div class="meter"><div class="meter-fill blue" style="width:' + clamp(G.mastery[w.quizChapter], 0, 100) + '%"></div></div><span>' + Math.round(G.mastery[w.quizChapter]) + '</span></button>';
    }
    W.CHAPTERS.forEach(function (ch) {
      h += '<button class="chapter-btn" data-ch="' + ch.n + '"><span>第' + ch.n + '章</span><span>' + ch.name + '</span><div class="meter"><div class="meter-fill blue" style="width:' + clamp(G.mastery[ch.n], 0, 100) + '%"></div></div><span>' + Math.round(G.mastery[ch.n]) + '</span></button>';
    });
    h += '</div><div class="m-acts"><button class="btn" id="mBack">先不了，回周历</button></div>';
    modal(h);
    Array.prototype.forEach.call(document.querySelectorAll('.chapter-btn'), function (b) {
      b.onclick = function () {
        closeModal();
        var ch = +b.dataset.ch, sec = b.dataset.sec ? +b.dataset.sec : null;
        if (mode === 'study') startStudy(slot, ch);
        else if (mode === 'deep') startDeep(slot, ch, sec);
        else doSheet(slot, ch);
      };
    });
    $('mBack').onclick = function () { closeModal(); G.planSnapshots.pop(); showWeek(); };
  }

  // ───────── 抄公式纸 ─────────
  function doSheet(slot, chapter) {
    var lines = [];
    skipLines(slot, lines);
    var prefix = G.done[slot] ? G.done[slot].text + ' · ' : '', red = G.done[slot] ? G.done[slot].red : false;
    var s0 = G.stamina;
    G.stamina = clamp(G.stamina - TUNE.sheetStamina, 0, 100);
    G.sheet = { slot: slot, slotName: W.slotName(slot), chapter: chapter };
    G.chapterOf[slot] = chapter;
    Object.keys(G.plan).forEach(function (k) { if (+k > slot && G.plan[k] === 'sheet') G.plan[k] = null; });
    lines.push('你把第 ' + chapter + ' 章' + W.CHAPTERS[chapter - 1].name + '的公式和几道例题的关键步骤抄在一张 A4 纸上，折好夹进教科书。体力 ' + Math.round(s0) + ' → ' + Math.round(G.stamina) + '。' + addStress(TUNE.stressSheet));
    G.done[slot] = { text: prefix + '公式纸 · 第' + chapter + '章', red: red };
    finishSlot(W.slotName(slot) + ' · 抄公式纸', lines);
  }

  // ───────── 普通自习：桌面 ─────────
  function showDesk(slot, label, chapter) {
    hideAll();
    $('desk').classList.remove('hidden');
    $('hudSlot').textContent = W.slotName(slot) + ' · ' + label + ' · 第' + chapter + '章 ' + W.CHAPTERS[chapter - 1].name;
    $('hudSeed').textContent = '种子 ' + G.seed + (G.scale > 1 ? ' · 快速 ×' + G.scale : '');
    $('bookCh').textContent = '第' + chapter + '章\n' + W.CHAPTERS[chapter - 1].name;
    $('bookCh').style.whiteSpace = 'pre-line';
    $('paperText').textContent = '';
    $('paperPage').textContent = '第 1 页';
    $('bubbles').innerHTML = '';
    setPhone(null);
    $('phone').classList.remove('down');
    $('tired').classList.add('hidden');
  }

  function startStudy(slot, chapter) {
    var pre = [];
    skipLines(slot, pre);
    showDesk(slot, '自习', chapter);
    $('scene').classList.remove('deep');
    $('deskHint').textContent = '纸上会自己写下去 · 点气泡或手机可以看消息（会分心）';
    G.chapterOf[slot] = chapter;
    var f0 = TUNE.focusStart + G.playBonus - (G.stamina < 30 ? TUNE.focusTiredPenalty : 0);
    G.playBonus = 0;
    S = {
      mode: 'normal', slot: slot, chapter: chapter, preLines: pre,
      t: 0, last: null, done: false, realStart: now(),
      focus: clamp(f0, 0, 100), focusStart: clamp(f0, 0, 100),
      stamina: G.stamina, staminaStart: G.stamina,
      stress: G.stress, stressStart: G.stress,
      effStart: 0, effSum: 0, effN: 0,
      chars: 0, shown: 0, writeTime: 0, focusSum: 0, focusN: 0,
      masteryBefore: G.mastery[chapter],
      items: G.world.interruptions[slot].map(function (it) { return Object.assign({}, it); }),
      next: 0, live: [],
      reading: null,
      samples: [], nextSample: 0,
      heard: [], opened: 0, quietSeconds: 0,
      page: 1, pageStart: 0
    };
    S.effStart = eff(S.focus, S.stamina, S.stress);
    paintFocus(S.focus);
    S.items.forEach(function (it) { it.opened = false; it.openedAt = null; it.visibleRealSeconds = null; });
    sample();
    requestAnimationFrame(tick);
  }

  // 写字是自动的：只要没在看消息、还有体力，就在写
  function writingNow() { return !S.done && !S.reading && S.stamina > 0; }

  function tick(ts) {
    if (!S || S.done || S.mode !== 'normal') return;
    if (S.last === null) S.last = ts;
    var dtReal = Math.min(0.1, (ts - S.last) / 1000);
    S.last = ts;
    var dt = dtReal * G.scale;
    var D = W.SESSION_SECONDS;
    if (S.t + dt > D) dt = D - S.t;
    step(dt, dtReal);
    render();
    if (S.t >= D - 1e-9) return endStudy();
    requestAnimationFrame(tick);
  }

  function step(dt, dtReal) {
    var writing = writingNow();
    if (writing) {
      var spd = TUNE.speedEff * eff(S.focus, S.stamina, S.stress);   // 体力到 0 时 writingNow() 为假，停笔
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
    S.effSum += eff(S.focus, S.stamina, S.stress) * dt; S.effN += dt;
    if (S.focus >= TUNE.focusQuiet) S.quietSeconds += dt;
    S.t += dt;
    S.writing = writing;
    // 干扰出现（按种子生成的游戏秒时刻）
    while (S.next < S.items.length && S.items[S.next].t <= S.t) spawn(S.items[S.next++]);
    // 干扰消失（按现实秒算停留时间，不随 ?fast 缩短）
    S.live = S.live.filter(function (lv) {
      lv.age += dtReal;
      if (lv.age >= TUNE.bubbleLifeReal) { lv.item.visibleRealSeconds = r2(lv.age); removeLive(lv); return false; }
      if (lv.age >= TUNE.bubbleLifeReal - 1 && lv.el) lv.el.classList.add('fade');
      return true;
    });
    while (S.t >= S.nextSample) sample();
  }

  function sample() {
    S.samples.push({ t: r1(S.nextSample), focus: r1(S.focus), stamina: r1(S.stamina), stress: r1(S.stress), eff: r2(eff(S.focus, S.stamina, S.stress)), writing: !!S.writing, chars: Math.floor(S.chars) });
    S.nextSample += TUNE.sampleEvery;
  }

  var BUBBLE_SPOTS = [{ left: 40, top: 26 }, { left: 360, top: 14 }, { left: 700, top: 30 }, { left: 190, top: 150 }];
  function spawn(item) {
    var lv = { item: item, el: null, age: 0 };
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
      el.onclick = function (e) { e.stopPropagation(); openItem(lv); };
      $('bubbles').appendChild(el);
      lv.el = el;
    } else {
      // 手机一次只亮一条：新消息顶掉旧的预览
      S.live.filter(function (l) { return l.item.kind === 'phone'; }).forEach(function (l) { l.gone = true; l.item.visibleRealSeconds = r2(l.age); });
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
    it.opened = true; it.openedAt = r1(S.t); it.visibleRealSeconds = r2(lv.age);
    S.opened++;
    S.focus = clamp(S.focus - TUNE.focusOpenCost, 0, 100);
    S.reading = it;
    if (it.intel) {
      S.heard.push({ intel: it.intel, key: intelKey(it), text: it.text, t: it.openedAt });
      var key = intelKey(it), rec = G.intel[key];
      if (!rec) G.intel[key] = { firstSlot: S.slot, count: 1, text: it.text, masteryAtHeard: r1(G.mastery[G.world.quizChapter]) };
      else rec.count++;
      if (W.QUIZ_INTEL.indexOf(it.intel) >= 0 && !G.deep.unlocked) {
        G.deep.unlocked = true;
        G.deep.unlockedBy = { id: it.id, intel: it.intel, slot: S.slot, slotName: W.slotName(S.slot), t: it.openedAt };
      }
    }
    modal('<div class="m-k">' + esc(it.kind === 'bubble' ? it.speaker + '在说' : '手机 · ' + it.speaker) + '</div>' +
      '<div class="read-slip">' + esc(it.text) + '</div>' +
      '<div class="m-acts"><span class="muted" style="margin-right:auto;font-size:13px;align-self:center">专注 −' + TUNE.focusOpenCost + '　看消息时不写字，时间照走</span><button class="btn btn-ink" id="mOk">收起，接着写</button></div>');
    $('mOk').onclick = function () { closeModal(); S.reading = null; };
  }

  // 纸面：写满一页（文字超出纸面）就翻到下一页
  var PAPER_TEXT_HEIGHT = 400;
  function paintPaper(n, chapter) {
    if (n === S.shown) return;
    var src = W.NOTES[chapter], out = '';
    for (var i = S.pageStart; i < n; i++) out += src.charAt(i % src.length);
    $('paperText').textContent = out;
    if ($('paperText').scrollHeight > PAPER_TEXT_HEIGHT) {
      S.pageStart = n - 1; S.page++;
      $('paperPage').textContent = '第 ' + S.page + ' 页';
      $('paperText').textContent = src.charAt((n - 1) % src.length);
    }
    S.shown = n;
  }
  // 专注越高，字越密（字距、行距收紧），笔动得越快；专注 ≥ focusQuiet 时远处同学的轮廓变淡
  function paintFocus(f) {
    var k = clamp(f / 100, 0, 1);
    var pt = $('paperText').style;
    pt.letterSpacing = (2.6 * (1 - k)).toFixed(2) + 'px';
    pt.lineHeight = (2.2 - 0.55 * k).toFixed(3);
    pt.color = k > 0.7 ? '#1E2A3F' : '#2E3A50';
    $('scene').style.setProperty('--pen', (0.34 - 0.24 * k).toFixed(3) + 's');
    $('scene').classList.toggle('quiet', f >= TUNE.focusQuiet);
  }

  function render() {
    $('hudTime').style.width = (S.t / W.SESSION_SECONDS * 100) + '%';
    $('hudFocus').style.width = S.focus + '%';
    $('hudFocusNum').textContent = Math.round(S.focus);
    $('hudStamina').style.width = S.stamina + '%';
    $('hudStaminaNum').textContent = Math.round(S.stamina);
    $('hudStress').style.width = S.stress + '%';
    $('hudStressNum').textContent = Math.round(S.stress);
    var n = Math.floor(S.chars);
    $('hudChars').textContent = n + ' 字';
    paintFocus(S.focus);
    paintPaper(n, S.chapter);
    $('scene').classList.toggle('writing', !!S.writing);
    $('tired').classList.toggle('hidden', S.stamina > 0);
  }

  function endStudy() {
    S.done = true;
    S.live.forEach(function (lv) { lv.item.visibleRealSeconds = r2(lv.age); removeLive(lv); }); S.live = [];
    if (S.reading) { closeModal(); S.reading = null; }
    sample();
    var chars = Math.floor(S.chars);
    var m0 = G.mastery[S.chapter];
    var gain = chars / TUNE.charsPerPoint * (1 - m0 / TUNE.masteryCap);
    G.mastery[S.chapter] = Math.min(100, m0 + gain);
    G.stamina = S.stamina;
    var stressLine = addStress(TUNE.stressStudy);
    var D = W.SESSION_SECONDS;
    var rec = {
      mode: 'normal',
      slot: S.slot, slotName: W.slotName(S.slot), chapter: S.chapter, section: null,
      quizWeight: W.quizWeightFor(S.slot, G.world),
      sessionSeconds: D, timeScale: G.scale, realSeconds: r2((now() - S.realStart) / 1000),
      chars: chars, writeSeconds: r1(S.writeTime),
      charsPerMinute: r1(chars / (D / 60)),
      masteryBefore: r1(m0), masteryAfter: r1(G.mastery[S.chapter]),
      focusStart: r1(S.focusStart), focusEnd: r1(S.focus), focusMean: r1(S.focusSum / Math.max(1e-9, S.focusN)),
      staminaStart: r1(S.staminaStart), staminaEnd: r1(S.stamina),
      stressStart: r1(S.stressStart), stressEnd: r1(G.stress),
      effStart: r2(S.effStart), effMean: r2(S.effSum / Math.max(1e-9, S.effN)),
      quietSeconds: r1(S.quietSeconds),
      sampleEvery: TUNE.sampleEvery,
      bubbleLifeReal: TUNE.bubbleLifeReal,
      focusCurve: S.samples,
      interruptions: S.items.map(logItem),
      skippedInterruptions: 0,
      heard: S.heard
    };
    G.sessions.push(rec);
    S.items.forEach(function (it) { G.allInterruptions.push(logItem(it)); });
    var prefix = G.done[S.slot] ? G.done[S.slot].text + ' · ' : '', red = G.done[S.slot] ? G.done[S.slot].red : false;
    G.done[S.slot] = { text: prefix + '第' + S.chapter + '章 · ' + chars + ' 字', red: red };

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
      '<div>压力</div><div>' + Math.round(S.stressStart) + ' → ' + Math.round(G.stress) + '</div>' +
      '<div>专注</div><div>' + Math.round(S.focusStart) + ' → ' + Math.round(S.focus) + '</div>' +
      '<div>干扰</div><div>出现 ' + S.items.length + ' 次，点开 ' + S.opened + ' 次</div>' +
      '</div>' + spark(S.samples, S.items) +
      '<div class="heard"><div class="heard-h">听到的消息</div>' + heardLine + '</div>';
    finishSlot(W.slotName(S.slot) + ' · 自习简报', S.preLines, html);
  }

  // ───────── 认真学：没有小游戏，手机扣过去，纸上很快写满，直接结算 ─────────
  function startDeep(slot, chapter, section) {
    var pre = [];
    skipLines(slot, pre);
    showDesk(slot, '认真学', chapter);
    $('scene').classList.add('deep');
    $('phone').classList.add('down');
    $('deskHint').textContent = '手机扣过去了。这一格什么消息也听不到。';
    if (G.deep.firstChosenSlot === null) G.deep.firstChosenSlot = slot;
    G.chapterOf[slot] = chapter;
    if (section) G.sectionOf[slot] = section;
    var D = W.SESSION_SECONDS;
    var cost = deepCost();
    var afford = Math.min(1, G.stamina / cost);
    var fullChars = (TUNE.speedBase + TUNE.speedFocus) * D;          // 同一时长普通自习、全程专注 100 能写的字
    var st0 = G.stress;
    var deepEff = effTerm(G.stamina) * effTerm(100 - st0);           // 第三轮：再乘体力、压力两项（取开场值），专注那一项不乘
    var chars = Math.floor(fullChars * TUNE.deepGainMul * afford * deepEff);
    var mul = section ? TUNE.deepSectionMul : 1;
    var m0 = G.mastery[chapter], s0 = G.stamina;
    var gain = chars / TUNE.charsPerPoint * (1 - m0 / TUNE.masteryCap) * mul;
    var skipped = G.world.interruptions[slot].length;
    S = { mode: 'deep', slot: slot, chapter: chapter, done: false, shown: 0, page: 1, pageStart: 0, realStart: now() };
    $('hudFocus').style.width = '100%'; $('hudFocusNum').textContent = '—';
    paintFocus(100);
    var anim = TUNE.deepAnimReal / G.scale * 1000, t0 = null;
    function frame(ts) {
      if (t0 === null) t0 = ts;
      var k = Math.min(1, (ts - t0) / anim);
      $('hudTime').style.width = (k * 100) + '%';
      var st = s0 - (s0 - Math.max(0, s0 - cost)) * k;
      $('hudStamina').style.width = st + '%'; $('hudStaminaNum').textContent = Math.round(st);
      $('hudChars').textContent = Math.floor(chars * k) + ' 字';
      paintPaper(Math.floor(chars * k), chapter);
      $('scene').classList.toggle('writing', k < 1);
      if (k < 1) return requestAnimationFrame(frame);
      finish();
    }
    function finish() {
      S.done = true;
      $('scene').classList.remove('writing');
      G.mastery[chapter] = Math.min(100, m0 + gain);
      G.stamina = Math.max(0, s0 - cost);
      addStress(TUNE.stressDeep);
      var rec = {
        mode: 'deep',
        slot: slot, slotName: W.slotName(slot), chapter: chapter,
        quizWeight: W.quizWeightFor(slot, G.world),
        section: section, sectionName: section ? W.SECTIONS[chapter][section - 1] : null,
        sessionSeconds: D, timeScale: G.scale, realSeconds: r2((now() - S.realStart) / 1000),
        chars: chars, writeSeconds: r1(D * afford),
        charsPerMinute: r1(chars / (D / 60)),
        masteryBefore: r1(m0), masteryAfter: r1(G.mastery[chapter]),
        focusStart: null, focusEnd: null, focusMean: null,
        staminaStart: r1(s0), staminaEnd: r1(G.stamina), quietSeconds: D,
        stressStart: r1(st0), stressEnd: r1(G.stress),
        effStart: r2(deepEff), effMean: r2(deepEff),                   // 认真学：体力项 × 压力项（开场值），不含专注

        deepGainMul: TUNE.deepGainMul, deepStaminaMul: TUNE.deepStaminaMul, sectionMul: mul, staminaCost: r1(cost), afforded: r2(afford),
        sampleEvery: TUNE.sampleEvery,
        bubbleLifeReal: TUNE.bubbleLifeReal,
        focusCurve: [],
        interruptions: [],
        skippedInterruptions: skipped,
        heard: []
      };
      G.sessions.push(rec);
      var prefix = G.done[slot] ? G.done[slot].text + ' · ' : '', red = G.done[slot] ? G.done[slot].red : false;
      G.done[slot] = { text: prefix + '认真学 · 第' + chapter + '章' + (section ? ' §' + section : ''), red: red };
      $('phone').classList.remove('down');
      var html = '<h2 class="m-t">认真学结束 · 第' + chapter + '章 ' + W.CHAPTERS[chapter - 1].name + (section ? ' · §' + section + ' ' + W.SECTIONS[chapter][section - 1] : '') + '</h2>' +
        '<div class="kv" style="margin-top:14px">' +
        '<div>写了</div><div>' + chars + ' 字' + (afford < 1 ? '（体力不够，只学到 ' + Math.round(afford * 100) + '%）' : '') + '</div>' +
        '<div>第' + chapter + '章掌握度</div><div>' + Math.round(m0) + ' → ' + Math.round(G.mastery[chapter]) + '（+' + Math.round(G.mastery[chapter] - m0) + '）' + (section ? '　只学被考的那一节，效率 ×' + TUNE.deepSectionMul : '') + '</div>' +
        '<div>体力</div><div>' + Math.round(s0) + ' → ' + Math.round(G.stamina) + '</div>' +
        '<div>压力</div><div>' + Math.round(st0) + ' → ' + Math.round(G.stress) + '</div>' +
        '<div>干扰</div><div>没有。手机一直扣着。</div>' +
        '</div>' +
        '<div class="heard"><div class="heard-h">听到的消息</div><div class="heard-line muted">这一格什么也没听到。</div></div>';
      finishSlot(W.slotName(slot) + ' · 认真学', pre, html);
    }
    requestAnimationFrame(frame);
  }

  function logItem(it) {
    return {
      id: it.id, slot: it.slot, slotName: W.slotName(it.slot), index: it.index,
      t: it.t, frac: it.frac, kind: it.kind, category: it.category, intel: it.intel,
      rollCallSlot: it.rollCallSlot == null ? null : it.rollCallSlot,
      speaker: it.speaker, opening: it.opening, text: it.text,
      opened: !!it.opened, openedAt: it.openedAt,
      bubbleLifeReal: TUNE.bubbleLifeReal, visibleRealSeconds: it.visibleRealSeconds == null ? null : it.visibleRealSeconds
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
  // 听到“考哪一章”：quizChapter 或 quizSection（“只考第 N 章第 S 节”也说出了章）里最早听到的那条
  function chapterIntel() {
    var best = null;
    ['quizChapter', 'quizSection'].forEach(function (k) {
      var it = G.intel[k];
      if (it && (!best || it.firstSlot < best.firstSlot)) best = { key: k, firstSlot: it.firstSlot, firstSlotName: W.slotName(it.firstSlot), masteryAtHeard: it.masteryAtHeard };
    });
    return best;
  }

  // 分数的因果链：听到了什么 → 之后学了什么、掌握度怎么变 → 系数 → 公式纸 → 分数
  function quizChain(ch, m, coef, score, ci, sheetHelps) {
    var w = G.world, lines = [];
    var events = G.lectures.filter(function (l) { return l.chapter === ch; }).map(function (l) { return { slot: l.slot, text: W.slotName(l.slot) + '上了讲这一章的高数课' }; })
      .concat(G.sessions.filter(function (s) { return s.chapter === ch; }).map(function (s) {
        return { slot: s.slot, text: W.slotName(s.slot) + (s.mode === 'deep' ? '你认真学了一场' + (s.section ? '（只学第 ' + s.section + ' 节，效率 ×' + TUNE.deepSectionMul + '）' : '') : '你自习了一场') };
      }))
      .sort(function (a, b) { return a.slot - b.slot; });
    var join = function (evts) { return evts.map(function (e) { return e.text; }).join('，'); };
    if (ci) {
      var label = ci.key === 'quizSection' ? '小测只考第 ' + ch + ' 章第 ' + w.quizSection + ' 节' : '小测考第 ' + ch + ' 章';
      lines.push(ci.firstSlotName + '，你在自习时听到“' + label + '”');
      var post = events.filter(function (e) { return e.slot >= ci.firstSlot; });
      if (post.length) lines.push('→ ' + join(post) + '，第 ' + ch + ' 章掌握度 ' + Math.round(ci.masteryAtHeard) + ' → ' + Math.round(m));
      else lines.push('→ 之后你没有再复习第 ' + ch + ' 章，掌握度停在 ' + Math.round(m));
      lines.push('→ 听到考点 ×' + coef);
    } else {
      lines.push('这周你没听到考哪一章');
      if (events.length) lines.push('→ ' + join(events) + '，第 ' + ch + ' 章掌握度 ' + Math.round(W.START_MASTERY[ch]) + ' → ' + Math.round(m));
      else lines.push('→ 这周你没有学过第 ' + ch + ' 章，掌握度 ' + Math.round(m));
      lines.push('→ 没听到考点 ×' + coef);
    }
    if (G.sheet) lines.push(sheetHelps ? '→ 带了手写公式纸（第 ' + G.sheet.chapter + ' 章）+' + TUNE.sheetBonus : '→ 带的公式纸抄的是第 ' + G.sheet.chapter + ' 章，没用上');
    lines.push('→ 小测 ' + score + ' 分');
    return lines;
  }

  function showQuiz() {
    var w = G.world, ch = w.quizChapter;
    var m = G.mastery[ch];
    var ci = chapterIntel();
    var coef = ci ? TUNE.quizCoefKnown : TUNE.quizCoefUnknown;
    var sheetHelps = !!(G.sheet && G.sheet.chapter === ch);
    var bonus = sheetHelps ? TUNE.sheetBonus : 0;
    // 成绩 = 被考那一章的掌握度 × 系数，四舍五入，再加公式纸，封顶 100。不加随机数
    var score = Math.min(100, Math.round(m * coef) + bonus);
    var chain = quizChain(ch, m, coef, score, ci, sheetHelps);
    var hint = ci ? null : '自习时周围的人好像提过考试范围。';
    G.quiz = {
      slot: W.QUIZ_SLOT, chapter: ch, chapterName: W.CHAPTERS[ch - 1].name,
      section: w.quizSection, sectionName: W.SECTIONS[ch][w.quizSection - 1],
      mastery: r1(m), coef: coef, coefReason: ci ? 'heard-chapter' : 'not-heard',
      chapterIntel: ci, chapterIntelSlot: ci ? ci.firstSlot : null, chapterIntelSlotName: ci ? ci.firstSlotName : null,
      sheetChapter: G.sheet ? G.sheet.chapter : null, sheetBonus: bonus, score: score,
      chain: chain, hint: hint
    };
    G.done[W.QUIZ_SLOT] = { text: '小测 ' + score + ' 分' };
    G.cur = W.QUIZ_SLOT + 1;
    G.finishedAt = new Date().toISOString();
    G.realSecondsWeek = r1((now() - G.t0) / 1000);
    hideAll();
    $('week').classList.remove('hidden');
    renderGrid(); renderSide();
    $('goBtn').disabled = true; $('goBtn').textContent = '这一周结束了'; $('nextHint').textContent = '';

    var known = knowsChapter() || !!G.intel.formulaSheet;
    var intro = known ? '周五上午的高数，果然是随堂小测。' : '周五上午的高数，老师一进门就发卷子：随堂小测。';
    var intelRows = intelKeys().map(function (k) {
      var it = G.intel[k];
      return '<tr><td>' + intelLabel(k) + '</td><td>' + (it ? W.slotName(it.firstSlot) + '第一次听到' + (it.count > 1 ? '，共听到 ' + it.count + ' 次' : '') : '<span class="muted">没听到</span>') + '</td></tr>';
    }).join('');
    var opened = G.allInterruptions.filter(function (x) { return x.opened; }).length;
    var nDeep = G.sessions.filter(function (s) { return s.mode === 'deep'; }).length;
    var mastRows = W.CHAPTERS.map(function (c) { return '<td' + (c.n === ch ? ' style="color:#B3261E"' : '') + '>' + Math.round(G.mastery[c.n]) + '</td>'; }).join('');
    var deepLine = !G.deep.unlocked ? '这一周没有听到小测的消息，“认真学”没有出现。'
      : G.deep.firstShownSlot === null ? '听到小测的消息时已经是最后一格，“认真学”没来得及出现。'
      : '“认真学”从' + W.slotName(G.deep.firstShownSlot) + '起出现' + (G.deep.firstChosenSlot !== null ? '，第一次用在' + W.slotName(G.deep.firstChosenSlot) : '，没有用过') + '。';
    var html = '<div class="m-k">周五上午 · 小测简报</div><h2 class="m-t">' + intro + '</h2>' +
      '<div class="quiz-top"><div class="big-score">' + score + '<small>/ 100</small></div>' +
      '<div class="chain">' + chain.map(function (l) { return '<div class="chain-line">' + esc(l) + '</div>'; }).join('') +
      (hint ? '<div class="chain-hint">' + esc(hint) + '</div>' : '') + '</div></div>' +
      '<div class="m-body formula">考的是第' + ch + '章 ' + W.CHAPTERS[ch - 1].name + '，只考第 ' + w.quizSection + ' 节' + W.SECTIONS[ch][w.quizSection - 1] + '。成绩 = 这一章的掌握度（' + r1(m) + '）× ' + coef + '，四舍五入' + (bonus ? '，+ 公式纸 ' + bonus : '') + '，封顶 100。</div>' +
      '<table class="sum"><tr><th>各章掌握度</th>' + W.CHAPTERS.map(function (c) { return '<th>第' + c.n + '章</th>'; }).join('') + '</tr><tr><td></td>' + mastRows + '</tr></table>' +
      '<div class="heard"><div class="heard-h">这一周拿到的情报</div><table class="sum">' + intelRows + '</table></div>' +
      '<div class="m-body" style="margin-top:10px"><p>这一周普通自习 ' + (G.sessions.length - nDeep) + ' 场、认真学 ' + nDeep + ' 场；遇到干扰 ' + G.allInterruptions.length + ' 次，点开 ' + opened + ' 次。' + deepLine +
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
        chapter: G.chapterOf[s] || null,
        section: G.sectionOf[s] || null
      });
    }
    return out;
  }

  function buildLog() {
    var w = G.world;
    return {
      format: 'ua-study-focus-log/3',
      seed: G.seed,
      timeScale: G.scale,
      sessionSeconds: W.SESSION_SECONDS,
      bubbleLifeReal: TUNE.bubbleLifeReal,
      startedAt: G.startedAt,
      exportedAt: new Date().toISOString(),
      finished: !!G.quiz,
      realSecondsWeek: G.realSecondsWeek != null ? G.realSecondsWeek : r1((now() - G.t0) / 1000),
      tuning: TUNE,
      generator: W.GEN,
      world: {
        quizChapter: w.quizChapter, quizSection: w.quizSection, quizSectionName: W.SECTIONS[w.quizChapter][w.quizSection - 1],
        rollCallSlot: w.rollCallSlot, rollCallSlotName: W.slotName(w.rollCallSlot),
        rollCallSlots: w.rollCallSlots, rollCallSlotNames: w.rollCallSlots.map(W.slotName)
      },
      schedule: scheduleSnapshot(),
      planSnapshots: G.planSnapshots,
      interruptions: G.allInterruptions,
      sessions: G.sessions,
      deep: {
        unlocked: G.deep.unlocked,
        unlockedBy: G.deep.unlockedBy,
        firstShownSlot: G.deep.firstShownSlot, firstShownSlotName: G.deep.firstShownSlot === null ? null : W.slotName(G.deep.firstShownSlot),
        firstPlannedSlot: G.deep.firstPlannedSlot, firstPlannedSlotName: G.deep.firstPlannedSlot === null ? null : W.slotName(G.deep.firstPlannedSlot),
        firstChosenSlot: G.deep.firstChosenSlot, firstChosenSlotName: G.deep.firstChosenSlot === null ? null : W.slotName(G.deep.firstChosenSlot),
        sessions: G.sessions.filter(function (s) { return s.mode === 'deep'; }).length
      },
      sheet: G.sheet,
      intel: intelKeys().map(function (k) {
        var it = G.intel[k], rc = k.indexOf('rollCall:') === 0 ? +k.split(':')[1] : null;
        return { type: rc === null ? k : 'rollCall', key: k, label: intelLabel(k), rollCallSlot: rc, heard: !!it, firstSlot: it ? it.firstSlot : null, firstSlotName: it ? W.slotName(it.firstSlot) : null, count: it ? it.count : 0 };
      }),
      lectures: G.lectures,
      absences: G.absences,
      finalStamina: r1(G.stamina),
      finalStress: r1(G.stress),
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

  // ───────── 弹层 ─────────
  function modal(html, cls) {
    $('modalBox').className = 'modal-box' + (cls ? ' ' + cls : '');
    $('modalBox').innerHTML = html;
    $('modal').classList.remove('hidden');
  }
  function closeModal() { $('modal').classList.add('hidden'); }
  function hideAll() { ['start', 'week', 'desk'].forEach(function (id) { $(id).classList.add('hidden'); }); }

  $('exportBtn1').onclick = exportLog;

  // 给自动化测试读状态用（不影响玩法）
  window.UAProto = { get G() { return G; }, get S() { return S; }, buildLog: function () { return buildLog(); }, TUNE: TUNE };

  fit();
  drawDesk();
  initStart();
})();
