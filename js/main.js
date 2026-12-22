/* 灯下 · 入口（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */
import './core.js';
import './data.js';
import './store.js';
import './comments.js';
import './library.js';
import './render.js';
import './search.js';
import './settings.js';
import './home.js';
import './events.js';
import './boot.js';
import { boot, isNativeApp } from './platform.js';


if ('serviceWorker' in navigator && location.protocol === 'https:' && !isNativeApp()) {
  navigator.serviceWorker.register('./sw.js').catch(function () { /* 不要紧 */ });
}

boot();
