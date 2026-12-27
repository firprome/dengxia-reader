/* 灯下 · 事件绑定（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */
import { $, $$, NARROW_SIDEBAR, S, SHEET_RAIL, app, debounce, text, toast } from './core.js';
import { Store } from './data.js';
import { IDB_KEY, IDB_KEY_V2, SEARCH_KEY, idbDel, idbKeys } from './store.js';
import { autoGrow, closeDigest, closeNotes, closeNotif, copyDigest, digestOpen, downloadDigest, expandCompose, handleReviewAction, hideSelbar, markAllNotifsRead, notifOpen, notesOpen, onSelbarAction, openDigest, openNotes, railOpen, renderRail, setComposeMode, setDigestScope, setNotifFilter, setNotesFilter, setRail, setSidebar, shareDigest, sidebarOpen, submitCompose, submitNote, syncGutter, syncScrim, toggleNotif, updateComposerCount, updateSelection } from './comments.js';
import { renderFoot, renderToc } from './library.js';
import { afterItemsChanged, applyFreshBanner, dismissFreshBanner, openDoc, parseHash, stopCacheAhead } from './render.js';
import { runSearch } from './search.js';
import { applySettings, closeSettings, flushState, invalidateTops, setSetting, settingsBtn, settingsPop, statReset, statTick, syncBmBtn, syncWidthOut, themeQuery, toggleBookmark, toggleDark, toggleSettings, track } from './settings.js';
import { cancelRefresh, refreshItems, seedServerVer, showHome, syncManuscriptNow } from './home.js';
import { showSetup } from './boot.js';
import { checkUpdate, setupLongPress, startUpdate, updateInfo, updatePanelHide } from './platform.js';


/* ---------- 事件 ---------- */

