/* 灯下 · 我的书架与稿子更新（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */
import { $, S, app, el, fmtWhen, get, html, text, toast } from './core.js';
import { Store, cancelCacheAhead } from './data.js';
import { CH_PREFIX, idbGet } from './store.js';
import { hideSelbar, openDigest, openNotes, rebuildSecIndex, refreshNotesBadges, refreshNotifBadges, renderCounts, renderNotesIfOpen, renderRail, secKey, setRail, syncGutter } from './comments.js';
import { bookList, bookReadCount, chapterIndexInBook, renderFoot, renderToc } from './library.js';
import { decorateBlock, hideFreshBanner, openBook, openDoc, renderChapterComments, renderDoc, renderPager, scheduleCacheAhead, showFreshBanner, withViewTransition } from './render.js';
import { IMPORT_COVERS, fmtSpan, invalidateTops, loadBookmarks, loadStats, saveBookmarks, shelfBookmarks, syncBmBtn, todayKey } from './settings.js';


/* ---------- 我的书架（首页） ---------- */

// 回书架过渡：用户点回书架或返回键回书架走 180ms 淡入淡出；启动初次进书架传 { silent: true } 直接渲染。
// 整个 applyHome（含 S.doc 等状态赋值与 DOM 切换）都包在同一个同步过渡回调里，不留「状态已换 DOM 未换」的窗口。
export function showHome(opt) {
  if (opt && opt.silent) { applyHome(); return; }
  withViewTransition(applyHome, '书架没打开成功');
}

function applyHome() {
  S.doc = null; S.sec = null; S.active = null; S.compose = null; S.find = null; S.bookId = null;
  if (location.hash && location.hash !== '#/') { S.suppressHash = true; location.hash = '/'; }
  $('#doc').hidden = true;
  $('#setup').hidden = true;
  $('#home').hidden = false;
  app.setAttribute('data-topbar', 'shown');
  html.setAttribute('data-kind', 'home');
  $('#boot').hidden = true;
  invalidateTops();
  syncGutter();
  $('#readProgressBar').style.width = '0%';
  renderHome();
  renderToc();
  $('#crumb').replaceChildren(el('b', { text: '我的书架' }));
  renderCounts();
  setRail(false);
  hideSelbar();
  hideFreshBanner();
  cancelCacheAhead();
  window.scrollTo(0, 0);
  syncBmBtn();
}

function bookLastRead(book) {
  var at = 0;
  book.chapters.forEach(function (c) { var t = S.read[secKey(c.doc, c.title)] || 0; if (t > at) at = t; });
  if (S.progress && S.progress.doc && S.progress.at && book.docs.some(function (d) { return d.id === S.progress.doc; })) {
    var t2 = Date.parse(S.progress.at) || 0;
    if (t2 > at) at = t2;
  }
  return at;
}

