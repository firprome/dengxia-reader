/* 灯下 · 打开与渲染（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */
import { $, $$, S, app, debounce, el, fmtNum, html, icon, nodesFrom, norm, text, toast } from './core.js';
import { Store, cancelCacheAhead } from './data.js';
import { commentNode, hideSelbar, itemsAt, itemsInSec, locate, markItemsAt, presentReview, railOpen, rebuildSecIndex, renderCounts, renderRail, secKey, setRail, startCompose, syncGutter } from './comments.js';
import { bookList, bookOfDoc, chapterIndexInBook, currentBook, renderFoot, renderToc } from './library.js';
import { chapterSeconds, fmtSpan, invalidateTops, scheduleState, syncBmBtn } from './settings.js';
import { showHome } from './home.js';


/* ---------- 打开与渲染 ---------- */

export function parseHash() {
  var m = /^#\/doc\/([^/]+)\/([^/]+)$/.exec(location.hash);
  if (!m) return null;
  try { return { doc: decodeURIComponent(m[1]), sec: decodeURIComponent(m[2]) }; }
  catch (e) { return null; }
}
function writeHash(docId, secId) {
  S.suppressHash = true;
  location.hash = '/doc/' + encodeURIComponent(docId) + '/' + encodeURIComponent(secId);
}

// 切章过渡（P2-4）：把整段同步的 DOM 更新包进 startViewTransition，旧章淡出、新章淡入。
// - 浏览器不支持、或系统开了「减少动态效果」：直接跑，没有动画
// - 被下一次过渡顶掉时 ready/finished 会 reject：吞掉，别变成未处理异常
// - 回调里抛错：原来会冒到 openDoc 的 catch 里弹提示，这里自己弹，别让错误静默
export function withViewTransition(fn, failText) {
  if (typeof document.startViewTransition !== 'function') { fn(); return; }
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { fn(); return; }
  try {
    var vt = document.startViewTransition(fn);
    if (!vt) return;
    if (vt.updateCallbackDone && vt.updateCallbackDone.catch) {
      vt.updateCallbackDone.catch(function (err) { toast(err && err.message ? err.message : (failText || '这一章没打开成功')); });
    }
    if (vt.ready && vt.ready.catch) vt.ready.catch(function () {});
    if (vt.finished && vt.finished.catch) vt.finished.catch(function () {});
  } catch (e) { fn(); }
}

export function openDoc(docId, secId, opt) {
  opt = opt || {};
  return Store.getDoc(docId).then(function (doc) {
    var sec = doc.sections.filter(function (s) { return s.id === String(secId); })[0] || doc.sections[0];
    if (!sec) { toast('这个文档里没有可读的内容'); return; }
    // 新格式的目录不带正文：先把这一章取回来（命中本机缓存就不走网络）
    return Store.getSection(doc, sec).then(function () {
      S.doc = doc;
      S.sec = sec;
      var book = bookOfDoc(docId);
      S.bookId = book ? book.id : null;
      S.active = null; S.sel = null; S.compose = null; S.tab = 'para'; S.find = opt.find || null;
      if (!parseHash() || parseHash().doc !== docId || parseHash().sec !== sec.id) writeHash(docId, sec.id);
      // renderDoc 是同步的、收尾（目录/评论/滚动/焦点）也都在它里面，所以整段包起来是安全的
      withViewTransition(function () { renderDoc(opt); });
    });
  }).catch(function (err) { toast(err.message); });
}

// 从书架点一本书：进它上次读到的那一章（没有就第一章）
export function openBook(bookId) {
  var book = null, list = bookList();
  for (var i = 0; i < list.length; i++) if (list[i].id === bookId) book = list[i];
  if (!book || !book.chapters.length) { toast('这本书还没有内容'); return; }
  S.bookId = book.id;
  var target = null, opt = {};
  if (S.progress) {
    var pi = chapterIndexInBook(book, S.progress.doc, S.progress.sec);
    if (pi >= 0) { target = book.chapters[pi]; opt = { p: S.progress.p, ratio: S.progress.ratio }; }
  }
  if (!target) target = book.chapters[0];
  openDoc(target.doc, target.sec, opt);
}

