/* 灯下 · 我的书架与稿子更新（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */
import { $, S, app, el, fmtWhen, get, html, toast } from './core.js';
import { Store } from './data.js';
import { hideSelbar, rebuildSecIndex, renderCounts, renderRail, secKey, setRail, syncGutter } from './comments.js';
import { bookList, bookReadCount, chapterIndexInBook, renderFoot, renderToc } from './library.js';
import { decorateBlock, openBook, openDoc, renderChapterComments, renderDoc, withViewTransition } from './render.js';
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
    var card = el('button', { type: 'button', class: 'book-card', 'data-kind': book.kind, 'aria-label': book.title + '，' + sub }, [
      cover,
      el('span', { class: 'book-title', text: book.title }),
      el('span', { class: 'book-sub', text: sub }),
      el('span', { class: 'book-prog', 'aria-hidden': 'true' }, progBar)
    ]);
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
  var kids = [
    el('p', { class: 'eyebrow', text: '灯下' }),
    el('h1', { class: 'home-title', text: '我的书架' }),
    el('p', { class: 'shelf-note', text: note })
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
}

/* ---------- 稿子更新了没有 ---------- */

// diff = { items: 评论变了, lib: 书库变了 }：哪边变了重画哪边，不再整库 stringify 比对
export function applyRefreshed(diff) {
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
    var current = S.doc && S.lib.docs.filter(function (d) { return d.id === S.doc.id; })[0];
    var freshSec = current && S.sec && current.sections.filter(function (s) { return s.title === S.sec.title; })[0];
    // 新格式的目录里只有指纹：指纹没变就什么都不做，变了才把这一章重新取回来
    var changed = freshSec && S.sec && (freshSec.rev ? freshSec.rev !== S.sec.rev : freshSec.html !== S.sec.html);
    if (changed) {
      var ratio = html.scrollHeight - window.innerHeight > 0 ? window.scrollY / (html.scrollHeight - window.innerHeight) : 0;
      Store.getSection(current, freshSec).then(function () {
        S.doc = current; S.sec = freshSec; S.active = null; S.compose = null;
        renderDoc({ ratio: ratio, focus: false });
        toast('稿子有更新，已刷新当前章');
      }).catch(function () { toast('稿子有更新，但这一章暂时取不到'); });
    } else if (current && S.doc && current.mtimeMs > S.doc.mtimeMs) {
      toast('稿子有更新');
    }
  }
}

// 本机模式：先问版本指纹（很小的响应），没变就什么都不拉
var serverVer = { lib: null, items: null };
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
    if (v) { serverVer.lib = v.lib; serverVer.items = v.items; }
  }).catch(function () {});
}
function applyServerRefresh(lib, data) {
  if (data) S.items = data.items;
  if (lib) { S.lib = lib; Store.docCache = {}; }
  applyRefreshed({ items: !!data, lib: !!lib });
}

// 真正跑一轮刷新；signal 用来取消（页面切走时）
function runRefresh(signal) {
  if (Store.mode === 'github') {
    if (Store.stateDirty || Store.offline) return Promise.resolve();
    return Store.refreshGithub(signal).then(function (diff) {
      if (!diff) return;
      var snap = Store.snapshot();
      S.items = snap.items;
      S.lib = snap.lib;
      applyRefreshed(diff);
    });
  }
  return fetchVersion(signal).then(function (v) {
    if (v === null) {
      // 旧服务端：照旧全量拉
      return Promise.all([get('/api/data', { signal: signal }), get('/api/library', { signal: signal })]).then(function (r) { applyServerRefresh(r[1], r[0]); });
    }
    var needLib = v.lib !== serverVer.lib, needItems = v.items !== serverVer.items;
    if (!needLib && !needItems) return;
    return Promise.all([needLib ? get('/api/library', { signal: signal }) : null, needItems ? get('/api/data', { signal: signal }) : null]).then(function (r) {
      serverVer.lib = v.lib; serverVer.items = v.items;
      applyServerRefresh(r[0], r[1]);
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
// 页面切到后台或要关掉时，把在飞的那一轮取消掉（省流量；回来时会自动再查一次）
export function cancelRefresh() {
  if (!refreshCtl) return;
  try { refreshCtl.abort(); } catch (e) { /* 老浏览器没有 abort 也无妨 */ }
}
