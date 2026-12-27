/* 灯下 · 启动与连接私有书库（Phase 2 · P2-1 从 public/index.html 的内联脚本拆出，行为不变） */
import { $, NARROW_SIDEBAR, S, app, el, text, toast } from './core.js';
import { GH_DEFAULT, Store } from './data.js';
import { hideSelbar, renderRail, setRail, setSidebar } from './comments.js';
import { renderFoot, renderToc } from './library.js';
import { applySettings, migrateThemeSetting, normalizeSettings, scheduleState, syncBmBtn } from './settings.js';
import { seedServerVer, showHome } from './home.js';


/* ---------- 启动 / 连接私有书库 ---------- */

export function applyBootData(data) {
  S.lib = data.lib;
  S.items = data.items;
  seedServerVer();
  var st = data.state || {};
  S.settings = normalizeSettings(Object.assign({ theme: 'auto', fontSize: 20, lineHeight: 1.9, width: 30, font: 'serif', indent: false, contrast: false }, st.settings || {}));
  S.progress = st.progress || null;
  S.read = st.read || {};
  var themeMigrated = migrateThemeSetting(S.settings);
  applySettings();
  if (themeMigrated) scheduleState();
  $('#setup').hidden = true;
  $('#ghRow').hidden = Store.mode !== 'github';
  setSidebar(window.innerWidth > NARROW_SIDEBAR);
  renderToc();
  renderFoot();
  renderRail();
  if (data.offline) toast('当前离线：先读上次缓存，联网后会自动刷新');
  // 每次打开页面都先到「我的书架」，在书架上选一本书进去（启动初次进书架不做淡入淡出）
  showHome({ silent: true });
}

export function showSetup(errMsg) {
  S.doc = null; S.sec = null;
  $('#doc').hidden = true; $('#home').hidden = true; $('#boot').hidden = true;
  var box = $('#setup');
  box.hidden = false;
  app.setAttribute('data-topbar', 'shown');
  $('#crumb').replaceChildren(el('b', { text: '连接书库' }));
  setRail(false);
  hideSelbar();
  window.scrollTo(0, 0);
  syncBmBtn();
  var cfg = Store.loadConfig() || {};
  var repoInput = el('input', { type: 'text', id: 'ghRepoInput', value: (cfg.owner || GH_DEFAULT.owner) + '/' + (cfg.repo || GH_DEFAULT.repo), autocomplete: 'off', spellcheck: 'false' });
  var branchInput = el('input', { type: 'text', id: 'ghBranchInput', value: cfg.branch || GH_DEFAULT.branch, autocomplete: 'off', spellcheck: 'false' });
  var tokenInput = el('input', { type: 'password', id: 'ghTokenInput', value: cfg.token || '', autocomplete: 'off', spellcheck: 'false', placeholder: 'github_pat_…' });
  var msg = el('p', { class: 'setup-error', id: 'setupError', text: errMsg || '' });
  var btn = el('button', { type: 'submit', class: 'btn btn-primary' }, '连接');
  var form = el('form', { class: 'setup-form', id: 'ghForm' }, [
    el('div', { class: 'setup-field' }, [el('label', { for: 'ghRepoInput', text: '数据仓库（私有）' }), repoInput, el('span', { class: 'hint', text: '小说正文、评论、进度都放在这个私有仓库里。默认已经建好。' })]),
    el('div', { class: 'setup-field' }, [el('label', { for: 'ghBranchInput', text: '分支' }), branchInput]),
    el('div', { class: 'setup-field' }, [el('label', { for: 'ghTokenInput', text: 'GitHub 令牌' }), tokenInput, el('span', { class: 'hint', text: '只存在这台设备的浏览器里，不会发到别处（只发给 api.github.com）。' })]),
    msg,
    btn
  ]);
  form.addEventListener('submit', function (e) { e.preventDefault(); connectGithub(repoInput.value, branchInput.value, tokenInput.value, msg, btn); });
  box.replaceChildren(
    el('p', { class: 'eyebrow', text: '灯下 · 私有书库' }),
    el('h1', { class: 'setup-title', text: '连接你的书库' }),
    el('p', { class: 'setup-lead', text: '你的小说存在 GitHub 的私有仓库里，不公开。在这台设备上填一次 GitHub 令牌，就能看书、写评论和改字，手机和电脑的进度也是同一份。' }),
    form,
    el('details', { class: 'setup-help' }, [
      el('summary', { text: '怎么拿到令牌？（一次就好）' }),
      el('ol', null, [
        el('li', null, ['打开 GitHub，点右上角头像 → ', el('b', { text: 'Settings' }), ' → ', el('b', { text: 'Developer settings' }), ' → ', el('b', { text: 'Personal access tokens' }), ' → ', el('b', { text: 'Fine-grained tokens' }), ' → ', el('b', { text: 'Generate new token' }), '。']),
        el('li', null, ['Repository access 选 ', el('b', { text: 'Only select repositories' }), '，只勾 ', el('code', { text: 'dengxia-data' }), ' 这一个仓库。']),
        el('li', null, ['Permissions → Repository permissions → ', el('b', { text: 'Contents' }), ' 设为 ', el('b', { text: 'Read and write' }), '（Metadata 会自动变成 Read-only）。']),
        el('li', null, ['点 Generate，把 ', el('code', { text: 'github_pat_…' }), ' 开头的令牌复制下来，贴到上面的框里。']),
        el('li', null, ['安卓 App 里也是同一个令牌，填一次就行。'])
      ])
    ])
  );
}

function connectGithub(repoText, branch, token, msg, btn) {
  var parts = String(repoText || '').trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) { text(msg, '仓库写成 owner/repo，例如 firprome/dengxia-data'); return; }
  if (!String(token || '').trim()) { text(msg, '还没填令牌'); return; }
  text(msg, '');
  btn.setAttribute('aria-disabled', 'true');
  btn.textContent = '连接中…';
  var cfg = { owner: parts[0], repo: parts[1], branch: String(branch || 'main').trim() || 'main', token: String(token).trim() };
  Store.saveConfig(cfg);
  Store.mode = 'github';
  Store.cache = null;
  Store.githubInit().then(function (data) {
    if (data.needSetup) throw new Error('没读到令牌');
    applyBootData(data);
    btn.removeAttribute('aria-disabled');
    btn.textContent = '连接';
    toast('已连接');
  }).catch(function (err) {
    text(msg, err.message || String(err));
    btn.removeAttribute('aria-disabled');
    btn.textContent = '连接';
  });
}