export function bindUI() {
  $('#railBtn').addEventListener('click', function () { setRail(!railOpen()); });
  $('#railClose').addEventListener('click', function () { setRail(false); });
  // 手机上评论面板是从底下升起来的抽屉：按住面板顶部往下拖，拖过一段松手就关掉
  (function () {
    var head = $('.rail-head'), panel = $('#rail');
    var startY = 0, startX = 0, dy = 0, dragging = false;
    head.addEventListener('touchstart', function (e) {
      if (window.innerWidth > SHEET_RAIL || !railOpen() || e.touches.length !== 1) return;
      startY = e.touches[0].clientY; startX = e.touches[0].clientX; dy = 0; dragging = true;
      panel.style.transition = 'none';
    }, { passive: true });
    head.addEventListener('touchmove', function (e) {
      if (!dragging) return;
      var t = e.touches[0];
      dy = t.clientY - startY;
      // 主要是横着划（切页签）就不当成下拉
      if (Math.abs(t.clientX - startX) > Math.abs(dy)) { dragging = false; panel.style.transition = ''; panel.style.transform = ''; return; }
      if (dy < 0) dy = 0;
      panel.style.transform = 'translateY(' + dy + 'px)';
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    var end = function () {
      if (!dragging) return;
      dragging = false;
      panel.style.transition = '';
      panel.style.transform = '';
      if (dy > 90) setRail(false);
    };
    head.addEventListener('touchend', end);
    head.addEventListener('touchcancel', end);
  })();
  $('#themeBtn').addEventListener('click', toggleDark);
  // 系统深浅色变了：主题设成「跟随系统」时立刻跟着换
  var schemeQuery = themeQuery();
  if (schemeQuery) {
    var onSchemeChange = function () { if (S.settings && S.settings.theme === 'auto') applySettings(); };
    if (schemeQuery.addEventListener) schemeQuery.addEventListener('change', onSchemeChange);
    else if (schemeQuery.addListener) schemeQuery.addListener(onSchemeChange);
  }
  $('#menuBtn').addEventListener('click', function () { setSidebar(!sidebarOpen()); });
  $('#sidebarClose').addEventListener('click', function () { setSidebar(false); });
  $('#scrim').addEventListener('click', function () { setRail(false); setSidebar(false); closeNotif(); });
  var lastWidth = window.innerWidth;
  window.addEventListener('resize', function () {
    // 窗口从宽变窄的那一刻，别让目录浮层盖在正文上
    if (lastWidth > NARROW_SIDEBAR && window.innerWidth <= NARROW_SIDEBAR) setSidebar(false);
    lastWidth = window.innerWidth;
    invalidateTops();
    syncGutter();
    syncScrim();
    syncWidthOut();
  });

  var brand = $('.brand-text');
  brand.setAttribute('role', 'link');
  brand.tabIndex = 0;
  brand.setAttribute('aria-label', '回到首页');
  brand.addEventListener('click', showHome);
  brand.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showHome(); } });

  $$('#railTabs [role="tab"]').forEach(function (t) {
    t.addEventListener('click', function () { S.tab = t.getAttribute('data-tab'); renderRail(); });
  });
  $$('#railFilters [data-f]').forEach(function (b) {
    b.addEventListener('click', function () { S.filter = b.getAttribute('data-f'); renderRail(); });
  });

  var composer = $('#composer'), ta = $('#composerText');
  composer.addEventListener('submit', function (e) { e.preventDefault(); submitCompose(); });
  $('#composerCancel').addEventListener('click', function () { S.compose = null; renderRail(); });
  ta.addEventListener('focus', function () { expandCompose(); });
  ta.addEventListener('input', function () { autoGrow(ta); updateComposerCount(); });
  $$('#composerTypes [data-mode]').forEach(function (b) {
    b.addEventListener('click', function () { setComposeMode(b.getAttribute('data-mode')); });
  });
  setupLongPress();

  var selBar = $('#selbar');
  selBar.addEventListener('mousedown', function (e) { e.preventDefault(); });
  $$('#selbar [data-act]').forEach(function (b) {
    b.addEventListener('click', function () { onSelbarAction(b.getAttribute('data-act')); });
  });
  document.addEventListener('selectionchange', debounce(updateSelection, 90));
  $('#prose').addEventListener('mouseup', function () {
    if (window.getSelection && !window.getSelection().isCollapsed) {
      S.suppressClick = true;
      setTimeout(function () { S.suppressClick = false; }, 0);
    }
  });

  $('#searchInput').addEventListener('input', debounce(runSearch, 220));
  $('#searchInput').addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.target.value = ''; runSearch(); e.target.blur(); } });

  settingsBtn.addEventListener('click', function (e) { e.stopPropagation(); toggleSettings(null); });
  document.addEventListener('click', function (e) {
    if (!settingsPop.hidden && !settingsPop.contains(e.target) && !settingsBtn.contains(e.target)) closeSettings();
    var np = $('#notifPanel');
    if (notifOpen() && np && !np.contains(e.target) && !$('#notifBtn').contains(e.target)) closeNotif();
  });
  // 通知中心：顶栏铃铛开关、关闭、全部已读、分类筛选
  $('#notifBtn').addEventListener('click', toggleNotif);
  $('#notifClose').addEventListener('click', closeNotif);
  $('#notifReadAll').addEventListener('click', markAllNotifsRead);
  $$('#notifFilter [data-nc]').forEach(function (b) {
    b.addEventListener('click', function () { setNotifFilter(b.getAttribute('data-nc')); });
  });
  settingsBtn.addEventListener('click', closeNotif);
  $('#railBtn').addEventListener('click', closeNotif);
  $$('#segTheme [data-v]').forEach(function (b) { b.addEventListener('click', function () { setSetting({ theme: b.getAttribute('data-v') }); }); });
  $$('#segFont [data-v]').forEach(function (b) { b.addEventListener('click', function () { setSetting({ font: b.getAttribute('data-v') }); }); });
  // 字号 / 行距 / 页宽都是滑块：拖着就改，不用等松手
  $('#rngSize').addEventListener('input', function () { setSetting({ fontSize: Number(this.value) }); });
  $('#rngLeading').addEventListener('input', function () { setSetting({ lineHeight: Number(this.value) }); });
  $('#rngWidth').addEventListener('input', function () { setSetting({ width: Number(this.value) }); });
  $('#swIndent').addEventListener('click', function () { setSetting({ indent: !S.settings.indent }); });
  $('#swContrast').addEventListener('click', function () { setSetting({ contrast: !S.settings.contrast }); });
  $('#swCacheAhead').addEventListener('click', function () { setSetting({ cacheAhead: S.settings.cacheAhead === false }); });
  $('#swShowResolvedMarks').addEventListener('click', function () { setSetting({ showResolvedMarks: !S.settings.showResolvedMarks }); afterItemsChanged(); });
  $('#swNotifyComments').addEventListener('click', function () { setSetting({ notifyComments: S.settings.notifyComments === false }); });
  $('#swNotifyNotes').addEventListener('click', function () { setSetting({ notifyNotes: S.settings.notifyNotes === false }); });
  $('#swNotifyUpdates').addEventListener('click', function () { setSetting({ notifyUpdates: S.settings.notifyUpdates === false }); });

  // 审稿四件套：灵感便签箱、批注汇总、逐条审阅、新稿提示条
  $('#notesOpenSet').addEventListener('click', function () { closeSettings(); openNotes(); });
  $('#notesClose').addEventListener('click', closeNotes);
  $('#notesPanel').addEventListener('click', function (e) { if (e.target === $('#notesPanel')) closeNotes(); });
  $('#notesForm').addEventListener('submit', function (e) { e.preventDefault(); submitNote(); });
  $('#notesText').addEventListener('input', function () { text($('#notesCount'), $('#notesText').value.length + '/2000'); });
  $$('#notesFilter [data-nf]').forEach(function (b) {
    b.addEventListener('click', function () { setNotesFilter(b.getAttribute('data-nf')); });
  });
  $('#digestOpenSet').addEventListener('click', function () { closeSettings(); openDigest(); });
  $('#digestClose').addEventListener('click', closeDigest);
  $('#digestPanel').addEventListener('click', function (e) { if (e.target === $('#digestPanel')) closeDigest(); });
  $$('#digestScope [data-ds]').forEach(function (b) {
    b.addEventListener('click', function () { setDigestScope(b.getAttribute('data-ds')); });
  });
  $('#digestCopy').addEventListener('click', copyDigest);
  $('#digestShare').addEventListener('click', shareDigest);
  $('#digestDownload').addEventListener('click', downloadDigest);
  $('#freshBannerGo').addEventListener('click', applyFreshBanner);
  $('#freshBannerClose').addEventListener('click', dismissFreshBanner);
  ['#reviewBar', '#railBody'].forEach(function (sel) {
    $(sel).addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-rv]') : null;
      if (b && $(sel).contains(b) && b.getAttribute('aria-disabled') !== 'true') handleReviewAction(b.getAttribute('data-rv'));
    });
  });
  $('#bmBtn').addEventListener('click', toggleBookmark);
  $('#bmTop').addEventListener('click', toggleBookmark);
  // 滚到别处，书签按钮的「已加 / 加入」跟着当前位置变
  window.addEventListener('scroll', debounce(syncBmBtn, 500), { passive: true });
  // 阅读时长：看得见才记；切走再回来不补算离开的那段（计时起点在 settings.js 里，用它给的 statReset 挪）
  document.addEventListener('visibilitychange', statReset);
  window.addEventListener('pagehide', statTick);
  setInterval(statTick, 10000);
  $('#ghChange').addEventListener('click', function () {
    closeSettings();
    showSetup();
  });
  $('#updateBtn').addEventListener('click', function () {
    if (updateInfo) startUpdate(); else checkUpdate(true);
  });
  $('#syncBookBtn').addEventListener('click', function () { syncManuscriptNow(); });
  $('#updateRetry').addEventListener('click', function () { updatePanelHide(); startUpdate(); });
  $('#updateClose').addEventListener('click', updatePanelHide);
  // 隐私：一键清掉这台设备上的令牌、缓存、设置（不影响云端数据）
  var clearBtn = $('#clearLocal');
  clearBtn.addEventListener('click', function () {
    if (clearBtn.getAttribute('data-armed') !== '1') {
      clearBtn.setAttribute('data-armed', '1');
      clearBtn.textContent = '再点一次：清除并刷新';
      setTimeout(function () {
        if (!clearBtn.isConnected) return;
        clearBtn.removeAttribute('data-armed');
        clearBtn.textContent = '清除本机缓存与令牌';
      }, 3200);
      return;
    }
    try {
      ['dengxia.gh', 'dengxia.cache.v2', 'dengxia.settings', 'dengxia.themePicked', 'dengxia.themeExplicit', 'dengxia.lastLight', 'dengxia.bookmarks', 'dengxia.stats', 'dengxia.cmSeen', 'dengxia.notesSeen', 'dengxia.localnotes', 'dengxia.notifDocRev', 'dengxia.notifChapLog', 'dengxia.notifRead'].forEach(function (k) { localStorage.removeItem(k); });
    } catch (e) { /* 隐私模式 */ }
    // IndexedDB 里现在有三类：目录（cache.v3）、旧整库（cache.v2）、单章正文（ch:*）、搜索索引
    idbKeys().then(function (keys) {
      var list = (keys && keys.length) ? keys : [IDB_KEY, IDB_KEY_V2, SEARCH_KEY];
      return Promise.all(list.map(function (k) { return idbDel(k).catch(function () {}); }));
    }).catch(function () {}).then(function () { location.reload(); });
  });

  var importBtn = $('#importBtn'), importInput = $('#importInput');
  importBtn.addEventListener('click', function () { importInput.click(); });
  importInput.addEventListener('change', function () {
    var file = importInput.files[0];
    if (!file) return;
    importBtn.setAttribute('aria-disabled', 'true');
    importBtn.textContent = '导入中…';
    Store.importFile(file)
      .then(function (r) {
        return Store.getLibrary().then(function (lib) {
          S.lib = lib;
          seedServerVer();
          renderToc();
          renderFoot();
          openDoc(r.id, '0');
          toast('已导入：' + file.name);
        });
      })
      .catch(function (err) { toast('导入失败：' + err.message); })
      .then(function () {
        importBtn.removeAttribute('aria-disabled');
        importBtn.textContent = '导入 docx / txt / md';
        importInput.value = '';
      });
  });

  // 滚动节流：一帧只跑一次（原来这个变量声明在「阅读设置」那一段，实际只有这里用，拆模块后搬回来）
  var ticking = false;
  var lastY = window.scrollY;
  window.addEventListener('scroll', function () {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      hideSelbar();
      track();
      // 沉浸阅读：往下读的时候把顶栏收起来，往上滑或者回到顶部再露出来
      var y = window.scrollY;
      var reading = !$('#doc').hidden && settingsPop.hidden && !railOpen();
      if (!reading || y <= 140) app.setAttribute('data-topbar', 'shown');
      else if (y > lastY + 2) app.setAttribute('data-topbar', 'hidden');
      else if (y < lastY - 2) app.setAttribute('data-topbar', 'shown');
      lastY = y;
    });
  }, { passive: true });

  document.addEventListener('keydown', function (e) {
    var t = e.target;
    var typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    if (e.key === 'Escape') {
      if (notifOpen()) { closeNotif(); return; }
      if (!settingsPop.hidden) { toggleSettings(false); return; }
      if (notesOpen()) { closeNotes(); return; }
      if (digestOpen()) { closeDigest(); return; }
      if (typing) { t.blur(); return; }
      if (railOpen()) { setRail(false); return; }
      if (sidebarOpen() && window.innerWidth <= NARROW_SIDEBAR) { setSidebar(false); return; }
      hideSelbar();
      if (S.compose) { S.compose = null; renderRail(); }
      return;
    }
    if (typing || e.altKey || e.ctrlKey || e.metaKey) {
      if (typing && e.key === 'Enter' && (e.ctrlKey || e.metaKey) && S.compose) { e.preventDefault(); submitCompose(); }
      return;
    }
    var nav = $$('#pager .btn');
    if (e.key === 'ArrowLeft' && nav[0]) { e.preventDefault(); nav[0].click(); }
    else if (e.key === 'ArrowRight' && nav[1]) { e.preventDefault(); nav[1].click(); }
    else if (e.key === '/') { e.preventDefault(); $('#searchInput').focus(); $('#searchInput').select(); }
  });

  window.addEventListener('hashchange', function () {
    if (S.suppressHash) { S.suppressHash = false; return; }
    var h = parseHash();
    if (h) openDoc(h.doc, h.sec);
    else if (S.lib) showHome();
  });

  window.addEventListener('focus', refreshItems);
  window.addEventListener('online', function () { refreshItems(); });
  // 轮询间隔按「到点时的模式」定：GitHub 模式 60 秒一次，本机 6 秒一次。
  // （写死成一个 setInterval 的话，启动时模式还没定，两种模式都会按 6 秒跑）
  (function poll() {
    setTimeout(function () {
      if (!document.hidden) refreshItems();
      poll();
    }, Store.mode === 'github' ? 60000 : 6000);
  })();
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'hidden') {
      // 有的手机 WebView 在后台时不派发深浅色变化事件：回到前台再对一次
      if (S.settings && S.settings.theme === 'auto') applySettings();
      return;
    }
    flushState();                                   // 切走前把设置和进度落盘
    cancelRefresh();                                // 在飞的那轮刷新取消掉（回来时会自动再查）
    stopCacheAhead();                               // 后台也不再继续预取后面章节
    if (Store.mode === 'github') Store.pushState();
  });
  window.addEventListener('pagehide', function () {
    flushState();
    cancelRefresh();
    stopCacheAhead();
    if (Store.mode === 'github') Store.pushState();
  });
}
