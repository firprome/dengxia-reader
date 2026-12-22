/* 灯下 · 评论：定位 / 面板 / 写评价 / 划选（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */
import { $, $$, NARROW_GUTTER, NARROW_RAIL, NARROW_SIDEBAR, RAIL_GUTTER, S, app, el, fmtWhen, icon, norm, text, toast } from './core.js';
import { Store } from './data.js';
import { afterItemsChanged, openDoc, scrollToBlock, setActive } from './render.js';
import { invalidateTops } from './settings.js';


/* ---------- 评论的定位 ---------- */

export function secKey(docId, secTitle) { return docId + '::' + secTitle; }

// 返回段落下标；-1 是定位不到，-2 是章评
export function locate(it) {
  if (it.doc !== S.doc.id || it.sec !== S.sec.title) return -1;
  if (it.p == null) return -2;
  var b = S.blocks[it.p];
  if (b && (!it.prefix || norm(b.__raw).indexOf(norm(it.prefix)) === 0)) return it.p;
  var pre = norm(it.prefix);
  for (var i = 0; i < S.blocks.length; i++) {
    if (pre && norm(S.blocks[i].__raw).indexOf(pre) === 0) return i;
  }
  return -1;
}
// 本章评论按段落分好桶：渲染正文、算角标、开关面板都查这份，不再每次全量过滤 + 逐段扫描
var SI = { key: '', all: [], at: {}, lost: [] };
function secIndexKey() {
  return (S.doc ? S.doc.id : '') + '\u0001' + (S.sec ? S.sec.title : '') + '\u0001' + S.blocks.length + '\u0001' + S.items.length;
}
export function rebuildSecIndex() {
  var all = [], at = {}, lost = [];
  if (S.doc && S.sec) {
    for (var k = 0; k < S.items.length; k++) {
      var it = S.items[k];
      if (it.doc !== S.doc.id || it.sec !== S.sec.title) continue;
      all.push(it);
      if (it.p == null) continue;
      var i = locate(it);
      if (i >= 0) (at[i] = at[i] || []).push(it);
      else if (i === -1) lost.push(it);
    }
  }
  SI.all = all; SI.at = at; SI.lost = lost; SI.key = secIndexKey();
}
function secIndex() { if (SI.key !== secIndexKey()) rebuildSecIndex(); return SI; }
export function itemsInSec() { return secIndex().all; }
export function itemsAt(i) { return secIndex().at[i] || []; }

/* ---------- 面板开合 ---------- */

export function railOpen() { return app.getAttribute('data-rail') === 'open'; }
export function sidebarOpen() { return app.getAttribute('data-sidebar') === 'open'; }
export function setRail(open) {
  app.setAttribute('data-rail', open ? 'open' : 'closed');
  if (open) app.setAttribute('data-topbar', 'shown');
  $('#railBtn').setAttribute('aria-expanded', open ? 'true' : 'false');
  invalidateTops();
  syncGutter();
  syncScrim();
}
export function setSidebar(open) {
  app.setAttribute('data-sidebar', open ? 'open' : 'closed');
  $('#menuBtn').setAttribute('aria-expanded', open ? 'true' : 'false');
  invalidateTops();
  syncScrim();
}
export function closeSidebarOnNarrow() { if (window.innerWidth <= NARROW_SIDEBAR) setSidebar(false); }
// 段旁留不留空位放气泡：看视口够不够宽、面板开没开、是不是带表格的设定稿
export function syncGutter() {
  var w = window.innerWidth;
  var room = w > NARROW_GUTTER && !(railOpen() && w <= RAIL_GUTTER) && S.doc && S.doc.kind !== 'doc';
  app.setAttribute('data-gutter', room ? '1' : '0');
}
export function syncScrim() {
  var covered = (window.innerWidth <= NARROW_RAIL && railOpen()) || (window.innerWidth <= NARROW_SIDEBAR && sidebarOpen());
  $('#scrim').hidden = !covered;
  document.body.style.overflow = covered ? 'hidden' : '';
}

/* ---------- 评论面板 ---------- */

export function renderCounts() {
  var total = S.items.length, rc = $('#railCount');
  rc.hidden = !total;
  text(rc, String(total));
  var para = S.active != null ? itemsAt(S.active).length : 0;
  var inSec = S.doc ? itemsInSec().length : 0;
  text($('#cntPara'), para ? String(para) : '');
  text($('#cntSec'), inSec ? String(inSec) : '');
  text($('#cntAll'), total ? String(total) : '');
}