function renderHome() {
  // 最近读过的排前面；没读过的保持原来的顺序
  var ordered = bookList().map(function (b, i) { return { b: b, i: i, at: bookLastRead(b) }; });
  ordered.sort(function (x, y) { return (y.at - x.at) || (x.i - y.i); });
  var books = ordered.map(function (o) { return o.b; });
  var grid = el('div', { class: 'shelf-grid' });
  var cards = [];
  var importN = 0;
  books.forEach(function (book) {
    var total = book.chapters.length;
    var read = bookReadCount(book);
    var resumed = S.progress && S.progress.doc && book.docs.some(function (d) { return d.id === S.progress.doc; });
    var pct = total ? Math.round((read / total) * 100) : 0;
    var badge = book.kind === 'novel' ? '小说' : book.kind === 'import' ? '导入' : '资料';
    var cover = el('div', { class: 'book-cover' }, [
      el('span', { class: 'bl', text: '灯下' }),
      el('span', { class: 'bt', text: book.title }),
      el('span', { class: 'bd', text: badge })
    ]);
    var sub = resumed ? ('读到 · ' + S.progress.sec) : (read ? ('已读 ' + read + '/' + total + ' 章') : ('共 ' + total + ' 章 · 未读'));
    // 进度条宽度走 CSSOM：style-src 不带 'unsafe-inline' 后，el() 里写 style 属性会被 CSP 拦掉
    var progBar = el('i');
    progBar.style.width = pct + '%';
    var offEl = el('span', { class: 'book-off' });
    offEl.hidden = true;
    var card = el('button', { type: 'button', class: 'book-card', 'data-kind': book.kind, 'aria-label': book.title + '，' + sub }, [
      cover,
      el('span', { class: 'book-title', text: book.title }),
      el('span', { class: 'book-sub', text: sub }),
      el('span', { class: 'book-prog', 'aria-hidden': 'true' }, progBar),
      offEl
    ]);
    fillOfflineBadge(offEl, book);
    if (book.kind === 'import') {
      var pal = IMPORT_COVERS[importN % IMPORT_COVERS.length];
      importN++;
      // 用 CSSOM 写自定义属性：style-src 不带 'unsafe-inline' 后，setAttribute('style') 会被 CSP 拦掉
      card.style.setProperty('--cover-bg', pal[0]);
      card.style.setProperty('--cover-fg', pal[1]);
    }
    card.__title = book.title;
    cards.push(card);
    card.addEventListener('click', function () { openBook(book.id); });
    grid.appendChild(card);
  });
  // 统计只算小说：设定资料里的条目不是「章」
  var novel = null;
  books.forEach(function (b) { if (b.kind === 'novel') novel = b; });
  var note = '书架还是空的';
  if (books.length) {
    note = '共 ' + books.length + ' 本';
    if (novel) note += ' · 小说已读 ' + bookReadCount(novel) + '/' + novel.chapters.length + ' 章';
    note += ' · 点封面进去读';
  }
  var stats = loadStats();
  if ((stats.total || 0) >= 60) {
    note += ' · 今天读了 ' + fmtSpan((stats.days || {})[todayKey()] || 0) + '，累计 ' + fmtSpan(stats.total);
  }
  var tools = el('div', { class: 'shelf-tools' }, [
    el('button', { type: 'button', class: 'btn', id: 'shelfNotesBtn', text: '灵感便签' }),
    el('button', { type: 'button', class: 'btn', id: 'shelfDigestBtn', text: '批注汇总' })
  ]);
  tools.children[0].addEventListener('click', function () { openNotes(); });
  tools.children[1].addEventListener('click', function () { openDigest(); });
  var kids = [
    el('p', { class: 'eyebrow', text: '灯下' }),
    el('h1', { class: 'home-title', text: '我的书架' }),
    el('p', { class: 'shelf-note', text: note }),
    tools
  ];
  // 有进度就摆一个「继续读」入口：点进去还是打开那本书上次读到的地方
  var resume = null;
  if (S.progress && S.progress.doc) {
    books.forEach(function (b) {
      if (resume || !b.docs.some(function (d) { return d.id === S.progress.doc; })) return;
      var ci = chapterIndexInBook(b, S.progress.doc, S.progress.sec);
      resume = { book: b, title: ci >= 0 ? b.chapters[ci].title : (S.progress.sec || '') };
    });
  }
  if (resume) {
    var go = el('button', { type: 'button', class: 'shelf-continue' }, [
      el('span', { class: 'c-main' }, [
        el('span', { class: 'c-title', text: '继续读《' + resume.book.title + '》' }),
        el('span', { class: 'c-sub', text: resume.title ? '读到 · ' + resume.title : '从上次的地方接着读' })
      ]),
      el('span', { class: 'c-go', text: '接着读 ›' })
    ]);
    go.addEventListener('click', function () { openBook(resume.book.id); });
    kids.push(go);
  }
  // 书多了才需要「在书架里找书」：只过滤书架，不动左边的全文搜索
  var empty = el('p', { class: 'shelf-empty', text: '没有匹配的书' });
  empty.hidden = true;
  if (books.length >= 3) {
    var sInput = el('input', { type: 'search', id: 'shelfSearch', placeholder: '在书架里找书', autocomplete: 'off', 'aria-label': '在书架里找书' });
    sInput.addEventListener('input', function () {
      var q = String(sInput.value || '').replace(/\s+/g, '').toLowerCase();
      var shown = 0;
      cards.forEach(function (c) {
        var hit = !q || String(c.__title || '').replace(/\s+/g, '').toLowerCase().indexOf(q) >= 0;
        c.hidden = !hit;
        if (hit) shown++;
      });
      empty.hidden = shown > 0;
    });
    kids.push(el('label', { class: 'search-field shelf-search' }, sInput));
  }
  kids.push(grid);
  kids.push(empty);
  // 书签：点一条就跳到当时的那一段
  var bms = shelfBookmarks();
  if (bms.length) {
    var box = el('section', { class: 'shelf-bm' }, [el('h2', { text: '书签' })]);
    bms.slice(0, 20).forEach(function (b) {
      var main = el('button', { type: 'button', class: 'bm-main' }, [
        el('span', { class: 'bm-t', text: b.secTitle || '（未命名章节）' }),
        el('span', { class: 'bm-s', text: b.snippet || '' }),
        el('span', { class: 'bm-w', text: (b.bookTitle ? b.bookTitle + ' · ' : '') + fmtWhen(b.at) })
      ]);
      main.addEventListener('click', function () { openDoc(b.doc, b.secId, { p: b.p }); });
      var del = el('button', { type: 'button', class: 'bm-del', text: '删除', 'aria-label': '删除这条书签' });
      del.addEventListener('click', function () {
        saveBookmarks(loadBookmarks().filter(function (x) { return x.key !== b.key; }));
        renderHome();
      });
      box.appendChild(el('div', { class: 'bm-item' }, [main, del]));
    });
    kids.push(box);
  }
  var frag = document.createDocumentFragment();
  kids.forEach(function (k) { frag.appendChild(k); });
  $('#home').replaceChildren(frag);
  refreshNotesBadges();
}

