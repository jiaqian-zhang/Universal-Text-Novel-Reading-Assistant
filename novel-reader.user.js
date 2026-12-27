// ==UserScript==
// @name         通用文本小说阅读助手（字号 / 背景 / 分页）
// @namespace    nr.local.novel.reader
// @version      1.2.1
// @description  在任意网页读文本小说：字号、行距、栏宽、背景主题可调；自动识别正文与「下一章 / 下一页」；沉浸式分页阅读，支持键盘/滚轮/触屏滑动翻页，已适配手机浏览器（Kiwi、Firefox、Via、X浏览器、Userscripts 等）；内置 38ksw / 笔趣阁类站点规则，并带「诊断」自检；面板位置按当前窗口自动夹回可见区，Esc / 点遮罩可关闭面板。
// @author       -
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @noframes
// ==/UserScript==

/*
 * ──────────────── 使用说明 ────────────────
 * 1) 安装后打开任意小说章节页，右下角出现「读」按钮（非小说页按 Alt+R 也能调出）。
 * 2) 点「读」→ 展开控制面板：
 *      字号 / 行距 / 宽度：－ ＋
 *      背景：6 套主题色块 + 自定义取色器
 *      首行缩进、清理干扰（仅阅读器内生效）、自动增强（进章节自动套用）
 *      「沉浸阅读」→ 全屏分页阅读器
 *      「选取正文」→ 手动点一下正文所在的元素，选择器会按网域记住
 * 3) 桌面快捷键
 *      Alt + =  /  Alt + -    字号增大 / 减小
 *      Alt + T                切换主题
 *      Alt + R                打开 / 关闭 沉浸阅读
 *      Alt + ←  /  Alt + →    上一章 / 下一章
 * 4) 阅读器内
 *      键盘：← ↑ PageUp / A 上一页；→ ↓ PageDown / 空格 / D 下一页；
 *            滚轮翻页；N / P 下/上一章；+ / - 字号；M 分页↔滚动；Esc 退出
 *      触屏：左右滑动翻页；点左右两侧翻页；点中间 显示 / 隐藏工具栏
 * 5) 手机适配要点
 *      · 窄屏（≤560px）下控制面板自动变为底部抽屉，按钮加大到可点按尺寸
 *      · 阅读器使用 100dvh + 安全区留白，避开刘海 / 底部小白条
 *      · 阅读器左右留白随屏宽自动收窄，小屏也能排满一整栏
 *      · 「选取正文」支持手指拖动定位 + 轻点选定（不依赖 hover）
 *      · 触屏浏览器建议：Kiwi / Firefox（支持油猴扩展）；iOS 可用 Userscripts / Stay
 *      · 横屏 / 地址栏收起（视口高度变化）自动重新分页；横屏矮视口同样用底部抽屉
 * 6) 站点适配：改脚本顶部 SITE_RULES，或直接在页面里用「选取正文」。
 *    持久化：全部设置与站点规则保存在 GM 存储（无 GM API 时退回 localStorage）。
 * ──────────────────────────────────────────
 */