export function renderRail() {
  $$('#railTabs [role="tab"]').forEach(function (t) {
    t.setAttribute('aria-selected', t.getAttribute('data-tab') === S.tab ? 'true' : 'false');
  });
  $('#railFilters').hidden = S.tab !== 'all';
  $$('#railFilters [data-f]').forEach(function (b) {
    b.setAttribute('aria-pressed', b.getAttribute('data-f') === S.filter ? 'true' : 'false');
  });
  var body = $('#railBody');
  body.replaceChildren();
  if (!S.doc) {
    if (S.tab === 'all') renderAllTab(body);
    else body.appendChild(railEmpty('打开一章，才能写评论。'));
  } else if (S.tab === 'para') renderParaTab(body);
  else if (S.tab === 'sec') renderSecTab(body);
  else renderAllTab(body);
  renderComposer();
}

function byTime(a, b) { return String(a.at).localeCompare(String(b.at)); }

// 面板里没东西时：小图标 + 一句话
function railEmpty(msg) {
  return el('div', { class: 'rail-empty' }, [icon('chat', 28), el('p', { text: msg })]);
}

function renderParaTab(body) {
  if (S.active == null) {
    body.appendChild(railEmpty('长按正文里的一段，就能写评价或修改意见；点有数字的小圈，看这一段的评论。'));
    return;
  }
  var list = itemsAt(S.active).slice().sort(byTime);
  body.appendChild(el('p', { class: 'anchor-quote', text: S.blocks[S.active].__raw }));
  // 已经点开这一段的评论框时，底下有「一行栏」（评价/修改意见 + 输入条），这里就不重复放两个大按钮
  if (!(S.compose && S.compose.kind === 'para' && S.compose.p === S.active)) {
    var acts = el('div', { class: 'para-actions' }, [
      el('button', { type: 'button', class: 'btn', text: '写评价' }),
      el('button', { type: 'button', class: 'btn', text: '写修改意见' })
    ]);
    acts.children[0].addEventListener('click', function () {
      if (S.compose && S.compose.kind === 'para' && S.compose.p === S.active) setComposeMode('review');
      else startCompose({ kind: 'para', mode: 'review', p: S.active, quote: '' });
    });
    acts.children[1].addEventListener('click', function () {
      if (S.compose && S.compose.kind === 'para' && S.compose.p === S.active) setComposeMode('suggest');
      else startCompose({ kind: 'para', mode: 'suggest', p: S.active, quote: '' });
    });
    body.appendChild(acts);
  }
  if (!list.length) body.appendChild(railEmpty('这一段还没有评论。'));
  list.forEach(function (it) { body.appendChild(commentNode(it)); });
}

function renderSecTab(body) {
  var all = itemsInSec();
  var chapter = all.filter(function (it) { return it.p == null; }).sort(byTime);
  var paras = all.filter(function (it) { return it.p != null && locate(it) >= 0; }).sort(byTime);
  var lost = all.filter(function (it) { return it.p != null && locate(it) === -1; });

  var write = el('button', { type: 'button', class: 'btn btn-block' }, '写章评');
  write.addEventListener('click', function () { startCompose({ type: 'chapter', p: null, quote: '' }); });
  body.appendChild(write);

  body.appendChild(el('p', { class: 'rail-sub', text: '章评 · ' + chapter.length }));
  if (!chapter.length) body.appendChild(railEmpty('读完这章，想说点什么？'));
  chapter.forEach(function (it) { body.appendChild(commentNode(it)); });

  if (paras.length) {
    body.appendChild(el('p', { class: 'rail-sub', text: '段落里 · ' + paras.length }));
    paras.forEach(function (it) { body.appendChild(commentNode(it, { jump: true, where: '第 ' + (locate(it) + 1) + ' 段' })); });
  }
  if (lost.length) {
    body.appendChild(el('p', { class: 'rail-sub', text: '原文变了、定位不到 · ' + lost.length }));
    lost.forEach(function (it) { body.appendChild(commentNode(it, { lost: true })); });
  }
}

function renderAllTab(body) {
  var list = S.items.slice().sort(byTime).reverse().filter(function (it) {
    if (S.filter === 'open') return it.status !== 'done';
    if (S.filter === 'done') return it.status === 'done';
    if (S.filter === 'edit') return it.type === 'edit';
    return true;
  });
  if (!list.length) {
    body.appendChild(railEmpty(S.items.length ? '这个筛选下没有东西。' : '还没有评论。长按正文里的一段，写评价或修改意见。'));
    return;
  }
  var byDoc = {};
  list.forEach(function (it) { (byDoc[it.doc] = byDoc[it.doc] || []).push(it); });
  S.lib.docs.forEach(function (doc) {
    if (!byDoc[doc.id]) return;
    body.appendChild(el('p', { class: 'rail-sub', text: doc.title + ' · ' + byDoc[doc.id].length }));
    byDoc[doc.id].forEach(function (it) {
      body.appendChild(commentNode(it, { jump: true, where: it.sec, remote: it.doc !== (S.doc && S.doc.id) }));
    });
  });
}

