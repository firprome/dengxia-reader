/* 灯下 · 应用内更新与全面屏手势（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */
import { $, $$, NARROW_RAIL, NARROW_SIDEBAR, S, app, html, text, toast } from './core.js';
import { GH_DEFAULT, Store } from './data.js';
import { closeNotif, digestOpen, closeDigest, closeNotes, notifOpen, notesOpen, railOpen, renderCounts, renderRail, setRail, setSidebar, sidebarOpen, startCompose } from './comments.js';
import { renderFoot, renderToc } from './library.js';
import { setActive } from './render.js';
import { applySettings, closeSettings, migrateThemeSetting, normalizeSettings } from './settings.js';
import { applyRefreshed, showHome } from './home.js';
import { bindUI } from './events.js';
import { applyBootData, showSetup } from './boot.js';


/* ---------- 应用内更新（只在安卓 App 里有） ---------- */

var UPDATE_REPO = 'firprome/dengxia-reader';
var APP_VERSION = 0;
export var updateInfo = null;

export function isNativeApp() {
  try { return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()); } catch (e) { return false; }
}
export function updatePlugin() {
  var C = window.Capacitor;
  if (!C) return null;
  try { if (C.Plugins && C.Plugins.DengxiaUpdate) return C.Plugins.DengxiaUpdate; } catch (e) { /* 忽略 */ }
  try { if (typeof C.registerPlugin === 'function') return C.registerPlugin('DengxiaUpdate'); } catch (e) { /* 忽略 */ }
  return null;
}
function releaseCode(tag) {
  var m = String(tag || '').match(/(\d+)\s*$/);
  return m ? Number(m[1]) : 0;
}
function renderUpdateRow() {
  var row = $('#updateRow');
  if (!isNativeApp()) { row.hidden = true; return; }
  row.hidden = false;
  text($('#updateLabel'), '版本 ' + (APP_VERSION ? '1.0.' + APP_VERSION : '—'));
  text($('#updateBtn'), updateInfo ? '更新到 ' + updateInfo.name : '检查更新');
}
// 生成按顺序尝试的 APK 下载源（纯函数，方便浏览器测试直接调用）
export function buildUpdateUrls(repo, tag, asset) {
  var r = repo || UPDATE_REPO, t = String(tag || '');
  var urls = [];
  // 1-2. jsDelivr 不可变镜像标签 apk-<tag>（workflow 在回写 apk/dengxia.apk 提交后才打这个标签，永久 CDN 缓存最划算）：
  //      文件在仓库的 apk/dengxia.apk 子目录，必须写 /apk/dengxia.apk，绝不能写成根目录 /dengxia.apk（旧版就错在这导致 404）；
  //      只用直出 200 的 cdn / gcore 两个域：fastly.jsdelivr.net 实测会 301 跳到国内慢的 raw.githubusercontent.com。
  urls.push('https://cdn.jsdelivr.net/gh/' + r + '@apk-' + t + '/apk/dengxia.apk');
  urls.push('https://gcore.jsdelivr.net/gh/' + r + '@apk-' + t + '/apk/dengxia.apk');
  // 3. GitHub Pages 镜像（带 ?v=<tag> 防缓存，原生层 checkFresh 也会验 versionCode）
  urls.push('https://firprome.github.io/dengxia-reader/apk/dengxia.apk?v=' + encodeURIComponent(t));
  // 4-5. GitHub API 附件（api.github.com → release-assets/objects）与原 Release 地址兜底
  if (asset && asset.id) urls.push('https://api.github.com/repos/' + r + '/releases/assets/' + asset.id);
  if (asset && asset.browser_download_url) urls.push(asset.browser_download_url);
  return urls;
}
export function checkUpdate(manual) {
  if (!isNativeApp()) return Promise.resolve(null);
  return fetch('https://api.github.com/repos/' + UPDATE_REPO + '/releases/latest', { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' })
    .then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? '还没有发布过安装包' : '检查更新失败（HTTP ' + r.status + '）');
      return r.json();
    })
    .then(function (rel) {
      var asset = (rel.assets || []).filter(function (a) { return /\.apk$/i.test(a.name); })[0];
      var code = releaseCode(rel.tag_name);
      var tag = String(rel.tag_name || '');
      var urls = asset ? buildUpdateUrls(UPDATE_REPO, tag, asset) : [];
      updateInfo = asset && code > APP_VERSION ? { code: code, name: rel.tag_name, url: asset.browser_download_url, urls: urls } : null;
      renderUpdateRow();
      if (updateInfo && !manual) toast('发现新版本 ' + rel.tag_name, '更新', startUpdate);
      else if (manual) toast(updateInfo ? ('发现新版本 ' + rel.tag_name) : '已经是最新版本');
      return updateInfo;
    })
    .catch(function (err) { if (manual) toast(err.message || '检查更新失败'); return null; });
}
var updating = false, updateSubs = [];
function fmtMB(n) { return (Number(n) / 1048576).toFixed(1) + ' MB'; }
function clearUpdateSubs() {
  for (var i = 0; i < updateSubs.length; i++) {
    try { if (updateSubs[i] && updateSubs[i].remove) updateSubs[i].remove(); } catch (e) { /* 忽略 */ }
  }
  updateSubs = [];
}
function updatePanelShow(title, msg, pct, opts) {
  opts = opts || {};
  var panel = $('#updatePanel');
  panel.hidden = false;
  text($('#updateTitle'), title || '正在更新');
  text($('#updateMsg'), msg || '');
  $('#updateTrack').hidden = !!opts.hideBar;
  if (typeof pct === 'number' && pct >= 0) {
    $('#updateFill').style.width = Math.max(0, Math.min(100, pct)) + '%';
    text($('#updatePct'), pct + '%');
  } else {
    $('#updatePct').textContent = '';
  }
  $('#updateRetry').hidden = !opts.retry;
  $('#updateClose').hidden = !opts.close;
}
export function updatePanelHide() { $('#updatePanel').hidden = true; }
export function startUpdate() {
  if (!updateInfo || updating) return;
  var plug = updatePlugin();
  if (!plug) { toast('这个安装包里没有更新组件，请从网页或 GitHub 下载新版'); return; }
  var info = updateInfo;
  var urls = info.urls && info.urls.length ? info.urls : [info.url];
  updating = true;
  updatePanelShow('正在更新到 ' + info.name, '正在连接下载源…', 0, { retry: false, close: false });
  clearUpdateSubs();
  var host = '';
  try {
    if (typeof plug.addListener === 'function') {
      updateSubs.push(plug.addListener('source', function (ev) {
        if (!updating || !ev) return;
        host = ev.host || '';
        var via = ev.count > 1 ? '（下载源 ' + (Number(ev.index || 0) + 1) + '/' + ev.count + '）' : '';
        updatePanelShow('正在更新到 ' + info.name, '正在从 ' + host + ' 下载…' + via, 0, { retry: false, close: false });
      }));
      updateSubs.push(plug.addListener('progress', function (ev) {
        if (!updating || !ev) return;
        var pct = typeof ev.percent === 'number' && ev.percent >= 0 ? ev.percent : 0;
        var msg = (host ? '正在从 ' + host + ' 下载 ' : '正在下载 ') + (ev.total > 0 ? (fmtMB(ev.received || 0) + ' / ' + fmtMB(ev.total)) : fmtMB(ev.received || 0));
        updatePanelShow('正在更新到 ' + info.name, msg, pct, { retry: false, close: false });
      }));
    }
  } catch (e) { /* 忽略 */ }
  plug.downloadAndInstall({ urls: urls, code: info.code }).then(function () {
    updating = false;
    updatePanelShow('正在更新到 ' + info.name, '下载完成，正在打开系统安装器…', 100, { retry: false, close: false });
    updateInfo = null;
    renderUpdateRow();
    setTimeout(function () { updatePanelHide(); }, 1400);
    toast('按系统提示点「安装」即可');
  }).catch(function (err) {
    updating = false;
    var msg = (err && err.message) ? err.message : '更新失败';
    updatePanelShow('更新失败', msg + '\n检查网络后可以点「重试」。', 0, { retry: true, close: true, hideBar: true });
  }).then(function () {
    clearUpdateSubs();
  });
}
function initUpdate() {
  if (!isNativeApp()) return;
  fetch('./version.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) {
    APP_VERSION = v && v.code ? Number(v.code) : 0;
    renderUpdateRow();
    if (APP_VERSION) checkUpdate(false);
  }).catch(function () { renderUpdateRow(); });
}

