/* 灯下 · 阅读设置、进度、书签与阅读时长（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */
import { $, $$, S, app, clip, debounce, el, html, norm, pad, text, toast } from './core.js';
import { Store } from './data.js';
import { refreshNotifBadges, secKey, sidebarOpen } from './comments.js';
import { bookOfDoc } from './library.js';
import { isNativeApp, updatePlugin } from './platform.js';


/* ---------- 阅读设置与进度 ---------- */

var META_COLORS = { paper: '#f7f4ec', sepia: '#efe3cb', lamp: '#1b1815' };
export function themeQuery() {
  try { return window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null; } catch (e) { return null; }
}
function systemPrefersDark() { var q = themeQuery(); return !!(q && q.matches); }
function lastLightTheme() {
  try { var v = localStorage.getItem('dengxia.lastLight'); return (v === 'sepia' || v === 'paper') ? v : 'paper'; } catch (e) { return 'paper'; }
}
// 设置里的 theme 可以是 paper / sepia / lamp（手动选的），也可以是 auto（跟随系统深浅色）
function resolveTheme(theme) {
  if (theme === 'auto') return systemPrefersDark() ? 'lamp' : lastLightTheme();
  return (theme === 'lamp' || theme === 'sepia') ? theme : 'paper';
}
// 以前没有「跟随系统」：没手动选过主题的老设置升级成 auto（浅色那半边沿用原来的纸 / 米黄）
export function migrateThemeSetting(s) {
  try {
    if (!localStorage.getItem('dengxia.themeExplicit') && s.theme !== 'auto') {
      if (s.theme === 'sepia') localStorage.setItem('dengxia.lastLight', 'sepia');
      s.theme = 'auto';
      return true;
    }
  } catch (e) { /* 隐私模式 */ }
  return false;
}
// 页宽：老设置里是 s / m / l 三档，现在改成一个 24–40 的数（每行约多少字）
var WIDTH_PRESET = { s: 26, m: 30, l: 36 };
var WIDTH_MIN = 24, WIDTH_MAX = 40, WIDTH_DEFAULT = 30;
function widthEmOf(v) {
  var n = typeof v === 'number' ? v : WIDTH_PRESET[v];
  if (!Number.isFinite(n)) n = WIDTH_DEFAULT;
  return Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, Math.round(n)));
}
// 读进来的设置先规整一遍：老的三档页宽换算成数字，高对比补上默认值
export function normalizeSettings(s) {
  s.width = widthEmOf(s.width);
  s.contrast = !!s.contrast;
  s.cacheAhead = s.cacheAhead !== false;
  s.showResolvedMarks = !!s.showResolvedMarks;
  s.notifyComments = s.notifyComments !== false;
  s.notifyNotes = s.notifyNotes !== false;
  s.notifyUpdates = s.notifyUpdates !== false;
  return s;
}
// 实际每行能放多少字：量正文的真实行宽（屏幕窄、被卡住时比设置值小）
function charsPerLine() {
  var p = $('#doc .prose .blk');
  if (!p || $('#doc').hidden) return null;
  var fs = parseFloat(getComputedStyle(p).fontSize) || 0;
  var w = p.getBoundingClientRect().width;
  return fs && w ? Math.max(1, Math.round(w / fs)) : null;
}
function syncSlider(sel, v) {
  var el = $(sel);
  if (el && el.value !== String(v)) el.value = String(v);
}
export function syncWidthOut() {
  var n = charsPerLine() || widthEmOf(S.settings.width);
  text($('#widthOut'), '每行约 ' + n + ' 字');
}
export function applySettings() {
  var s = S.settings;
  var theme = resolveTheme(s.theme);
  var widthEm = widthEmOf(s.width);
  // 页宽超过 30 字时行距不低于 1.8：行太长、字又挤在一起容易串行
  var chosen = Number(s.lineHeight) || 1.9;
  var leading = (widthEm > WIDTH_DEFAULT && chosen < 1.8) ? 1.8 : chosen;
  invalidateTops();
  html.setAttribute('data-theme', theme);
  html.setAttribute('data-font', s.font);
  html.setAttribute('data-width', String(widthEm));
  html.setAttribute('data-indent', s.indent ? 'on' : 'off');
  html.setAttribute('data-contrast', s.contrast ? 'on' : 'off');
  html.style.setProperty('--prose-size', s.fontSize + 'px');
  html.style.setProperty('--prose-leading', String(leading));
  html.style.setProperty('--prose-width-user', widthEm + 'em');
  syncSeg('#segTheme', s.theme);
  syncSeg('#segFont', s.font);
  syncSlider('#rngSize', s.fontSize);
  syncSlider('#rngLeading', s.lineHeight);
  syncSlider('#rngWidth', widthEm);
  text($('#sizeOut'), String(s.fontSize));
  text($('#leadingOut'), String(leading));
  syncWidthOut();
  var hint = $('#setHint');
  if (hint) hint.hidden = leading === chosen;
  $('#swIndent').setAttribute('aria-checked', s.indent ? 'true' : 'false');
  text($('.switch-text', $('#swIndent')), s.indent ? '开' : '关');
  var sc = $('#swContrast');
  if (sc) {
    sc.setAttribute('aria-checked', s.contrast ? 'true' : 'false');
    text($('.switch-text', sc), s.contrast ? '开' : '关');
  }
  setSwitchUI('#swCacheAhead', s.cacheAhead !== false);
  setSwitchUI('#swShowResolvedMarks', !!s.showResolvedMarks);
  setSwitchUI('#swNotifyComments', s.notifyComments !== false);
  setSwitchUI('#swNotifyNotes', s.notifyNotes !== false);
  setSwitchUI('#swNotifyUpdates', s.notifyUpdates !== false);
  var meta = $('#metaTheme');
  if (meta) meta.setAttribute('content', s.contrast ? (theme === 'lamp' ? '#000000' : '#ffffff') : (META_COLORS[theme] || META_COLORS.paper));
  var tb = $('#themeBtn');
  if (tb) tb.setAttribute('aria-label', theme === 'lamp' ? '切换到浅色' : '切换到深色');
  // 安卓 App：状态栏 / 导航栏图标颜色跟着主题深浅走
  if (isNativeApp()) {
    var plug = updatePlugin();
    if (plug && typeof plug.setBars === 'function') {
      try {
        var p = plug.setBars({ dark: theme === 'lamp' });
        if (p && typeof p.catch === 'function') p.catch(function () {});
      } catch (e) { /* 忽略 */ }
    }
  }
  if (theme !== 'lamp') { try { localStorage.setItem('dengxia.lastLight', theme); } catch (e) { /* 隐私模式 */ } }
  try { localStorage.setItem('dengxia.settings', JSON.stringify(s)); } catch (e) { /* 隐私模式 */ }
  refreshNotifBadges();
}
// 顶栏的月亮 / 太阳按钮：在浅色和灯下之间手动切；切完就按手动选的主题算
export function toggleDark() {
  var cur = resolveTheme(S.settings.theme);
  setSetting({ theme: cur === 'lamp' ? lastLightTheme() : 'lamp' });
}
function setSwitchUI(sel, on) {
  var n = $(sel);
  if (!n) return;
  n.setAttribute('aria-checked', on ? 'true' : 'false');
  text($('.switch-text', n), on ? '开' : '关');
}
function syncSeg(sel, value) {
  $$(sel + ' [data-v]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-v') === String(value) ? 'true' : 'false'); });
}
export function setSetting(patch) {
  S.settings = Object.assign({}, S.settings, patch);
  // 手动选过主题就记住，之后不再被「老设置升级为跟随系统」覆盖
  if ('theme' in patch) { try { localStorage.setItem('dengxia.themeExplicit', patch.theme); } catch (e) { /* 隐私模式 */ } }
  applySettings();
  scheduleState();
}