function diffInline(it) {
  return [
    el('span', { class: 'diff-del', text: it.quote || '（整段）' }),
    el('span', { class: 'diff-arrow', text: ' → ' }),
    el('span', { class: 'diff-ins', text: it.newText || '（删掉）' })
  ];
}

export function commentNode(it, ctx) {
  ctx = ctx || {};
  var kind = it.type === 'edit' ? '修改意见' : it.type === 'chapter' ? '章评' : '评价';
  var cm = el('article', { class: 'cm' });
  var top = el('div', { class: 'cm-top' }, [
    el('span', { class: 'who', text: '你' }),
    el('span', { class: 'cm-kind' + (it.status === 'done' ? ' is-done' : ''), text: it.status === 'done' ? kind + ' · 已处理' : kind }),
    el('span', { text: fmtWhen(it.at) })
  ]);
  if (ctx.where) top.appendChild(el('span', { text: '· ' + ctx.where }));
  cm.appendChild(top);
  if (it.type === 'edit') {
    if (it.newText) cm.appendChild(el('p', { class: 'cm-diff' }, diffInline(it)));
    if (it.text) cm.appendChild(el('p', { class: 'cm-text', text: it.text }));
    if (!it.newText && it.quote) cm.appendChild(el('p', { class: 'cm-quote', text: '「' + it.quote + '」' }));
  } else {
    cm.appendChild(el('p', { class: 'cm-text', text: it.text }));
    if (it.quote) cm.appendChild(el('p', { class: 'cm-quote', text: '「' + it.quote + '」' }));
  }
  if ((it.__orphan || ctx.lost) && !ctx.remote) {
    cm.appendChild(el('p', { class: 'cm-quote', text: '原文变了，这一段定位不到了。' }));
  }
  (it.replies || []).forEach(function (r) {
    cm.appendChild(el('div', { class: 'cm-reply' }, [
      el('div', { class: 'who', text: r.by === 'AI' ? '作者' : '你' }),
      el('p', { text: r.text })
    ]));
  });
  var acts = el('div', { class: 'cm-actions' });
  if (ctx.jump) {
    var jump = el('button', { type: 'button', class: 'icon-btn', 'aria-label': '跳到这段', title: '跳到这段' }, icon('right'));
    jump.addEventListener('click', function () { jumpTo(it); });
    acts.appendChild(jump);
  }
  var del = el('button', { type: 'button', class: 'icon-btn', 'aria-label': '删除这条', title: '删除' }, icon('trash'));
  del.addEventListener('click', function () { askDelete(del, it); });
  acts.appendChild(del);
  cm.appendChild(acts);
  return cm;
}

function jumpTo(it) {
  if (S.doc && it.doc === S.doc.id && it.sec === S.sec.title) {
    var i = locate(it);
    if (i < 0) { toast('原文变了，这一段定位不到'); return; }
    setActive(i, true);
    scrollToBlock(S.blocks[i], true);
    return;
  }
  var doc = S.lib.docs.filter(function (d) { return d.id === it.doc; })[0];
  if (!doc) { toast('这篇稿子已经不在了'); return; }
  var sec = doc.sections.filter(function (s) { return s.title === it.sec; })[0] || doc.sections[0];
  if (!sec) { toast('这篇稿子里没有内容'); return; }
  S.jumpId = it.id;
  openDoc(doc.id, sec.id, {});
}

// 写完评论后，把界面这份换成真正写进去的那份：
// GitHub 模式下如果这次写合并了别的设备刚写的评论，这里能立刻看到，不会等下次轮询
function adoptStoreItems(added) {
  if (Store.mode === 'github' && Store.cache) { S.items = Store.snapshot().items; return; }
  if (added && !S.items.some(function (x) { return x.id === added.id; })) S.items.push(added);
}

function askDelete(btn, it) {
  // 不打断：删掉后 5 秒内点「撤销」原样恢复
  Store.deleteItem(it.id).then(function () {
    if (Store.mode === 'github' && Store.cache) adoptStoreItems(null);
    else S.items = S.items.filter(function (x) { return x.id !== it.id; });
    afterItemsChanged();
    toast('已删除', '撤销', function () {
      Store.restoreItem(it).then(function (restored) {
        adoptStoreItems(restored);
        afterItemsChanged();
        toast('已恢复');
      }).catch(function (err) { toast('恢复失败：' + err.message); });
    });
  }).catch(function (err) { toast(err.message); });
}