// 书架卡片上的一行小字：在线模式下统计本地已存好当前版本的章数
function fillOfflineBadge(node, book) {
  if (Store.mode !== 'github' || !Store.cache || !Store.cache.catalog) return;
  var secs = [];
  book.docs.forEach(function (d) { d.sections.forEach(function (s) { if (s.f) secs.push(s); }); });
  if (!secs.length) return;
  Promise.all(secs.map(function (s) { return idbGet(CH_PREFIX + s.f).catch(function () { return null; }); })).then(function (hits) {
    if (!node.isConnected) return;
    var okN = 0;
    for (var i = 0; i < secs.length; i++) { var h = hits[i]; if (h && h.rev === secs[i].rev && h.html) okN++; }
    node.hidden = false;
    text(node, okN >= secs.length ? '整本已可离线读' : ('离线已备好 ' + okN + '/' + secs.length + ' 章'));
  });
}

/* ---------- 稿子更新了没有 ---------- */

var dismissedFreshVal = null;
function revValue(sec) { return sec && sec.rev ? 'r:' + sec.rev : 'h:' + String(sec && sec.html || ''); }

// diff = { items: 评论变了, lib: 书库变了, notes: 灵感便签变了 }：哪边变了重画哪边
export function applyRefreshed(diff) {
  if (diff.notes) {
    refreshNotesBadges();
    renderNotesIfOpen();
  }
  if (diff.items) {
    rebuildSecIndex();
    invalidateTops();
    S.blocks.forEach(function (b, i) { decorateBlock(i); });
    renderChapterComments();
    renderCounts();
    renderRail();
  }
  if (diff.lib) {
    renderToc();
    renderFoot();
    if (S.doc && S.sec && !$('#doc').hidden) renderPager();
    var current = S.doc && S.lib.docs.filter(function (d) { return d.id === S.doc.id; })[0];
    // 章节改名后标题对不上：优先按稳定的节序号 id 匹配，再退回按标题匹配
    var freshSec = current && S.sec && (current.sections.filter(function (s) { return String(s.id) === String(S.sec.id); })[0] || current.sections.filter(function (s) { return s.title === S.sec.title; })[0]);
    // 新格式的目录里只有指纹：指纹没变就什么都不做；当前这章变了改为顶部提示条，不趁人读着半截整章重画
    var changed = freshSec && S.sec && (freshSec.rev ? freshSec.rev !== S.sec.rev : freshSec.html !== S.sec.html);
    if (changed) {
      var rv = revValue(freshSec);
      if (rv !== dismissedFreshVal) {
        var targetDoc = current, targetSec = freshSec;
        var bannerMsg = targetSec.title !== S.sec.title
          ? ('本章已更名为「' + targetSec.title + '」，点「换新版」看最新内容')
          : (targetSec.title + ' 有新稿了，点「换新版」看最新内容');
        showFreshBanner(bannerMsg, function () {
          // 记住当前看在哪一段附近，换新版后落回同一段，不把人甩回章头
          var keepP = null;
          for (var i = 0; i < S.blocks.length; i++) {
            if (S.blocks[i].getBoundingClientRect().bottom > 80) { keepP = i; break; }
          }
          return Store.getSection(targetDoc, targetSec).then(function () {
            S.doc = targetDoc; S.sec = targetSec; S.active = null; S.compose = null;
            renderDoc({ p: keepP, focus: false });
            toast('已换成最新稿');
          }).catch(function () { toast('新稿暂时取不到，稍后再试'); });
        }, function () { dismissedFreshVal = rv; });
      }
    } else if (current && S.doc && S.sec && !freshSec) {
      toast('当前阅读的章节已调整，请从左侧目录重新进入');
      scheduleCacheAhead();
    } else if (current && S.doc && current.mtimeMs > S.doc.mtimeMs) {
      toast('书稿目录有更新');
      scheduleCacheAhead();
    } else if (diff.lib) {
      scheduleCacheAhead();
    }
  }
  refreshNotifBadges();
}