export var scheduleState = debounce(function () {
  Store.saveState({ settings: S.settings, progress: S.progress, read: S.read, sidebar: sidebarOpen() }).catch(function () {});
}, 400);
// 滚动时只存「读到哪」这一项，间隔放长：一直滚就一直写盘没必要
var scheduleProgress = debounce(function () {
  Store.saveState({ progress: S.progress }).catch(function () {});
}, 1200);
export function flushState() {
  Store.saveState({ settings: S.settings, progress: S.progress, read: S.read, sidebar: sidebarOpen() }).catch(function () {});
}

// 每段的文档纵坐标：滚动时不再逐段量位置（那会每帧强制重排），量一次缓存起来，布局变了或隔一阵才重量
var tops = { list: null, w: 0, h: 0, at: 0 };
export function invalidateTops() { tops.list = null; }
function blockTops() {
  var w = window.innerWidth, h = window.innerHeight;
  if (tops.list && tops.w === w && tops.h === h && Date.now() - tops.at < 1500) return tops.list;
  var y = window.scrollY, out = new Array(S.blocks.length);
  for (var i = 0; i < S.blocks.length; i++) out[i] = S.blocks[i].getBoundingClientRect().top + y;
  tops.list = out; tops.w = w; tops.h = h; tops.at = Date.now();
  return out;
}