/* ---------- 写评价 / 修改意见 / 章评 ---------- */

function composeQuote(c) {
  if (!c || c.kind !== 'para') return '';
  if (c.quote) return c.quote;
  var b = c.p != null ? S.blocks[c.p] : null;
  return b ? b.__raw : '';
}

export function startCompose(c) {
  // 兼容旧的 { type: 'comment' | 'edit' | 'chapter' } 写法
  if (c && c.type && !c.kind) {
    if (c.type === 'chapter') c = { kind: 'chapter' };
    else c = { kind: 'para', mode: c.type === 'edit' ? 'suggest' : 'review', p: c.p, quote: c.quote || '' };
  }
  // 先进「一行栏」收起态：不聚焦、不弹键盘；用户点输入条时再展开聚焦
  c.open = false;
  S.compose = c;
  S.tab = c.kind === 'chapter' ? 'sec' : 'para';
  if (c.p != null) {
    if (S.active != null && S.blocks[S.active]) S.blocks[S.active].classList.remove('is-active');
    S.active = c.p;
    S.blocks[c.p].classList.add('is-active');
  }
  var ta = $('#composerText');
  ta.value = '';
  ta.style.height = '';
  var note = $('#composerNote');
  if (note) note.value = '';
  setRail(true);
  renderRail();
}

// 点输入条 → 展开成完整编辑器并聚焦（手机上此时才会弹键盘）
export function expandCompose() {
  var c = S.compose;
  if (!c || c.open) return;
  c.open = true;
  var ta = $('#composerText');
  if (c.kind === 'para' && c.mode === 'suggest' && !ta.value) {
    ta.value = composeQuote(c);
    try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) { /* 忽略 */ }
  }
  renderComposer();
  autoGrow(ta);
  updateComposerCount();
}

export function setComposeMode(mode) {
  var c = S.compose;
  if (!c || c.kind !== 'para' || c.mode === mode) return;
  var ta = $('#composerText');
  var q = composeQuote(c), cur = ta.value;
  c.mode = mode;
  if (c.open) {
    if (mode === 'suggest') { if (!cur) ta.value = q; }
    else if (cur === q) ta.value = '';
    autoGrow(ta);
  } else {
    ta.value = '';
    ta.style.height = '';
  }
  renderComposer();
  if (c.open) {
    ta.focus();
    if (mode === 'suggest' && ta.value) {
      try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) { /* 忽略 */ }
    }
  }
}

function renderComposer() {
  var form = $('#composer'), c = S.compose;
  form.hidden = !c;
  if (!c) {
    var idle = $('#composerText');
    if (idle && document.activeElement === idle) idle.blur();
    return;
  }
  var open = !!c.open;
  form.classList.toggle('is-open', open);
  var isChapter = c.kind === 'chapter';
  var isSuggest = !isChapter && c.mode === 'suggest';
  text($('#composerTarget'), isChapter ? ('章评 · ' + S.sec.title) : isSuggest ? '修改意见' : '评价');
  var q = composeQuote(c);
  var qBox = $('#composerQuote');
  if (isChapter || !q) qBox.hidden = true;
  else { qBox.hidden = false; text($('#composerQuoteText'), q); }
  $('#composerTypes').hidden = isChapter;
  if (!isChapter) {
    $$('#composerTypes [data-mode]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-mode') === c.mode ? 'true' : 'false'); });
  }
  var ta = $('#composerText');
  var hint = open
    ? (isSuggest ? '改成…（可以直接改上面这句）' : isChapter ? '读完这章，想说点什么…' : '写点评价…')
    : (isSuggest ? '写修改意见…' : isChapter ? '写章评…' : '写评价…');
  ta.setAttribute('placeholder', hint);
  ta.setAttribute('aria-label', hint);
  ta.setAttribute('maxlength', isSuggest ? '2000' : '500');
  $('#composerNote').hidden = !isSuggest;
  text($('#composerSubmit'), isSuggest ? '提交意见' : '发表');
  updateComposerCount();
}
export function updateComposerCount() {
  var c = S.compose;
  if (!c) return;
  var ta = $('#composerText');
  var max = c.kind === 'para' && c.mode === 'suggest' ? 2000 : 500;
  text($('#composerCount'), ta.value.length + '/' + max);
}
export function autoGrow(ta) {
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight, Math.round(window.innerHeight * 0.38)) + 'px';
}

