/*
 * tools/sim.js — 用几种固定打法各跑一批种子，看战力分布。调数值、或者自己写打法时用。
 * 用法：node tools/sim.js [种子个数]
 * 打法是一个函数 (world, state, cards) → 选第几张；cards 里已经去掉了用不了的牌，最后一张总是“原地歇一会”。
 */
'use strict';
var W = require('../js/world.js');

function play(seed, policy) {
  var world = W.generateWorld(seed), st = W.newState();
  while (st.slot <= W.LAST_PLAYABLE) {
    var cards = world.hands[st.slot].map(function (c) { return W.effective(c, st); })
      .filter(function (c) { return !W.lockReason(c, st); });
    cards.push({ type: 'idle' });
    var c = cards[policy(world, st, cards)];
    st = W.endSlot(W.applyCard(c, st));
  }
  return W.score(st.attr, world.weights);
}

// 按现有情报算期望战力
function expected(world, st) {
  var hs = W.hypotheses(world, st.scout);
  return hs.reduce(function (a, w) { return a + W.score(st.attr, w); }, 0) / hs.length;
}

var policies = {
  // 随便选
  random: function () {
    var r = W.mulberry32(12345);
    return function (world, st, cards) { return Math.floor(r() * cards.length); };
  },
  // 只看眼前：选让期望战力涨得最多的牌，不侦查、不休息（除非没别的可选）
  greedy: function () {
    return function (world, st, cards) {
      var best = 0, bv = -1;
      cards.forEach(function (c, i) { var v = expected(world, W.applyCard(c, st)) - expected(world, st); if (v > bv) { bv = v; best = i; } });
      return best;
    };
  },
  // 往后看两格：知道接下来两格会发什么牌，叶子上给剩余的体力、专注一点分、压力扣一点分
  look2: function () {
    function cardsOf(world, st) {
      var c = world.hands[st.slot].map(function (x) { return W.effective(x, st); }).filter(function (x) { return !W.lockReason(x, st); });
      c.push({ type: 'idle' }); return c;
    }
    function look(world, st, depth) {
      if (st.slot > W.LAST_PLAYABLE) return expected(world, st);
      if (depth === 0) return expected(world, st) + 0.06 * st.stamina - 0.05 * st.stress + 0.04 * st.focus;
      var best = -1e9;
      cardsOf(world, st).forEach(function (c) { var v = look(world, W.endSlot(W.applyCard(c, st)), depth - 1); if (v > best) best = v; });
      return best;
    }
    return function (world, st, cards) {
      var best = 0, bv = -1e9;
      cards.forEach(function (c, k) { var v = look(world, W.endSlot(W.applyCard(c, st)), 2); if (v > bv) { bv = v; best = k; } });
      return best;
    };
  }
};

// 知道全部权重时的真正最优（穷举 4^12，只对少量种子跑）
function optimal(seed) {
  var world = W.generateWorld(seed), best = 0;
  (function rec(st) {
    if (st.slot > W.LAST_PLAYABLE) { var s = W.score(st.attr, world.weights); if (s > best) best = s; return; }
    var cards = world.hands[st.slot].map(function (c) { return W.effective(c, st); }).filter(function (c) { return !W.lockReason(c, st); });
    cards.push({ type: 'idle' });
    cards.forEach(function (c) { rec(W.endSlot(W.applyCard(c, st))); });
  })(W.newState());
  return best;
}

var N = +process.argv[2] || 300;
function stats(a) {
  a = a.slice().sort(function (x, y) { return x - y; });
  var q = function (p) { return a[Math.floor(p * (a.length - 1))].toFixed(1); };
  var mean = a.reduce(function (x, y) { return x + y; }, 0) / a.length;
  return 'mean ' + mean.toFixed(1) + '  p10 ' + q(0.1) + '  p50 ' + q(0.5) + '  p90 ' + q(0.9);
}
Object.keys(policies).forEach(function (name) {
  var scores = [], win = 0, perfect = 0;
  for (var i = 0; i < N; i++) {
    var s = play('s' + i, policies[name]());
    scores.push(s);
    if (s >= W.TUNE.winScore) win++;
    if (s >= W.TUNE.perfectScore) perfect++;
  }
  console.log((name + '        ').slice(0, 8), stats(scores), ' 胜率', (win / N * 100).toFixed(0) + '%', ' 完胜', (perfect / N * 100).toFixed(0) + '%');
});
var opt = [];
for (var k = 0; k < 5; k++) opt.push(optimal('s' + k));
console.log('optimal ', stats(opt), '（5 个种子，知道全部权重时穷举）');
console.log('seed 1209 optimal', optimal('1209').toFixed(1));
