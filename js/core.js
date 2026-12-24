/* 灯下 · 基础工具与全局状态（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */


export var $ = function (sel, root) { return (root || document).querySelector(sel); };
export var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
export var html = document.documentElement;
export var app = $('#app');
export var NARROW_RAIL = 1100;
export var NARROW_SIDEBAR = 860;
export var SHEET_RAIL = 860;                  // 和 CSS 里「评论面板变底部抽屉」的断点保持一致
export var NARROW_GUTTER = 1180;              // 视口窄于这个，气泡跟到段末
export var RAIL_GUTTER = 1520;                // 面板开着时，视口窄于这个，气泡也跟到段末

export var S = {
  lib: null, doc: null, sec: null,          // 书库、当前文档、当前小节
  items: [], settings: null, progress: null, read: {},
  blocks: [],                               // 可评论的段落
  active: null,                             // 选中的段落下标
  tab: 'para', filter: 'open',                  // 评论默认只看「未处理」，已处理的收起来，不留「一直没解决」的错觉
  revealId: null,                               // 从通知或已处理列表点进来的单条批注：临时在正文显出它的标记
  compose: null,                            // 待写的那条：{type, p, quote}
  sel: null,                                // 划选的文字：{p, text}
  find: null,                               // 搜索跳转时要找的字
  jumpId: null,                             // 从评论列表跳转时，那一条的编号
  suppressHash: false, suppressClick: false
};

/* ---------- 基础工具 ---------- */

export function nodesFrom(markup) {
  // 用不活动的文档解析：脚本不执行，图片不加载；adoptNode 把节点真正搬过来
  var parsed = new DOMParser().parseFromString(String(markup), 'text/html');
  var out = document.createDocumentFragment();
  while (parsed.body.firstChild) out.appendChild(document.adoptNode(parsed.body.firstChild));
  return out;
}
function append(n, children) {
  if (children == null) return n;
  if (Array.isArray(children)) { children.forEach(function (c) { append(n, c); }); return n; }
  n.appendChild(typeof children === 'string' ? document.createTextNode(children) : children);
  return n;
}
export function el(tag, attrs, children) {
  var n = document.createElement(tag);
  for (var k in attrs || {}) {
    var v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    // style 属性会被 CSP 拦（style-src 不带 'unsafe-inline'），这里统一改走 CSSOM，以后写 { style: '…' } 也不会悄悄失效
    else if (k === 'style') n.style.cssText = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  return append(n, children);
}
export function text(node, s) { node.textContent = s == null ? '' : String(s); }
export function norm(s) { return String(s || '').replace(/\s+/g, ''); }
export function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n) + '…' : s; }
export function pad(n) { return (n < 10 ? '0' : '') + n; }
export function fmtNum(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
export function fmtWhen(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  var now = new Date(), hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
  if (d.toDateString() === now.toDateString()) return hm;
  if (d.toDateString() === new Date(now.getTime() - 864e5).toDateString()) return '昨天 ' + hm;
  return (d.getMonth() + 1) + '月' + d.getDate() + '日';
}
export function debounce(fn, ms) {
  var t = 0;
  return function () {
    var args = arguments, self = this;
    clearTimeout(t);
    t = setTimeout(function () { fn.apply(self, args); }, ms);
  };
}
var ICONS = {
  chev: '<path d="M9 6l6 6-6 6"/>',
  plus: '<path d="M12 6v12M6 12h12"/>',
  pencil: '<path d="M4 20l4.5-1 10-10a1.8 1.8 0 0 0-2.5-2.5l-10 10zM13 6.5l2.5 2.5"/>',
  trash: '<path d="M5 7h14M9 7V5h6v2M8 7l1 12h6l1-12"/>',
  left: '<path d="M14 6l-6 6 6 6"/>',
  right: '<path d="M10 6l6 6-6 6"/>',
  chat: '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5z"/>'
};
export function icon(name, size) {
  var s = size || 16;
  return nodesFrom('<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>');
}
var toastTimer = 0;
export function toast(msg, actionLabel, onAction) {
  var t = $('#toast');
  t.replaceChildren(el('span', { text: msg }));
  if (actionLabel && onAction) {
    var act = el('button', { type: 'button', text: actionLabel });
    act.addEventListener('click', function () { t.hidden = true; clearTimeout(toastTimer); onAction(); });
    t.appendChild(act);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.hidden = true; }, actionLabel ? 5000 : 2600);
}
export function unwrap(r) {
  return r.json().then(function (data) {
    if (!r.ok) throw new Error((data && data.error) || ('请求失败（' + r.status + '）'));
    return data;
  });
}
// opt 可以带 signal（刷新被取消时用），不带就是原来的行为
export function get(url, opt) { return fetch(url, Object.assign({ credentials: 'same-origin' }, opt || {})).then(unwrap); }
export function post(url, body) {
  return fetch(url, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {})
  }).then(unwrap);
}
