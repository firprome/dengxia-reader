/* 灯下 · 搜索（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */
import { $, S, el, toast } from './core.js';
import { Store } from './data.js';
import { closeSidebarOnNarrow } from './comments.js';
import { openDoc } from './render.js';


/* ---------- 搜索 ---------- */

var searchSeq = 0;
export function runSearch() {
  var q = $('#searchInput').value.trim();
  var box = $('#searchResults');
  var seq = ++searchSeq;
  if (!q) { box.hidden = true; $('#toc').hidden = false; return; }
  Store.search(q).then(function (data) {
    if (seq !== searchSeq) return;
    box.replaceChildren();
    if (data.noIndex) box.appendChild(el('p', { class: 'search-empty', text: '搜索索引还没有下载到（离线或数据还没重新发布），稍后再试' }));
    else if (!data.hits.length) box.appendChild(el('p', { class: 'search-empty', text: '没有找到「' + q + '」' }));
    data.hits.slice(0, 60).forEach(function (h) {
      var doc = S.lib.docs.filter(function (d) { return d.id === h.doc; })[0];
      var btn = el('button', { type: 'button', class: 'hit' }, [
        el('div', { class: 'hit-where', text: (doc ? doc.title : h.doc) + ' › ' + h.secTitle }),
        el('div', { class: 'hit-text' }, [h.before, el('mark', { text: h.match }), h.after])
      ]);
      btn.addEventListener('click', function () {
        closeSidebarOnNarrow();
        $('#searchInput').blur();
        openDoc(h.doc, h.sec, { find: h.match });
      });
      box.appendChild(btn);
    });
    $('#toc').hidden = true;
    box.hidden = false;
  }).catch(function (err) { if (seq === searchSeq) toast(err.message); });
}