// 本机模式：先问版本指纹（很小的响应），没变就什么都不拉
var serverVer = { lib: null, items: null, notes: null };
function fetchVersion(signal) {
  return fetch('/api/version', { credentials: 'same-origin', cache: 'no-store', signal: signal }).then(function (r) {
    if (r.status === 404) return null;               // 旧服务端没有这个接口
    if (!r.ok) throw new Error('版本检查失败（' + r.status + '）');
    return r.json();
  });
}
export function seedServerVer() {
  if (Store.mode !== 'server') return;
  fetchVersion().then(function (v) {
    if (v) { serverVer.lib = v.lib; serverVer.items = v.items; if ('notes' in v) serverVer.notes = v.notes; }
  }).catch(function () {});
}
function applyServerRefresh(lib, data, notesData) {
  if (data) S.items = data.items;
  if (lib) { S.lib = lib; Store.docCache = {}; }
  if (notesData) Store.applyServerNotes(notesData);
  applyRefreshed({ items: !!data, lib: !!lib, notes: !!notesData });
}

// 真正跑一轮刷新；signal 用来取消（页面切走时）
function runRefresh(signal) {
  if (Store.mode === 'github') {
    // 不再因 stateDirty / offline 跳过：轮询只拉评论、目录、导入稿、便签，不碰正在保存的 state.json；
    // 曾被判成离线的会话也必须靠轮询重新连上书库。读到半截时不抢屏，applyRefreshed 只弹提示条。
    var wasOffline = Store.offline;
    return Store.refreshGithub(signal).then(function (diff) {
      var snap = Store.snapshot();
      if (diff || wasOffline) {
        S.items = snap.items;
        S.lib = snap.lib;
        applyRefreshed(diff || { lib: true });
      }
      if (wasOffline && !Store.offline) toast('已重新连上书库，书稿与评论已刷新');
    });
  }
  return fetchVersion(signal).then(function (v) {
    if (v === null) {
      // 旧服务端：照旧全量拉
      return Promise.all([get('/api/data', { signal: signal }), get('/api/library', { signal: signal })]).then(function (r) { applyServerRefresh(r[1], r[0]); });
    }
    var needLib = v.lib !== serverVer.lib, needItems = v.items !== serverVer.items;
    var needNotes = v.notes !== undefined && v.notes !== serverVer.notes;
    if (!needLib && !needItems && !needNotes) return;
    return Promise.all([
      needLib ? get('/api/library', { signal: signal }) : null,
      needItems ? get('/api/data', { signal: signal }) : null,
      needNotes ? get('/api/notes', { signal: signal }).catch(function () { return null; }) : null
    ]).then(function (r) {
      serverVer.lib = v.lib; serverVer.items = v.items; serverVer.notes = v.notes;
      applyServerRefresh(r[0], r[1], r[2]);
    });
  }).catch(function () { /* 网络抖一下、被取消：下次再说 */ });
}

// 同一时刻只跑一轮（P2-5）：窗口 focus、轮询、切回前台会连着触发，弱网下不这样做会叠好几轮——
// 每一轮都重画一遍，还可能让旧结果盖住新结果。已经在跑就直接复用同一个 Promise。
var refreshInFlight = null;
var refreshCtl = null;
var refreshSeq = 0;
function finishRefresh(mine) {
  if (mine !== refreshSeq) return;                   // 已经被更新的一轮接管了
  refreshInFlight = null;
  refreshCtl = null;
}
export function refreshItems() {
  if (refreshInFlight) return refreshInFlight;
  var ctl = typeof AbortController === 'function' ? new AbortController() : null;
  var mine = ++refreshSeq;
  refreshCtl = ctl;
  var done = runRefresh(ctl ? ctl.signal : undefined).then(function () { finishRefresh(mine); }, function () { finishRefresh(mine); });
  refreshInFlight = done;
  return done;
}
// 页面切到后台或要关掉时，把在飞的那一轮取消掉（省流量；回来时会自动再查一次）。
// 同步清掉 refreshInFlight 并递增代数：旧轮 Promise 何时收尾不确定，不能让它把紧接着「回前台」的新轮合并掉，
// 也不能让旧轮迟到的 finishRefresh 把新一轮的清空（代数不一致 finishRefresh 会直接返回）。
export function cancelRefresh() {
  if (!refreshInFlight && !refreshCtl) return;
  refreshSeq++;
  var ctl = refreshCtl;
  refreshInFlight = null;
  refreshCtl = null;
  if (ctl) { try { ctl.abort(); } catch (e) { /* 老浏览器没有 abort 也无妨 */ } }
}

