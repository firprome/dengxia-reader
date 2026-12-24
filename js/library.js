/* 灯下 · 目录与书架（书库形状）（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */
import { $, S, el, text } from './core.js';
import { closeSidebarOnNarrow, secKey } from './comments.js';
import { openBook, openDoc } from './render.js';
import { showHome } from './home.js';


/* ---------- 目录 ---------- */

var GROUP_NAMES = { text: '正文', import: '导入', notes: '设定与资料' };
function groupOf(doc) {
  if (/^导入\//.test(doc.id)) return 'import';
  return doc.kind === 'chapters' ? 'text' : 'notes';
}
function chapterDocs() {
  return S.lib.docs.filter(function (d) { return groupOf(d) === 'text' && d.sections.length; });
}

/* ---------- 书架：一本“书” = 若干篇稿子的章节顺序表 ---------- */

function makeBook(id, title, kind, docs) {
  var chapters = [];
  docs.forEach(function (d) {
    d.sections.forEach(function (s) {
      chapters.push({ doc: d.id, sec: s.id, title: s.title, docTitle: d.title, chars: s.chars || 0 });
    });
  });
  return { id: id, title: title, kind: kind, docs: docs, chapters: chapters };
}
// 书架只在书库换掉时重建一次；目录、面包屑、翻章、书架页都查这份
var booksMemo = { lib: null, list: null };
export function bookList() {
  if (!S.lib) return [];
  if (booksMemo.lib === S.lib && booksMemo.list) return booksMemo.list;
  var out = [];
  var textDocs = S.lib.docs.filter(function (d) { return groupOf(d) === 'text' && d.sections.length; });
  if (textDocs.length) out.push(makeBook('novel', S.lib.title || '未命名', 'novel', textDocs));
  S.lib.docs.filter(function (d) { return groupOf(d) === 'import' && d.sections.length; }).forEach(function (d) {
    out.push(makeBook('imp:' + d.id, d.title, 'import', [d]));
  });
  var notes = S.lib.docs.filter(function (d) { return groupOf(d) === 'notes' && d.sections.length; });
  if (notes.length) out.push(makeBook('notes', '设定与资料', 'notes', notes));
  booksMemo.lib = S.lib; booksMemo.list = out;
  return out;
}
export function currentBook() {
  if (!S.bookId) return null;
  var list = bookList();
  for (var i = 0; i < list.length; i++) if (list[i].id === S.bookId) return list[i];
  return null;
}
export function bookOfDoc(docId) {
  var list = bookList();
  for (var i = 0; i < list.length; i++) {
    for (var j = 0; j < list[i].docs.length; j++) if (list[i].docs[j].id === docId) return list[i];
  }
  return null;
}
export function chapterIndexInBook(book, docId, secTitle) {
  if (!book) return -1;
  for (var i = 0; i < book.chapters.length; i++) {
    if (book.chapters[i].doc === docId && book.chapters[i].title === secTitle) return i;
  }
  return -1;
}
export function bookReadCount(book) {
  var n = 0;
  book.chapters.forEach(function (c) { if (S.read[secKey(c.doc, c.title)]) n++; });
  return n;
}

export function renderToc() {
  var toc = $('#toc');
  toc.replaceChildren();
  var book = currentBook();
  if (book) {
    var back = el('button', { type: 'button', class: 'toc-back', text: '‹ 书架' });
    back.addEventListener('click', function () { closeSidebarOnNarrow(); showHome(); });
    toc.appendChild(el('div', { class: 'toc-book-head' }, back));
    toc.appendChild(el('h2', { class: 'toc-book-title', text: book.title + ' · ' + book.chapters.length + ' 章' }));
    var list = el('ul', { class: 'toc-list' });
    // 每章的评论数一次数好，不在循环里反复过滤整份评论
    var counts = {};
    S.items.forEach(function (it) { var k = it.doc + '\u0001' + it.sec; counts[k] = (counts[k] || 0) + 1; });
    book.chapters.forEach(function (c) {
      var mine = S.doc && S.sec && c.doc === S.doc.id && c.title === S.sec.title;
      var btn = el('button', {
        type: 'button',
        class: 'toc-item' + (S.read[secKey(c.doc, c.title)] ? '' : ' is-unread'),
        'aria-current': mine ? 'page' : null
      }, [el('span', { class: 'dot', 'aria-hidden': 'true' }), el('span', { class: 't', text: c.title })]);
      var count = counts[c.doc + '\u0001' + c.title] || 0;
      if (count) btn.appendChild(el('span', { class: 'n has', text: count }));
      btn.addEventListener('click', function () { closeSidebarOnNarrow(); openDoc(c.doc, c.sec); });
      list.appendChild(el('li', null, btn));
    });
    toc.appendChild(list);
    return;
  }
  // 书架上：左栏列出所有书
  var books = bookList();
  toc.appendChild(el('h2', { text: '书架 · ' + books.length + ' 本' }));
  var ul = el('ul', { class: 'toc-list' });
  books.forEach(function (b) {
    var btn = el('button', { type: 'button', class: 'toc-item', 'aria-current': S.bookId === b.id ? 'page' : null },
      [el('span', { class: 'dot', 'aria-hidden': 'true' }), el('span', { class: 't', text: b.title }), el('span', { class: 'n', text: bookReadCount(b) + '/' + b.chapters.length })]);
    btn.addEventListener('click', function () { closeSidebarOnNarrow(); openBook(b.id); });
    ul.appendChild(el('li', null, btn));
  });
  toc.appendChild(ul);
  if (S.lib.blurb) toc.appendChild(el('p', { class: 'toc-blurb', text: S.lib.blurb }));
}
export function renderFoot() {
  var chapters = 0, read = 0;
  chapterDocs().forEach(function (d) { d.sections.forEach(function (s) { chapters++; if (S.read[secKey(d.id, s.title)]) read++; }); });
  var openCm = S.items.filter(function (it) { return it && it.status !== 'done'; }).length;
  var cmText = openCm ? ('未处理批注 ' + openCm + ' 条') : '批注都处理好了';
  text($('#footNote'), chapters ? ('已读 ' + read + ' / ' + chapters + ' 章 · ' + cmText) : cmText);
}