export function track() {
  var bar = $('#readProgressBar');
  if (!S.doc || $('#doc').hidden) { bar.style.width = '0%'; return; }
  var max = html.scrollHeight - window.innerHeight;
  var ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
  bar.style.width = (ratio * 100).toFixed(1) + '%';
  var cur = currentBlockIndex();
  S.progress = { doc: S.doc.id, sec: S.sec.title, p: cur, ratio: Math.round(ratio * 1000) / 1000, at: new Date().toISOString() };
  scheduleProgress();
}

/* ---------- 书签与阅读时长（只存本机） ---------- */

var BM_KEY = 'dengxia.bookmarks', ST_KEY = 'dengxia.stats';
// 导入的书多了，封面颜色轮着用，免得一眼看过去全是同一个色
export var IMPORT_COVERS = [['#31424b', '#eef0ea'], ['#4a3b52', '#f1ecf4'], ['#5b4630', '#f6efe2'], ['#2f4f44', '#e9f2ee'], ['#52343a', '#f6e9ea']];

export function loadBookmarks() {
  try {
    var v = JSON.parse(localStorage.getItem(BM_KEY) || '[]');
    return Array.isArray(v) ? v.filter(function (b) { return b && typeof b.doc === 'string' && typeof b.secId === 'string' && typeof b.key === 'string'; }) : [];
  } catch (e) { return []; }
}
export function saveBookmarks(list) { try { localStorage.setItem(BM_KEY, JSON.stringify(list.slice(0, 200))); } catch (e) { /* 隐私模式 */ } }
function bmKey(docId, secId, p) { return docId + '\u0001' + secId + '\u0001' + p; }
// 当前读到第几段：和进度条用同一条线（屏幕 40% 处）
function currentBlockIndex() {
  var list = blockTops();
  if (!list || !list.length) return 0;
  var line = window.scrollY + window.innerHeight * 0.4, cur = 0;
  for (var lo = 0, hi = list.length - 1; lo <= hi;) {
    var mid = (lo + hi) >> 1;
    if (list[mid] <= line) { cur = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return cur;
}
function bmHere() {
  if (!S.doc || !S.sec || $('#doc').hidden) return null;
  var p = currentBlockIndex();
  return { key: bmKey(S.doc.id, S.sec.id, p), doc: S.doc.id, secId: S.sec.id, secTitle: S.sec.title, p: p };
}
export function syncBmBtn() {
  var here = bmHere();
  var has = !!here && loadBookmarks().some(function (b) { return b.key === here.key; });
  var head = $('#bmBtn');
  if (head) { head.setAttribute('aria-pressed', has ? 'true' : 'false'); text(head, has ? '已加书签' : '加入书签'); }
  var top = $('#bmTop');
  if (top) {
    top.hidden = !here;                        // 只在读书时出现
    top.setAttribute('aria-pressed', has ? 'true' : 'false');
    top.setAttribute('aria-label', has ? '去掉书签' : '加书签');
    top.setAttribute('title', has ? '去掉书签' : '加书签');
  }
}
export function toggleBookmark() {
  var here = bmHere();
  if (!here) return;
  var list = loadBookmarks();
  var i = -1;
  for (var k = 0; k < list.length; k++) if (list[k].key === here.key) { i = k; break; }
  if (i >= 0) { list.splice(i, 1); toast('书签已去掉'); }
  else {
    var blk = S.blocks[here.p];
    var book = bookOfDoc(here.doc);
    list.unshift({
      key: here.key, doc: here.doc, secId: here.secId, secTitle: here.secTitle, p: here.p,
      bookTitle: book ? book.title : (S.doc.title || ''),
      snippet: clip(norm(blk ? blk.__raw : ''), 40),
      at: new Date().toISOString()
    });
    toast('已加书签');
  }
  saveBookmarks(list);
  syncBmBtn();
}
// 书架上的书签：书已经不在库里的不显示
export function shelfBookmarks() {
  if (!S.lib) return [];
  var ids = {};
  S.lib.docs.forEach(function (d) { ids[d.id] = true; });
  return loadBookmarks().filter(function (b) { return ids[b.doc]; });
}

export function loadStats() {
  try { var v = JSON.parse(localStorage.getItem(ST_KEY) || '{}'); return (v && typeof v === 'object') ? v : {}; } catch (e) { return {}; }
}
function saveStats(s) { try { localStorage.setItem(ST_KEY, JSON.stringify(s)); } catch (e) { /* 隐私模式 */ } }
export function todayKey() {
  var d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
export function fmtSpan(sec) {
  sec = Math.round(sec || 0);
  if (sec < 60) return '不到 1 分钟';
  if (sec < 3600) return Math.round(sec / 60) + ' 分钟';
  return (sec / 3600).toFixed(1) + ' 小时';
}
export function chapterSeconds() {
  if (!S.doc || !S.sec) return 0;
  var ch = loadStats().ch || {};
  return ch[secKey(S.doc.id, S.sec.title)] || 0;
}
// 每 10 秒记一次：只在看得见、正在读书时算；切走再回来不补算离开的那段时间
var statLast = Date.now();
// 切走再回来时把计时起点挪到现在（外面只调这个函数，不直接改 statLast：import 进来的绑定是只读的）
export function statReset() { statLast = Date.now(); }
export function statTick() {
  var now = Date.now();
  var dt = Math.min(30, Math.round((now - statLast) / 1000));
  statLast = now;
  if (dt <= 0 || document.visibilityState !== 'visible') return;
  if (!S.doc || !S.sec || $('#doc').hidden) return;
  var st = loadStats();
  var days = st.days || {}, ch = st.ch || {};
  var k = todayKey();
  days[k] = (days[k] || 0) + dt;
  var ck = secKey(S.doc.id, S.sec.title);
  ch[ck] = (ch[ck] || 0) + dt;
  // 控制体积：天数留 400 天，章节留 600 条（读得久的优先留）
  var dk = Object.keys(days).sort();
  while (dk.length > 400) delete days[dk.shift()];
  var cks = Object.keys(ch).sort(function (a, b) { return ch[b] - ch[a]; });
  while (cks.length > 600) delete ch[cks.pop()];
  st.days = days; st.ch = ch;
  st.total = (st.total || 0) + dt;
  saveStats(st);
}

/* ---------- 阅读设置弹层 ---------- */

export var settingsPop = $('#settingsPop'), settingsBtn = $('#settingsBtn');
export function closeSettings() {
  if (settingsPop.hidden) return;
  settingsPop.hidden = true;
  settingsBtn.setAttribute('aria-expanded', 'false');
  if (settingsPop.contains(document.activeElement)) settingsBtn.focus();   // 焦点还给按钮，键盘不迷路
}
export function toggleSettings(open) {
  if (open === false) { closeSettings(); return; }
  var willOpen = open === null ? settingsPop.hidden : !!open;
  settingsPop.hidden = !willOpen;
  settingsBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  if (willOpen) { app.setAttribute('data-topbar', 'shown'); syncWidthOut(); }
}