var composing = false;
export function submitCompose() {
  var c = S.compose;
  if (!c || composing) return;
  var ta = $('#composerText');
  var val = ta.value.replace(/\s+$/, '');
  var noteEl = $('#composerNote');
  var noteVal = noteEl ? noteEl.value.replace(/\s+$/, '') : '';
  var b = c.p != null ? S.blocks[c.p] : null;
  var item;
  if (c.kind === 'chapter') {
    if (!val.trim()) { toast('先写点什么'); return; }
    item = { type: 'chapter', doc: S.doc.id, sec: S.sec.title, p: null, prefix: '', quote: '', text: val };
  } else if (c.mode === 'suggest') {
    var quote = composeQuote(c);
    if (!b || b.__raw.indexOf(quote) < 0) { toast('原文变了，这一处改不了。刷新页面再试'); return; }
    var changed = val.trim() && val !== quote;
    if (!changed && !noteVal.trim()) { toast('没改字也没写说明：写点修改意见吧'); return; }
    item = { type: 'edit', doc: S.doc.id, sec: S.sec.title, p: c.p, prefix: norm(b.__raw).slice(0, 24), quote: quote, text: noteVal, newText: changed ? val : '' };
  } else {
    if (!val.trim()) { toast('先写点什么'); return; }
    item = { type: 'comment', doc: S.doc.id, sec: S.sec.title, p: c.p, prefix: norm(b.__raw).slice(0, 24), quote: c.quote || '', text: val };
  }
  composing = true;
  var btn = $('#composerSubmit');
  var label = btn.textContent;
  btn.setAttribute('aria-disabled', 'true');
  btn.textContent = item.type === 'edit' ? '提交中…' : '发表中…';
  Store.addItem(item).then(function (added) {
    adoptStoreItems(added);
    S.compose = null;
    S.sel = null;
    hideSelbar();
    afterItemsChanged();
    if (item.p != null) {
      var bub = S.blocks[item.p].querySelector('.bubble');
      if (bub) { bub.classList.remove('is-lit'); void bub.offsetWidth; bub.classList.add('is-lit'); }
    }
    toast(item.type === 'edit' ? '修改意见已记下，作者写稿时会看' : item.type === 'chapter' ? '章评已发表' : '评价已发表');
  }).catch(function (err) { toast('没发出去：' + err.message); }).then(function () {
    composing = false;
    btn.removeAttribute('aria-disabled');
    btn.textContent = label;
  });
}

/* ---------- 划选 ---------- */

export function hideSelbar() { $('#selbar').hidden = true; }

export function updateSelection() {
  var selBar = $('#selbar');
  var sel = window.getSelection();
  if (!S.doc || $('#doc').hidden || !sel || sel.isCollapsed) { S.sel = null; selBar.hidden = true; return; }
  var range;
  try { range = sel.getRangeAt(0); } catch (e) { return; }
  var a = range.startContainer, b = range.endContainer;
  a = a.nodeType === 3 ? a.parentNode : a;
  b = b.nodeType === 3 ? b.parentNode : b;
  var blkA = a.closest ? a.closest('.blk') : null, blkB = b.closest ? b.closest('.blk') : null;
  var q = String(sel.toString()).replace(/\s+/g, ' ').trim();
  if (!blkA || blkA !== blkB || !blkA.__raw || !q) { S.sel = null; selBar.hidden = true; return; }
  S.sel = { p: Number(blkA.getAttribute('data-p')), text: q };
  var rect = range.getBoundingClientRect();
  selBar.hidden = false;
  var w = selBar.offsetWidth, h = selBar.offsetHeight;
  var left = Math.min(Math.max(8, rect.left + rect.width / 2 - w / 2), window.innerWidth - w - 8);
  var top = rect.top - h - 10;
  if (top < 64) top = rect.bottom + 10;
  selBar.style.left = Math.round(left) + 'px';
  selBar.style.top = Math.round(top) + 'px';
}

export function onSelbarAction(act) {
  var s = S.sel;
  if (!s) return;
  if (act === 'copy') {
    navigator.clipboard.writeText(s.text).then(function () { toast('已复制'); }, function () { toast('没复制成，浏览器不让'); });
    return;
  }
  if (act === 'comment') startCompose({ type: 'comment', p: s.p, quote: s.text });
  else startCompose({ type: 'edit', p: s.p, quote: s.text });
  window.getSelection().removeAllRanges();
  hideSelbar();
}
