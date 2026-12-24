/* 灯下 · 评论：定位 / 面板 / 写评价 / 划选（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */
import { $, $$, NARROW_GUTTER, NARROW_RAIL, NARROW_SIDEBAR, RAIL_GUTTER, S, app, el, fmtWhen, icon, norm, pad, text, toast } from './core.js';
import { Store } from './data.js';
import { afterItemsChanged, openDoc, scrollToBlock, setActive } from './render.js';
import { closeSettings, invalidateTops } from './settings.js';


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
  // 角标只数「未处理」：已处理的收起来，不再顶着一个永远消不掉的总数
  var total = S.items.filter(function (it) { return it && it.status !== 'done'; }).length, rc = $('#railCount');
  rc.hidden = !total;
  text(rc, String(total));
  var para = S.active != null ? itemsAt(S.active).filter(function (it) { return it.status !== 'done'; }).length : 0;
  var inSec = S.doc ? itemsInSec().filter(function (it) { return it.status !== 'done'; }).length : 0;
  text($('#cntPara'), para ? String(para) : '');
  text($('#cntSec'), inSec ? String(inSec) : '');
  text($('#cntAll'), total ? String(total) : '');
  syncRailDot();
  renderReviewBar();
  refreshNotifBadges();
}

// 统一筛选规则：本段 / 本章 / 全部 三个页签共用同一个 S.filter，默认 'open'（未处理）
export function filterMatches(f, it) {
  if (!it) return false;
  if (f === 'open') return it.status !== 'done';
  if (f === 'done') return it.status === 'done';
  if (f === 'edit') return it.type === 'edit';
  return true;
}
export function filterRailItems(list) { return (list || []).filter(function (it) { return filterMatches(S.filter, it); }); }
// 正文里画出来的批注痕迹：未处理始终画；已处理的只在用户打开「正文显示已处理批注」或被临时指定揭示（revealId）时画
export function markItemsAt(i) {
  var showDone = !!(S.settings && S.settings.showResolvedMarks);
  return itemsAt(i).filter(function (it) { return it.status !== 'done' || showDone || S.revealId === it.id; });
}

export function renderRail() {
  $$('#railTabs [role="tab"]').forEach(function (t) {
    t.setAttribute('aria-selected', t.getAttribute('data-tab') === S.tab ? 'true' : 'false');
  });
  $('#railFilters').hidden = RV.on;
  $$('#railFilters [data-f]').forEach(function (b) {
    b.setAttribute('aria-pressed', b.getAttribute('data-f') === S.filter ? 'true' : 'false');
  });
  renderReviewBar();
  var body = $('#railBody');
  body.replaceChildren();
  var rvItem = RV.on ? currentReviewItem() : null;
  if (RV.on && rvItem) renderReviewInto(body, rvItem);
  else if (RV.on) RV.on = false;
  if (!RV.on) {
    if (!S.doc) {
      if (S.tab === 'all') renderAllTab(body);
      else body.appendChild(railEmpty('打开一章，才能写评论。'));
    } else if (S.tab === 'para') renderParaTab(body);
    else if (S.tab === 'sec') renderSecTab(body);
    else renderAllTab(body);
  }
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
  var list = filterRailItems(itemsAt(S.active)).slice().sort(byTime);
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
  if (!list.length) body.appendChild(railEmpty(S.filter === 'open' && itemsAt(S.active).length ? '这一段的批注都处理好了。可点上方「已处理」或「全部」回看。' : '这一段还没有评论。'));
  list.forEach(function (it) { body.appendChild(commentNode(it)); });
}