(function () {
  'use strict';

  /* ============================================================
   * 0. 常量 / 存储 / 默认设置
   * ============================================================ */

  var Z = 2147483600;    // UI 层级
  var GUT = 44;          // 阅读器左右留白（桌面）
  var VUT = 8;           // 阅读器上下留白（桌面）
  var COL_GAP = 56;      // 分栏间距（翻页步长的一部分）

  // 最近几条脚本自身报错，给「诊断」用
  var ERRS = [];
  try {
    window.addEventListener('error', function (e) {
      if (ERRS.length < 5) ERRS.push(String((e && e.message) || 'error') + '@' + ((e && e.lineno) || 0));
    }, true);
  } catch (e) { /* ignore */ }

  /* 触屏 / 窄屏判定 */
  var COARSE = false;
  try { COARSE = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); } catch (e) { /* ignore */ }
  var IS_MOBILE = COARSE || /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|MiuiBrowser|HarmonyOSBrowser/i.test(navigator.userAgent || '');
  function isNarrow() { return (window.innerWidth || 9999) <= 560; }
  function gutSize(w) { return w <= 560 ? 16 : GUT; }
  function vutSize(w) { return w <= 560 ? 6 : VUT; }

  var store = {
    get: function (k, d) {
      try {
        if (typeof GM_getValue === 'function') {
          var v = GM_getValue(k, undefined);
          return (v === undefined || v === null) ? d : v;
        }
        var raw = localStorage.getItem('nr:' + k);
        return raw === null ? d : JSON.parse(raw);
      } catch (e) { return d; }
    },
    set: function (k, v) {
      try {
        if (typeof GM_setValue === 'function') { GM_setValue(k, v); return; }
        localStorage.setItem('nr:' + k, JSON.stringify(v));
      } catch (e) { /* ignore */ }
    }
  };

  var THEMES = [
    { id: 'cream', name: '米黄', bg: '#f6f1e4', fg: '#3a342c' },
    { id: 'white', name: '纯白', bg: '#ffffff', fg: '#1f2328' },
    { id: 'green', name: '护眼', bg: '#c7e6c9', fg: '#1f2d1f' },
    { id: 'gray',  name: '深灰', bg: '#4a4d52', fg: '#e2e5e9' },
    { id: 'night', name: '夜间', bg: '#1c1f24', fg: '#a6acb3' },
    { id: 'black', name: '纯黑', bg: '#000000', fg: '#8a8a8a' }
  ];

  var FONTS = {
    serif: '"Source Han Serif SC","Noto Serif SC","Songti SC",SimSun,"宋体",serif',
    sans:  '-apple-system,"PingFang SC","Microsoft YaHei","微软雅黑",system-ui,sans-serif',
    kai:   '"Kaiti SC",KaiTi,STKaiti,"楷体",serif'
  };

  var DEFAULTS = {
    fontSize: 20,        // px
    lineHeight: 1.8,
    width: 760,          // 阅读栏宽 px
    paraGap: 0.6,        // 段间距 em
    theme: 'cream',
    customBg: '',        // 自定义背景（#rrggbb，空则用主题）
    fontFamily: 'serif',
    indent: true,        // 首行缩进
    pageBg: false,       // 整页背景（原位模式）
    clean: true,         // 阅读器内清理干扰元素
    autoEnhance: true,   // 自动套用原位增强
    launcher: 'auto',    // auto | always | never
    mode: 'page',        // 阅读器模式：page | scroll
    panelPos: null
  };

  var S = Object.assign({}, DEFAULTS, store.get('settings', {}));

  function saveSettings() { store.set('settings', S); }

  /* ============================================================
   * 1. 站点规则
   * ============================================================ */

  // 需要针对某站点写死选择器时，在这里加一行即可，例如：
  // 'www.example.com': { content: '#chaptercontent', next: 'a#next', prev: 'a#prev' }
  var SITE_RULES = {
    // 38看书（3in1_bqg 模板）——站点挂了 WAF，正文/翻页都是固定 id
    '38ksw.com': { content: '#chaptercontent', next: '#pt_next', prev: '#pt_prev', nextpg: '#pt_next', prevpg: '#pt_prev' },
    // 常见笔趣阁系模板（同结构可继续往下加）
    'bqg5200.com': { content: '#chaptercontent' },
    'bqgui.cc': { content: '#chaptercontent' },
    'biquge365.net': { content: '#chaptercontent' }
  };

  // 若干模板站的固定正文容器：命中即优先，避免被一堆广告 div 干扰
  // （越靠前越具体，先把泛化的 #content 放后面）
  var KNOWN_CONTENT = ['#chaptercontent', '#booktxt', '#nr1', '.Readarea', '#txtContent', '#htmlContent', '#article', '#content'];

  function getRules() {
    var saved = store.get('rules', {});
    var out = {};
    var k;
    for (k in SITE_RULES) { if (Object.prototype.hasOwnProperty.call(SITE_RULES, k)) out[k] = SITE_RULES[k]; }
    for (k in saved) { if (Object.prototype.hasOwnProperty.call(saved, k)) out[k] = saved[k]; }
    return out;
  }

  function ruleFor(host) {
    var rules = getRules();
    return rules[host] || rules[host.replace(/^www\./, '')] || null;
  }

  /* ============================================================
   * 2. 正文识别
   * ============================================================ */

  var HINT = /(content|chapter|article|read|text|novel|book|entry|post|body|main|正文|章节)/i;
  var JUNK = [
    'script', 'style', 'iframe', 'noscript', 'template', 'ins', 'embed', 'object',
    'button', 'form', 'input', 'select', 'textarea', 'svg',
    '[class*="ad-"]', '[class*="-ad"]', '[class*="ads"]', '[class*="_ad"]',
    '[id*="ad-"]', '[id*="ads"]', '[class*="advert"]',
    '[class*="share"]', '[class*="recommend"]', '[class*="toolbar"]',
    '[class*="breadcrumb"]', '[class*="pagination"]', '[class*="copyright"]'
  ].join(',');

  function norm(s) { return String(s || '').replace(/\s+/g, ''); }

  // 比 rAF 更可靠的一次性延后（个别环境下 rAF 会被节流/不触发）
  function soon(fn) { setTimeout(fn, 0); }

  // 统计元素内可见文本长度（跳过 script/style 等）
  function textLen(el) {
    if (!el) return 0;
    var n = 0;
    var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode: function (t) {
        var p = t.parentNode;
        if (!p) return NodeFilter.FILTER_REJECT;
        var tag = p.nodeName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var t;
    while ((t = w.nextNode())) n += norm(t.nodeValue).length;
    return n;
  }

  function linkTextLen(el) {
    var n = 0;
    var as = el.getElementsByTagName('a');
    for (var i = 0; i < as.length && i < 200; i++) n += norm(as[i].textContent).length;
    return n;
  }

  function scoreEl(el) {
    if (!el || el.nodeType !== 1) return 0;
    var tag = el.tagName;
    if (tag === 'BODY' || tag === 'HTML') return 0;
    var len = textLen(el);
    if (len < 150) return 0;
    var ll = linkTextLen(el);
    var density = Math.min(1, ll / Math.max(len, 1));
    var score = len * Math.pow(1 - density, 2);
    var links = el.getElementsByTagName('a').length;
    if (links > 25) score *= 0.6;
    if (links > 80) score *= 0.5;
    if (el.getElementsByTagName('p').length >= 3) score *= 1.15;
    if (tag === 'ARTICLE' || tag === 'MAIN') score *= 1.4;
    if (tag === 'PRE') score *= 0.8;
    var cls = typeof el.className === 'string' ? el.className : '';
    if (HINT.test(cls) || HINT.test(el.id || '')) score *= 1.25;
    if (el.closest && el.closest('nav,header,footer,aside,form')) score *= 0.25;
    return score;
  }

  // 向下收敛：剥掉「只包了一个大子元素」的壳容器，尽量落到真正的正文块
  function convergeDown(cur) {
    if (!cur) return cur;
    for (var k = 0; k < 6; k++) {
      var kids = [];
      for (var j = 0; j < cur.children.length; j++) {
        var c = cur.children[j];
        if (c.tagName === 'SCRIPT' || c.tagName === 'STYLE' || c.tagName === 'BR') continue;
        kids.push(c);
      }
      if (!kids.length || kids.length > 3) break;
      var maxKid = null;
      var maxLen = 0;
      for (var m = 0; m < kids.length; m++) {
        var l = textLen(kids[m]);
        if (l > maxLen) { maxLen = l; maxKid = kids[m]; }
      }
      if (maxKid && maxLen > 200 && maxLen >= textLen(cur) * 0.9) cur = maxKid;
      else break;
    }
    return cur;
  }

  // 去已知模板容器里挑最像正文的那个
  function pickKnown() {
    var best = null, bestScore = 0;
    for (var i = 0; i < KNOWN_CONTENT.length; i++) {
      var nodes;
      try { nodes = document.querySelectorAll(KNOWN_CONTENT[i]); } catch (e) { continue; }
      for (var j = 0; j < nodes.length; j++) {
        var el = nodes[j];
        if (!el || textLen(el) < 300) continue;
        var s = scoreEl(el);
        if (s > bestScore) { bestScore = s; best = el; }
      }
    }
    return best ? convergeDown(best) : null;
  }

  // 返回正文元素；识别失败返回 null
  function pickContent() {
    var rule = ruleFor(location.hostname);
    if (rule && rule.content) {
      try {
        var fixed = document.querySelector(rule.content);
        if (fixed && textLen(fixed) > 80) return fixed;
      } catch (e) { /* 选择器写错则忽略 */ }
    }
    if (!document.body) return null;

    var known = pickKnown();
    if (known) return known;

    var list = document.querySelectorAll('article,main,[itemprop="articleBody"],div,section,td');
    var best = null;
    var bestScore = 0;
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      var cls = typeof el.className === 'string' ? el.className : '';
      var hinted = HINT.test(cls) || HINT.test(el.id || '') || el.tagName === 'ARTICLE' || el.tagName === 'MAIN';
      if (!hinted && el.getElementsByTagName('p').length < 3) continue;
      var s = scoreEl(el);
      if (s > bestScore) { bestScore = s; best = el; }
    }

    if (!best || bestScore <= 0) {
      return textLen(document.body) > 300 ? document.body : null;
    }

    // 向下收敛：剥掉「只包了一个大子元素」的壳容器
    return convergeDown(best);
  }

  function pageTitle(src) {
    var t = '';
    if (src) {
      var h = src.querySelector('h1,h2,h3');
      if (h) t = (h.textContent || '').trim();
    }
    if (!t) {
      var h1 = document.querySelector('h1');
      if (h1) t = (h1.textContent || '').trim();
    }
    if (!t) t = (document.title || '').split(/[|_\-—–]/)[0].trim();
    return t.slice(0, 100);
  }

  /* ============================================================
   * 3. 章节 / 翻页链接识别
   * ============================================================ */

  var RE = {
    nextch: /^(下一章节?|下一章節|下一章|下一节|下一節|下一回|下一篇|下章|下壹章|next\s*chapter)$/i,
    prevch: /^(上一章节?|上一章節|上一章|上一节|上一節|上一回|上一篇|上章|prev\s*chapter)$/i,
    nextpg: /^(下一页|下一頁|下页|下頁|下一頁面|next\s*page|next|>>|»|›)$/i,
    prevpg: /^(上一页|上一頁|上页|上頁|上一頁面|prev\s*page|previous|prev|<<|«|‹)$/i
  };

  function visible(a) {
    try {
      if (!a) return false;
      if (a.offsetWidth || a.offsetHeight) return true;
      var r = a.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    } catch (e) { return false; }
  }

  // kind: nextch | prevch | nextpg | prevpg
  function findLink(kind) {
    var rule = ruleFor(location.hostname);
    var keyMap = { nextch: 'next', prevch: 'prev', nextpg: 'nextpg', prevpg: 'prevpg' };
    if (rule && rule[keyMap[kind]]) {
      try {
        var s = document.querySelector(rule[keyMap[kind]]);
        if (s && s.href) return s;
      } catch (e) { /* ignore */ }
    }

    if (kind === 'nextch') {
      var rel = document.querySelector('link[rel="next"], a[rel="next"]');
      if (rel && rel.href && rel.tagName === 'A' && visible(rel)) return rel;
    }

    var re = RE[kind];
    var as = document.querySelectorAll('a[href], button');
    for (var i = 0; i < as.length && i < 800; i++) {
      var a = as[i];
      var href = a.getAttribute('href') || '';
      var txt = norm(a.textContent).replace(/[（）()\[\]【】「」<>›«»·:：\-—=_→←]/g, '');
      if (!txt || txt.length > 12) continue;
      if (a.tagName === 'A' && (!href || href.indexOf('javascript:') === 0 || href === '#')) continue;
      if (!re.test(txt)) continue;
      if (a.tagName === 'A' && !visible(a)) continue;
      return a;
    }
    return null;
  }

  function followLink(a) {
    if (!a) return false;
    try { sessionStorage.setItem('nr:resume', '1'); } catch (e) { /* ignore */ }
    if (a.tagName === 'A' && a.href) location.href = a.href;
    else a.click();
    return true;
  }

  function gotoChapter(kind) {
    var a = findLink(kind);
    if (!a) {
      toast(kind === 'nextch' ? '没找到「下一章」链接' : kind === 'prevch' ? '没找到「上一章」链接' : '没找到翻页链接');
      return;
    }
    followLink(a);
  }

  // 章节页判定：有正文 + 有上下章/下一页导航，才认为「值得自动增强」，避免乱改普通网页
  function isChapterPage(el) {
    try {
      if (!el || textLen(el) < 400) return false;
      return !!(findLink('nextch') || findLink('nextpg') || findLink('prevch'));
    } catch (e) { return false; }
  }

  // 上/下章按钮可用性缓存，避免重渲染时反复扫描全页链接
  var navCache = null;
  function navState() {
    var now = Date.now();
    if (!navCache || now - navCache.t > 1500) {
      navCache = {
        t: now,
        next: !!findLink('nextch'), prev: !!findLink('prevch'),
        nextpg: !!findLink('nextpg'), prevpg: !!findLink('prevpg')
      };
    }
    return navCache;
  }

  /* ============================================================
   * 4. 主题计算
   * ============================================================ */

  function hexLum(hex) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (!/^[0-9a-f]{6}$/i.test(h)) return 0.5;
    var r = parseInt(h.slice(0, 2), 16) / 255;
    var g = parseInt(h.slice(2, 4), 16) / 255;
    var b = parseInt(h.slice(4, 6), 16) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function theme() {
    if (S.customBg && /^#[0-9a-f]{6}$/i.test(S.customBg)) {
      return { id: 'custom', name: '自定义', bg: S.customBg, fg: hexLum(S.customBg) > 0.55 ? '#1f2328' : '#d9d9d9' };
    }
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === S.theme) return THEMES[i];
    return THEMES[0];
  }

  /* ============================================================
   * 5. UI 构建（单一 Shadow DOM 宿主）
   * ============================================================ */

  var ui = null;
  var readerOpen = false;
  var pages = 1;
  var page = 0;
  var enhEl = null;
  var fabLocked = false;
  var lastWheel = 0;
  var toastTimer = null;

  var CSS = `
:host{all:initial;}
*,*::before,*::after{box-sizing:border-box;}
[hidden]{display:none !important;}

/* ---------- 悬浮按钮 ---------- */
.fab{
  position:fixed;right:18px;bottom:96px;width:40px;height:40px;border-radius:50%;
  display:flex;align-items:center;justify-content:center;
  background:#2b2f36;color:#fff;font:600 15px/1 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;
  box-shadow:0 4px 14px rgba(0,0,0,.28);cursor:pointer;opacity:.55;transition:opacity .18s,transform .18s;
  pointer-events:auto;user-select:none;
}
.fab:hover{opacity:1;transform:translateY(-1px);}

/* ---------- 控制面板 ---------- */
.pnl-mask{
  display:none;position:fixed;inset:0;z-index:1;
  background:rgba(0,0,0,.32);pointer-events:auto;
}
.pnl{
  position:fixed;top:84px;right:16px;width:254px;z-index:2;
  background:#fbfbfa;color:#23252a;border:1px solid #d9dadc;border-radius:10px;
  box-shadow:0 10px 34px rgba(0,0,0,.2);
  font:13px/1.45 -apple-system,"PingFang SC","Microsoft YaHei",system-ui,sans-serif;
  pointer-events:auto;user-select:none;overflow:hidden;
}
.pnl .hd{
  display:flex;align-items:center;gap:6px;padding:8px 10px;background:#f1f1ef;
  border-bottom:1px solid #e3e3e1;cursor:move;
}
.pnl .hd .brand{font-weight:600;font-size:12.5px;letter-spacing:.3px;color:#333;}
.pnl .hd .grow{flex:1;}
.pnl .bd{padding:10px;display:flex;flex-direction:column;gap:8px;}
.row{display:flex;align-items:center;gap:6px;}
.row>label{width:38px;flex:0 0 38px;color:#6a6d73;font-size:12px;}
.row .val{flex:1;text-align:center;font-variant-numeric:tabular-nums;color:#23252a;font-size:12.5px;}
button{
  font:inherit;font-size:12px;line-height:1;padding:6px 8px;border-radius:6px;cursor:pointer;
  border:1px solid #cfd0d2;background:#fff;color:#23252a;transition:background .12s;
}
button:hover{background:#f0f0ee;}
button:active{transform:translateY(1px);}
button:disabled{opacity:.38;cursor:default;transform:none;}
button.mini{padding:5px 9px;}
button.primary{background:#2b2f36;border-color:#2b2f36;color:#fff;font-weight:600;}
button.primary:hover{background:#3a4049;}
.swatches{display:flex;gap:5px;flex:1;}
.sw{
  width:20px;height:20px;border-radius:5px;border:1px solid rgba(0,0,0,.22);cursor:pointer;position:relative;
}
.sw.on{outline:2px solid #2b2f36;outline-offset:1px;}
input[type=color]{
  width:24px;height:22px;padding:0;border:1px solid #cfd0d2;border-radius:5px;background:#fff;cursor:pointer;
}
.chk{display:flex;flex-wrap:wrap;gap:4px 10px;}
.chk label{display:flex;align-items:center;gap:4px;font-size:12px;color:#3c3f45;cursor:pointer;width:auto;}
.chk input{margin:0;cursor:pointer;}
select{
  flex:1;font:inherit;font-size:12px;padding:5px 6px;border-radius:6px;
  border:1px solid #cfd0d2;background:#fff;color:#23252a;cursor:pointer;
}
.hint{font-size:11px;color:#8b8e94;line-height:1.5;border-top:1px dashed #e3e3e1;padding-top:7px;}
.hint .diag{
  display:inline-block;margin-left:6px;color:#2f6fd0;cursor:pointer;
  text-decoration:underline;text-underline-offset:2px;
}
.row .btns{display:flex;gap:5px;flex:1;}
.row .btns button{flex:1;}

/* ---------- 沉浸阅读器 ---------- */
.reader{
  position:fixed;inset:0;z-index:1;display:flex;flex-direction:column;
  background:var(--bg);color:var(--fg);pointer-events:auto;
  font-family:var(--ff);
}
.reader .top,.reader .bottom{
  flex:0 0 auto;display:flex;align-items:center;gap:6px;
  padding:7px 14px;
  font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;font-size:13px;
  opacity:.92;
}
.reader .top{border-bottom:1px solid rgba(128,128,128,.22);}
.reader .bottom{border-top:1px solid rgba(128,128,128,.22);}
.reader .top .title{
  flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  font-size:12.5px;opacity:.85;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;
}
.reader button{
  font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;
  font-size:12.5px;padding:6px 10px;border-radius:6px;cursor:pointer;
  border:1px solid rgba(128,128,128,.35);background:rgba(128,128,128,.13);color:inherit;
  flex:0 0 auto;white-space:nowrap;
}
.reader button:hover{background:rgba(128,128,128,.26);}
.reader button:disabled{opacity:.3;cursor:default;}
.reader .stage{flex:1 1 auto;position:relative;overflow:hidden;min-height:0;display:flex;align-items:center;justify-content:center;}
.reader .pane{position:relative;overflow:hidden;}
.reader .flow{
  will-change:transform;
  transition:transform .16s ease-out;
  column-fill:auto;
  text-align:justify;
  font-size:var(--fs);
  line-height:var(--lh);
  overflow-wrap:break-word;
  word-break:break-word;
}
.reader .flow :where(p){
  margin:0 0 var(--pm);
  text-indent:var(--indent);
  padding:0;
}
.reader .flow :where(h1,h2,h3,h4){
  margin:.5em 0 .6em;text-indent:0;font-size:1.14em;line-height:1.5;
}
.reader .flow :where(div,section,span,font,td,li,em,strong,b,i,u){
  font-size:inherit;color:inherit;background-color:transparent;
}
.reader .flow img{max-width:100%;max-height:100%;height:auto;display:block;margin:.5em auto;}
.reader .pager{
  min-width:74px;text-align:center;font-variant-numeric:tabular-nums;font-size:12.5px;opacity:.8;
  font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;
}
.reader .sep{flex:1;}

/* ---------- 提示 / 拾取提示 ---------- */
.toast{
  position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:5;
  background:rgba(20,22,26,.9);color:#fff;padding:8px 15px;border-radius:8px;
  font:12.5px/1.5 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;
  pointer-events:none;max-width:70vw;text-align:center;
}
.pickbar{
  position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:5;
  background:#ff6b35;color:#fff;padding:8px 16px;border-radius:8px;
  font:12.5px/1.5 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;
  box-shadow:0 6px 20px rgba(0,0,0,.25);
  display:flex;align-items:center;gap:12px;white-space:nowrap;
}
.pickbar .pk-cancel{
  border:1px solid rgba(255,255,255,.75);border-radius:6px;padding:2px 9px;
  font-size:12px;cursor:pointer;background:rgba(0,0,0,.12);
}

/* ---------- 触屏 / 手机适配 ---------- */
button,.fab,.sw,.swatches,select,.pnl .hd{touch-action:manipulation;}
.reader{-webkit-text-size-adjust:100%;text-size-adjust:100%;overscroll-behavior:none;}
.reader .stage{overscroll-behavior:contain;touch-action:pan-y;}
.reader.bars-hidden .top,.reader.bars-hidden .bottom{display:none;}
.reader .top{padding-top:calc(7px + env(safe-area-inset-top));}
.reader .bottom{padding-bottom:calc(7px + env(safe-area-inset-bottom));}

/* 手机竖屏窄宽度 + 横屏矮高度：都切到底部抽屉 / 紧凑工具栏 */
@media (max-width:560px),(max-height:520px){
  .fab{width:46px;height:46px;right:14px;bottom:78px;opacity:.72;font-size:17px;}
  .pnl-mask{display:block;}
  .pnl{
    top:auto !important;bottom:0 !important;left:0 !important;right:0 !important;
    width:auto;border-radius:14px 14px 0 0;max-height:76vh;overflow:auto;
    box-shadow:0 -8px 30px rgba(0,0,0,.28);
  }
  .pnl .hd{cursor:default;padding:10px 14px;position:sticky;top:0;z-index:2;}
  .pnl .hd .brand{font-size:13.5px;}
  .pnl .hd .brand::after{content:" · 手机版";font-weight:400;color:#8b8e94;font-size:11.5px;}
  .pnl .bd{padding:6px 14px calc(16px + env(safe-area-inset-bottom));gap:10px;}
  .row>label{width:40px;flex:0 0 40px;font-size:12.5px;}
  .row .val{font-size:13.5px;}
  button{font-size:13px;padding:9px 10px;border-radius:8px;}
  button.mini{padding:8px 12px;}
  .sw{width:26px;height:26px;border-radius:6px;}
  input[type=color]{width:34px;height:26px;}
  select{font-size:13px;padding:8px 8px;border-radius:8px;}
  .chk{gap:8px 14px;}
  .chk label{font-size:13px;padding:3px 0;}
  .chk input{width:16px;height:16px;}
  .hint{font-size:11.5px;padding-bottom:2px;}
  .row[data-mobile-hide]{display:none;}
  .reader .top,.reader .bottom{padding:6px 8px;gap:4px;flex-wrap:nowrap;overflow:hidden;}
  .reader .top .title{font-size:11.5px;flex:1 1 40%;}
  .reader button{font-size:12px;padding:8px 7px;border-radius:7px;}
  .reader .pager{min-width:52px;font-size:12px;}
  .reader .bottom button{padding:9px 8px;}
  .toast{bottom:110px;font-size:12.5px;max-width:86vw;}
  .pickbar{top:auto;bottom:24px;font-size:12.5px;max-width:92vw;}
}

/* 超窄屏（≈320-400px，老机型/分屏）再收一档，保证工具栏单行且不折字 */
@media (max-width:400px){
  .reader .top,.reader .bottom{padding:6px 6px;gap:4px;}
  .reader button{font-size:12px;padding:8px 6px;border-radius:6px;}
  .reader .top .title{font-size:11px;flex:1 1 20%;min-width:0;}
  .reader .pager{min-width:0;font-size:11.5px;}
  .reader .bottom button{padding:9px 6px;}
}
`;

  var HTML = `
<button class="fab" data-act="fab" title="阅读助手（Alt+R）">读</button>
<div class="pnl-mask" data-act="collapse" hidden></div>

<section class="pnl" hidden>
  <div class="hd" data-drag>
    <span class="brand">阅读助手</span>
    <span class="grow"></span>
    <button class="mini" data-act="collapse" title="收起">－</button>
  </div>
  <div class="bd">
    <div class="row">
      <label>字号</label>
      <button class="mini" data-act="fs-">－</button>
      <span class="val" data-v="fs">20px</span>
      <button class="mini" data-act="fs+">＋</button>
    </div>
    <div class="row">
      <label>行距</label>
      <button class="mini" data-act="lh-">－</button>
      <span class="val" data-v="lh">1.8</span>
      <button class="mini" data-act="lh+">＋</button>
    </div>
    <div class="row" data-mobile-hide>
      <label>宽度</label>
      <button class="mini" data-act="w-">－</button>
      <span class="val" data-v="w">760px</span>
      <button class="mini" data-act="w+">＋</button>
    </div>
    <div class="row">
      <label>背景</label>
      <div class="swatches" data-sw></div>
      <input type="color" data-act="pick-bg" title="自定义背景色" value="#f6f1e4">
    </div>
    <div class="row">
      <label>字体</label>
      <select data-act="font">
        <option value="serif">衬线（宋体）</option>
        <option value="sans">无衬线（黑体）</option>
        <option value="kai">楷体</option>
      </select>
    </div>
    <div class="chk">
      <label><input type="checkbox" data-act="indent">首行缩进</label>
      <label><input type="checkbox" data-act="clean">清理干扰</label>
      <label><input type="checkbox" data-act="pagebg">整页背景</label>
      <label><input type="checkbox" data-act="auto">自动增强</label>
      <label><input type="checkbox" data-act="alias">常驻按钮</label>
    </div>
    <div class="row">
      <label></label>
      <div class="btns">
        <button class="primary" data-act="reader">沉浸阅读</button>
        <button data-act="pick-el">选取正文</button>
      </div>
    </div>
    <div class="row">
      <label></label>
      <div class="btns">
        <button data-act="prevch">上一章</button>
        <button data-act="nextch">下一章</button>
        <button data-act="reset">重置</button>
      </div>
    </div>
    <div class="hint"><span data-v="hint"></span><a class="diag" data-act="diag" title="识别不对时点这里，复制自检信息">诊断</a></div>
  </div>
</section>

<div class="reader" hidden>
  <div class="top">
    <div class="title"></div>
    <button data-act="fs-">A－</button>
    <button data-act="fs+">A＋</button>
    <button data-act="theme">主题</button>
    <button data-act="mode">分页</button>
    <button data-act="close">退出 Esc</button>
  </div>
  <div class="stage"><div class="pane"><div class="flow"></div></div></div>
  <div class="bottom">
    <button data-act="prevpg">← 上一页</button>
    <span class="pager">1 / 1</span>
    <button data-act="nextpg">下一页 →</button>
    <span class="sep"></span>
    <button data-act="prevch">上一章</button>
    <button data-act="nextch">下一章</button>
  </div>
</div>

<div class="pickbar" hidden>点击要作为「正文」的元素 · Esc 取消</div>
<div class="toast" hidden></div>
`;

  function buildUI() {
    if (ui) return ui;
    var host = document.createElement('div');
    host.id = 'nr-host';
    host.style.cssText = 'position:fixed !important;inset:0 !important;z-index:' + Z +
      ' !important;pointer-events:none !important;display:block !important;margin:0 !important;padding:0 !important;';

    var sh = host.attachShadow({ mode: 'open' });
    var style = document.createElement('style');
    style.textContent = CSS;
    sh.appendChild(style);

    var wrap = document.createElement('div');
    wrap.innerHTML = HTML;
    while (wrap.firstChild) sh.appendChild(wrap.firstChild);

    (document.body || document.documentElement).appendChild(host);

    ui = {
      host: host,
      shadow: sh,
      fab: sh.querySelector('.fab'),
      mask: sh.querySelector('.pnl-mask'),
      pnl: sh.querySelector('.pnl'),
      reader: sh.querySelector('.reader'),
      title: sh.querySelector('.reader .title'),
      stage: sh.querySelector('.reader .stage'),
      pane: sh.querySelector('.reader .pane'),
      flow: sh.querySelector('.reader .flow'),
      pager: sh.querySelector('.reader .pager'),
      btnPrevPg: sh.querySelector('[data-act="prevpg"]'),
      btnNextPg: sh.querySelector('[data-act="nextpg"]'),
      btnPrevCh: sh.querySelector('.reader [data-act="prevch"]'),
      btnNextCh: sh.querySelector('.reader [data-act="nextch"]'),
      toast: sh.querySelector('.toast'),
      pickbar: sh.querySelector('.pickbar')
    };

    // 主题色块
    var sw = sh.querySelector('[data-sw]');
    THEMES.forEach(function (t) {
      var b = document.createElement('div');
      b.className = 'sw';
      b.dataset.theme = t.id;
      b.title = t.name;
      b.style.background = t.bg;
      b.style.borderColor = 'rgba(0,0,0,.22)';
      sw.appendChild(b);
    });

    bindUI();
    bindGestures();
    ui.fab.hidden = S.launcher !== 'always';

    // 手机端用更贴合触屏的文案
    if (IS_MOBILE) {
      var closeBtn = sh.querySelector('.reader [data-act="close"]');
      if (closeBtn) closeBtn.textContent = '退出';
      ui.pickbar.textContent = '轻点要作为「正文」的元素';
      var cancel = document.createElement('span');
      cancel.className = 'pk-cancel';
      cancel.dataset.act = 'pick-cancel';
      cancel.textContent = '取消';
      ui.pickbar.appendChild(cancel);
    }

    renderPanel();
    return ui;
  }

  /* 还原上次拖拽的位置，但必须夹回当前视口：
     换窗口大小 / 换显示器 / 改浏览器缩放后，记忆坐标可能整块落在屏幕外，
     面板会「打开了却看不见」，同时悬浮球被隐藏 —— 看起来就像点了没反应。 */
  function applyPanelPos() {
    if (!ui || isNarrow() || !S.panelPos) return;
    var p = ui.pnl;
    var l = parseFloat(S.panelPos.left);
    var t = parseFloat(S.panelPos.top);
    if (!isFinite(l) || !isFinite(t)) {          // 存了脏值（如 "auto"）直接丢弃
      S.panelPos = null;
      saveSettings();
      return;
    }
    p.style.left = l + 'px';
    p.style.top = t + 'px';
    p.style.right = 'auto';
    var r = p.getBoundingClientRect();
    if (!r.width || !r.height) return;            // 还没布局好，下次再夹
    var vw = window.innerWidth, vh = window.innerHeight;
    // 整块面板都夹进视口（面板比视口还高时退回顶部，至少标题栏可拖）
    var x = Math.min(Math.max(4, r.left), Math.max(4, vw - r.width - 4));
    var y = Math.min(Math.max(4, r.top), Math.max(4, vh - r.height - 4));
    if (Math.abs(x - r.left) > 1 || Math.abs(y - r.top) > 1) {
      x = Math.round(x); y = Math.round(y);
      p.style.left = x + 'px';
      p.style.top = y + 'px';
      S.panelPos = { left: x + 'px', top: y + 'px' };
      saveSettings();
    }
  }

  /* ============================================================
   * 6. 面板渲染 / 设置变更
   * ============================================================ */

  function renderPanel() {
    if (!ui) return;
    var sh = ui.shadow;
    var t = theme();

    sh.querySelector('[data-v="fs"]').textContent = S.fontSize + 'px';
    sh.querySelector('[data-v="lh"]').textContent = Number(S.lineHeight).toFixed(2);
    sh.querySelector('[data-v="w"]').textContent = S.width + 'px';

    sh.querySelectorAll('.sw').forEach(function (b) {
      b.classList.toggle('on', !S.customBg && b.dataset.theme === S.theme);
    });
    var colorInput = sh.querySelector('[data-act="pick-bg"]');
    colorInput.value = /^#[0-9a-f]{6}$/i.test(t.bg) ? t.bg : '#ffffff';

    sh.querySelector('[data-act="font"]').value = S.fontFamily;
    sh.querySelector('[data-act="indent"]').checked = !!S.indent;
    sh.querySelector('[data-act="clean"]').checked = !!S.clean;
    sh.querySelector('[data-act="pagebg"]').checked = !!S.pageBg;
    sh.querySelector('[data-act="auto"]').checked = !!S.autoEnhance;
    sh.querySelector('[data-act="alias"]').checked = S.launcher === 'always';

    sh.querySelector('.reader [data-act="mode"]').textContent = S.mode === 'page' ? '分页' : '滚动';
    var nv = navState();
    ui.btnPrevCh.disabled = !nv.prev;
    ui.btnNextCh.disabled = !nv.next;

    var hint = sh.querySelector('[data-v="hint"]');
    if (hint) {
      hint.textContent = IS_MOBILE
        ? '左右滑动翻页 · 点左右两侧翻页 · 点中间隐藏工具栏'
        : 'Alt+= / Alt+- 字号 · Alt+T 换主题 · Alt+R 沉浸 · Alt+←/→ 上下章';
    }

    applyThemeVars();
  }

  function applyThemeVars() {
    if (!ui) return;
    var t = theme();
    var sh = ui.shadow;
    // 阅读器
    ui.reader.style.setProperty('--bg', t.bg);
    ui.reader.style.setProperty('--fg', t.fg);
    ui.reader.style.setProperty('--fs', S.fontSize + 'px');
    ui.reader.style.setProperty('--lh', String(S.lineHeight));
    ui.reader.style.setProperty('--pm', S.paraGap + 'em');
    ui.reader.style.setProperty('--indent', S.indent ? '2em' : '0');
    ui.reader.style.setProperty('--ff', FONTS[S.fontFamily] || FONTS.serif);
    void sh;
  }

  function refresh(opts) {
    opts = opts || {};
    saveSettings();
    renderPanel();
    if (!readerOpen) applyInPlace(false);
    if (readerOpen && opts.relayout !== false) {
      if (opts.full) relayout(false);
      else relayout(true);
    }
  }

  /* ============================================================
   * 7. 原位增强
   * ============================================================ */

  var LIGHT_CSS = `
.nr-enh{
  background-color:var(--nr-bg) !important;
  color:var(--nr-fg) !important;
  font-size:var(--nr-fs) !important;
  line-height:var(--nr-lh) !important;
  max-width:var(--nr-w) !important;
  margin-left:auto !important;
  margin-right:auto !important;
  margin-top:0 !important;
  margin-bottom:0 !important;
  padding:1.6em 1.9em !important;
  box-sizing:border-box !important;
  text-align:justify !important;
  border-radius:8px !important;
  overflow-wrap:break-word !important;
  word-break:break-word !important;
}
.nr-enh :where(p,span,font,td,th,li,em,strong,b,i,u,div,section,article,blockquote){
  color:inherit !important;
  font-size:inherit !important;
  line-height:inherit !important;
  background-color:transparent !important;
}
.nr-enh :where(h1,h2,h3,h4,h5,h6){color:inherit !important;}
.nr-enh :where(p){
  margin:0 0 var(--nr-pm) !important;
  text-indent:var(--nr-indent) !important;
  padding:0 !important;
}
.nr-enh img{max-width:100% !important;height:auto !important;}
/* 站点自带的「第 N 章（2/3）」「本章未完，点击下一页继续阅读」这类分页提示，读的时候是噪音 */
.nr-enh :where(.chapter-page-info,.chapterinfo,.page-info,.pageinfo){display:none !important;}
html.nr-lock,html.nr-lock body{overflow:hidden !important;}
html.nr-pagebg{background-color:var(--nr-pagebg,#fff) !important;}
html.nr-pagebg body{background-color:transparent !important;background-image:none !important;}
@media (max-width:560px){
  .nr-enh{
    padding:0.9em 1.05em !important;
    border-radius:0 !important;
    max-width:100% !important;
  }
}
`;

  function injectLightStyle() {
    if (document.getElementById('nr-light-style')) return;
    var st = document.createElement('style');
    st.id = 'nr-light-style';
    st.textContent = LIGHT_CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  function applyInPlace(force) {
    injectLightStyle();
    if (force || !enhEl || !enhEl.isConnected) enhEl = pickContent();
    var t = theme();
    var root = document.documentElement;

    document.querySelectorAll('.nr-enh').forEach(function (n) {
      if (n !== enhEl) n.classList.remove('nr-enh');
    });

    if (enhEl) {
      enhEl.classList.add('nr-enh');
      enhEl.style.setProperty('--nr-bg', t.bg);
      enhEl.style.setProperty('--nr-fg', t.fg);
      enhEl.style.setProperty('--nr-fs', S.fontSize + 'px');
      enhEl.style.setProperty('--nr-lh', String(S.lineHeight));
      enhEl.style.setProperty('--nr-w', S.width + 'px');
      enhEl.style.setProperty('--nr-indent', S.indent ? '2em' : '0');
      enhEl.style.setProperty('--nr-pm', S.paraGap + 'em');
      root.classList.toggle('nr-pagebg', !!S.pageBg);
      root.style.setProperty('--nr-pagebg', t.bg);
    }
    syncFab();
  }

  function syncFab() {
    if (!ui) return;
    var show = fabLocked || S.launcher === 'always';
    if (!show && S.launcher === 'auto') show = looksLikeNovel();
    ui.fab.hidden = !show || readerOpen || !ui.pnl.hidden;
  }

  function looksLikeNovel() {
    try {
      if (!document.body) return false;
      if (textLen(document.body) < 600) return false;
      var el = (enhEl && enhEl.isConnected) ? enhEl : pickContent();
      if (el && isChapterPage(el)) return true;
      // 兜底：正文够长就把入口露出来。手机上没有 Alt+R，指望不上快捷键，
      // 站点导航若是 JS 生成的（识别不到「下一章」），否则就彻底进不去了。
      return !!(el && textLen(el) >= 600);
    } catch (e) { return false; }
  }

  // 自动套用：只在「像章节页」时改样式，普通网页保持原样
  function autoApply() {
    var el = (enhEl && enhEl.isConnected) ? enhEl : pickContent();
    enhEl = el;
    if (el && isChapterPage(el)) {
      applyInPlace(false);
    } else {
      document.querySelectorAll('.nr-enh').forEach(function (n) { n.classList.remove('nr-enh'); });
      syncFab();
    }
  }

  /* ============================================================
   * 8. 沉浸阅读器
   * ============================================================ */

  function buildContent(src) {
    var c = src.cloneNode(true);

    // 懒加载图片
    c.querySelectorAll('img').forEach(function (img) {
      var lazy = img.getAttribute('data-src') || img.getAttribute('data-original') ||
        img.getAttribute('data-lazy-src') || img.getAttribute('data-echo');
      if (lazy) img.setAttribute('src', lazy);
    });

    if (S.clean) {
      try { c.querySelectorAll(JUNK).forEach(function (n) { n.remove(); }); } catch (e) { /* ignore */ }
    }

    // 站点插在正文里的分页/催更提示，进阅读器一律去掉
    try {
      c.querySelectorAll('.chapter-page-info,.chapterinfo,.page-info,.pageinfo').forEach(function (n) { n.remove(); });
      c.querySelectorAll('p,div,span,a,em,strong,font').forEach(function (n) {
        if (n.children.length) return;
        var t = norm(n.textContent);
        if (!t || t.length > 40) return;
        if (/^(本章未完.*|.*点击下一页继续阅读.*|.*加入书签.*|第.{1,12}章.{0,10}[（(]\s*\d+\s*\/\s*\d+\s*[)）])$/.test(t)) n.remove();
      });
    } catch (e) { /* ignore */ }

    // 链接变纯文本，避免阅读中误跳
    c.querySelectorAll('a').forEach(function (a) {
      var frag = document.createDocumentFragment();
      while (a.firstChild) frag.appendChild(a.firstChild);
      a.parentNode && a.parentNode.replaceChild(frag, a);
    });

    var out = document.createDocumentFragment();
    while (c.firstChild) out.appendChild(c.firstChild);

    // 清掉所有属性（保留图片必要属性），彻底摆脱站点样式
    out.querySelectorAll('*').forEach(function (n) {
      var isImg = n.tagName === 'IMG';
      var attrs = [];
      for (var i = 0; i < n.attributes.length; i++) attrs.push(n.attributes[i].name);
      attrs.forEach(function (name) {
        var low = name.toLowerCase();
        if (isImg && (low === 'src' || low === 'srcset' || low === 'alt')) return;
        n.removeAttribute(name);
      });
    });
    return out;
  }

  function openReader() {
    buildUI();
    if (readerOpen) return;
    var src = pickContent();
    if (!src || textLen(src) < 80) {
      showPanel(true);
      toast('没识别到正文，请点面板里的「选取正文」手动指定');
      return;
    }
    enhEl = src;

    var title = pageTitle(src);
    var frag = buildContent(src);
    var dup = frag.querySelector('h1,h2,h3');
    if (dup && (dup.textContent || '').trim() === title) dup.remove();

    // 属性清理后若正文空虚，退回原节点
    var probe = document.createElement('div');
    probe.appendChild(frag.cloneNode(true));
    if (norm(probe.textContent).length < 40) {
      frag = buildContent(src);
    }

    ui.flow.replaceChildren(frag);
    ui.title.textContent = title || '阅读模式';
    ui.title.title = title || '';

    showPanel(false);
    ui.fab.hidden = true;
    ui.reader.hidden = false;
    readerOpen = true;

    document.documentElement.classList.add('nr-lock');
    applyThemeVars();

    page = 0;
    pages = 1;
    // 同步布局一次（不依赖 rAF，某些环境 rAF 会延后），再补一次以吃掉字体/图片回流的差异
    relayout(false);
    updatePager();
    bindReaderKeys(true);
    soon(function () {
      if (!readerOpen) return;
      relayout(false);
      updatePager();
    });
  }

  function closeReader() {
    if (!readerOpen) return;
    readerOpen = false;
    bindReaderKeys(false);
    if (ui) {
      ui.reader.hidden = true;
      ui.flow.replaceChildren();
      ui.flow.style.transform = 'none';
    }
    document.documentElement.classList.remove('nr-lock');
    syncFab();
  }

  function measureTotal(fl, W0) {
    var total = fl.scrollWidth || 0;
    if (total <= W0 + 4) {
      // 兜底：用最后一个子元素的位置估算总宽
      var kids = fl.children;
      if (kids.length) {
        var last = kids[kids.length - 1];
        var r = last.getBoundingClientRect();
        var fr = fl.getBoundingClientRect();
        var right = r.right - fr.left;
        if (right > total) total = right;
      }
    }
    return total;
  }

  var pendingRatio = null;

  // 分页 / 滚动 互切时保留阅读位置
  function toggleMode() {
    if (!ui) return;
    if (S.mode === 'page') {
      pendingRatio = pages > 1 ? page / (pages - 1) : 0;
    } else {
      var st = ui.stage;
      var max = st.scrollHeight - st.clientHeight;
      pendingRatio = max > 4 ? st.scrollTop / max : 0;
    }
    S.mode = S.mode === 'page' ? 'scroll' : 'page';
    refresh({ full: true });
  }

  function relayout(preserve) {
    if (!readerOpen || !ui) return;
    var st = ui.stage;
    var pane = ui.pane;
    var fl = ui.flow;

    var gut = gutSize(st.clientWidth);
    var vut = vutSize(st.clientWidth);
    var avail = st.clientWidth - gut * 2;
    if (avail < 100) return;
    var W0 = Math.min(avail, Math.max(320, S.width));
    var H0 = Math.max(100, st.clientHeight - vut * 2);

    var keepRatio = pendingRatio !== null || preserve;
    var ratio = pendingRatio !== null ? pendingRatio : (pages > 1 ? page / (pages - 1) : 0);

    pane.style.width = W0 + 'px';
    fl.style.width = W0 + 'px';
    fl.style.margin = '0';

    if (S.mode === 'page') {
      st.style.display = 'flex';
      st.style.alignItems = 'center';
      st.style.justifyContent = 'center';
      st.style.overflowY = 'hidden';
      st.style.overflowX = 'hidden';
      pane.style.height = H0 + 'px';
      pane.style.margin = '0';
      fl.style.transition = 'none';
      fl.style.height = H0 + 'px';
      fl.style.columnWidth = W0 + 'px';
      fl.style.columnGap = COL_GAP + 'px';
      fl.style.columnFill = 'auto';
      fl.style.transform = 'translate3d(0,0,0)';
      var total = Math.max(W0, measureTotal(fl, W0));
      pages = Math.max(1, Math.ceil(total / (W0 + COL_GAP)));
      page = keepRatio ? Math.round(ratio * (pages - 1)) : Math.min(page, pages - 1);
      page = Math.max(0, Math.min(pages - 1, page));
      pendingRatio = null;
      var maxX = Math.max(0, total - W0);
      var x = Math.min(page * (W0 + COL_GAP), maxX);
      fl.style.transform = 'translate3d(' + (-x) + 'px,0,0)';
      updatePager();
      soon(function () {
        if (ui && ui.flow) ui.flow.style.transition = '';
      });
    } else {
      st.style.display = 'block';
      st.style.overflowY = 'auto';
      st.style.overflowX = 'hidden';
      pane.style.height = 'auto';
      pane.style.margin = vut + 'px auto';
      fl.style.margin = '0';
      fl.style.width = 'auto';
      fl.style.height = 'auto';
      fl.style.columnWidth = 'auto';
      fl.style.columnGap = '0px';
      fl.style.columnFill = 'balance';
      fl.style.transform = 'none';
      pages = 1;
      page = 0;
      var keep = pendingRatio;
      pendingRatio = null;
      updatePager();
      if (keep !== null) {
        var mx = st.scrollHeight - st.clientHeight;
        if (mx > 0) st.scrollTop = keep * mx;
        updatePager();
      }
    }
  }

  function goPage(p) {
    if (!readerOpen || !ui) return;
    pages = Math.max(1, pages);
    page = Math.min(Math.max(0, p), pages - 1);
    if (S.mode === 'page') {
      var fl = ui.flow;
      var W0 = ui.pane.clientWidth || Math.max(320, S.width);
      var total = Math.max(W0, measureTotal(fl, W0));
      var maxX = Math.max(0, total - W0);
      var x = Math.min(page * (W0 + COL_GAP), maxX);
      fl.style.transform = 'translate3d(' + (-x) + 'px,0,0)';
    }
    updatePager();
  }

  function updatePager() {
    if (!readerOpen || !ui) return;
    if (S.mode === 'page') {
      ui.pager.textContent = (page + 1) + ' / ' + pages;
      var nv = navState();
      ui.btnPrevPg.disabled = page <= 0 && !nv.prevpg;
      ui.btnNextPg.disabled = page >= pages - 1 && !nv.nextpg;
    } else {
      var st = ui.stage;
      var max = st.scrollHeight - st.clientHeight;
      ui.pager.textContent = max > 4 ? Math.round(st.scrollTop / max * 100) + '%' : '100%';
      ui.btnPrevPg.disabled = true;
      ui.btnNextPg.disabled = true;
    }
  }

  function turn(d) {
    if (!readerOpen) return;
    if (S.mode === 'page') {
      // 到本章最后一页还往后翻 → 顺着站点自己的「下一页」继续（这类站一章被拆成好几页）
      if (d > 0 && page >= pages - 1) {
        if (followLink(findLink('nextpg'))) return;
      }
      if (d < 0 && page <= 0) {
        if (followLink(findLink('prevpg'))) return;
      }
      goPage(page + d);
    } else ui.stage.scrollBy({ top: d * ui.stage.clientHeight * 0.85, behavior: 'smooth' });
  }

  /* ============================================================
   * 9. 键盘
   * ============================================================ */

  function isTyping(e) {
    var t = e.target;
    if (!t) return false;
    var tag = t.tagName;
    return !!(t.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT');
  }

  function readerKeys(e) {
    if (!readerOpen) return;
    if (isTyping(e)) return;
    var k = e.key;

    if (e.altKey) {
      // Alt 组合交给全局处理器，避免同一次按键被处理两次
      if (k === 'ArrowLeft') { e.preventDefault(); gotoChapter('prevch'); return; }
      if (k === 'ArrowRight') { e.preventDefault(); gotoChapter('nextch'); return; }
      return;
    }
    if (e.ctrlKey || e.metaKey) return;

    switch (k) {
      case 'Escape':
        e.preventDefault(); e.stopPropagation();
        closeReader();
        return;
      case 'ArrowRight': case 'ArrowDown': case 'PageDown': case ' ': case 'd': case 'D': case 'Enter':
        e.preventDefault(); e.stopPropagation();
        turn(1);
        return;
      case 'ArrowLeft': case 'ArrowUp': case 'PageUp': case 'a': case 'A':
        e.preventDefault(); e.stopPropagation();
        turn(-1);
        return;
      case 'n': case 'N':
        e.preventDefault(); e.stopPropagation(); gotoChapter('nextch'); return;
      case 'p': case 'P':
        e.preventDefault(); e.stopPropagation(); gotoChapter('prevch'); return;
      case '+': case '=':
        e.preventDefault(); e.stopPropagation();
        S.fontSize = Math.min(40, S.fontSize + 1); refresh();
        return;
      case '-': case '_':
        e.preventDefault(); e.stopPropagation();
        S.fontSize = Math.max(12, S.fontSize - 1); refresh();
        return;
      case 'm': case 'M':
        e.preventDefault(); e.stopPropagation();
        toggleMode();
        return;
      case 't': case 'T':
        e.preventDefault(); e.stopPropagation();
        cycleTheme();
        return;
      default: break;
    }
  }

  function globalKeys(e) {
    if (isTyping(e)) return;
    // Esc 先关面板：面板打开时悬浮球是隐藏的，必须有出口，否则一旦位置异常就"点没了"
    if (e.key === 'Escape' && ui && !ui.pnl.hidden && !readerOpen) {
      e.preventDefault(); e.stopPropagation();
      showPanel(false);
      return;
    }
    if (!e.altKey) return;
    var k = e.key;
    if (k === 'r' || k === 'R') {
      e.preventDefault();
      if (readerOpen) closeReader(); else openReader();
      return;
    }
    ensurePanel();
    if (k === '=' || k === '+') {
      e.preventDefault();
      S.fontSize = Math.min(40, S.fontSize + 1); refresh();
    } else if (k === '-' || k === '_') {
      e.preventDefault();
      S.fontSize = Math.max(12, S.fontSize - 1); refresh();
    } else if (k === 't' || k === 'T') {
      e.preventDefault(); cycleTheme();
    } else if (k === 'ArrowLeft') {
      e.preventDefault(); gotoChapter('prevch');
    } else if (k === 'ArrowRight') {
      e.preventDefault(); gotoChapter('nextch');
    }
  }

  var stageObserver = null;
  function bindReaderKeys(on) {
    if (on) {
      window.addEventListener('keydown', readerKeys, true);
      window.addEventListener('resize', onResize);
      try {
        if (window.ResizeObserver && ui && ui.stage) {
          stageObserver = new ResizeObserver(function () {
            if (!readerOpen) return;
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(function () { if (readerOpen) relayout(true); }, 160);
          });
          stageObserver.observe(ui.stage);
        }
      } catch (e) { /* ignore */ }
      try {
        // 手机地址栏收缩 / 横竖屏切换时，可视视口会变
        if (window.visualViewport && window.visualViewport.addEventListener) {
          window.visualViewport.addEventListener('resize', onResize);
        }
      } catch (e) { /* ignore */ }
    } else {
      window.removeEventListener('keydown', readerKeys, true);
      window.removeEventListener('resize', onResize);
      try {
        if (window.visualViewport && window.visualViewport.removeEventListener) {
          window.visualViewport.removeEventListener('resize', onResize);
        }
      } catch (e) { /* ignore */ }
      if (stageObserver) { try { stageObserver.disconnect(); } catch (e) { /* ignore */ } stageObserver = null; }
    }
  }

  var resizeTimer = null;
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { if (readerOpen) relayout(true); }, 180);
  }

  /* ============================================================
   * 10. 界面交互
   * ============================================================ */

  function toast(msg) {
    if (!ui) return;
    ui.toast.textContent = msg;
    ui.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { if (ui) ui.toast.hidden = true; }, 1800);
  }

  function cycleTheme() {
    var idx = -1;
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === S.theme) idx = i;
    if (S.customBg) {
      S.customBg = '';
      S.theme = THEMES[0].id;
    } else {
      S.theme = THEMES[(idx + 1) % THEMES.length].id;
    }
    refresh({ full: true });
    toast('主题：' + theme().name);
  }

  function showPanel(on) {
    if (!ui) return;
    ui.pnl.hidden = !on;
    if (ui.mask) ui.mask.hidden = !on;
    if (on) {
      fabLocked = true;
      applyPanelPos();        // 打开前先把记忆坐标夹回可见范围
    }
    syncFab();
  }

  function ensurePanel() {
    buildUI();
    showPanel(true);
  }

  /* 自检报告：识别不对时一键复制，方便定位是站点拦截、选择器没命中还是脚本没跑 */
  function diagReport() {
    var lines = [];
    var rule = ruleFor(location.hostname);
    var el = (enhEl && enhEl.isConnected) ? enhEl : null;
    try { if (!el) el = pickContent(); } catch (e) { /* ignore */ }
    var tag = '-';
    if (el) {
      tag = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
        (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '');
    }
    function has(k) {
      var a = null;
      try { a = findLink(k); } catch (e) { /* ignore */ }
      return a ? ('有 → ' + (a.getAttribute('href') || '(onclick)')) : '无';
    }
    var waf = /\/WAF\//i.test(location.pathname) || /身份验证|Just a moment|人机验证/i.test(document.title || '');

    lines.push('【阅读助手 自检】v1.2.1');
    lines.push('URL: ' + location.href);
    lines.push('标题: ' + (document.title || '').slice(0, 60));
    lines.push('站点规则: ' + (rule ? JSON.stringify(rule) : '无（走自动识别）'));
    lines.push('命中正文: ' + tag + '　字数=' + (el ? textLen(el) : 0));
    lines.push('页面正文总量: ' + textLen(document.body) + '　iframes=' + document.getElementsByTagName('iframe').length);
    lines.push('页面里有 #chaptercontent 吗: ' + (document.getElementById('chaptercontent') ? '有' : '没有'));
    lines.push('链接: 下一章=' + has('nextch') + '　上一章=' + has('prevch'));
    lines.push('　　　下一页=' + has('nextpg') + '　上一页=' + has('prevpg'));
    lines.push('被站点拦截(WAF/验证码)迹象: ' + (waf ? '是' : '否'));
    lines.push('GM API: ' + (typeof GM_getValue === 'function' ? '可用' : '不可用(退回 localStorage)'));
    lines.push('环境: ' + (IS_MOBILE ? '移动端' : '桌面') + '　视口=' + innerWidth + 'x' + innerHeight +
      '　UA=' + (navigator.userAgent || '').slice(0, 70));
    lines.push('状态: 阅读器' + (readerOpen ? '开' : '关') + '　页数=' + pages + '　站点规则条数=' + Object.keys(getRules()).length);
    lines.push('脚本错误: ' + (ERRS.length ? ERRS.join(' | ') : '无'));
    return lines.join('\n');
  }

  function copyText(txt) {
    try { console.log(txt); } catch (e) { /* ignore */ }
    var ok = false;
    // 同步的 execCommand 更可靠（部分环境里 clipboard API 会挂起不 resolve）
    try {
      var ta = document.createElement('textarea');
      ta.value = txt;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      (document.body || document.documentElement).appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, txt.length);
      ok = document.execCommand('copy');
      ta.remove();
    } catch (e) { ok = false; }

    if (!ok) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(function () { toast('自检信息已复制，粘贴发我即可'); }, function () { /* ignore */ });
          toast('已尝试复制；若粘贴不出来，按 F12 从控制台复制');
          return;
        }
      } catch (e) { /* ignore */ }
    }
    toast(ok ? '自检信息已复制，粘贴发我即可' : '复制被浏览器拦了：按 F12，控制台里有一条【阅读助手 自检】');
  }

  /* 触屏手势：滑动翻页 / 点左右两侧翻页 / 点中间 收放工具栏 */
  var touchTrack = null;

  function toggleBars() {
    if (!readerOpen || !ui) return;
    ui.reader.classList.toggle('bars-hidden');
    relayout(true);
  }

  function bindGestures() {
    var st = ui.stage;

    st.addEventListener('pointerdown', function (e) {
      if (!readerOpen) return;
      if (e.pointerType === 'mouse') return;   // 桌面端不介入，保留正常选字/拖动
      touchTrack = { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId };
    }, { passive: true });

    st.addEventListener('pointercancel', function () { touchTrack = null; }, { passive: true });

    st.addEventListener('pointerup', function (e) {
      if (!readerOpen || !touchTrack || e.pointerId !== touchTrack.id) { touchTrack = null; return; }
      var dx = e.clientX - touchTrack.x;
      var dy = e.clientY - touchTrack.y;
      var dt = Date.now() - touchTrack.t;
      touchTrack = null;

      var sel = null;
      try { sel = window.getSelection(); } catch (err) { /* ignore */ }
      if (sel && !sel.isCollapsed) return;    // 正在选字，不翻页

      // 横向滑动翻页
      if (S.mode === 'page' && Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.3 && dt < 800) {
        turn(dx < 0 ? 1 : -1);
        return;
      }
      // 轻点：左右两侧翻页，中间收放工具栏
      if (Math.abs(dx) < 16 && Math.abs(dy) < 16 && dt < 460) {
        var r = st.getBoundingClientRect();
        var x = e.clientX - r.left;
        if (S.mode === 'page' && x < r.width * 0.32) turn(-1);
        else if (S.mode === 'page' && x > r.width * 0.68) turn(1);
        else toggleBars();
      }
    }, { passive: true });
  }

  function bindUI() {
    var sh = ui.shadow;

    // 点击委托
    sh.addEventListener('click', function (e) {
      var t = e.target;
      var sw = t.closest ? t.closest('.sw') : null;
      if (sw) {
        S.customBg = '';
        S.theme = sw.dataset.theme;
        refresh({ full: true });
        return;
      }
      var btn = t.closest ? t.closest('[data-act]') : null;
      if (!btn) return;
      var act = btn.dataset.act;
      var stepFs = IS_MOBILE ? 2 : 1;
      var stepW = 20;

      switch (act) {
        case 'fab': ensurePanel(); break;
        case 'collapse': showPanel(false); break;
        case 'fs+': S.fontSize = Math.min(40, S.fontSize + stepFs); refresh(); break;
        case 'fs-': S.fontSize = Math.max(12, S.fontSize - stepFs); refresh(); break;
        case 'lh+': S.lineHeight = Math.min(2.8, +(S.lineHeight + 0.1).toFixed(1)); refresh(); break;
        case 'lh-': S.lineHeight = Math.max(1.2, +(S.lineHeight - 0.1).toFixed(1)); refresh(); break;
        case 'w+': S.width = Math.min(1400, S.width + stepW); refresh(); break;
        case 'w-': S.width = Math.max(420, S.width - stepW); refresh(); break;
        case 'pick-bg': break;
        case 'reader': showPanel(false); openReader(); break;
        case 'pick-el': showPanel(true); startPick(); break;
        case 'pick-cancel': stopPick(); break;
        case 'prevch': gotoChapter('prevch'); break;
        case 'nextch': gotoChapter('nextch'); break;
        case 'reset':
          if (window.confirm('恢复全部默认设置？（本站正文选择也会清除）')) {
            S = Object.assign({}, DEFAULTS);
            store.set('rules', {});
            enhEl = null;
            applyInPlace(true);
            refresh({ full: true });
            toast('已恢复默认');
          }
          break;
        case 'theme':
        case 'mode':
          // 阅读器内
          if (act === 'theme') cycleTheme();
          else toggleMode();
          break;
        case 'close': closeReader(); break;
        case 'prevpg': turn(-1); break;
        case 'nextpg': turn(1); break;
        case 'diag': copyText(diagReport()); break;
        default: break;
      }
    });

    // 复选框 / 下拉 / 取色
    var onChecks = function (e) {
      var t = e.target;
      if (!t.dataset || !t.dataset.act) return;
      switch (t.dataset.act) {
        case 'indent': S.indent = t.checked; refresh(); break;
        case 'clean': S.clean = t.checked; refresh(); break;
        case 'pagebg': S.pageBg = t.checked; refresh(); break;
        case 'auto': S.autoEnhance = t.checked; refresh(); break;
        case 'alias':
          S.launcher = t.checked ? 'always' : 'auto';
          refresh();
          break;
        case 'font': S.fontFamily = t.value; refresh({ full: true }); break;
        default: break;
      }
    };
    sh.addEventListener('change', onChecks);
    sh.addEventListener('input', function (e) {
      var t = e.target;
      if (t.dataset && t.dataset.act === 'pick-bg') {
        S.customBg = t.value;
        refresh({ full: true });
      }
    });

    // 点遮罩关面板（手机端抽屉用；桌面端遮罩不显示，靠 Esc）
    if (ui.mask) ui.mask.addEventListener('click', function () { showPanel(false); });

    // 窗口尺寸变化：面板开着就按新视口重新夹取，避免被挤到屏幕外
    window.addEventListener('resize', function () {
      if (ui && !ui.pnl.hidden) applyPanelPos();
    });

    // 拖拽
    var hd = sh.querySelector('[data-drag]');    hd.addEventListener('pointerdown', function (e) {
      if (isNarrow()) return;                 // 手机端是底部抽屉，没有拖动
      if (e.target.closest('button')) return;
      var r = ui.pnl.getBoundingClientRect();
      var ox = e.clientX - r.left;
      var oy = e.clientY - r.top;
      ui.pnl.style.left = r.left + 'px';
      ui.pnl.style.top = r.top + 'px';
      ui.pnl.style.right = 'auto';
      var move = function (ev) {
        // 与还原时保持一致：整块面板都留在视口内，避免拖到边缘后下次打开被"夹"回来一跳
        var x = Math.max(0, Math.min(window.innerWidth - r.width - 4, ev.clientX - ox));
        var y = Math.max(0, Math.min(window.innerHeight - r.height - 4, ev.clientY - oy));
        ui.pnl.style.left = x + 'px';
        ui.pnl.style.top = y + 'px';
      };
      var up = function () {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        S.panelPos = { left: ui.pnl.style.left, top: ui.pnl.style.top };
        saveSettings();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      e.preventDefault();
    });

    // 滚轮翻页
    ui.reader.addEventListener('wheel', function (e) {
      if (!readerOpen || S.mode !== 'page') return;
      var now = Date.now();
      var d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(d) < 6) return;
      e.preventDefault();
      if (now - lastWheel < 320) return;
      lastWheel = now;
      turn(d > 0 ? 1 : -1);
    }, { passive: false });

    // 滚动模式进度
    ui.stage.addEventListener('scroll', function () {
      if (readerOpen && S.mode === 'scroll') updatePager();
    }, { passive: true });
  }

  /* ============================================================
   * 11. 正文手动拾取
   * ============================================================ */

  var picking = false;
  var pickBox = null;
  var pickEl = null;

  function cssPath(el) {
    var esc = function (s) { return window.CSS && CSS.escape ? CSS.escape(s) : s; };
    var parts = [];
    var cur = el;
    var depth = 0;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement && depth < 8) {
      if (cur.id && /^[A-Za-z][\w-]*$/.test(cur.id) && document.querySelectorAll('#' + esc(cur.id)).length === 1) {
        parts.unshift('#' + esc(cur.id));
        return parts.join(' > ');
      }
      var sel = cur.tagName.toLowerCase();
      var cls = (typeof cur.className === 'string' ? cur.className : '').trim().split(/\s+/)
        .filter(function (c) { return /^[A-Za-z_-][\w-]*$/.test(c); }).slice(0, 2);
      if (cls.length) sel += '.' + cls.map(esc).join('.');
      var parent = cur.parentElement;
      if (parent) {
        var same = [];
        for (var i = 0; i < parent.children.length; i++) {
          var ch = parent.children[i];
          if (ch.tagName !== cur.tagName) continue;
          same.push(ch);
        }
        if (same.length > 1) {
          sel += ':nth-of-type(' + (Array.prototype.indexOf.call(parent.children, cur) + 1) + ')';
        }
      }
      parts.unshift(sel);
      var cand = parts.join(' > ');
      try {
        if (document.querySelectorAll(cand).length === 1) return cand;
      } catch (e) { /* ignore */ }
      cur = parent;
      depth++;
    }
    return parts.join(' > ');
  }

  function startPick() {
    if (picking) return;
    picking = true;
    pickBox = document.createElement('div');
    pickBox.id = 'nr-pickbox';
    pickBox.style.cssText = 'position:fixed;z-index:' + (Z + 10) + ';pointer-events:none;' +
      'border:2px solid #ff6b35;background:rgba(255,107,53,.12);border-radius:4px;' +
      'left:0;top:0;width:0;height:0;box-sizing:border-box;transition:all .05s linear;';
    (document.body || document.documentElement).appendChild(pickBox);
    if (ui) ui.pickbar.hidden = false;
    document.addEventListener('pointermove', onPickMove, true);
    document.addEventListener('touchmove', onPickTouch, { capture: true, passive: false });
    document.addEventListener('click', onPickClick, true);
    document.addEventListener('keydown', onPickKey, true);
  }

  // 触屏拾取：手指拖动时跟手高亮，并阻止页面滚动
  function onPickTouch(e) {
    if (!picking) return;
    var t = e.touches && e.touches[0];
    if (!t) return;
    e.preventDefault();
    onPickMove(t);
  }

  function onPickMove(e) {
    var el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === pickBox || (el.id && el.id.indexOf('nr-') === 0)) return;
    pickEl = el;
    var r = el.getBoundingClientRect();
    pickBox.style.left = r.left + 'px';
    pickBox.style.top = r.top + 'px';
    pickBox.style.width = r.width + 'px';
    pickBox.style.height = r.height + 'px';
  }

  function onPickClick(e) {
    if (!picking) return;
    var host = ui && ui.host;
    var path = (e.composedPath && e.composedPath()) || [];
    if (host && path.indexOf(host) !== -1) return;      // 点到自己 UI（取消按钮、面板等）时放行
    e.preventDefault();
    e.stopPropagation();
    var el = pickEl || document.elementFromPoint(e.clientX, e.clientY);
    if (!el || (el.id && el.id.indexOf('nr-') === 0)) { stopPick(); return; }
    var sel = cssPath(el);
    var rules = getRules();
    delete rules[location.hostname.replace(/^www\./, '')];
    rules[location.hostname] = { content: sel };
    store.set('rules', rules);
    enhEl = el;
    stopPick();
    applyInPlace(false);
    toast('已记忆本站正文：' + sel.slice(0, 46) + (sel.length > 46 ? '…' : ''));
  }

  function onPickKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); stopPick(); }
  }

  function stopPick() {
    picking = false;
    pickEl = null;
    if (pickBox && pickBox.parentNode) pickBox.parentNode.removeChild(pickBox);
    pickBox = null;
    if (ui) ui.pickbar.hidden = true;
    document.removeEventListener('pointermove', onPickMove, true);
    document.removeEventListener('touchmove', onPickTouch, true);
    document.removeEventListener('click', onPickClick, true);
    document.removeEventListener('keydown', onPickKey, true);
  }

  /* ============================================================
   * 12. 初始化
   * ============================================================ */

  function whenContentReady(cb, tries) {
    var left = typeof tries === 'number' ? tries : (IS_MOBILE ? 8 : 5);
    var gap = IS_MOBILE ? 900 : 700;   // 手机端页面/接口更慢，多等一会儿
    (function attempt() {
      var el = null;
      try { el = pickContent(); } catch (e) { /* ignore */ }
      if (el && textLen(el) >= 300) { enhEl = el; cb(el); return; }
      if (left-- > 0) { setTimeout(attempt, gap); return; }
      enhEl = el || null;
      cb(el || null);
    })();
  }

  // 站点把人机验证/风控页顶到前面时，页面里根本没有正文
  function wafBlocked() {
    try {
      if (/\/WAF[\/.]|captcha|verify/i.test(location.pathname)) return true;
      if (/身份验证|人机验证|安全验证|Just a moment|Attention Required/i.test(document.title || '')) return true;
      return false;
    } catch (e) { return false; }
  }

  function registerMenu() {
    if (typeof GM_registerMenuCommand !== 'function') return;
    try {
      GM_registerMenuCommand('打开阅读面板', function () { ensurePanel(); });
      GM_registerMenuCommand('沉浸阅读 / 退出', function () {
        buildUI();
        if (readerOpen) closeReader(); else openReader();
      });
      GM_registerMenuCommand('选取正文区域（记住本站）', function () {
        ensurePanel();
        startPick();
      });
      GM_registerMenuCommand('清除本站正文选择', function () {
        var rules = getRules();
        delete rules[location.hostname];
        delete rules[location.hostname.replace(/^www\./, '')];
        store.set('rules', rules);
        enhEl = null;
        applyInPlace(true);
        toast('已清除本站正文选择');
      });
      GM_registerMenuCommand('复制诊断信息（识别不对时用）', function () {
        buildUI();
        copyText(diagReport());
      });
      GM_registerMenuCommand('恢复默认设置', function () {        S = Object.assign({}, DEFAULTS);
        saveSettings();
        enhEl = null;
        applyInPlace(true);
        if (ui) renderPanel();
        toast('已恢复默认设置');
      });
    } catch (e) { /* ignore */ }
  }

  function init() {
    injectLightStyle();
    buildUI();
    registerMenu();

    // 站点风控页：不放正文，直接说清楚，别让人以为是脚本坏了
    if (wafBlocked()) {
      fabLocked = true;
      syncFab();
      toast('这页是站点的人机验证页，没有正文：先完成验证/刷新，验证过了再用阅读功能');
      return;
    }

    var resume = false;
    try {
      resume = sessionStorage.getItem('nr:resume') === '1';
      if (resume) sessionStorage.removeItem('nr:resume');
    } catch (e) { /* ignore */ }

    if (resume) {
      whenContentReady(function () { openReader(); }, 8);
    } else if (S.autoEnhance) {
      whenContentReady(function (el) {
        autoApply();
        if (!el || !isChapterPage(el)) {
          // 让用户看得出「不是脚本坏了，是这页没有正文」
          if (wafBlocked()) {
            fabLocked = true;
            syncFab();
            toast('这页是站点的人机验证页，没有正文：先在浏览器里完成验证/刷新，验证通过后再用');
          } else if (textLen(document.body) < 200) {
            fabLocked = true;
            syncFab();
            toast('这页几乎没文字（可能被站点拦截或还在加载）：点「诊断」看自检信息');
          }
        }
      }, 5);
    } else {
      whenContentReady(function () { syncFab(); }, 3);
    }

    window.addEventListener('keydown', globalKeys, false);

    // 兜底出口：Esc 关面板（用捕获阶段，站点脚本拦不住）。面板开着时悬浮球是隐藏的，
    // 一旦面板位置异常，没有这个出口用户就只能刷新页面。
    window.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !ui || ui.pnl.hidden || readerOpen) return;
      if (isTyping(e)) return;
      e.preventDefault(); e.stopPropagation();
      showPanel(false);
    }, true);

    // 单页应用换章后重新识别
    var lastUrl = location.href;
    setInterval(function () {
      // 站点把自己的正文节点整个换掉（AJAX 重渲染）时，重新识别并再套一次
      if (enhEl && !enhEl.isConnected) {
        enhEl = null;
        navCache = null;
        if (S.autoEnhance) whenContentReady(function () { autoApply(); }, 3);
      }
      if (location.href === lastUrl) return;
      lastUrl = location.href;
      enhEl = null;
      navCache = null;
      if (readerOpen) closeReader();
      document.querySelectorAll('.nr-enh').forEach(function (n) { n.classList.remove('nr-enh'); });
      if (S.autoEnhance) whenContentReady(function () { autoApply(); }, 6);
      else syncFab();
    }, 1200);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