export function renderDoc(opt) {
  opt = opt || {};
  var idx = S.doc.sections.indexOf(S.sec);
  $('#home').hidden = true;
  $('#setup').hidden = true;
  $('#doc').hidden = false;
  html.setAttribute('data-kind', S.doc.kind);
  $('#boot').hidden = true;
  syncGutter();
  // 章头上方那行小字：在书里就显示「书名 · 第几 / 共几章」，比文件名好认
  var nav = chapterNav();
  text($('#docEyebrow'), nav.book
    ? nav.book.title + ' · 第 ' + (nav.idx + 1) + ' / ' + nav.book.chapters.length + ' 章'
    : S.doc.title + (S.doc.sections.length > 1 ? ' · ' + (idx + 1) + ' / ' + S.doc.sections.length : ''));
  text($('#docTitle'), S.sec.title);
  var meta = '约 ' + fmtNum(S.sec.chars) + ' 字，读一遍约 ' + Math.max(1, Math.round(S.sec.chars / 420)) + ' 分钟';
  var readSecs = chapterSeconds();
  if (readSecs >= 60) meta += ' · 本章已读 ' + fmtSpan(readSecs);
  text($('#docMeta'), meta);
  buildProse();
  renderChapterComments();
  renderPager();
  prefetchNext();
  app.setAttribute('data-topbar', 'shown');
  renderCrumb();
  renderToc();
  renderCounts();
  renderRail();
  markRead();
  hideSelbar();

  var target = null;
  if (opt.p != null && S.blocks[opt.p]) target = S.blocks[opt.p];
  else if (S.jumpId) {
    // 从「全部评论」跳过来的：先落到那一段，面板跟过去
    var jit = S.items.filter(function (x) { return x.id === S.jumpId; })[0];
    S.jumpId = null;
    var ji = jit ? locate(jit) : -1;
    if (jit && jit.p == null) { S.tab = 'sec'; S.active = null; }
    else if (ji >= 0) { target = S.blocks[ji]; S.active = ji; S.blocks[ji].classList.add('is-active'); S.tab = 'para'; }
    if (!railOpen()) setRail(true);
    renderRail();
    if (jit) {
      var cards = $('#railBody').querySelectorAll('.cm');
      for (var ci = 0; ci < cards.length; ci++) {
        if (cards[ci].getAttribute('data-cmid') === jit.id) { cards[ci].scrollIntoView({ block: 'nearest' }); break; }
      }
    }
  }
  else if (S.find) target = findBlock(S.find);
  if (target) scrollToBlock(target, true);
  else if (opt.ratio) window.scrollTo(0, Math.round((html.scrollHeight - window.innerHeight) * opt.ratio));
  else window.scrollTo(0, 0);
  if (opt.focus !== false) $('#stageMain').focus({ preventScroll: true });
  syncBmBtn();
  hideFreshBanner();
  if (opt.reviewId) presentReview(opt.reviewId);
  scheduleCacheAhead();
}

function renderCrumb() {
  var c = $('#crumb');
  var back = el('button', { type: 'button', class: 'crumb-link', text: '我的书架' });
  back.addEventListener('click', showHome);
  var book = currentBook();
  if (book) c.replaceChildren(back, ' › ', el('b', { text: book.title }), ' › ', S.sec.title);
  else c.replaceChildren(back, ' › ', el('b', { text: S.doc.title }), ' › ', S.sec.title);
}

  /* ---------- 新稿提示条（当前这章被改过时先提示、不抢着重排页面） ---------- */