/* ---------- 全面屏手势：安全区、返回手势、左右滑动翻章 ---------- */

function applyNativeInsets() {
  var plug = updatePlugin();
  if (!plug || typeof plug.getInsets !== 'function') return;
  try {
    plug.getInsets().then(function (r) {
      if (!r) return;
      ['top', 'bottom', 'left', 'right'].forEach(function (k) {
        var v = Number(r[k]);
        if (isFinite(v) && v >= 0) html.style.setProperty('--sa' + k[0], Math.round(v) + 'px');
      });
    }).catch(function () {});
  } catch (e) { /* 忽略 */ }
}

function appPluginApi() {
  var C = window.Capacitor;
  if (!C) return null;
  try { if (C.Plugins && C.Plugins.App) return C.Plugins.App; } catch (e) { /* 忽略 */ }
  try { if (typeof C.registerPlugin === 'function') return C.registerPlugin('App'); } catch (e) { /* 忽略 */ }
  return null;
}

// 系统返回手势（安卓全面屏从边缘滑回）：先收面板（含灵感便签/批注汇总弹层），再收编辑器/评论栏/目录，再回书架，最后才退出
export function handleHardwareBack() {
  if (notifOpen()) { closeNotif(); return; }
  closeSettings();
  if (notesOpen()) { closeNotes(); return; }
  if (digestOpen()) { closeDigest(); return; }
  if (S.compose) { S.compose = null; renderRail(); return; }
  if (railOpen()) { setRail(false); return; }
  if (sidebarOpen() && window.innerWidth <= NARROW_SIDEBAR) { setSidebar(false); return; }
  if (S.doc) { showHome(); return; }
  var app = appPluginApi();
  if (app && typeof app.exitApp === 'function') { try { app.exitApp(); } catch (e) { /* 忽略 */ } }
}

