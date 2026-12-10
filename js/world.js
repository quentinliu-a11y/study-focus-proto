/*
 * world.js — 备战周的规则和由种子决定的一切（守关兽的弱点、每一格发到手里的三张牌）。
 * 纯函数，不碰 DOM，不用 Math.random。浏览器里作为普通 <script> 载入（挂到 window.UAWorld），
 * node 里可以 require：想写程序找最优打法的人，只需要这个文件（见 tools/sim.js）。
 */
(function (root) {
  'use strict';

  // ───────── 可种子化随机数 ─────────
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashSeed(str) {
    str = String(str);
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  // 每个用途一条独立的随机流：某一格发什么牌只取决于（种子, 这一格），和玩家之前选了什么无关
  function rngFor(seed, label) { return mulberry32(hashSeed(String(seed) + '|' + label)); }

  // ───────── 固定结构 ─────────
  var DAYS = ['周一', '周二', '周三', '周四', '周五'];
  var PERIODS = ['上午', '下午', '晚上'];
  var LAST_PLAYABLE = 11;             // 周四晚上
  var BOSS_SLOT = 12;                 // 周五上午
  var ELEMENTS = ['火', '冰', '雷', '毒'];
  function slotName(slot) { return DAYS[Math.floor(slot / 3)] + PERIODS[slot % 3]; }

  // ───────── 数值 ─────────
  var TUNE = {
    attrStart: 15,            // 四种属性开局都是 15
    attrCap: 100,
    attrSoft: 110,            // 训练增量 × (1 − 当前属性 / 110)：越高越难涨
    staminaStart: 80,
    stressStart: 30,
    focusStart: 40,
    focusMulMin: 0.5,         // 训练增量 × (0.5 + 1.0 × 专注 / 100)：专注 0 时 ×0.5，100 时 ×1.5
    focusMulSpan: 1.0,
    stressLockIntense: 65,    // 压力 ≥ 65：强化训练用不了
    stressLockAll: 85,        // 压力 ≥ 85：所有训练和调药都用不了
    sleep: { stamina: 20, stress: -4, focus: -10 },   // 每天晚上那一格之后睡一觉
    // 守关兽：四种属性的权重。两个弱点里开局公开一个；侦查一次知道它最不怕的是谁，再侦查一次知道另一个弱点
    weights: { main: 0.35, second: 0.40, third: 0.20, resist: 0.05 },
    winScore: 46,             // 战力 ≥ 46 获胜
    perfectScore: 54,         // 战力 ≥ 54 完胜
    // 牌：gain = 训练基础增量（再乘专注和递减）；flat = 不受专注和递减影响的固定增量
    cards: {
      basic:    { name: '基础训练', gain: 13, stamina: -14, stress: 7,   focus: 10,  train: true },
      intense:  { name: '强化训练', gain: 24, stamina: -28, stress: 13,  focus: 10,  train: true, intense: true },
      dual:     { name: '双修',     gain: 8,  stamina: -16, stress: 8,   focus: 10,  train: true },
      potion:   { name: '调药',     flat: 6,  stamina: -4,  stress: 2,   focus: 0,   train: true },
      rest:     { name: '休息',               stamina: 35,  stress: -5,  focus: -15 },
      play:     { name: '出去玩',             stamina: 8,   stress: -22, focus: -15 },
      meditate: { name: '冥想',               stamina: 5,   stress: -8,  focus: 35 },
      scout:    { name: '侦查',               stamina: -5,  stress: 2,   focus: 0 },
      idle:     { name: '原地歇一会',         stamina: 6,   stress: -1,  focus: -10 }
    },
    // 发牌：每格两张训练牌（互不相同）+ 一张其他牌，按权重抽
    poolTrain: { basic: 3, intense: 2, dual: 1, potion: 1 },   // 每种属性（双修是每一对属性）的权重
    poolOther: { rest: 3, play: 3, meditate: 2, scout: 3 }
  };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // ───────── 发牌 ─────────
  function trainPool() {
    var p = [];
    for (var e = 0; e < 4; e++) {
      p.push({ card: { type: 'basic', el: e }, w: TUNE.poolTrain.basic });
      p.push({ card: { type: 'intense', el: e }, w: TUNE.poolTrain.intense });
      p.push({ card: { type: 'potion', el: e }, w: TUNE.poolTrain.potion });
      for (var f = e + 1; f < 4; f++) p.push({ card: { type: 'dual', el: e, el2: f }, w: TUNE.poolTrain.dual });
    }
    return p;
  }
  function otherPool() {
    return Object.keys(TUNE.poolOther).map(function (k) { return { card: { type: k }, w: TUNE.poolOther[k] }; });
  }
  function drawOne(r, pool) {
    var sum = pool.reduce(function (a, x) { return a + x.w; }, 0), v = r() * sum;
    for (var i = 0; i < pool.length; i++) { v -= pool[i].w; if (v < 0) return pool.splice(i, 1)[0].card; }
    return pool.pop().card;
  }
  function genHand(seed, slot) {
    var r = rngFor(seed, 'hand' + slot);
    var tp = trainPool();
    return [drawOne(r, tp), drawOne(r, tp), drawOne(r, otherPool())];
  }

  function generateWorld(seed) {
    seed = String(seed);
    var r = rngFor(seed, 'boss');
    var order = [0, 1, 2, 3];
    for (var i = 3; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = order[i]; order[i] = order[j]; order[j] = t; }
    var w = [0, 0, 0, 0];
    w[order[0]] = TUNE.weights.main; w[order[1]] = TUNE.weights.second;
    w[order[2]] = TUNE.weights.third; w[order[3]] = TUNE.weights.resist;
    var hands = [];
    for (var s = 0; s <= LAST_PLAYABLE; s++) hands.push(genHand(seed, s));
    return { seed: seed, main: order[0], second: order[1], third: order[2], resist: order[3], weights: w, hands: hands };
  }

  // ───────── 状态和规则 ─────────
  function newState() {
    return {
      slot: 0,
      stamina: TUNE.staminaStart, stress: TUNE.stressStart, focus: TUNE.focusStart,
      attr: [TUNE.attrStart, TUNE.attrStart, TUNE.attrStart, TUNE.attrStart],
      scout: 0                 // 0 = 只知道主弱点；1 = 还知道谁几乎免疫；2 = 全知道
    };
  }

  // 情报已经查完时，手里的“侦查”当作“冥想”
  function effective(card, state) {
    return card.type === 'scout' && state.scout >= 2 ? { type: 'meditate', was: 'scout' } : card;
  }

  function focusMul(focus) { return TUNE.focusMulMin + TUNE.focusMulSpan * focus / 100; }
  function gainFor(base, attr, focus) { return base * focusMul(focus) * (1 - attr / TUNE.attrSoft); }

  // 这张牌现在为什么用不了；能用返回 null
  function lockReason(card, state) {
    var def = TUNE.cards[card.type];
    if (def.train) {
      if (state.stress >= TUNE.stressLockAll) return '压力 ≥ ' + TUNE.stressLockAll + '，什么都练不进去';
      if (def.intense && state.stress >= TUNE.stressLockIntense) return '压力 ≥ ' + TUNE.stressLockIntense + '，撑不住强化训练';
    }
    if (def.stamina < 0 && state.stamina + def.stamina < 0) return '体力不够（需要 ' + (-def.stamina) + '）';
    return null;
  }

  // 打出一张牌之后的新状态（不改原状态；不含睡觉、不推进格子）
  function applyCard(card, state) {
    var def = TUNE.cards[card.type];
    var n = { slot: state.slot, stamina: state.stamina, stress: state.stress, focus: state.focus, attr: state.attr.slice(), scout: state.scout };
    if (def.gain) {
      [card.el, card.el2].forEach(function (e) {
        if (e == null) return;
        n.attr[e] = Math.min(TUNE.attrCap, n.attr[e] + gainFor(def.gain, n.attr[e], state.focus));
      });
    }
    if (def.flat) n.attr[card.el] = Math.min(TUNE.attrCap, n.attr[card.el] + def.flat);
    if (card.type === 'scout') n.scout = Math.min(2, n.scout + 1);
    n.stamina = clamp(n.stamina + def.stamina, 0, 100);
    n.stress = clamp(n.stress + def.stress, 0, 100);
    n.focus = clamp(n.focus + def.focus, 0, 100);
    return n;
  }

  // 一格结束：晚上那一格之后睡觉，然后进入下一格
  function endSlot(state) {
    var n = { slot: state.slot + 1, stamina: state.stamina, stress: state.stress, focus: state.focus, attr: state.attr.slice(), scout: state.scout };
    var slept = state.slot % 3 === 2;
    if (slept) {
      n.stamina = clamp(n.stamina + TUNE.sleep.stamina, 0, 100);
      n.stress = clamp(n.stress + TUNE.sleep.stress, 0, 100);
      n.focus = clamp(n.focus + TUNE.sleep.focus, 0, 100);
    }
    n.slept = slept;
    return n;
  }

  function score(attr, weights) {
    var s = 0;
    for (var i = 0; i < 4; i++) s += attr[i] * weights[i];
    return s;
  }

  // 按现在知道的情报，守关兽的权重还有哪几种可能
  function hypotheses(world, scoutLevel) {
    var W = TUNE.weights, out = [];
    var others = [0, 1, 2, 3].filter(function (e) { return e !== world.main; });
    others.forEach(function (sec) {
      others.forEach(function (res) {
        if (res === sec) return;
        if (scoutLevel >= 1 && res !== world.resist) return;
        if (scoutLevel >= 2 && sec !== world.second) return;
        var third = others.filter(function (e) { return e !== sec && e !== res; })[0];
        var w = [0, 0, 0, 0];
        w[world.main] = W.main; w[sec] = W.second; w[third] = W.third; w[res] = W.resist;
        out.push(w);
      });
    });
    return out;
  }
  // 战力的范围：[最低, 最高]
  function scoreRange(attr, world, scoutLevel) {
    var hs = hypotheses(world, scoutLevel).map(function (w) { return score(attr, w); });
    return [Math.min.apply(null, hs), Math.max.apply(null, hs)];
  }

  function verdict(s) { return s >= TUNE.perfectScore ? 'perfect' : s >= TUNE.winScore ? 'win' : 'lose'; }

  var api = {
    mulberry32: mulberry32, hashSeed: hashSeed, rngFor: rngFor,
    DAYS: DAYS, PERIODS: PERIODS, LAST_PLAYABLE: LAST_PLAYABLE, BOSS_SLOT: BOSS_SLOT, ELEMENTS: ELEMENTS, TUNE: TUNE,
    slotName: slotName, generateWorld: generateWorld, genHand: genHand,
    newState: newState, effective: effective, focusMul: focusMul, gainFor: gainFor,
    lockReason: lockReason, applyCard: applyCard, endSlot: endSlot,
    score: score, hypotheses: hypotheses, scoreRange: scoreRange, verdict: verdict
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UAWorld = api;
})(typeof window !== 'undefined' ? window : this);