var freshGo = null, freshDismiss = null;
export function hideFreshBanner() {
  var b = $('#freshBanner');
  if (b) b.hidden = true;
  freshGo = null; freshDismiss = null;
}
export function showFreshBanner(label, onGo, onDismiss) {
  var b = $('#freshBanner');
  if (!b) return;
  text($('#freshBannerText'), label);
  freshGo = onGo; freshDismiss = onDismiss;
  b.hidden = false;
}
export function applyFreshBanner() {
  if (!freshGo) return;
  var fn = freshGo, btn = $('#freshBannerGo');
  if (btn) btn.setAttribute('aria-disabled', 'true');
  Promise.resolve().then(fn).then(function () {
    if (btn) btn.removeAttribute('aria-disabled');
  }, function () { if (btn) btn.removeAttribute('aria-disabled'); });
}
export function dismissFreshBanner() {
  var fn = freshDismiss;
  hideFreshBanner();
  if (fn) fn();
}

// 空闲时提前备好当前章后面 10 章正文（只查 IndexedDB 里还没有当前 rev 的；关页面或切后台取消在跑的那轮）
function runAheadPrefetch() {
  if (Store.mode !== 'github' || Store.offline || document.hidden) return;
  if (S.settings && S.settings.cacheAhead === false) return;
  var book = currentBook(), list = [];
  if (book && S.doc && S.sec) {
    var cur = -1;
    for (var i = 0; i < book.chapters.length; i++) {
      var c = book.chapters[i];
      if (c.doc === S.doc.id && (c.sec === S.sec.id || c.title === S.sec.title)) { cur = i; break; }
    }
    if (cur >= 0) {
      for (var j = cur + 1; j < book.chapters.length && j <= cur + 10; j++) list.push({ doc: book.chapters[j].doc, sec: book.chapters[j].sec });
    }
  }
  if (list.length) Store.cacheAhead(list).catch(function () {});
}
export var scheduleCacheAhead = debounce(runAheadPrefetch, 2000);
export function stopCacheAhead() { scheduleCacheAhead.cancel ? scheduleCacheAhead.cancel() : null; cancelCacheAhead(); }

function buildProse() {
  var prose = $('#prose');
  invalidateTops();
  prose.replaceChildren(nodesFrom(S.sec.html));
  S.blocks = [];
  $$('#prose p, #prose li', prose).forEach(function (n) {
    if (n.tagName === 'LI' && n.querySelector('p, ul, ol')) return;
    if (!norm(n.textContent)) return;
    n.__raw = n.textContent;
    n.__origClone = n.cloneNode(true);
    n.__plain = !n.querySelector('*');
    n.classList.add('blk');
    n.setAttribute('data-p', String(S.blocks.length));
    S.blocks.push(n);
  });
  rebuildSecIndex();
  S.blocks.forEach(function (b, i) {
    b.addEventListener('click', function (e) {
      if (e.target.closest('.bubble') || S.suppressClick) return;
      // 点一段：有评论就打开看；没评论不弹输入框（发评论要长按一段，避免误触）
      if (itemsAt(i).length) setActive(i, true);
    });
    decorateBlock(i);
  });
}

export function decorateBlock(i) {
  var b = S.blocks[i];
  var all = markItemsAt(i);                     // 默认只画未处理批注；已处理的收起来，除非设置里开了显示或本条正被临时揭示
  var edits = all.filter(function (it) { return it.type === 'edit'; });
  var notes = all.filter(function (it) { return it.type === 'comment'; });
  // 从原文副本重新画：每次都复制一份，副本本身留着不动
  var copy = b.__origClone.cloneNode(true);
  b.replaceChildren.apply(b, Array.prototype.slice.call(copy.childNodes));
  if (edits.length && b.__plain) applyEdits(b, edits);
  else if (notes.length && b.__plain) applyMarks(b, notes, i);
  var bub = el('button', {
    type: 'button', class: 'bubble', 'data-has': all.length ? '1' : '0',
    'aria-label': all.length ? '这一段有 ' + all.length + ' 条未处理评论，点开看' : '给这一段写评论'
  });
  if (all.length) text(bub, String(all.length));
  else bub.appendChild(icon('plus', 12));
  bub.addEventListener('mousedown', function (e) { e.preventDefault(); });
  bub.addEventListener('click', function (e) {
    e.stopPropagation();
    if (markItemsAt(i).length) setActive(i, true);
    else startCompose({ kind: 'para', mode: 'review', p: i, quote: '' });
  });
  b.appendChild(bub);
}