// 阅读页左右滑动翻章（避开屏幕左右边缘，留给系统返回手势；避开按钮和选中的文字）
function setupSwipe() {
  var docEl = $('#doc');
  if (!docEl) return;
  var sx = 0, sy = 0, st = 0, tracking = false;
  docEl.addEventListener('touchstart', function (e) {
    tracking = false;
    if (e.touches.length !== 1) return;
    var t = e.touches[0];
    if (t.clientX < 28 || t.clientX > window.innerWidth - 28) return;
    var tgt = e.target;
    if (tgt && tgt.closest && tgt.closest('button, a, input, textarea, .bubble, .selbar')) return;
    tracking = true; sx = t.clientX; sy = t.clientY; st = Date.now();
  }, { passive: true });
  docEl.addEventListener('touchend', function (e) {
    if (!tracking) return;
    tracking = false;
    if (e.changedTouches.length !== 1) return;
    var t = e.changedTouches[0];
    var dx = t.clientX - sx, dy = t.clientY - sy, dt = Date.now() - st;
    if (dt > 700 || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2) return;
    try { if (window.getSelection && String(window.getSelection())) return; } catch (err) { /* 忽略 */ }
    if (railOpen() && window.innerWidth <= NARROW_RAIL) return;
    var nav = $$('#pager .btn');
    if (dx < 0) { if (nav[1]) nav[1].click(); }
    else if (nav[0]) nav[0].click();
  }, { passive: true });
}

function setupNativeGestures() {
  if (!isNativeApp()) return;
  var app = appPluginApi();
  if (app && typeof app.addListener === 'function') {
    try { app.addListener('backButton', function () { handleHardwareBack(); }); } catch (e) { /* 忽略 */ }
  }
  applyNativeInsets();
  setTimeout(applyNativeInsets, 300);
  setTimeout(applyNativeInsets, 900);
  window.addEventListener('resize', applyNativeInsets);
  window.addEventListener('orientationchange', function () { setTimeout(applyNativeInsets, 250); });
}

