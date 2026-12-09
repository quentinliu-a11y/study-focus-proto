/*
 * world.js — 一周的固定结构和由种子决定的一切（小测考哪章哪节、哪两节课点名、每格自习的干扰时间表）。
 * 纯函数，不碰 DOM，不用 Math.random。浏览器里作为普通 <script> 载入（挂到 window.UAWorld），
 * node 里可以 require（tools/check-seed.js 用它比对同种子两次生成的结果）。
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
  // FNV-1a：把任意字符串种子变成 32 位整数
  function hashSeed(str) {
    str = String(str);
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  // 每个用途一条独立的随机流：某一格的干扰只取决于（种子, 这一格），和玩家之前做了什么无关
  function rngFor(seed, label) { return mulberry32(hashSeed(String(seed) + '|' + label)); }
  function pick(r, arr) { return arr[Math.floor(r() * arr.length)]; }

  // ───────── 一周的固定结构 ─────────
  var DAYS = ['周一', '周二', '周三', '周四', '周五'];
  var DAY_SHORT = ['一', '二', '三', '四', '五'];
  var PERIODS = ['上午', '下午', '晚上'];
  var SESSION_SECONDS = 36;           // 一场普通自习的游戏时长（秒）。不开 ?fast 时游戏秒 = 现实秒
  var LAST_PLAYABLE = 11;             // 周四晚上
  var QUIZ_SLOT = 12;                 // 周五上午

  // 干扰时间表的形状（游戏秒）
  var GEN = {
    countMin: 5, countMax: 6,         // 每场 5–6 个
    firstMin: 2, firstMax: 3.5,       // 第一个出现的时刻
    gapMin: 5, gapMax: 8,             // 相邻两个的间隔
    tailRoom: 3.5,                    // 最后一个至少离结束这么多秒（= 气泡停留的现实秒数，不开 ?fast 时能看完整）
    sectionFrom: 5,                   // “只考某一节”从周二晚上起才会出现
    sheetFrom: 7,                     // “可以带公式纸”从周三下午起才会出现
    // 下面两项只是默认值：游戏里用的是 game.js 的 TUNE 里同名的两项（newWeek 传进 generateWorld）。
    // 这里给不读 game.js 的 check.html 兜底；tools/check-seed.js 会检查两边一致。
    quizWeightByDay: [0.10, 0.20, 0.35, 0.50],   // 每条打断是小测消息的概率：周一、周二、周三、周四
    rollCallChance: 0.10              // 后面还有点名课时，每条打断是点名消息的概率（点名课前一格另有必出的一条）
  };

  var CHAPTERS = [
    { n: 1, name: '函数与极限' },
    { n: 2, name: '导数与微分' },
    { n: 3, name: '微分中值定理' },
    { n: 4, name: '不定积分' },
    { n: 5, name: '定积分' }
  ];
  // 只有可能被考的章才分节（“小测只考某一节”的情报用）
  var SECTIONS = {
    2: ['导数的概念', '求导法则', '隐函数与参数方程求导'],
    3: ['罗尔与拉格朗日中值定理', '洛必达法则', '泰勒公式'],
    4: ['换元积分法', '分部积分法', '有理函数的积分']
  };
  var START_MASTERY = { 1: 35, 2: 20, 3: 5, 4: 0, 5: 0 };

  // slot = day * 3 + period
  var COURSES = {
    0: { name: '高数', lecture: 3 },
    1: { name: '大学英语' },
    3: { name: '大学物理' },
    6: { name: '高数', lecture: 4 },
    9: { name: '线性代数' },
    12: { name: '高数', quiz: true }
  };
  var ROLLCALL_CANDIDATES = [3, 6, 9];   // 种子从中选两节点名
  var ROLLCALL_COUNT = 2;
  var QUIZ_CHAPTER_CANDIDATES = [2, 3, 4];

  function slotName(slot) { return DAYS[Math.floor(slot / 3)] + PERIODS[slot % 3]; }

  // ───────── 干扰内容：同一个开头既有情报也有闲聊 ─────────
  // 每条全文都以开头（prefix）开始；界面上只露出 prefix + “……”。
  var OPENINGS = [
    {
      prefix: '我们的高数老师',
      quizChapter: ['我们的高数老师答疑的时候漏了一句，周五小测就考第{N}章，{CH}。',
                    '我们的高数老师说第{N}章的例题一定要会做，周五小测就出那一章。'],
      quizSection: ['我们的高数老师说周五小测只出第{N}章第{S}节，{SN}，别的节不考。'],
      formulaSheet: ['我们的高数老师说周五小测可以带一张手写的公式纸，A4 一面，必须自己抄。'],
      chat: ['我们的高数老师今天又穿那件格子衬衫了，连着三天了。',
             '我们的高数老师板书写得好小，坐后排根本看不清。',
             '我们的高数老师养了一只猫，上课放了照片，名字叫“极限”。']
    },
    {
      prefix: '你听说了吗',
      quizSection: ['你听说了吗，周五高数小测只考第{N}章的{SN}那一节。'],
      formulaSheet: ['你听说了吗，周五小测允许带一张自己手写的公式纸进去。'],
      rollCall: ['你听说了吗，{RC}课要点名，上学期没到的人被扣了平时分。'],
      chat: ['你听说了吗，图书馆三楼的空调终于修好了。',
             '你听说了吗，有人在镜湖边看到一只白鹭。',
             '你听说了吗，二食堂的煎饼摊换老板了，鸡蛋给两个。']
    },
    {
      prefix: '刚才群里',
      quizChapter: ['刚才群里学委转了老师的话：周五高数小测考第{N}章。'],
      formulaSheet: ['刚才群里学委说，周五小测可以带一张手写公式纸，打印的不行。'],
      rollCall: ['刚才群里有人说{RC}课老师要点名，别翘。'],
      chat: ['刚才群里在抢运动会的报名表，跳远还缺一个人。',
             '刚才群里有人问谁捡到了一把蓝色的伞。',
             '刚才群里在投票班服选什么颜色，现在灰色领先。']
    },
    {
      prefix: '这周',
      quizChapter: ['这周五上午高数随堂小测，考第{N}章，{CH}，学委确认过了。'],
      rollCall: ['这周{RCD}{RCP}的{RCN}课要点名，学委刚提醒的。'],
      chat: ['这周末有人去爬山吗？拼车还差一个人。',
             '这周的英语作业是不是还没布置？',
             '这周食堂二楼开了个新窗口，卖麻辣香锅。']
    },
    {
      prefix: '这个周四',
      quizChapter: ['这个周四晚上记得把第{N}章过一遍，周五小测就考它。'],
      quizSection: ['这个周四晚上把第{N}章第{S}节过一遍就够了，周五小测只考那一节。'],
      chat: ['这个周四晚上社团有招新宣讲，去不去？',
             '这个周四是谁的生日来着？群里在凑钱买蛋糕。']
    }
  ];
  var BUBBLE_SPEAKERS = ['旁边的同学', '前排的女生', '后排的两个人', '对面的同学'];
  var PHONE_SENDERS = ['班级群', '室友', '学委', '同学'];
  var INTEL_TYPES = ['quizChapter', 'quizSection', 'formulaSheet', 'rollCall'];
  // 算作“与小测相关”的情报：听到（点开读到全文）其中任何一条，日程里就多出“认真学”
  var QUIZ_INTEL = ['quizChapter', 'quizSection', 'formulaSheet'];
  var INTEL_LABEL = {
    quizChapter: '小测考第几章',
    quizSection: '小测只考哪一节',
    formulaSheet: '小测可以带一张手写公式纸',
    rollCall: '某节课会点名'
  };

  function fill(tpl, w, rc) {
    var c = rc != null ? COURSES[rc] : null;
    return tpl
      .replace(/\{N\}/g, String(w.quizChapter))
      .replace(/\{CH\}/g, CHAPTERS[w.quizChapter - 1].name)
      .replace(/\{SN\}/g, SECTIONS[w.quizChapter][w.quizSection - 1])
      .replace(/\{S\}/g, String(w.quizSection))
      .replace(/\{RCD\}/g, rc != null ? DAY_SHORT[Math.floor(rc / 3)] : '')
      .replace(/\{RCP\}/g, rc != null ? PERIODS[rc % 3] : '')
      .replace(/\{RCN\}/g, c ? c.name : '')
      .replace(/\{RC\}/g, c ? slotName(rc) + '的' + c.name : '');
  }

  // 某一格自习会遇到的干扰（时刻、类型、内容），只由（种子, slot, 世界设定）决定
  function genSlot(seed, slot, w) {
    var r = rngFor(seed, 'slot' + slot);
    var n = GEN.countMin + Math.floor(r() * (GEN.countMax - GEN.countMin + 1));
    // 时刻：第一个在 2–3.5 秒，之后每隔 5–8 秒；放不下时等比例压缩超出 5 秒的那部分间隔
    var first = GEN.firstMin + r() * (GEN.firstMax - GEN.firstMin);
    var gaps = [];
    for (var g = 0; g < n - 1; g++) gaps.push(GEN.gapMin + r() * (GEN.gapMax - GEN.gapMin));
    var limit = SESSION_SECONDS - GEN.tailRoom;
    var sum = gaps.reduce(function (a, b) { return a + b; }, 0);
    if (first + sum > limit) {
      var extra = sum - GEN.gapMin * (n - 1), room = limit - first - GEN.gapMin * (n - 1);
      gaps = gaps.map(function (x) { return GEN.gapMin + (x - GEN.gapMin) * room / extra; });
    }
    var times = [first];
    gaps.forEach(function (x) { times.push(times[times.length - 1] + x); });

    // 下一节还没上的点名课；点名课的前一格一定有一条它的点名消息（第几条由种子定）
    var nextRc = null;
    w.rollCallSlots.forEach(function (s) { if (s > slot && (nextRc === null || s < nextRc)) nextRc = s; });
    var forcedPos = Math.floor(r() * n);                 // 总是掷，随机流不因这一格有没有必出点名而错位
    if (!(nextRc !== null && slot === nextRc - 1)) forcedPos = -1;
    var quizWeight = quizWeightFor(slot, w);
    // 小测消息是哪一种：在这一格已经解锁的类型里等概率挑
    var quizPool = ['quizChapter'];
    if (slot >= GEN.sectionFrom) quizPool.push('quizSection');
    if (slot >= GEN.sheetFrom) quizPool.push('formulaSheet');

    var items = [];
    for (var i = 0; i < n; i++) {
      var t = Math.round(times[i] * 100) / 100;
      var kind = r() < 0.5 ? 'bubble' : 'phone';
      // 每条都掷满三次（是不是点名、是不是小测、哪一种），随机流不因前面的结果而错位
      var rcRoll = r(), quizRoll = r(), typeRoll = r();
      var intel = null;
      if (i === forcedPos || (nextRc !== null && rcRoll < w.rollCallChance)) intel = 'rollCall';
      else if (quizRoll < quizWeight) intel = quizPool[Math.floor(typeRoll * quizPool.length)];
      var rc = intel === 'rollCall' ? nextRc : null;
      var key = intel || 'chat';
      var candidates = OPENINGS.filter(function (o) { return o[key]; });
      var op = pick(r, candidates);
      var text = fill(pick(r, op[key]), w, rc);
      items.push({
        id: 's' + slot + '-' + i,
        slot: slot,
        index: i,
        frac: Math.round(t / SESSION_SECONDS * 10000) / 10000,
        t: t,
        kind: kind,
        category: intel ? 'intel' : 'chat',
        intel: intel,
        rollCallSlot: rc,
        opening: op.prefix + '……',
        speaker: kind === 'bubble' ? pick(r, BUBBLE_SPEAKERS) : pick(r, PHONE_SENDERS),
        text: text
      });
    }
    return items;
  }

  // 这一格每条打断是小测消息的概率：按星期几（同一天上午、下午、晚上相同）
  function quizWeightFor(slot, w) {
    var arr = (w && w.quizWeightByDay) || GEN.quizWeightByDay;
    var d = Math.floor(slot / 3);
    return d < arr.length ? arr[d] : 0;
  }

  // opts：{ quizWeightByDay, rollCallChance }，游戏里由 game.js 的 TUNE 传入；不传用 GEN 里的默认值
  function generateWorld(seed, opts) {
    seed = String(seed);
    opts = opts || {};
    var r = rngFor(seed, 'world');
    var quizChapter = pick(r, QUIZ_CHAPTER_CANDIDATES);
    var quizSection = 1 + Math.floor(r() * SECTIONS[quizChapter].length);
    var cand = ROLLCALL_CANDIDATES.slice(), rcs = [];
    for (var i = 0; i < ROLLCALL_COUNT; i++) rcs.push(cand.splice(Math.floor(r() * cand.length), 1)[0]);
    rcs.sort(function (a, b) { return a - b; });
    var w = {
      seed: seed,
      quizChapter: quizChapter,
      quizSection: quizSection,
      rollCallSlots: rcs,
      rollCallSlot: rcs[0],            // 第一轮的字段，保留（= 第一节点名课）
      quizWeightByDay: (opts.quizWeightByDay || GEN.quizWeightByDay).slice(),
      rollCallChance: opts.rollCallChance != null ? opts.rollCallChance : GEN.rollCallChance,
      interruptions: {}
    };
    for (var s = 0; s <= LAST_PLAYABLE; s++) w.interruptions[s] = genSlot(seed, s, w);
    return w;
  }

  // 自习时纸上写出来的字（按章循环）
  var NOTES = {
    1: '数列极限的定义：对任意 ε>0，存在 N，当 n>N 时有 |xn−a|<ε。函数极限同理。两个重要极限：sinx/x→1，(1+1/x)^x→e。无穷小的比较：高阶、同阶、等价。连续的定义：lim f(x)=f(x0)。闭区间上连续函数有界、取得最值、满足介值定理。',
    2: '导数的定义：f′(x0)=lim [f(x0+Δx)−f(x0)]/Δx。可导必连续，连续不一定可导。四则运算法则，复合函数求导的链式法则。隐函数求导，参数方程求导。高阶导数：莱布尼茨公式。微分 dy=f′(x)dx，一阶微分形式不变性。',
    3: '罗尔定理：f 在 [a,b] 连续，(a,b) 可导，f(a)=f(b)，则存在 ξ 使 f′(ξ)=0。拉格朗日中值定理：f(b)−f(a)=f′(ξ)(b−a)。柯西中值定理。洛必达法则：0/0 型与 ∞/∞ 型。泰勒公式与麦克劳林展开。函数的单调性、极值与凹凸性。',
    4: '原函数与不定积分：∫f(x)dx=F(x)+C。基本积分表。第一类换元法（凑微分）：∫f(φ(x))φ′(x)dx。第二类换元法：三角代换、根式代换。分部积分：∫u dv=uv−∫v du。有理函数的积分：拆成部分分式。',
    5: '定积分的定义：分割、近似、求和、取极限。定积分的性质：线性、区间可加、估值定理、积分中值定理。变上限积分求导：d/dx ∫a^x f(t)dt=f(x)。牛顿—莱布尼茨公式：∫a^b f(x)dx=F(b)−F(a)。换元积分与分部积分。'
  };

  var api = {
    mulberry32: mulberry32, hashSeed: hashSeed, rngFor: rngFor,
    DAYS: DAYS, DAY_SHORT: DAY_SHORT, PERIODS: PERIODS, SESSION_SECONDS: SESSION_SECONDS, GEN: GEN,
    LAST_PLAYABLE: LAST_PLAYABLE, QUIZ_SLOT: QUIZ_SLOT,
    CHAPTERS: CHAPTERS, SECTIONS: SECTIONS, START_MASTERY: START_MASTERY, COURSES: COURSES,
    INTEL_TYPES: INTEL_TYPES, QUIZ_INTEL: QUIZ_INTEL, INTEL_LABEL: INTEL_LABEL, NOTES: NOTES,
    slotName: slotName, generateWorld: generateWorld, genSlot: genSlot, quizWeightFor: quizWeightFor
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UAWorld = api;
})(typeof window !== 'undefined' ? window : this);