// 把不重叠的区间从后往前替换掉
function laySpans(raw, spans, each) {
  var kept = [], lastStart = Infinity;
  spans.sort(function (x, y) { return y.start - x.start; });
  spans.forEach(function (s) {
    if (s.end <= lastStart) { kept.push(s); lastStart = s.start; }
    else s.it.__orphan = true;
  });
  var frag = document.createDocumentFragment(), cursor = raw.length;
  kept.forEach(function (s) {
    if (s.end < cursor) frag.insertBefore(document.createTextNode(raw.slice(s.end, cursor)), frag.firstChild);
    frag.insertBefore(each(s.it), frag.firstChild);
    cursor = s.start;
  });
  if (cursor > 0) frag.insertBefore(document.createTextNode(raw.slice(0, cursor)), frag.firstChild);
  return frag;
}

function applyEdits(b, edits) {
  var raw = b.__raw, spans = [];
  edits.forEach(function (it) {
    var q = it.quote || raw;
    var at = raw.indexOf(q);
    if (at < 0) { it.__orphan = true; return; }
    spans.push({ start: at, end: at + q.length, it: it });
  });
  var frag = laySpans(raw, spans, function (it) {
    var a = it.quote || raw, c = it.newText || '';
    var p = 0;
    while (p < a.length && p < c.length && a.charAt(p) === c.charAt(p)) p++;
    var s = 0;
    while (s < a.length - p && s < c.length - p && a.charAt(a.length - 1 - s) === c.charAt(c.length - 1 - s)) s++;
    var out = document.createDocumentFragment();
    if (p) out.appendChild(document.createTextNode(a.slice(0, p)));
    if (a.length - p - s) out.appendChild(el('span', { class: 'diff-del', text: a.slice(p, a.length - s) }));
    if (c.length - p - s) out.appendChild(el('span', { class: 'diff-ins', text: c.slice(p, c.length - s) }));
    if (s) out.appendChild(document.createTextNode(a.slice(a.length - s)));
    return out;
  });
  frag.insertBefore(el('span', { class: 'tag-edit', text: '改' }), frag.firstChild);
  b.replaceChildren(frag);
}

function applyMarks(b, notes, i) {
  var raw = b.__raw, spans = [];
  notes.forEach(function (it) {
    if (!it.quote) return;
    var at = raw.indexOf(it.quote);
    if (at < 0) { it.__orphan = true; return; }
    spans.push({ start: at, end: at + it.quote.length, it: it });
  });
  if (!spans.length) return;
  b.replaceChildren(laySpans(raw, spans, function (it) {
    var m = el('span', { class: 'cm-mark', text: it.quote });
    m.addEventListener('click', function (e) { e.stopPropagation(); setActive(i, true); });
    return m;
  }));
}

function findBlock(q) {
  var key = norm(q).slice(0, 14);
  for (var i = 0; i < S.blocks.length; i++) if (key && norm(S.blocks[i].__raw).indexOf(key) >= 0) return S.blocks[i];
  return null;
}
export function scrollToBlock(b, flash) {
  var y = b.getBoundingClientRect().top + window.scrollY - Math.round(window.innerHeight * 0.28);
  window.scrollTo(0, Math.max(0, y));
  if (flash) {
    b.classList.remove('is-flash');
    void b.offsetWidth;
    b.classList.add('is-flash');
  }
}

function markRead() {
  S.read[secKey(S.doc.id, S.sec.title)] = Date.now();
  scheduleState();
}