// 长按正文里的一段 → 弹出评论面板写评价 / 修改意见（手机上不会一点就弹输入框）
export function setupLongPress() {
  var prose = $('#prose');
  if (!prose) return;
  var timer = 0, startBlock = null, sx = 0, sy = 0;
  function cancel() {
    if (timer) { clearTimeout(timer); timer = 0; }
    startBlock = null;
  }
  prose.addEventListener('touchstart', function (e) {
    cancel();
    if (e.touches.length !== 1) return;
    var t = e.touches[0], tgt = e.target;
    if (tgt && tgt.closest && tgt.closest('.bubble, button, a, input, textarea')) return;
    var blk = tgt && tgt.closest ? tgt.closest('.blk') : null;
    if (!blk || !prose.contains(blk)) return;
    var i = Number(blk.getAttribute('data-p'));
    if (!(i >= 0)) return;
    sx = t.clientX; sy = t.clientY;
    startBlock = i;
    timer = setTimeout(function () {
      timer = 0;
      if (startBlock == null) return;
      var idx = startBlock;
      startBlock = null;
      S.suppressClick = true;
      setTimeout(function () { S.suppressClick = false; }, 600);
      try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) { /* 忽略 */ }
      setActive(idx, false);
      startCompose({ kind: 'para', mode: 'review', p: idx, quote: '' });
    }, 480);
  }, { passive: true });
  prose.addEventListener('touchmove', function (e) {
    if (!timer) return;
    var t = e.touches[0];
    if (!t) return;
    if (Math.abs(t.clientX - sx) > 10 || Math.abs(t.clientY - sy) > 10) cancel();
  }, { passive: true });
  prose.addEventListener('touchend', cancel, { passive: true });
  prose.addEventListener('touchcancel', cancel, { passive: true });
  // 手机上屏蔽系统长按菜单（我们自己接管长按）
  prose.addEventListener('contextmenu', function (e) {
    try { if (window.matchMedia('(pointer: coarse)').matches) e.preventDefault(); } catch (err) { /* 忽略 */ }
  });
}

export function boot() {
  try {
    var saved = JSON.parse(localStorage.getItem('dengxia.settings') || 'null');
    if (saved && saved.theme) { S.settings = saved; applySettings(); }
  } catch (e) { /* 本地存储不可用 */ }

  bindUI();
  setupSwipe();
  initUpdate();
  setupNativeGestures();

  // App / 网页在线模式：有上次缓存就先把书架画出来（不用等网络，也不会先闪出目录 / 导入页面）
  var showedCached = false;
  function start() {
    Store.init().then(function (data) {
      if (data.needSetup) { showSetup(); return; }
      if (showedCached && !$('#doc').hidden) {
        // 用户已经从缓存书架点进书里了：换上新数据，但不把他弹回书架
        var st = data.state || {};
        if (st.settings) S.settings = normalizeSettings(Object.assign({}, S.settings, st.settings));
        migrateThemeSetting(S.settings);
        if ('progress' in st) S.progress = st.progress;
        if (st.read) S.read = st.read;
        Store.offline = !!data.offline;
        if (Store.offline) toast('当前离线：先读上次缓存，联网后会自动刷新');
        var diff = {
          items: JSON.stringify(S.items) !== JSON.stringify(data.items),
          lib: JSON.stringify(S.lib) !== JSON.stringify(data.lib)
        };
        S.lib = data.lib;
        S.items = data.items;
        if (Store.mode === 'github') Store.cache.notes = data.notes || Store.cache.notes || null;
        applySettings();
        applyRefreshed(diff);
        renderToc();
        renderFoot();
        renderCounts();
        renderRail();
        return;
      }
      applyBootData(data);
    }).catch(function (err) {
      if (showedCached) { toast('刷新失败：' + (err.message || String(err))); return; }
      $('#boot').hidden = true;
      if (Store.mode === 'github') showSetup(err.message || String(err));
      else toast('启动失败：' + err.message);
    });
  }

  var cfg0 = location.protocol === 'https:' ? Store.loadConfig() : null;
  if (cfg0 && cfg0.token) {
    // 缓存现在放在 IndexedDB 里，读出来要等一下；最多等 1.5 秒，读不出来就照常走网络
    var wait = new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 1500); });
    Promise.race([Store.cacheLoad(), wait]).then(function (c0) {
      if (c0 && (c0.catalog || (c0.library && c0.library.docs))) {
        try {
          Store.mode = 'github';
          Store.gh = { owner: cfg0.owner || GH_DEFAULT.owner, repo: cfg0.repo || GH_DEFAULT.repo, branch: cfg0.branch || GH_DEFAULT.branch, token: cfg0.token };
          Store.cache = { catalog: c0.catalog || null, library: c0.catalog ? null : c0.library, imports: c0.imports || { version: 1, docs: [] }, comments: c0.comments || { version: 1, items: [] }, state: c0.state || {}, notes: c0.notes || null };
          Store.offline = true;
          applyBootData(Store.snapshot());
          showedCached = true;
        } catch (e) { /* 缓存坏了就走正常启动 */ }
      }
      start();
    }).catch(function () { start(); });
    return;
  }
  start();
}