// ---------- 手动「同步最新书稿」 ----------
// 与后台轮询不同：用户主动点了就是要立刻看到最新结果。绕过轮询合并与在飞取消，强制不带旧 ETag 拉新目录；
// 若正在读某一章，直接原地重载这一章最新正文（保留段落位置），失败给出真实原因与「重试」入口。
var manualSyncInFlight = null;
function refreshOpenChapterAfterSync(diff) {
  var reading = !!(S.doc && S.sec && !$('#doc').hidden);
  var docId = S.doc && S.doc.id, secId = S.sec && S.sec.id, secTitle = S.sec && S.sec.title;
  if (!reading) {
    applyRefreshed(diff || { lib: true });
    renderToc();
    if (!$('#home').hidden) showHome({ silent: true });
    toast('书稿已同步到最新');
    return Promise.resolve();
  }
  var freshDoc = S.lib.docs.filter(function (d) { return d.id === docId; })[0];
  var freshSec = freshDoc && (freshDoc.sections.filter(function (s) { return String(s.id) === String(secId); })[0] || freshDoc.sections.filter(function (s) { return s.title === secTitle; })[0]);
  if (!freshDoc || !freshSec) {
    showHome({ silent: true });
    toast('本章已从最新目录里移走，已带你回书架');
    return Promise.resolve();
  }
  var keepP = null;
  for (var i = 0; i < S.blocks.length; i++) {
    if (S.blocks[i].getBoundingClientRect().bottom > 80) { keepP = i; break; }
  }
  return Store.getSection(freshDoc, freshSec, Store.mode === 'github' ? { force: true } : undefined).then(function () {
    var titleChanged = freshSec.title !== secTitle;
    S.doc = freshDoc; S.sec = freshSec; S.active = null; S.compose = null;
    renderToc();
    hideFreshBanner();
    dismissedFreshVal = revValue(freshSec);
    withViewTransition(function () { renderDoc({ p: keepP, focus: false }); }, '同步后的章节显示失败');
    toast(titleChanged ? ('已同步新稿，本章现为「' + freshSec.title + '」') : '书稿已同步，当前是最新版');
  }).catch(function (err) {
    applyRefreshed(diff || { lib: true });
    throw err;
  });
}
export function syncManuscriptNow() {
  if (manualSyncInFlight) return manualSyncInFlight;
  var btn = $('#syncBookBtn');
  if (btn) { btn.disabled = true; text(btn, '正在同步…'); }
  function finish() {
    if (btn) { btn.disabled = false; text(btn, '同步最新书稿'); }
  }
  function failToast(msg) {
    var reason = String(msg || '网络暂时连不上');
    if (reason.length > 80) reason = reason.slice(0, 80) + '…';
    toast('同步没成功：' + reason + '（当前仍是本机缓存）', '重试', function () { syncManuscriptNow(); });
  }

  var work;
  if (Store.mode === 'github') {
    cancelRefresh();
    work = Store.refreshGithub(undefined, { force: true }).then(function (diff) {
      var snap = Store.snapshot();
      S.items = snap.items;
      S.lib = snap.lib;
      return refreshOpenChapterAfterSync(diff || { lib: true });
    });
  } else {
    serverVer.lib = null; serverVer.items = null; serverVer.notes = null;
    Store.docCache = {};
    work = Promise.all([get('/api/library'), get('/api/data'), get('/api/notes').catch(function () { return null; })]).then(function (r) {
      S.items = r[1].items || [];
      S.lib = r[0];
      if (r[2]) Store.applyServerNotes(r[2]);
      return refreshOpenChapterAfterSync({ lib: true, items: true });
    });
  }
  manualSyncInFlight = work.then(function () {
    finish();
    manualSyncInFlight = null;
  }, function (err) {
    finish();
    manualSyncInFlight = null;
    failToast(err && err.message ? err.message : String(err));
  });
  return manualSyncInFlight;
}
