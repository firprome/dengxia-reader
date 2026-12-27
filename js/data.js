/* 灯下 · 数据层：本机服务 / GitHub 私有仓 / 冲突合并（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */
import { get, html, post, text, unwrap } from './core.js';
import { CH_PREFIX, IDB_KEY, IDB_KEY_V2, SEARCH_KEY, idbDel, idbGet, idbKeys, idbPut } from './store.js';


/* ---------- 数据层：本机 Node 服务 或 GitHub 私有仓库（令牌） ---------- */

export var GH_DEFAULT = { owner: 'firprome', repo: 'dengxia-data', branch: 'main' };
var CHAPTER_RE = /^第\s*[0-9０-９零一二三四五六七八九十百千两]+\s*[章回节卷]/;
var HEADING_RE = /^(#{1,2})\s+(.+?)\s*$/;
var RULE_LINE_RE = /^\s*(-{3,}|\*{3,}|_{3,})\s*$/;
var HR_RE = /<hr\s*\/?>/g;

function b64encode(str) {
  var bytes = new TextEncoder().encode(str), bin = '';
  for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64decode(b64) {
  var bin = atob(String(b64 || '').replace(/\s+/g, '')), bytes = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}
function newIdClient() {
  var a = new Uint8Array(5);
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
  else for (var i = 0; i < 5; i++) a[i] = Math.floor(Math.random() * 256);
  var hex = Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  return Date.now().toString(36) + hex;
}
var LOCAL_NOTES_KEY = 'dengxia.localnotes';
var aheadGen = 0;
export function cancelCacheAhead() { aheadGen++; }

function readLocalFallbackNotes() {
  try { var a = JSON.parse(localStorage.getItem(LOCAL_NOTES_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function saveLocalFallbackNotes(arr) {
  try { localStorage.setItem(LOCAL_NOTES_KEY, JSON.stringify(arr)); } catch (e) { /* 隐私模式 */ }
}

// 评论按编号去重，保持原顺序（旧版本 bug 可能把同一条写进本地缓存两次）
function dedupeComments(arr) {
  var out = [], seen = {};
  (arr || []).forEach(function (it) {
    if (!it) return;
    if (it.id != null) {
      if (seen[it.id]) return;
      seen[it.id] = 1;
    }
    out.push(it);
  });
  return out;
}

// 浏览器里的 md 渲染 / 拆节 / 纯文本：和 server.js 同一套规则，用于离线导入
function stripTags(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function renderMarkdown(lines) {
  var src = lines.filter(function (l) { return !RULE_LINE_RE.test(l); }).join('\n').replace(/</g, '&lt;');
  var parsed = window.marked ? window.marked.parse(src) : '<p>' + src.replace(/\n/g, '<br>') + '</p>';
  return parsed
    .replace(HR_RE, '')
    .replace(/href="([^"]*)"/g, function (whole, href) { return /^(https?:\/\/|\/|#)/.test(href) ? whole : 'href="#" rel="noopener"'; });
}
function splitMdSections(text) {
  var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  var raw = [], cur = null;
  for (var i = 0; i < lines.length; i++) {
    var m = lines[i].match(HEADING_RE);
    if (m) { if (cur) raw.push(cur); cur = { level: m[1].length, title: m[2].trim(), lines: [] }; }
    else if (cur) cur.lines.push(lines[i]);
  }
  if (cur) raw.push(cur);
  return raw;
}
function buildDocFromMd(rel, title, text) {
  var raw = splitMdSections(text);
  var isChapterDoc = raw.some(function (s) { return s.level === 2 && CHAPTER_RE.test(s.title); });
  var kept = isChapterDoc ? raw.filter(function (s) { return s.level === 2; }) : raw;
  var sections = kept.map(function (s, i) {
    var html = renderMarkdown(s.lines);
    return { id: String(i), title: s.title, html: html, chars: stripTags(html).length };
  });
  return { id: rel, title: title, kind: isChapterDoc ? 'chapters' : 'doc', file: rel, mtimeMs: Date.now(), chars: sections.reduce(function (n, s) { return n + s.chars; }, 0), sections: sections };
}
// 去标签后的纯文本按小节缓存一份：搜索时不用每次把整库重新剥一遍
var plainCache = typeof WeakMap === 'function' ? new WeakMap() : null;
function plainOf(sec) {
  if (plainCache && plainCache.has(sec)) return plainCache.get(sec);
  var t = stripTags(sec.html);
  if (plainCache) plainCache.set(sec, t);
  return t;
}
function localSearch(docs, q) {
  var hits = [];
  for (var d = 0; d < docs.length; d++) {
    var doc = docs[d];
    for (var s = 0; s < doc.sections.length; s++) {
      var sec = doc.sections[s], text = plainOf(sec), from = 0, idx = text.indexOf(q);
      while (idx !== -1 && hits.length < 80) {
        hits.push({ doc: doc.id, sec: sec.id, secTitle: sec.title, before: text.slice(Math.max(0, idx - 28), idx), match: text.slice(idx, idx + q.length), after: text.slice(idx + q.length, idx + q.length + 56) });
        from = idx + q.length; idx = text.indexOf(q, from);
      }
    }
  }
  return hits;
}

var scriptCache = {};
function loadScriptOnce(src) {
  if (scriptCache[src]) return scriptCache[src];
  scriptCache[src] = new Promise(function (resolve, reject) {
    var s = document.createElement('script');
    s.src = src;
    s.onload = function () { resolve(); };
    s.onerror = function () { delete scriptCache[src]; reject(new Error('加载 ' + src + ' 失败')); };
    document.head.appendChild(s);
  });
  return scriptCache[src];
}
function decodeTextBuf(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch (e) {
    try { return new TextDecoder('gbk').decode(buf); }
    catch (e2) { return new TextDecoder('utf-8').decode(buf); }
  }
}
function linesToMdClient(lines) {
  var out = [];
  lines.forEach(function (raw) {
    var line = String(raw).replace(/\s+$/, '');
    if (!line) return;
    if (line.length <= 40 && (CHAPTER_RE.test(line) || /^[一二三四五六七八九十]+\s*[、.．]/.test(line))) out.push('', '## ' + line, '');
    else out.push(line, '');
  });
  return out.join('\n').trim() + '\n';
}
function htmlToLinesClient(html) {
  return String(html).split(/<\/(?:p|h[1-6]|li|div)>|<br\s*\/?>/i).map(stripTags).filter(Boolean);
}
function convertFileClient(file) {
  var ext = ((file.name.match(/\.[^.]+$/) || [''])[0] || '').toLowerCase();
  if (ext === '.md' || ext === '.txt') {
    return file.arrayBuffer().then(function (buf) {
      var text = decodeTextBuf(buf);
      return ext === '.txt' ? linesToMdClient(text.split(/\r?\n/)) : text;
    });
  }
  if (ext === '.docx') {
    return loadScriptOnce('./mammoth.browser.min.js').then(function () { return file.arrayBuffer(); }).then(function (buf) {
      if (!window.mammoth) throw new Error('docx 解析库没加载上');
      return window.mammoth.convertToHtml({ arrayBuffer: buf }).then(function (r) { return linesToMdClient(htmlToLinesClient(r.value)); });
    });
  }
  return Promise.reject(new Error('只支持 .docx、.txt、.md'));
}

/* ---------- 目录（catalog.json）→ 前端用的书库形状 ---------- */

function catalogToLib(cat) {
  return {
    title: cat.title,
    blurb: cat.blurb,
    updatedAt: cat.updatedAt,
    docs: (cat.docs || []).map(function (d) {
      return {
        id: d.id, title: d.title, kind: d.kind, file: d.file, mtimeMs: d.mtimeMs, chars: d.chars,
        // 正文不在目录里：只有标题、字数、内容指纹 rev、章节文件名 f
        sections: (d.secs || []).map(function (s) { return { id: s.id, title: s.title, chars: s.chars, rev: s.rev, f: s.f }; })
      };
    })
  };
}

// 搜索索引里找：每条是 { doc, sec, title, text }
function searchIndexHits(idx, q) {
  var hits = [];
  var secs = (idx && idx.secs) || [];
  for (var i = 0; i < secs.length && hits.length < 80; i++) {
    var e = secs[i], text = e.text || '', at = text.indexOf(q);
    while (at !== -1 && hits.length < 80) {
      hits.push({
        doc: e.doc, sec: e.sec, secTitle: e.title,
        before: text.slice(Math.max(0, at - 28), at),
        match: text.slice(at, at + q.length),
        after: text.slice(at + q.length, at + q.length + 56)
      });
      at = text.indexOf(q, at + q.length);
    }
  }
  return hits;
}

/* ---------- 写冲突合并：两台设备同时写同一份文件时，别把对方的那条弄丢 ---------- */

// 同一编号冲突时，除了字段以我们这次操作的那份为准，replies 取双方并集：作者在电脑上刚写的回复不会被手机端补一句顶掉
function mergeReplies(a, b) {
  var out = [], seen = {};
  (a || []).concat(b || []).forEach(function (r) {
    if (!r || typeof r.text !== 'string') return;
    var k = (r.by || '') + '|' + (r.at || '') + '|' + r.text;
    if (seen[k]) return;
    seen[k] = 1; out.push(r);
  });
  out.sort(function (x, y) { return String(x.at || '').localeCompare(String(y.at || '')); });
  return out;
}

// 评论 / 灵感便签通用：按 id 取并集，drop 里是我们这次明确删掉的；同 id 时 replies 合并
function mergeComments(remote, ours, drop) {
  var dropSet = {}, order = [], map = {};
  (drop || []).forEach(function (id) { dropSet[id] = 1; });
  ((remote && remote.items) || []).forEach(function (it) {
    if (it && it.id && !map[it.id]) { map[it.id] = it; order.push(it.id); }
  });
  ((ours && ours.items) || []).forEach(function (it) {
    if (!it || !it.id) return;
    if (!map[it.id]) order.push(it.id);
    var merged = Object.assign({}, it);
    if (map[it.id] && map[it.id] !== it) merged.replies = mergeReplies(map[it.id].replies, it.replies);
    map[it.id] = merged;
  });
  return { version: 1, items: order.filter(function (id) { return !dropSet[id]; }).map(function (id) { return map[id]; }) };
}

// 进度与设置：进度比时间（谁后读用谁），已读取并集，样式用我们这份
function mergeState(remote, ours) {
  var r = remote || {}, o = ours || {};
  var rp = r.progress || null, op = o.progress || null;
  var progress = op && rp ? (String(op.at || '') >= String(rp.at || '') ? op : rp) : (op || rp || null);
  var read = {};
  Object.keys(r.read || {}).forEach(function (k) { read[k] = r.read[k]; });
  Object.keys(o.read || {}).forEach(function (k) {
    var a = Number(read[k]) || 0, b = Number(o.read[k]) || 0;
    read[k] = Math.max(a, b);
  });
  var out = Object.assign({}, r);        // 远端多出来的字段原样留着
  out.settings = o.settings || r.settings || {};
  out.progress = progress;
  out.read = read;
  out.sidebar = typeof o.sidebar === 'boolean' ? o.sidebar : r.sidebar;
  return out;
}

export var Store = {
  mode: 'server',
  gh: null,
  cache: null,
  sha: {},
  etag: {},
  docCache: {},
  stateTimer: 0,
  stateDirty: false,
  offline: false,
  localNotes: [],
  notesRemote: false,

  loadConfig: function () {
    try { return JSON.parse(localStorage.getItem('dengxia.gh') || 'null'); } catch (e) { return null; }
  },
  saveConfig: function (cfg) {
    try { if (cfg) localStorage.setItem('dengxia.gh', JSON.stringify(cfg)); else localStorage.removeItem('dengxia.gh'); } catch (e) { /* 隐私模式 */ }
  },
  forgetGithub: function () { this.saveConfig(null); this.gh = null; this.cache = null; this.sha = {}; this.etag = {}; },

  ghHeaders: function () {
    return { Authorization: 'Bearer ' + this.gh.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  },
  ghUrl: function (p) {
    return 'https://api.github.com/repos/' + encodeURIComponent(this.gh.owner) + '/' + encodeURIComponent(this.gh.repo) + '/contents/' + p.split('/').map(encodeURIComponent).join('/');
  },
  // 读一个文件。raw=true 直接拿原文：library.json 以后会超过 1MB，而 contents 的 JSON 形式对大文件只给元数据（content 为空）；
  // 带上 ETag，没变就回 { changed:false }（304 不消耗 API 配额）
  ghPoll: function (p, raw, signal) {
    var self = this, headers = self.ghHeaders();
    if (raw) headers.Accept = 'application/vnd.github.raw';
    if (self.etag[p]) headers['If-None-Match'] = self.etag[p];
    return fetch(self.ghUrl(p) + '?ref=' + encodeURIComponent(self.gh.branch), { headers: headers, cache: 'no-store', signal: signal }).then(function (r) {
      if (r.status === 304) return { changed: false };
      if (r.status === 404) { delete self.etag[p]; return { changed: true, data: null }; }
      if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'GitHub 令牌无效，或没有读取这个仓库的权限（' + r.status + '）' : 'GitHub 读取失败（' + r.status + '）');
      var et = r.headers.get('etag');
      if (et) self.etag[p] = et;
      return r.text().then(function (t) {
        if (raw) return { changed: true, data: t ? JSON.parse(t) : null };
        var j = JSON.parse(t);
        self.sha[p] = j.sha;
        return { changed: true, data: JSON.parse(b64decode(j.content || '')) };
      });
    });
  },
  // 读一个文件的最新内容（JSON 形式，带 sha）：写冲突时用它拿对方刚写的那份
  getJson: function (p) {
    return fetch(this.ghUrl(p) + '?ref=' + encodeURIComponent(this.gh.branch), { headers: this.ghHeaders(), cache: 'no-store' }).then(function (r) {
      if (r.status === 404) return { sha: null, data: null };
      if (!r.ok) throw new Error('GitHub 读取失败（' + r.status + '）');
      return r.json().then(function (j) { return { sha: j.sha, data: JSON.parse(b64decode(j.content || '')) }; });
    });
  },
  // 只读原文、不带 ETag：章节正文用（它不参与轮询，每次都要真内容）
  ghRaw: function (p) {
    var headers = this.ghHeaders();
    headers.Accept = 'application/vnd.github.raw';
    return fetch(this.ghUrl(p) + '?ref=' + encodeURIComponent(this.gh.branch), { headers: headers, cache: 'no-store' }).then(function (r) {
      if (r.status === 404) throw new Error('找不到 ' + p);
      if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'GitHub 令牌无效，或没有读取这个仓库的权限（' + r.status + '）' : 'GitHub 读取失败（' + r.status + '）');
      return r.text().then(function (t) { return t ? JSON.parse(t) : null; });
    });
  },
  putOnce: function (p, data, message, sha) {
    var self = this;
    var body = { message: message, content: b64encode(JSON.stringify(data, null, 2)), branch: this.gh.branch };
    if (sha) body.sha = sha;
    return fetch(this.ghUrl(p), { method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json' }, this.ghHeaders()), body: JSON.stringify(body) }).then(function (r) {
      if (r.ok) return r.json().then(function (j) { self.sha[p] = j.content && j.content.sha; return { ok: true }; });
      if (r.status === 409 || r.status === 422) return { ok: false, conflict: true };
      if (r.status === 401 || r.status === 403) throw new Error('GitHub 没有写入权限：检查令牌是否给了这个仓库 Contents 读写');
      throw new Error('GitHub 保存失败（' + r.status + '）');
    });
  },
  // 写一个文件。给了 merge(远端那份, 我们这份) 的话，遇到别人抢先写过就先合并再写，
  // 不会把对方刚写的那条覆盖掉。返回真正写进去的那份数据。
  ghPutFile: function (p, data, message, merge) {
    var self = this;
    function putWithLatest(n) {
      return self.getJson(p).then(function (remote) {
        var payload = (remote.data && merge) ? merge(remote.data, data) : data;
        if (remote.sha) self.sha[p] = remote.sha;
        return self.putOnce(p, payload, message, remote.sha).then(function (res) {
          if (res.ok) return payload;
          if (n >= 2) throw new Error('保存时一直有人抢先写，稍后再试');
          return putWithLatest(n + 1);
        });
      });
    }
    var sha = this.sha[p];
    if (!sha) return putWithLatest(0);
    return this.putOnce(p, data, message, sha).then(function (res) {
      if (res.ok) return data;
      return putWithLatest(0);          // 有人抢先写了：读最新的那份，合并后再写
    });
  },

  cacheSave: function () {
    if (this.mode !== 'github' || !this.cache) return Promise.resolve();
    var c = this.cache;
    // 新格式只存目录；只有老数据仓（整库）才存 library
    var payload = { at: Date.now(), catalog: c.catalog || null, library: c.catalog ? null : (c.library || null), imports: c.imports, comments: c.comments, state: c.state, notes: c.notes || null };
    return idbPut(IDB_KEY, payload).catch(function () { /* 存不下就算了，下次联网再拉 */ });
  },
  cacheLoad: function () {
    var self = this;
    function usable(v) { return !!(v && (v.catalog || (v.library && v.library.docs))); }
    return idbGet(IDB_KEY).then(function (v) {
      if (usable(v)) return self.normalizeCache(v);
      // 旧版缓存（cache.v2，整库带正文）：先当旧格式用，联网后自动换成目录
      return idbGet(IDB_KEY_V2).then(function (old) {
        if (usable(old)) return self.normalizeCache(old);
        var legacy = null;
        try { legacy = JSON.parse(localStorage.getItem('dengxia.cache.v2') || 'null'); } catch (e) { legacy = null; }
        if (!usable(legacy)) return null;
        return idbPut(IDB_KEY_V2, legacy).then(function () {
          try { localStorage.removeItem('dengxia.cache.v2'); } catch (e) { /* 忽略 */ }
          return self.normalizeCache(legacy);
        }).catch(function () { return self.normalizeCache(legacy); });
      }).catch(function () { return null; });
    }).catch(function () {
      try { var l = JSON.parse(localStorage.getItem('dengxia.cache.v2') || 'null'); return usable(l) ? self.normalizeCache(l) : null; } catch (e) { return null; }
    });
  },
  // items 必须给调用方一份新数组：之前直接把 cache.comments.items 交出去，
  // addItem 已经往里加过一次，调用方再 push 一次就成了两条一样的评论
  snapshot: function () {
    var c = this.cache;
    var base = c.catalog ? catalogToLib(c.catalog) : c.library;
    return {
      lib: Object.assign({}, base, { docs: base.docs.concat((c.imports && c.imports.docs) || []) }),
      items: dedupeComments((c.comments && c.comments.items) || []),
      state: c.state || {},
      notes: (this.cache && this.cache.notes) || null
    };
  },
  normalizeCache: function (v) {
    if (v && v.comments && Array.isArray(v.comments.items)) v.comments.items = dedupeComments(v.comments.items);
    return v;
  },

  init: function () {
    var self = this;
    var probe = fetch('/api/library', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    var timer = new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 1800); });
    return Promise.race([probe, timer]).then(function (lib) {
      if (lib && lib.title) {
        self.mode = 'server';
        return Promise.all([get('/api/library'), get('/api/data'), get('/api/notes').catch(function () { return null; })]).then(function (r) {
          self.notesRemote = !!(r[2] && Array.isArray(r[2].items));
          self.localNotes = self.notesRemote ? r[2].items : readLocalFallbackNotes();
          return { lib: r[0], items: r[1].items, state: r[1].state };
        });
      }
      self.mode = 'github';
      return self.githubInit();
    });
  },
  githubInit: function () {
    var self = this;
    var cfg = this.loadConfig();
    if (!cfg || !cfg.token) return Promise.resolve({ needSetup: true });
    this.gh = { owner: cfg.owner || GH_DEFAULT.owner, repo: cfg.repo || GH_DEFAULT.repo, branch: cfg.branch || GH_DEFAULT.branch, token: cfg.token };
    this.sha = {};
    this.etag = {};
    return Promise.all([this.ghPoll('catalog.json', true), this.ghPoll('imports.json'), this.ghPoll('comments.json'), this.ghPoll('state.json'), this.ghPoll('notes.json', false).catch(function () { return { changed: false, data: null }; })]).then(function (r) {
      var cat = r[0].data;
      var base = { imports: r[1].data || { version: 1, docs: [] }, comments: r[2].data || { version: 1, items: [] }, state: r[3].data || {}, notes: r[4].data || { version: 1, items: [] } };
      function adopt(extra) {
        self.cache = Object.assign({}, base, extra);
        self.offline = false;
        self.cacheSave();
        return self.snapshot();
      }
      // 新格式：目录 + 按章正文（启动只拉这十几 KB）
      if (cat && cat.v === 2 && Array.isArray(cat.docs)) return adopt({ catalog: cat });
      // 老数据仓：只有整库 library.json，照旧能用
      return self.ghPoll('library.json', true).then(function (lib) {
        if (!lib.data || !lib.data.docs) throw new Error('这个数据仓库里没有 catalog.json 或 library.json，检查仓库名是否填对');
        return adopt({ library: lib.data });
      });
    }).catch(function (err) {
      // 网络不行就用上次缓存的那份（离线可读）
      return self.cacheLoad().then(function (c) {
        if (c && (c.catalog || (c.library && c.library.docs))) {
          self.cache = { catalog: c.catalog || null, library: c.catalog ? null : c.library, imports: c.imports || { version: 1, docs: [] }, comments: c.comments || { version: 1, items: [] }, state: c.state || {}, notes: c.notes || null };
          // 刚才并发的几路里可能有部分已成功并写进 etag：但 self.cache 现在用的是本地旧缓存，
          // 带着那些 ETag 下轮 If-None-Match 会拿到 304，永远换不上新目录。落到离线缓存就清空 ETag。
          self.etag = {};
          self.offline = true;
          var snap = self.snapshot();
          snap.offline = true;
          return snap;
        }
        throw err;
      });
    });
  },

  getLibrary: function () {
    if (this.mode === 'server') return get('/api/library');
    return Promise.resolve(this.snapshot().lib);
  },
  getDoc: function (id) {
    if (this.mode === 'server') {
      var cache = this.docCache || (this.docCache = {});
      if (cache[id]) return Promise.resolve(cache[id]);
      return get('/api/doc?id=' + encodeURIComponent(id)).then(function (d) { cache[id] = d.doc; return d.doc; });
    }
    var doc = this.snapshot().lib.docs.filter(function (d) { return d.id === id; })[0];
    return doc ? Promise.resolve(doc) : Promise.reject(new Error('找不到这个文档'));
  },
  // 旧版缓存（整库一份）里翻这一章的正文：升级后第一次断网也能读
  sectionFromLegacy: function (docId, sec) {
    return idbGet(IDB_KEY_V2).then(function (old) {
      var d = old && old.library && old.library.docs.filter(function (x) { return x.id === docId; })[0];
      var s = d && d.sections.filter(function (x) { return String(x.id) === String(sec.id); })[0];
      return s && s.html ? s.html : null;
    }).catch(function () { return null; });
  },
  // 这一节的正文：目录里只有指纹，正文按需读，读到就存进 IndexedDB（断网也能翻）
  getSection: function (doc, sec) {
    if (sec.html) return Promise.resolve(sec);
    var self = this;
    if (!sec.f) return Promise.reject(new Error('这一章在目录里没有正文文件'));
    function remember(html) {
      sec.html = html;
      return idbPut(CH_PREFIX + sec.f, { rev: sec.rev, html: html, at: Date.now() }).then(function () { return sec; }, function () { return sec; });
    }
    return idbGet(CH_PREFIX + sec.f).then(function (hit) {
      if (hit && hit.rev === sec.rev && hit.html) { sec.html = hit.html; return sec; }
      return self.sectionFromLegacy(doc && doc.id, sec).then(function (legacyHtml) {
        if (legacyHtml) return remember(legacyHtml);
        // 缓存里没有：还是试一下网络（刚启动时可能只是还没连上），真断了再给离线提示
        if (!self.gh) throw new Error('离线：这一章还没有缓存');
        return self.ghRaw('chapters/' + sec.f + '.json').then(function (j) {
          if (!j || !j.html) throw new Error('这一章的正文没读到');
          return remember(j.html);
        }).catch(function (err) {
          throw self.offline ? new Error('离线：这一章还没有缓存') : err;
        });
      });
    });
  },
  // 后台预取：翻到下一章时不用等
  prefetchDoc: function (id) {
    if (this.mode !== 'server') return;
    this.getDoc(id).catch(function () {});
  },
  prefetchSection: function (docId, secId) {
    if (this.mode !== 'github' || this.offline) return;
    var doc = this.snapshot().lib.docs.filter(function (d) { return d.id === docId; })[0];
    var sec = doc && doc.sections.filter(function (s) { return s.id === String(secId); })[0];
    if (sec && !sec.html) this.getSection(doc, sec).catch(function () {});
  },
  search: function (q) {
    if (this.mode === 'server') return get('/api/search?q=' + encodeURIComponent(q));
    // 老数据仓（整库在内存里）直接搜；新格式用搜索索引
    if (this.cache && !this.cache.catalog) return Promise.resolve({ hits: localSearch(this.snapshot().lib.docs, q) });
    return this.searchIndex().then(function (idx) {
      return idx ? { hits: searchIndexHits(idx, q) } : { hits: [], noIndex: true };
    });
  },
  // 搜索索引：第一次搜索才下载，之后带 ETag，没变就用本机那份
  searchIndex: function () {
    var self = this;
    if (this.searchMem) return Promise.resolve(this.searchMem);
    return idbGet(SEARCH_KEY).then(function (cached) {
      function use(idx) { self.searchMem = idx; return idx; }
      if (self.offline || !self.gh) return use(cached && cached.index ? cached.index : null);
      var headers = self.ghHeaders();
      headers.Accept = 'application/vnd.github.raw';
      if (cached && cached.etag) headers['If-None-Match'] = cached.etag;
      return fetch(self.ghUrl('search.json') + '?ref=' + encodeURIComponent(self.gh.branch), { headers: headers, cache: 'no-store' }).then(function (r) {
        if (r.status === 304 && cached && cached.index) return use(cached.index);
        if (r.status === 404) return use(null);
        if (!r.ok) throw new Error('搜索索引读取失败（' + r.status + '）');
        return r.text().then(function (t) {
          var idx = t ? JSON.parse(t) : null;
          if (!idx) return use(null);
          return idbPut(SEARCH_KEY, { etag: r.headers.get('etag'), index: idx, at: Date.now() }).then(function () { return use(idx); }, function () { return use(idx); });
        });
      }).catch(function () { return use(cached && cached.index ? cached.index : null); });
    }).catch(function () { return null; });
  },
  addItem: function (item) {
    if (this.mode === 'server') return post('/api/comments', { action: 'add', item: item }).then(function (r) { return r.item; });
    var self = this;
    var it = { id: newIdClient(), type: item.type, doc: item.doc, sec: item.sec, p: item.p == null ? null : item.p, prefix: item.prefix || '', quote: item.quote || '', text: item.text || '', status: 'open', at: new Date().toISOString(), replies: [] };
    if (item.type === 'edit') it.newText = item.newText || '';
    if (!this.cache.comments.items.some(function (x) { return x.id === it.id; })) this.cache.comments.items.push(it);
    return this.ghPutFile('comments.json', { version: 1, items: this.cache.comments.items }, '评论：' + (it.type === 'edit' ? '改字' : '章评或段评'), function (remote, ours) { return mergeComments(remote, ours, []); }).then(function (written) {
      if (written && Array.isArray(written.items)) self.cache.comments.items = written.items;
      self.cacheSave();
      return it;
    }).catch(function (err) {
      self.cache.comments.items = self.cache.comments.items.filter(function (x) { return x.id !== it.id; });
      throw err;
    });
  },
  deleteItem: function (id) {
    if (this.mode === 'server') return post('/api/comments', { action: 'delete', id: id });
    var self = this;
    var prev = this.cache.comments.items.slice();
    this.cache.comments.items = prev.filter(function (it) { return it.id !== id; });
    return this.ghPutFile('comments.json', { version: 1, items: this.cache.comments.items }, '删除评论', function (remote, ours) { return mergeComments(remote, ours, [id]); }).then(function (written) {
      if (written && Array.isArray(written.items)) self.cache.comments.items = written.items;
      self.cacheSave();
    }).catch(function (err) { self.cache.comments.items = prev; throw err; });
  },
  // 撤销删除：把原来那一条原样放回去（编号、时间、回复都保留）
  restoreItem: function (item) {
    if (this.mode === 'server') return post('/api/comments', { action: 'add', item: item }).then(function (r) { return r.item; });
    var self = this;
    var copy = JSON.parse(JSON.stringify(item));
    this.cache.comments.items.push(copy);
    return this.ghPutFile('comments.json', { version: 1, items: this.cache.comments.items }, '撤销删除', function (remote, ours) { return mergeComments(remote, ours, []); }).then(function (written) {
      if (written && Array.isArray(written.items)) self.cache.comments.items = written.items;
      self.cacheSave();
      return copy;
    }).catch(function (err) {
      self.cache.comments.items = self.cache.comments.items.filter(function (x) { return x.id !== copy.id; });
      throw err;
    });
  },
  // 改一条已有评论（审阅「满意收掉」改 status；「还要改」往 replies 里加我的补充并重新打开）
  updateItem: function (id, patch) {
    if (this.mode === 'server') return post('/api/comments', { action: 'update', id: id, patch: patch }).then(function (r) { return r.item; });
    var self = this;
    if (!this.cache || !this.cache.comments) return Promise.reject(new Error('评论还没加载好'));
    var prev = this.cache.comments.items.slice(), found = null;
    this.cache.comments.items = prev.map(function (it) {
      if (it.id !== id) return it;
      var next = Object.assign({}, it);
      if ('status' in patch) next.status = patch.status === 'done' ? 'done' : 'open';
      if (Array.isArray(patch.replies)) next.replies = patch.replies.slice();
      found = next;
      return next;
    });
    if (!found) return Promise.reject(new Error('找不到这条评论'));
    return this.ghPutFile('comments.json', { version: 1, items: this.cache.comments.items }, '评论状态与补充', mergeComments).then(function (written) {
      if (written && Array.isArray(written.items)) {
        self.cache.comments.items = written.items;
        self.cacheSave();
        var got = written.items.filter(function (x) { return x.id === id; })[0];
        return got || found;
      }
      return found;
    }).catch(function (err) { self.cache.comments.items = prev; throw err; });
  },

  /* ---------- 灵感便签（notes.json，私有仓或本机 data/notes.json；老本机服务没这接口时退回本机浏览器存） ---------- */
  getNotesList: function () {
    if (this.mode === 'server') return this.localNotes || [];
    return (this.cache && this.cache.notes && Array.isArray(this.cache.notes.items)) ? this.cache.notes.items : [];
  },
  applyServerNotes: function (data) {
    if (data && Array.isArray(data.items)) { this.localNotes = data.items; this.notesRemote = true; }
  },
  addNote: function (rawText) {
    var cleanText = String(rawText || '').trim().slice(0, 2000);
    if (!cleanText) return Promise.reject(new Error('先写一句灵感吧'));
    var self = this;
    if (this.mode === 'server') {
      if (this.notesRemote) {
        return post('/api/notes', { action: 'add', item: { text: cleanText } }).then(function (r) {
          self.localNotes.push(r.item);
          return r.item;
        });
      }
      var loc = { id: 'loc' + newIdClient(), text: cleanText, status: 'open', at: new Date().toISOString(), replies: [] };
      this.localNotes.push(loc);
      saveLocalFallbackNotes(this.localNotes);
      return Promise.resolve(loc);
    }
    if (!this.cache.notes || !Array.isArray(this.cache.notes.items)) this.cache.notes = { version: 1, items: [] };
    var prev = this.cache.notes.items.slice();
    var n = { id: newIdClient(), text: cleanText, status: 'open', at: new Date().toISOString(), replies: [] };
    this.cache.notes.items.push(n);
    return this.ghPutFile('notes.json', { version: 1, items: this.cache.notes.items }, '灵感便签：新增', function (remote, ours) { return mergeComments(remote, ours, []); }).then(function (written) {
      if (written && Array.isArray(written.items)) self.cache.notes.items = written.items;
      self.cacheSave();
      return n;
    }).catch(function (err) { self.cache.notes.items = prev; throw err; });
  },
  deleteNote: function (id) {
    var self = this;
    if (this.mode === 'server') {
      if (!this.notesRemote) {
        this.localNotes = this.localNotes.filter(function (n) { return n.id !== id; });
        saveLocalFallbackNotes(this.localNotes);
        return Promise.resolve();
      }
      return post('/api/notes', { action: 'delete', id: id }).then(function () {
        self.localNotes = self.localNotes.filter(function (n) { return n.id !== id; });
      });
    }
    if (!this.cache.notes) return Promise.resolve();
    var prev = this.cache.notes.items.slice();
    this.cache.notes.items = prev.filter(function (n) { return n.id !== id; });
    return this.ghPutFile('notes.json', { version: 1, items: this.cache.notes.items }, '灵感便签：删除', function (remote, ours) { return mergeComments(remote, ours, [id]); }).then(function (written) {
      if (written && Array.isArray(written.items)) self.cache.notes.items = written.items;
      self.cacheSave();
    }).catch(function (err) { self.cache.notes.items = prev; throw err; });
  },
  restoreNote: function (note) {
    var self = this, copy = JSON.parse(JSON.stringify(note));
    if (this.mode === 'server') {
      if (!this.notesRemote) {
        this.localNotes.push(copy);
        saveLocalFallbackNotes(this.localNotes);
        return Promise.resolve(copy);
      }
      return post('/api/notes', { action: 'add', item: copy }).then(function (r) {
        if (!self.localNotes.some(function (n) { return n.id === r.item.id; })) self.localNotes.push(r.item);
        return r.item;
      });
    }
    if (!this.cache.notes) this.cache.notes = { version: 1, items: [] };
    if (!this.cache.notes.items.some(function (n) { return n.id === copy.id; })) this.cache.notes.items.push(copy);
    return this.ghPutFile('notes.json', { version: 1, items: this.cache.notes.items }, '灵感便签：撤销删除', function (remote, ours) { return mergeComments(remote, ours, []); }).then(function (written) {
      if (written && Array.isArray(written.items)) self.cache.notes.items = written.items;
      self.cacheSave();
      return copy;
    });
  },

  // 在线 GitHub 模式自动把后面 N 章拉进 IndexedDB（已有当前 rev 缓存的不会重复走网络）；切后台自动停
  cacheAhead: function (list) {
    var self = this, my = ++aheadGen;
    if (this.mode !== 'github' || this.offline || !this.cache) return Promise.resolve(0);
    function step(i) {
      if (my !== aheadGen || document.hidden || self.offline || i >= list.length) return Promise.resolve(i);
      var doc = self.snapshot().lib.docs.filter(function (d) { return d.id === list[i].doc; })[0];
      var sec = doc && doc.sections.filter(function (s) { return String(s.id) === String(list[i].sec); })[0];
      if (!sec || sec.html || !sec.f) return step(i + 1);
      return self.getSection(doc, sec).catch(function () {}).then(function () {
        return new Promise(function (r) { setTimeout(r, 180); }).then(function () { return step(i + 1); });
      });
    }
    return step(0);
  },

  saveState: function (patch) {
    if (this.mode === 'server') return post('/api/state', patch).catch(function () {});
    var st = this.cache.state;
    if (patch.settings) st.settings = Object.assign({}, st.settings || {}, patch.settings);
    if ('progress' in patch) st.progress = patch.progress;
    if (patch.read) st.read = Object.assign({}, st.read || {}, patch.read);
    if (typeof patch.sidebar === 'boolean') st.sidebar = patch.sidebar;
    this.cacheSave();
    this.stateDirty = true;
    this.scheduleStatePush();
    return Promise.resolve();
  },
  scheduleStatePush: function () {
    var self = this;
    clearTimeout(this.stateTimer);
    this.stateTimer = setTimeout(function () { self.pushState(); }, 2500);
  },
  pushState: function () {
    var self = this;
    if (this.mode !== 'github' || !this.stateDirty || !this.cache) return Promise.resolve();
    this.stateDirty = false;
    return this.ghPutFile('state.json', this.cache.state, '阅读进度与设置', mergeState).then(function (written) {
      if (written) self.cache.state = written;
      self.cacheSave();
    }).catch(function () { self.stateDirty = true; });
  },
  // 轮询：带 ETag，没变就是 304（不消耗配额），变了才换缓存。返回 { items, lib } 说明哪边变了，都没变返回 null
  // signal（可选）：页面切走时取消在飞的请求；被取消时这里吞掉错误、返回 null，不会把半截数据写进缓存
  // opts.force：手动「同步最新书稿」用——清掉目录 ETag 强制拿 200 全量，失败时把真实错误抛给调用方提示用户。
  // 普通轮询（不传 opts）也允许在 offline=true 时重试联网：一旦成功就把 offline 清回 false，自动恢复。
  refreshGithub: function (signal, opts) {
    var self = this;
    if (!this.gh || !this.cache) return Promise.resolve(null);
    var force = !!(opts && opts.force);
    var wasOffline = self.offline;
    var libPath = this.cache.catalog ? 'catalog.json' : 'library.json';
    if (force || wasOffline) delete self.etag[libPath];
    return Promise.all([this.ghPoll('comments.json', false, signal), this.ghPoll(libPath, true, signal), this.ghPoll('imports.json', false, signal), this.ghPoll('notes.json', false, signal).catch(function () { return { changed: false }; })]).then(function (r) {
      self.offline = false;
      var diff = { items: false, lib: false };
      if (r[0].changed && r[0].data) { self.cache.comments = r[0].data; diff.items = true; }
      if (r[1].changed && r[1].data) {
        var d = r[1].data;
        if (self.cache.catalog && d.v === 2 && Array.isArray(d.docs)) { self.cache.catalog = d; diff.lib = true; }
        else if (!self.cache.catalog && d.docs) { self.cache.library = d; diff.lib = true; }
      }
      if (r[2].changed && r[2].data) { self.cache.imports = r[2].data; diff.lib = true; }
      if (r[3] && r[3].changed && r[3].data) { self.cache.notes = r[3].data; diff.notes = true; }
      if (!wasOffline && !diff.items && !diff.lib && !diff.notes) return null;
      if (wasOffline && !diff.lib) diff.lib = true;   // 从离线恢复：强制刷新一次目录/当前页状态
      self.cacheSave();
      if (diff.lib) self.pruneChapters();
      return diff;
    }).catch(function (err) {
      if (force && !(err && err.name === 'AbortError')) throw err;
      return null;
    });
  },
  // 目录换了：把本机已经不用到的章节缓存清掉（章节文件改名、稿子被删）
  pruneChapters: function () {
    var cat = this.cache && this.cache.catalog;
    if (!cat) return Promise.resolve();
    var keep = {};
    (cat.docs || []).forEach(function (d) { (d.secs || []).forEach(function (s) { keep[s.f] = 1; }); });
    return idbKeys().then(function (keys) {
      (keys || []).forEach(function (k) {
        if (typeof k === 'string' && k.indexOf(CH_PREFIX) === 0 && !keep[k.slice(CH_PREFIX.length)]) idbDel(k).catch(function () {});
      });
    }).catch(function () {});
  },
  importFile: function (file) {
    if (this.mode === 'server') {
      return fetch('/api/import?name=' + encodeURIComponent(file.name), { method: 'POST', body: file, credentials: 'same-origin' }).then(unwrap);
    }
    var self = this;
    return Promise.all([loadScriptOnce('./marked.min.js'), convertFileClient(file)]).then(function (r) {
      var md = r[1];
      if (!String(md || '').trim()) throw new Error('这个文件里没有读到文字');
      var base = String(file.name).replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_').trim() || '导入';
      var docs = self.cache.imports.docs || (self.cache.imports.docs = []);
      var title = base, id = '导入/' + base + '.md', n = 2;
      while (docs.some(function (d) { return d.id === id; })) { title = base + '-' + n; id = '导入/' + title + '.md'; n++; }
      var doc = buildDocFromMd(id, title, md);
      var prev = docs.slice();
      docs.push(doc);
      return self.ghPutFile('imports.json', { version: 1, docs: docs }, '导入：' + title).then(function () {
        self.cacheSave();
        return { ok: true, id: id };
      }).catch(function (err) { self.cache.imports.docs = prev; throw err; });
    });
  }
};