function renderSecTab(body) {
  var all = filterRailItems(itemsInSec());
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
    var emptyText = S.items.length ? '这个筛选下没有东西。' : '还没有评论。长按正文里的一段，写评价或修改意见。';
    if (S.items.length && S.filter === 'open') emptyText = '未处理的批注都处理完了，一件不落。可点上方「已处理」或「全部」回看。';
    body.appendChild(railEmpty(emptyText));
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
  // 稿子改名/重排后留下的历史批注也照实画出来：既不丢意见，也不让「列表条数」和「计数」对不上
  Object.keys(byDoc).forEach(function (docId) {
    var inLib = S.lib.docs.some(function (d) { return d.id === docId; });
    if (inLib) return;
    body.appendChild(el('p', { class: 'rail-sub', text: '旧稿历史批注（原文已换版） · ' + byDoc[docId].length }));
    byDoc[docId].forEach(function (it) {
      body.appendChild(commentNode(it, { jump: true, where: it.sec, remote: true, lost: true }));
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
  var cm = el('article', { class: 'cm' + (S.revealId && it.id === S.revealId ? ' is-focus' : ''), 'data-cmid': it.id });
  var top = el('div', { class: 'cm-top' }, [
    el('span', { class: 'who', text: '你' }),
    el('span', { class: 'cm-kind' + (it.status === 'done' ? ' is-done' : ''), text: it.status === 'done' ? kind + ' · 已处理' : kind }),
    el('span', { text: fmtWhen(it.at) })
  ]);
  if (ctx.where) top.appendChild(el('span', { text: '· ' + ctx.where }));
  if (isNewForMe(it)) {
    var flag = el('button', { type: 'button', class: 'cm-flag', text: hasAiReply(it) ? '新回复 · 知道了' : '刚处理 · 知道了', 'aria-label': '有新进展，点击标为已看' });
    flag.addEventListener('click', function (e) {
      e.stopPropagation();
      markSeen(it);
      flag.remove();
      syncRailDot();
      renderReviewBar();
    });
    top.appendChild(flag);
  }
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

function revealTargetComment(it) {
  S.revealId = it.id; S.compose = null;
  RV.on = false; RV.moreOpen = false;
  if (!filterMatches(S.filter, it)) S.filter = it.status === 'done' ? 'done' : 'open';
}
export function scrollRailToCard(id) {
  if (!id) return;
  var nodes = $('#railBody').querySelectorAll('.cm');
  for (var i = 0; i < nodes.length; i++) {
    if (nodes[i].getAttribute('data-cmid') === id) { nodes[i].scrollIntoView({ block: 'nearest' }); return; }
  }
}
function jumpTo(it) {
  markSeen(it);
  revealTargetComment(it);
  var doc = S.lib.docs.filter(function (d) { return d.id === it.doc; })[0];
  if (!doc) {
    S.tab = 'all';
    setRail(true);
    afterItemsChanged();
    scrollRailToCard(it.id);
    toast('这条批注属于已经换版的旧稿，原意见保留在列表里');
    return;
  }
  if (S.doc && it.doc === S.doc.id && it.sec === S.sec.title) {
    var i = locate(it);
    afterItemsChanged();
    if (i >= 0) { setActive(i, true); scrollToBlock(S.blocks[i], true); }
    else { S.tab = 'sec'; renderRail(); }
    scrollRailToCard(it.id);
    return;
  }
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
  RV.on = false; RV.moreOpen = false;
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

/* =====================================================================
 * 审稿四件套：新回复小圆点 / 逐条审阅与改前改后对照 / 灵感便签 / 批注汇总
 * ===================================================================== */

/* ---------- 新回复、刚处理标记（只把「作者回复过或标过已处理」的变化算未看；初次升级先把旧记录当看过） ---------- */
var CM_SEEN_KEY = 'dengxia.cmSeen';
var cmSeenMem = null;
function hasAiReply(it) { return (it.replies || []).some(function (r) { return r.by === 'AI'; }); }
function hasAiActivity(it) { return it.status === 'done' || hasAiReply(it); }
function itemSig(it) {
  var ai = (it.replies || []).filter(function (r) { return r.by === 'AI'; });
  var last = ai.length ? ai[ai.length - 1] : null;
  return (it.status || 'open') + '|' + ai.length + '|' + (last && last.at || '');
}
function loadCmSeen() {
  if (cmSeenMem) return cmSeenMem;
  var raw = null;
  try { raw = localStorage.getItem(CM_SEEN_KEY); } catch (e) { /* 隐私模式 */ }
  if (raw === null) {
    cmSeenMem = {};
    (S.items || []).forEach(function (it) { if (it && it.id) cmSeenMem[it.id] = itemSig(it); });
    saveCmSeen();
  } else {
    try { var m = JSON.parse(raw); cmSeenMem = (m && typeof m === 'object') ? m : {}; } catch (e) { cmSeenMem = {}; }
  }
  return cmSeenMem;
}
function saveCmSeen() {
  try { localStorage.setItem(CM_SEEN_KEY, JSON.stringify(cmSeenMem || {})); } catch (e) { /* 忽略 */ }
}
export function isNewForMe(it) {
  var m = loadCmSeen();   // 无条件先初始化基线，保证启动后第一次来的作者回复也能被算成「新」
  if (!it || !it.id || !hasAiActivity(it)) return false;
  return m[it.id] !== itemSig(it);
}
function markSeen(it) {
  if (!it || !it.id) return;
  loadCmSeen()[it.id] = itemSig(it);
  saveCmSeen();
  syncRailDot();
  refreshNotifBadges();
}
export function syncRailDot() {
  var dot = $('#railNewDot');
  if (!dot) return;
  dot.hidden = !S.items.some(function (it) { return isNewForMe(it); });
}

/* ---------- 字词级对照（纯函数） ---------- */
function pushPart(arr, t, s) {
  if (!s) return;
  var last = arr[arr.length - 1];
  if (last && last.t === t) last.s += s;
  else arr.push({ t: t, s: s });
}
export function diffParts(a, b) {
  a = String(a || ''); b = String(b || '');
  var p = 0, n = Math.min(a.length, b.length);
  while (p < n && a.charAt(p) === b.charAt(p)) p++;
  var s = 0;
  while (s < n - p && a.charAt(a.length - 1 - s) === b.charAt(b.length - 1 - s)) s++;
  var head = a.slice(0, p), tail = s ? a.slice(a.length - s) : '', ma = a.slice(p, a.length - s), mb = b.slice(p, b.length - s);
  var mid = [];
  if (!ma && !mb) { /* 中段都为空 */ }
  else if (!ma) pushPart(mid, 'ins', mb);
  else if (!mb) pushPart(mid, 'del', ma);
  else if (ma.length * mb.length <= 240 * 240) {
    // 小片段做 LCS，抓出一句话里换掉的那几个字，而不是整句标红
    var m = ma.length, k = mb.length, W = k + 1, dp = new Uint16Array((m + 1) * W), i, j;
    for (i = m - 1; i >= 0; i--) {
      for (j = k - 1; j >= 0; j--) {
        dp[i * W + j] = ma.charAt(i) === mb.charAt(j) ? (dp[(i + 1) * W + j + 1] + 1) : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
      }
    }
    i = 0; j = 0;
    while (i < m || j < k) {
      if (i < m && j < k && ma.charAt(i) === mb.charAt(j)) { pushPart(mid, 'same', ma.charAt(i)); i++; j++; }
      else if (i < m && (j >= k || dp[(i + 1) * W + j] >= dp[i * W + j + 1])) { pushPart(mid, 'del', ma.charAt(i)); i++; }
      else { pushPart(mid, 'ins', mb.charAt(j)); j++; }
    }
  } else {
    pushPart(mid, 'del', ma);
    pushPart(mid, 'ins', mb);
  }
  var out = [];
  pushPart(out, 'same', head);
  mid.forEach(function (x) { pushPart(out, x.t, x.s); });
  pushPart(out, 'same', tail);
  return out;
}

/* ---------- 批注汇总文本（纯函数，面板与测试共用） ---------- */
export function buildDigestText(items, docs, scope) {
  var list = (items || []).filter(function (it) { return it && (scope !== 'open' || it.status !== 'done'); });
  docs = docs || (S.lib && S.lib.docs) || [];
  function docOrder(did) { for (var i = 0; i < docs.length; i++) if (docs[i].id === did) return i; return 9999; }
  function docTitle(did) { var d = docs.filter(function (x) { return x.id === did; })[0]; return d ? d.title : did; }
  list.sort(function (a, b) {
    var d = docOrder(a.doc) - docOrder(b.doc);
    if (d) return d;
    if (a.sec !== b.sec) return String(a.sec).localeCompare(String(b.sec));
    var pa = a.p == null ? 1000000 : a.p, pb = b.p == null ? 1000000 : b.p;
    if (pa !== pb) return pa - pb;
    return String(a.at || '').localeCompare(String(b.at || ''));
  });
  var open = list.filter(function (it) { return it.status !== 'done'; }).length;
  var now = new Date(), stamp = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes());
  var out = [
    '# 灯下批注汇总（' + (scope === 'open' ? '未处理' : '全部') + '）',
    '',
    '导出时间 ' + stamp + ' · 本份 ' + list.length + ' 条（未处理 ' + open + ' 条）',
    ''
  ];
  if (!list.length) { out.push('这份范围里暂时没有批注。'); return out.join('\n'); }
  var lastKey = null;
  list.forEach(function (it, idx) {
    var key = it.doc + '\u0001' + it.sec;
    if (key !== lastKey) { out.push('## ' + docTitle(it.doc) + ' › ' + it.sec, ''); lastKey = key; }
    var kind = it.type === 'edit' ? '修改意见' : it.type === 'chapter' ? '章评' : '评价';
    out.push((idx + 1) + '. **[' + (it.status === 'done' ? '已处理' : '未处理') + ' · ' + kind + ']**');
    if (it.quote) out.push('   - 原文：「' + it.quote + '」');
    if (it.text) out.push('   - 我的意见：' + it.text);
    if (it.type === 'edit' && it.newText) out.push('   - 我建议改成：' + it.newText);
    (it.replies || []).forEach(function (r) {
      out.push('   - ' + (r.by === 'AI' ? '作者回复' : '我的补充') + '：' + r.text);
    });
  });
  return out.join('\n');
}

/* ---------- 逐条审阅 ---------- */
var RV = { on: false, list: [], idx: 0, moreOpen: false, busy: false };

function docOrderOf(did) {
  var docs = (S.lib && S.lib.docs) || [];
  for (var i = 0; i < docs.length; i++) if (docs[i].id === did) return i;
  return 9999;
}
function secOrderOf(docId, secTitle) {
  var docs = (S.lib && S.lib.docs) || [];
  var doc = docs.filter(function (d) { return d.id === docId; })[0];
  if (!doc) return 9999;
  for (var i = 0; i < doc.sections.length; i++) if (doc.sections[i].title === secTitle) return i;
  return 9999;
}
export function reviewCandidates() {
  return (S.items || []).filter(function (it) { return it && (it.status !== 'done' || isNewForMe(it)); }).sort(function (a, b) {
    var d = docOrderOf(a.doc) - docOrderOf(b.doc);
    if (d) return d;
    var s = secOrderOf(a.doc, a.sec) - secOrderOf(b.doc, b.sec);
    if (s) return s;
    var pa = a.p == null ? 1000000 : a.p, pb = b.p == null ? 1000000 : b.p;
    if (pa !== pb) return pa - pb;
    return String(a.at || '').localeCompare(String(b.at || ''));
  });
}
function currentReviewItem() { return RV.list[RV.idx] || null; }

// 原前缀定位失败（比如作者连段首都改了）时的柔性兜底：段首任意位置包含前缀/引文片段，再放宽到 6 字
export function findReviewBlockIdx(it) {
  var at = locate(it);
  if (at >= 0) return at;
  if (!S.blocks || !S.blocks.length) return -1;
  var pres = [norm(it.prefix || '').slice(0, 12), norm(it.quote || '').slice(0, 12), norm(it.prefix || '').slice(0, 6), norm(it.quote || '').slice(0, 6)];
  for (var p = 0; p < pres.length; p++) {
    var key = pres[p];
    if (key.length < 6) continue;
    for (var i = 0; i < S.blocks.length; i++) {
      if (norm(S.blocks[i].__raw).indexOf(key) >= 0) return i;
    }
  }
  return -1;
}

export function reviewActive() { return RV.on; }

function renderReviewBar() {
  var bar = $('#reviewBar');
  if (!bar) return;
  var openN = reviewCandidates().length;
  bar.hidden = false;
  bar.replaceChildren();
  if (!RV.on) {
    bar.appendChild(el('span', { class: 'rv-pos', text: openN ? ('待看 ' + openN + ' 条（未处理或有新回复）') : '没有待看的评论' }));
    var start = el('button', { type: 'button', class: 'btn', 'data-rv': 'start', text: '逐条审阅', 'aria-disabled': openN ? null : 'true' });
    bar.appendChild(start);
    return;
  }
  bar.appendChild(el('span', { class: 'rv-pos', text: '第 ' + Math.min(RV.idx + 1, RV.list.length) + ' / ' + RV.list.length + ' 条' }));
  bar.appendChild(el('button', { type: 'button', class: 'btn', 'data-rv': 'prev', text: '上一条' }));
  bar.appendChild(el('button', { type: 'button', class: 'btn', 'data-rv': 'next', text: '下一条' }));
  bar.appendChild(el('button', { type: 'button', class: 'btn', 'data-rv': 'exit', text: '退出' }));
}

function scrollReviewBlock(it) {
  if (!S.doc || !S.sec || it.doc !== S.doc.id || it.sec !== S.sec.title) return;
  var bi = findReviewBlockIdx(it);
  if (bi < 0 || !S.blocks[bi]) return;
  if (S.active != null && S.blocks[S.active]) S.blocks[S.active].classList.remove('is-active');
  S.active = bi;
  S.blocks[bi].classList.add('is-active');
  scrollToBlock(S.blocks[bi], true);
}

function renderCurrentCompare(box, it) {
  box.replaceChildren();
  if (!S.doc || !S.sec || it.doc !== S.doc.id || it.sec !== S.sec.title) {
    box.textContent = '（打开这一章后显示当前正文对照）';
    return null;
  }
  var bi = findReviewBlockIdx(it);
  if (bi < 0 || !S.blocks[bi]) {
    box.textContent = '原文这一段改动较大，段号没自动对上；点「去正文看」跳到本章核对。';
    return bi;
  }
  var cur = S.blocks[bi].__raw, q = it.quote || '';
  if (q && cur.indexOf(q) >= 0) {
    var at = cur.indexOf(q);
    box.appendChild(document.createTextNode(cur.slice(0, at)));
    box.appendChild(el('span', { class: 'cm-mark', text: q }));
    box.appendChild(document.createTextNode(cur.slice(at + q.length)));
    return bi;
  }
  var parts = diffParts(q || norm(it.prefix || ''), cur);
  parts.forEach(function (pt) {
    if (pt.t === 'same') box.appendChild(document.createTextNode(pt.s));
    else box.appendChild(el('span', { class: pt.t === 'ins' ? 'cmp-ins' : 'cmp-del', text: pt.s }));
  });
  return bi;
}

function renderReviewInto(body, it) {
  var card = el('article', { class: 'cm review-card' });
  var kind = it.type === 'edit' ? '修改意见' : it.type === 'chapter' ? '章评' : '评价';
  card.appendChild(el('div', { class: 'cm-top' }, [
    el('span', { class: 'cm-kind' + (it.status === 'done' ? ' is-done' : ''), text: (it.status === 'done' ? '已处理 · ' : '未处理 · ') + kind }),
    el('span', { text: '· ' + it.sec })
  ]));
  card.appendChild(el('p', { class: 'rv-where', text: '第 ' + (RV.idx + 1) + ' / 共 ' + RV.list.length + ' 条 · ' + (it.p != null ? '第 ' + (it.p + 1) + ' 段附近' : '章评') }));

  card.appendChild(el('p', { class: 'rv-label', text: '你当时的意见' }));
  if (it.type === 'edit' && (it.quote || it.newText)) card.appendChild(el('p', { class: 'cm-diff' }, diffInline(it)));
  if (it.text) card.appendChild(el('p', { class: 'cm-text', text: it.text }));

  if (it.quote && it.type !== 'edit') {
    card.appendChild(el('p', { class: 'rv-label', text: '你引用的原文' }));
    card.appendChild(el('div', { class: 'rv-cur', text: it.quote }));
  }

  card.appendChild(el('p', { class: 'rv-label', text: '现在稿子里的这一段（红底删、绿底增）' }));
  var curBox = el('div', { class: 'rv-cur', id: 'rvCurBox' });
  card.appendChild(curBox);
  var bi = renderCurrentCompare(curBox, it);
  if (bi !== null && bi >= 0) {
    var q = it.quote || '';
    var hint = q && curTextOf(bi).indexOf(q) >= 0 ? '你当初划的那句还在这一段里（标了底色）。' : '这是现在这一段的全文，标色的是跟你当初引文不一样的地方。';
    card.appendChild(el('p', { class: 'rv-note-hint', text: hint }));
  }

  (it.replies || []).forEach(function (r) {
    card.appendChild(el('div', { class: 'cm-reply' }, [
      el('div', { class: 'who', text: r.by === 'AI' ? '作者' : '你（补充）' }),
      el('p', { text: r.text })
    ]));
  });

  card.appendChild(el('div', { class: 'rv-acts' }, [
    el('button', { type: 'button', class: 'btn btn-primary', 'data-rv': 'approve', text: '满意，收掉' }),
    el('button', { type: 'button', class: 'btn', 'data-rv': 'more', text: '还要改（补一句）' }),
    el('button', { type: 'button', class: 'btn btn-ghost', 'data-rv': 'jump', text: '去正文看' })
  ]));
  if (RV.moreOpen) {
    var ta = el('textarea', { id: 'rvMoreText', placeholder: '补一句要怎么改，不用重述上面那条：', 'aria-label': '补充意见' });
    ta.maxLength = 500;
    var wrap = el('div', { class: 'rv-more' }, [
      ta,
      el('button', { type: 'button', class: 'btn btn-primary', 'data-rv': 'submit-more', text: '把补充发给作者' })
    ]);
    card.appendChild(wrap);
  }
  body.appendChild(card);
}
function curTextOf(bi) { return S.blocks && S.blocks[bi] ? S.blocks[bi].__raw : ''; }

function startReview() {
  RV.list = reviewCandidates();
  if (!RV.list.length) {
    toast(S.items.length ? '待看的都审完了，没有未处理或带新回复的评论' : '还没有评论，长按正文一段就能写');
    return;
  }
  RV.on = true; RV.moreOpen = false; S.compose = null;
  setRail(true);
  openReviewAt(0);
}

function openReviewAt(idx) {
  if (!RV.on) return;
  if (!RV.list.length) { RV.on = false; renderCounts(); renderRail(); return; }
  if (idx < 0) { toast('这已经是第一条了'); renderReviewBar(); return; }
  if (idx >= RV.list.length) { toast('已经是最后一条了'); renderReviewBar(); return; }
  RV.idx = idx; RV.moreOpen = false;
  var it = RV.list[idx];
  var doc = S.lib.docs.filter(function (d) { return d.id === it.doc; })[0];
  if (!doc) {
    toast('这篇稿子已经不在了，跳过这一条');
    RV.list.splice(idx, 1);
    openReviewAt(Math.min(idx, RV.list.length - 1));
    return;
  }
  var sec = doc.sections.filter(function (s) { return s.title === it.sec; })[0] || doc.sections[0];
  setRail(true);
  if (S.doc && S.sec && S.doc.id === it.doc && S.sec.title === it.sec) {
    renderRail();
    scrollReviewBlock(it);
    return;
  }
  $('#railBody').replaceChildren(el('p', { class: 'rv-note-hint', text: '正在打开「' + sec.title + '」…' }));
  renderReviewBar();
  openDoc(doc.id, sec.id, { reviewId: it.id, focus: false });
}

export function presentReview(itId) {
  var it = RV.list.filter(function (x) { return x.id === itId; })[0] || RV.list[RV.idx];
  if (!RV.on || !it) return;
  renderRail();
  scrollReviewBlock(it);
}

// 动作成功后：从本轮待看队列里移除这一条，更新角标，并跳到队列里下一条该看的
function advanceAfterHandled(removedId, toastMsg) {
  var pos = RV.list.findIndex(function (x) { return x.id === removedId; });
  if (pos < 0) pos = RV.idx;
  RV.list.splice(pos, 1);
  RV.moreOpen = false;
  afterItemsChanged();
  if (!RV.list.length) {
    RV.on = false;
    renderCounts();
    renderRail();
    toast(toastMsg + '，待看的都审完了');
    return;
  }
  var nextIdx = Math.min(Math.max(0, pos), RV.list.length - 1);
  toast(toastMsg);
  openReviewAt(nextIdx);
}

function replaceItemEverywhere(nextIt) {
  if (!nextIt) return;
  var found = false;
  S.items = S.items.map(function (x) { if (x.id === nextIt.id) { found = true; return nextIt; } return x; });
  if (!found) S.items.push(nextIt);
}

export function handleReviewAction(act) {
  if (act === 'start') { if (reviewCandidates().length) startReview(); else toast('现在没有待看的评论'); return; }
  if (act === 'exit') { RV.on = false; RV.moreOpen = false; renderReviewBar(); renderRail(); return; }
  if (act === 'prev') { openReviewAt(RV.idx - 1); return; }
  if (act === 'next') { openReviewAt(RV.idx + 1); return; }
  var it = currentReviewItem();
  if (!it) return;
  if (act === 'jump') {
    if (!S.doc || it.doc !== S.doc.id || it.sec !== S.sec.title) { openReviewAt(RV.idx); return; }
    scrollReviewBlock(it);
    if (window.innerWidth <= NARROW_RAIL) {
      setRail(false);
      toast('已跳到这一段；再点「评论」可继续审阅下一条');
    }
    return;
  }
  if (act === 'more') {
    RV.moreOpen = !RV.moreOpen;
    renderRail();
    if (RV.moreOpen) { var ta = $('#rvMoreText'); if (ta) ta.focus(); }
    return;
  }
  if (RV.busy) return;
  RV.busy = true;
  var patch, msg;
  if (act === 'approve') {
    patch = { status: 'done' }; msg = '已收掉这条';
  } else if (act === 'submit-more') {
    var ta2 = $('#rvMoreText');
    var val = ta2 ? ta2.value.trim() : '';
    if (!val) { toast('先写一句要怎么改'); RV.busy = false; return; }
    var replies = (it.replies || []).concat([{ by: 'you', text: val, at: new Date().toISOString() }]);
    patch = { status: 'open', replies: replies }; msg = '补充已发给作者';
  } else { RV.busy = false; return; }
  Store.updateItem(it.id, patch).then(function (nextIt) {
    replaceItemEverywhere(nextIt);
    markSeen(nextIt || it);
    RV.busy = false;
    advanceAfterHandled(it.id, msg);
  }).catch(function (err) {
    RV.busy = false;
    toast('没保存上：' + (err && err.message ? err.message : '网络抖了一下'));
  });
}

/* ---------- 灵感便签面板 ---------- */
var NT = { filter: 'open' };
var NOTES_SEEN_KEY = 'dengxia.notesSeen';
var notesSeenMem = null;
function noteSig(n) {
  var ai = (n.replies || []).filter(function (r) { return r.by === 'AI'; });
  var last = ai.length ? ai[ai.length - 1] : null;
  return ai.length + '|' + (last && last.at || '');
}
function noteHasUnseenReply(n) {
  var m = loadNotesSeen();
  if (m[n.id] === undefined) {
    m[n.id] = noteSig(n);          // 初次见到：已有回复先当看过，之后的作者新回复才冒提示
    saveNotesSeen();
  }
  return noteSig(n) !== m[n.id] && (n.replies || []).some(function (r) { return r.by === 'AI'; });
}
function loadNotesSeen() {
  if (notesSeenMem) return notesSeenMem;
  try { var m = JSON.parse(localStorage.getItem(NOTES_SEEN_KEY) || 'null'); notesSeenMem = (m && typeof m === 'object') ? m : {}; }
  catch (e) { notesSeenMem = {}; }
  return notesSeenMem;
}
function saveNotesSeen() {
  try { localStorage.setItem(NOTES_SEEN_KEY, JSON.stringify(notesSeenMem || {})); } catch (e) { /* 忽略 */ }
}
export function notesOpen() { var p = $('#notesPanel'); return !!(p && !p.hidden); }
export function openNotes() {
  $('#notesPanel').hidden = false;
  renderNotes();
}
export function closeNotes() {
  if (!notesOpen()) return;
  // 看过一遍便签箱再关：里面的作者回复就算看过了，小圆点消掉
  var m = loadNotesSeen();
  Store.getNotesList().forEach(function (n) { m[n.id] = noteSig(n); });
  saveNotesSeen();
  $('#notesPanel').hidden = true;
  refreshNotesBadges();
}
export function renderNotesIfOpen() { if (notesOpen()) renderNotes(); }

export function refreshNotesBadges() {
  var list = Store.getNotesList();
  var openN = list.filter(function (n) { return n.status !== 'done'; }).length;
  var sb = $('#shelfNotesBtn');
  if (sb) text(sb, openN ? ('灵感便签（' + openN + '）') : '灵感便签');
  var so = $('#notesOpenSet');
  if (so) {
    var replyN = list.filter(function (n) { return noteHasUnseenReply(n); }).length;
    text(so, replyN ? ('打开（' + replyN + ' 条有新回复）') : '打开灵感箱');
  }
  syncRailDot();
  refreshNotifBadges();
}

export function renderNotes() {
  refreshNotesBadges();
  // 「待看」列表 = 未收录 或 有作者新回复（哪怕已经标了已收录，只要还有没看的回复也照样摆出来）
  var list = Store.getNotesList().filter(function (n) { return NT.filter === 'all' || n.status !== 'done' || noteHasUnseenReply(n); });
  list = list.slice().sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
  $$('#notesFilter [data-nf]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-nf') === NT.filter ? 'true' : 'false'); });
  var box = $('#notesList');
  var keepScroll = box.scrollTop;
  box.replaceChildren();
  if (!list.length) {
    box.appendChild(el('p', { class: 'rail-empty', text: NT.filter === 'open' ? '没有待看的便签（未收录或带新回复的都会出现在这里）。' : '还没有灵感便签。' }));
    return;
  }
  list.forEach(function (n) {
    var item = el('div', { class: 'nt-item', 'data-nid': n.id });
    var top = el('div', { class: 'nt-top' }, [
      el('span', { class: 'cm-kind' + (n.status === 'done' ? ' is-done' : ''), text: n.status === 'done' ? '已收录灵感册' : '待作者看' }),
      el('span', { text: fmtWhen(n.at) })
    ]);
    if (noteHasUnseenReply(n)) {
      var f = el('button', { type: 'button', class: 'cm-flag', text: '作者回复了 · 知道了' });
      f.addEventListener('click', function () { loadNotesSeen()[n.id] = noteSig(n); saveNotesSeen(); refreshNotesBadges(); renderNotes(); });
      top.appendChild(f);
    }
    item.appendChild(top);
    item.appendChild(el('p', { class: 'nt-text', text: n.text }));
    (n.replies || []).forEach(function (r) {
      item.appendChild(el('div', { class: 'cm-reply' }, [
        el('div', { class: 'who', text: r.by === 'AI' ? '作者' : '你（补充）' }),
        el('p', { text: r.text })
      ]));
    });
    var del = el('button', { type: 'button', class: 'nt-del', text: '删除这条便签' });
    del.addEventListener('click', function () {
      Store.deleteNote(n.id).then(function () {
        refreshNotesBadges(); renderNotes();
        toast('便签已删除', '撤销', function () {
          Store.restoreNote(n).then(function () { refreshNotesBadges(); renderNotes(); toast('便签已恢复'); }).catch(function (err) { toast('恢复失败：' + err.message); });
        });
      }).catch(function (err) { toast('删除失败：' + err.message); });
    });
    item.appendChild(del);
    box.appendChild(item);
  });
  box.scrollTop = keepScroll;
  refreshNotesBadges();
}

export function setNotesFilter(f) { NT.filter = f === 'all' ? 'all' : 'open'; renderNotes(); }

// 从通知点进来：直接打开便签箱、定位到这一条并标这条回复已读（默认列表若因已收录隐藏它，自动切到全部）
export function openNoteAndFocus(nid) {
  closeNotif();
  var list = Store.getNotesList(), n = list.filter(function (x) { return x.id === nid; })[0];
  openNotes();
  if (n) {
    var m = loadNotesSeen();
    m[n.id] = noteSig(n);
    saveNotesSeen();
    if (n.status === 'done') NT.filter = 'all';
  }
  renderNotes();
  refreshNotesBadges();
  refreshNotifBadges();
  var nodes = $('#notesList').querySelectorAll('.nt-item');
  for (var i = 0; i < nodes.length; i++) {
    if (nodes[i].getAttribute('data-nid') === nid) { nodes[i].classList.add('is-focus'); nodes[i].scrollIntoView({ block: 'center' }); break; }
  }
}

var noteSubmitting = false;
export function submitNote() {
  if (noteSubmitting) return;
  var ta = $('#notesText'), val = ta.value.trim();
  if (!val) { toast('先写一句灵感吧'); return; }
  noteSubmitting = true;
  var btn = $('#notesSubmit');
  btn.setAttribute('aria-disabled', 'true');
  Store.addNote(val).then(function () {
    ta.value = '';
    text($('#notesCount'), '0/2000');
    NT.filter = 'open';
    renderNotes();
    toast('灵感记下了，作者写稿前会看');
  }).catch(function (err) {
    toast('没记下来：' + (err && err.message ? err.message : '网络抖了一下'));
  }).then(function () {
    noteSubmitting = false;
    btn.removeAttribute('aria-disabled');
  });
}

/* ---------- 批注汇总面板 ---------- */
var DF = { scope: 'open' };
export function digestOpen() { var p = $('#digestPanel'); return !!(p && !p.hidden); }
function renderDigest() {
  $$('#digestScope [data-ds]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-ds') === DF.scope ? 'true' : 'false'); });
  $('#digestText').value = buildDigestText(S.items, S.lib && S.lib.docs, DF.scope);
}
export function openDigest() {
  if (S.doc == null) closeSidebarOnNarrow();
  DF.scope = S.items.some(function (it) { return it.status !== 'done'; }) ? 'open' : 'all';
  $('#digestPanel').hidden = false;
  var isNative = false;
  try { isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch (e) { /* 忽略 */ }
  $('#digestShare').hidden = typeof navigator.share !== 'function';
  $('#digestDownload').hidden = isNative;
  renderDigest();
}
export function closeDigest() {
  if (!digestOpen()) return;
  $('#digestPanel').hidden = true;
}
export function setDigestScope(s) { DF.scope = s === 'all' ? 'all' : 'open'; renderDigest(); }

export function copyDigest() {
  var val = $('#digestText').value;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(val).then(function () { toast('已复制，直接粘贴就能发给作者'); }).catch(function () { legacyCopy(); });
  } else legacyCopy();
  function legacyCopy() {
    var ta = $('#digestText');
    ta.hidden = false;
    ta.focus(); ta.select();
    var okCopy = false;
    try { okCopy = document.execCommand('copy'); } catch (e) { /* 忽略 */ }
    toast(okCopy ? '已复制，直接粘贴就能发给作者' : '浏览器拦了自动复制，文本已帮你全选，手动复制就行');
  }
}
export function shareDigest() {
  if (typeof navigator.share !== 'function') { copyDigest(); return; }
  navigator.share({ title: '灯下批注汇总', text: $('#digestText').value }).catch(function (err) {
    if (err && err.name === 'AbortError') return;
    toast('没分享出去，可以试试「复制全文」');
  });
}
export function downloadDigest() {
  var val = $('#digestText').value;
  var now = new Date();
  var name = '灯下批注-' + now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + '.md';
  var blob = new Blob([val], { type: 'text/markdown;charset=utf-8' });
  var url = URL.createObjectURL(blob);
  var a = el('a', { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  toast('批注汇总开始下载');
}


/* =====================================================================
 * 通知中心（App / 网页内铃铛 + 通知列表）：只列「还没看过」的动态
 * 数据源直接复用现有已看签名（dengxia.cmSeen / dengxia.notesSeen）与目录版本快照：
 *   - 通知已读 ≠ 评论已处理：标已读只写本机 localStorage，绝不改 comments.json 的 status
 *   - 首次使用把当前已有回复与目录版本记为基线，不在升级后刷屏
 *   - 新稿提醒按「一本书一次发布变更」聚成一条，不会一次推 4 章就弹 4 条
 * ===================================================================== */
var NOTIF_LIB_KEY = 'dengxia.notifDocRev', NOTIF_LOG_KEY = 'dengxia.notifChapLog', NOTIF_READ_KEY = 'dengxia.notifRead';
var NF = { open: false, filter: 'all' };
var notifMemStore = {};

function notifLsRead(k, dflt) {
  var raw = null;
  try { raw = localStorage.getItem(k); } catch (e) { raw = Object.prototype.hasOwnProperty.call(notifMemStore, k) ? notifMemStore[k] : null; }
  if (raw == null) return dflt;
  try { return JSON.parse(raw); } catch (e) { return dflt; }
}
function notifLsWrite(k, val) {
  var raw = JSON.stringify(val);
  try { localStorage.setItem(k, raw); } catch (e) { notifMemStore[k] = raw; }
}
function shortHash(s) {
  s = String(s || '');
  var h = 5381, i;
  for (i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
function loadNotifRead() { var m = notifLsRead(NOTIF_READ_KEY, {}); return (m && typeof m === 'object') ? m : {}; }

// 对比各章节的版本指纹，发现哪本书变了就记一条更新日志；第一次跑只建基线、不弹旧账
export function noteChaptersForNotif() {
  if (!S.lib || !Array.isArray(S.lib.docs)) return;
  var cur = {}, meta = {};
  S.lib.docs.forEach(function (d) {
    if (d.kind !== 'chapters') return;
    (d.sections || []).forEach(function (s) {
      var k = d.id + '::' + s.title;
      cur[k] = s.rev || shortHash(s.html || '');
      meta[k] = { doc: d.id, docTitle: d.title, secId: String(s.id), secTitle: s.title };
    });
  });
  var prev = notifLsRead(NOTIF_LIB_KEY, null);
  if (!prev || typeof prev !== 'object') { notifLsWrite(NOTIF_LIB_KEY, cur); return; }
  var byDoc = {};
  Object.keys(cur).forEach(function (k) {
    if (prev[k] === cur[k]) return;
    var m = meta[k];
    if (!byDoc[m.doc]) byDoc[m.doc] = { doc: m.doc, docTitle: m.docTitle, firstSec: m.secId, names: [], keys: [] };
    byDoc[m.doc].names.push(m.secTitle);
    byDoc[m.doc].keys.push(k);
  });
  if (Object.keys(byDoc).length) {
    var log = notifLsRead(NOTIF_LOG_KEY, []);
    if (!Array.isArray(log)) log = [];
    var nowIso = new Date().toISOString();
    Object.keys(byDoc).forEach(function (docId) {
      var g = byDoc[docId];
      var batchSig = shortHash(g.keys.map(function (k) { return k + '=' + cur[k]; }).sort().join('|'));
      var id = 'u:' + docId + ':' + batchSig;
      var exists = log.some(function (x) { return x.id === id; });
      if (!exists) log.push({ id: id, doc: g.doc, docTitle: g.docTitle, secId: g.firstSec, secTitle: g.names[0] || '', count: g.names.length, at: nowIso });
    });
    if (log.length > 40) log = log.slice(log.length - 40);
    notifLsWrite(NOTIF_LOG_KEY, log);
  }
  notifLsWrite(NOTIF_LIB_KEY, cur);
}

function lastAiReply(obj) {
  var rs = (obj.replies || []).filter(function (r) { return r.by === 'AI'; });
  return rs.length ? rs[rs.length - 1] : null;
}

// 当前所有未读通知（已按设置里的三类开关过滤）
export function notifUnreadItems() {
  var s = S.settings || {}, out = [];
  if (s.notifyComments !== false) {
    (S.items || []).forEach(function (it) {
      if (!it || !isNewForMe(it)) return;
      var r = lastAiReply(it);
      out.push({ kind: 'comment', key: 'c:' + it.id, title: r ? '作者回复了你的评论' : '评论已被标为已处理', body: r ? r.text : ('你的意见：' + String(it.text || '').slice(0, 70)), sub: it.sec, at: (r && r.at) || it.at, ref: it });
    });
  }
  if (s.notifyNotes !== false) {
    Store.getNotesList().forEach(function (n) {
      if (!n || !noteHasUnseenReply(n)) return;
      var r = lastAiReply(n);
      out.push({ kind: 'note', key: 'n:' + n.id, title: n.status === 'done' ? '灵感便签已收入灵感册' : '作者回复了灵感便签', body: r ? r.text : '', sub: '便签：' + String(n.text || '').slice(0, 30), at: (r && r.at) || n.at, ref: n });
    });
  }
  if (s.notifyUpdates !== false) {
    var read = loadNotifRead();
    var log = notifLsRead(NOTIF_LOG_KEY, []);
    if (Array.isArray(log)) log.forEach(function (ev) {
      if (!ev || read[ev.id]) return;
      out.push({ kind: 'chapter', key: ev.id, title: '书稿有新稿了', body: ev.count > 1 ? (ev.secTitle + ' 等 ' + ev.count + ' 节有更新') : (ev.secTitle + ' 有新版本'), sub: ev.docTitle, at: ev.at, ref: ev });
    });
  }
  out.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
  return out;
}

export function notifOpen() { return !!(NF.open && $('#notifPanel') && !$('#notifPanel').hidden); }

export function openNotif() {
  closeSettings();
  if (railOpen()) setRail(false);
  NF.open = true;
  $('#notifPanel').hidden = false;
  $('#notifBtn').setAttribute('aria-expanded', 'true');
  app.setAttribute('data-topbar', 'shown');
  refreshNotifBadges();
}

export function closeNotif() {
  NF.open = false;
  var p = $('#notifPanel');
  if (p) p.hidden = true;
  var b = $('#notifBtn');
  if (b) b.setAttribute('aria-expanded', 'false');
}

export function toggleNotif() { if (notifOpen()) closeNotif(); else openNotif(); }

export function setNotifFilter(f) {
  NF.filter = (f === 'comment' || f === 'note' || f === 'chapter') ? f : 'all';
  refreshNotifBadges();
}

// 轻量刷新：只更新铃铛数字和通知面板列表，绝不反向触发 renderCounts / renderNotes 以免死循环
export function refreshNotifBadges() {
  var badge = $('#notifBadge'), btn = $('#notifBtn');
  if (!badge || !btn) return;
  if (S.lib) noteChaptersForNotif();
  var all = notifUnreadItems(), n = all.length;
  badge.hidden = !n;
  text(badge, n > 99 ? '99+' : String(n));
  btn.setAttribute('aria-label', n ? ('通知，' + n + ' 条未读') : '通知');
  btn.setAttribute('title', n ? ('通知（' + n + ' 条未读）') : '通知');
  if (notifOpen()) renderNotifList(all);
}

function renderNotifList(all) {
  all = all || notifUnreadItems();
  $$('#notifFilter [data-nc]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-nc') === NF.filter ? 'true' : 'false'); });
  var list = NF.filter === 'all' ? all : all.filter(function (x) { return x.kind === NF.filter; });
  var box = $('#notifList');
  box.replaceChildren();
  var readBtn = $('#notifReadAll');
  if (readBtn) readBtn.hidden = !all.length;
  if (!list.length) {
    box.appendChild(el('p', { class: 'rail-empty', text: all.length ? '这个分类下暂时没有未读通知。' : '都看完了，暂时没有未读通知。作者回复、收录便签或更新稿件时会出现在这里。' }));
    return;
  }
  var kindNames = { comment: '评论', note: '便签', chapter: '新稿' };
  list.forEach(function (item) {
    var card = el('button', { type: 'button', class: 'notif-item', 'data-nkey': item.key }, [
      el('span', { class: 'notif-item-top' }, [
        el('span', { class: 'ui-tag tag-' + item.kind, text: kindNames[item.kind] || '动态' }),
        el('strong', { class: 'notif-item-title', text: item.title }),
        el('span', { class: 'notif-item-time', text: fmtWhen(item.at) })
      ]),
      el('p', { class: 'notif-item-body', text: item.body || '' }),
      el('span', { class: 'notif-item-sub', text: item.sub || '' })
    ]);
    card.addEventListener('click', function () { onNotifItemClick(item); });
    box.appendChild(card);
  });
}

function onNotifItemClick(item) {
  closeNotif();
  if (item.kind === 'comment') {
    revealTargetComment(item.ref);
    markSeen(item.ref);
    jumpTo(item.ref);
    return;
  }
  if (item.kind === 'note') {
    openNoteAndFocus(item.ref.id);
    return;
  }
  var read = loadNotifRead();
  read[item.ref.id] = Date.now();
  notifLsWrite(NOTIF_READ_KEY, read);
  refreshNotifBadges();
  openDoc(item.ref.doc, item.ref.secId, { focus: false });
}

export function markAllNotifsRead() {
  var cm = loadCmSeen();
  (S.items || []).forEach(function (it) { if (it && isNewForMe(it)) cm[it.id] = itemSig(it); });
  saveCmSeen();
  var nm = loadNotesSeen();
  Store.getNotesList().forEach(function (n) { if (n) nm[n.id] = noteSig(n); });
  saveNotesSeen();
  var read = loadNotifRead();
  var log = notifLsRead(NOTIF_LOG_KEY, []);
  if (Array.isArray(log)) log.forEach(function (ev) { if (ev) read[ev.id] = Date.now(); });
  notifLsWrite(NOTIF_READ_KEY, read);
  renderNotesIfOpen();
  syncRailDot();
  afterItemsChanged();
  refreshNotifBadges();
  toast('通知都标为已读了');
}
