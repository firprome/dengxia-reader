/* 灯下 · 离线缓存（IndexedDB）（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */


/* ---------- 离线缓存：整本正文太大，localStorage 装不下（配额约 5MB），放 IndexedDB ----------
 * 现在分三样存：
 *   cache.v3    目录 + 评论 + 进度 + 导入稿（不含正文）
 *   ch2:<f>     单章正文（读到才存，目录里的 rev 变了就重取）
 *   search.v1   搜索索引（第一次搜索时才下载）
 * 前缀从 ch: 升到 ch2:（2026-12-27）：旧版 sectionFromLegacy 会把 cache.v2 里按节序号匹配到的旧正文
 * 写进新 rev 名下的 ch: 键，造成「标题新、正文旧」。升前缀让旧条目整体作废并由 pruneChapters 清理；
 * cache.v2 只保留在 cacheLoad 整库缺失时的过渡回退，绝不再混进单章读取。
 */

export var IDB_NAME = 'dengxia', IDB_STORE = 'kv', IDB_KEY = 'cache.v3', IDB_KEY_V2 = 'cache.v2';
export var CH_PREFIX = 'ch2:', SEARCH_KEY = 'search.v1';

function idbOpen() {
  return new Promise(function (resolve, reject) {
    var req;
    try { req = indexedDB.open(IDB_NAME, 1); } catch (e) { reject(e); return; }
    req.onupgradeneeded = function () { req.result.createObjectStore(IDB_STORE); };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error || new Error('IndexedDB 打不开')); };
    req.onblocked = function () { reject(new Error('IndexedDB 被别的标签页占着')); };
  });
}
function idbRun(mode, fn) {
  return idbOpen().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(IDB_STORE, mode);
      var req = fn(tx.objectStore(IDB_STORE));
      tx.oncomplete = function () { db.close(); resolve(req && req.result); };
      tx.onerror = function () { db.close(); reject(tx.error || new Error('IndexedDB 写入失败')); };
      tx.onabort = function () { db.close(); reject(tx.error || new Error('IndexedDB 事务中止')); };
    });
  });
}
export function idbGet(key) { return idbRun('readonly', function (os) { return os.get(key); }); }
export function idbPut(key, val) { return idbRun('readwrite', function (os) { return os.put(val, key); }); }
export function idbDel(key) { return idbRun('readwrite', function (os) { return os.delete(key); }); }
export function idbKeys() {
  return idbRun('readonly', function (os) { return os.getAllKeys ? os.getAllKeys() : null; }).catch(function () { return null; });
}