// 当前书里这一章的前后章
function chapterNav() {
  var book = currentBook();
  if (book) {
    var idx = chapterIndexInBook(book, S.doc.id, S.sec.title);
    if (idx < 0) {
      // 稿子改了章节名但当前页还没换新版：按节序号 id 找位置，「第几章 / 共几章」和下一章不至于丢
      for (var i = 0; i < book.chapters.length; i++) {
        if (book.chapters[i].doc === S.doc.id && String(book.chapters[i].sec) === String(S.sec.id)) { idx = i; break; }
      }
    }
    if (idx >= 0) {
      return { book: book, idx: idx, prev: idx > 0 ? book.chapters[idx - 1] : null, next: idx < book.chapters.length - 1 ? book.chapters[idx + 1] : null };
    }
  }
  // 不在书里（理论上不会发生）：退回到本文档内部前后节
  var si = S.doc.sections.indexOf(S.sec);
  var prev = si > 0 ? { doc: S.doc.id, sec: S.doc.sections[si - 1].id, title: S.doc.sections[si - 1].title } : null;
  var next = si < S.doc.sections.length - 1 ? { doc: S.doc.id, sec: S.doc.sections[si + 1].id, title: S.doc.sections[si + 1].title } : null;
  return { book: null, idx: si, prev: prev, next: next };
}
export function renderPager() {
  var pager = $('#pager');
  pager.replaceChildren();
  var nav = chapterNav();
  pager.appendChild(pagerBtn('left', '上一章', nav.prev));
  pager.appendChild(pagerBtn('right', '下一章', nav.next, true));
}
// 后台把下一章取回来（本机模式按文档缓存；在线模式按章取，命中缓存就不走网络）
function prefetchNext() {
  var nav = chapterNav();
  if (!nav.next) return;
  Store.prefetchDoc(nav.next.doc);                    // 本机模式
  Store.prefetchSection(nav.next.doc, nav.next.sec);  // GitHub 模式
}
function pagerBtn(dir, label, target, after) {
  var btn = el('button', {
    type: 'button', class: 'btn', 'aria-disabled': target ? null : 'true',
    title: target ? label + '：' + target.title : '没有了'
  });
  if (!after) btn.appendChild(icon(dir));
  btn.appendChild(el('span', { text: target ? label + '：' + target.title : (dir === 'left' ? '前面没有了' : '后面还没有写') }));
  if (after) btn.appendChild(icon(dir));
  if (target) btn.addEventListener('click', function () { openDoc(target.doc, target.sec); });
  else btn.addEventListener('click', function () { toast(dir === 'left' ? '这已经是开头了' : '作者还没有写到这儿'); });
  return btn;
}

export function renderChapterComments() {
  var box = $('#chapterComments');
  var showDone = !!(S.settings && S.settings.showResolvedMarks);
  var list = itemsInSec().filter(function (it) { return it.p == null && (it.status !== 'done' || showDone || S.revealId === it.id); });
  var head = el('h2', { text: (showDone ? '本章评论 · ' : '本章未处理批注 · ') + list.length });
  var write = el('button', { type: 'button', class: 'btn' }, '写章评');
  write.style.marginTop = '12px';
  write.addEventListener('click', function () { startCompose({ type: 'chapter', p: null, quote: '' }); });
  box.replaceChildren(el('section', { class: 'foot-block' }, [head, write]));
  if (list.length) {
    var wrap = el('div');
    list.forEach(function (it) { wrap.appendChild(commentNode(it)); });
    box.firstChild.appendChild(wrap);
  }
}

  /* ---------- 选中段落 ---------- */

export function setActive(i, open) {
  if (S.active != null && S.blocks[S.active]) S.blocks[S.active].classList.remove('is-active');
  S.active = i;
  if (i != null) {
    S.blocks[i].classList.add('is-active');
    S.tab = 'para';
    if (S.compose && S.compose.type !== 'chapter' && S.compose.p !== i) S.compose = null;
  }
  if (open) setRail(true);
  renderRail();
}

export function afterItemsChanged() {
  rebuildSecIndex();
  invalidateTops();
  S.blocks.forEach(function (b, i) { decorateBlock(i); });
  if (S.active != null && !S.blocks[S.active]) S.active = null;
  renderChapterComments();
  renderToc();
  renderFoot();
  renderCounts();
  renderRail();
}
