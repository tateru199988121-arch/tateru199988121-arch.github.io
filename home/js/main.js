// 整合首頁控制器（這段是 Claude 寫的）：模式判斷、捲動→場景位置、抽屜、星圖、跳過動畫。
// 模式：full＝桌機完整 3D；lite＝手機簡化版（粒子名字＋直向作品卡＋星圖）；plain＝無 3D／減少動態／使用者跳過。
import { readGalaxyModel } from './galaxy-config.js';

(() => {
  const root = document.documentElement;
  const flight = document.querySelector('.flight');
  const heroStage = document.querySelector('.hero-stage');
  const heroEl = document.querySelector('#hero');
  const canvas = document.querySelector('#space');
  const netLabels = document.querySelector('#net-labels');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const narrow = matchMedia('(max-width: 768px)');
  const allStations = [...document.querySelectorAll('.station')];
  const workStops = allStations.filter(s => s.dataset.kind === 'work');
  const rail = [...document.querySelectorAll('.flight-rail a')];
  const vaultItems = new Map([...document.querySelectorAll('.vault-item')].map(el => [el.id, el]));
  const drawer = document.querySelector('#drawer');
  const drawerBody = document.querySelector('#drawer-body');
  const starmap = document.querySelector('#starmap');
  const starBtn = document.querySelector('#starmap-btn');
  const skipBtn = document.querySelector('#skip-motion');
  const pointer = { x: 0, y: 0, idle: true };

  let scene = null;
  let mode = 'plain';
  let userPlain = false;
  try { userPlain = sessionStorage.getItem('home-plain') === '1'; } catch { /* 儲存空間被封鎖時視為未選擇 */ }
  let loading = false;
  let centers = [];
  let stations = allStations;
  let active = -1;
  let pending = 0;
  let drawerSource = null;      // 目前借到抽屜裡的 vault 節點與原位置
  let netApi = null;
  const galaxyModel = readGalaxyModel();
  const netReset = document.querySelector('#net-reset');

  root.classList.add('js');

  let webglCache = null;   // 只測一次：每測一次都會多開一個 WebGL context
  function webglOk() {
    if (webglCache === null) {
      try {
        webglCache = Boolean(document.createElement('canvas').getContext('webgl2'));
      } catch {
        webglCache = false;
      }
    }
    return webglCache;
  }

  function wantedMode() {
    if (userPlain || reduced.matches || location.protocol === 'file:') return 'plain';
    if (!webglOk()) return 'plain';
    return narrow.matches ? 'lite' : 'full';
  }

  function setModeClasses(next) {
    mode = next;
    root.classList.toggle('interactive', next !== 'plain');
    root.classList.toggle('webgl', next !== 'plain' && Boolean(scene));
    root.classList.toggle('mode-full', next === 'full' && Boolean(scene));
    root.classList.toggle('mode-lite', next === 'lite' && Boolean(scene));
    root.classList.toggle('plain', next === 'plain');
    if (!scene) root.classList.remove('net-live', 'net-zoomed');
    if (skipBtn) {
      const canAnimate = !reduced.matches && webglOk();
      skipBtn.hidden = !canAnimate && !userPlain;
      skipBtn.setAttribute('aria-pressed', String(userPlain));
      skipBtn.textContent = userPlain ? '恢復動畫' : '跳過動畫';
      skipBtn.setAttribute('aria-label', userPlain ? '恢復 3D 動畫' : '跳過動畫，直接看內容');
    }
  }

  function measure() {
    const scroll = window.scrollY;
    stations = mode === 'full' ? allStations : allStations.filter(s => s.dataset.kind !== 'net');
    centers = stations.map(section => {
      const rect = section.getBoundingClientRect();
      return rect.top + scroll + rect.height / 2;
    });
    schedule();
  }

  function readScroll() {
    pending = 0;
    if (centers.length < 2) return;
    const middle = window.scrollY + window.innerHeight / 2;
    let step = 0;
    while (step < centers.length - 2 && middle > centers[step + 1]) step++;
    const span = Math.max(1, centers[step + 1] - centers[step]);
    const fraction = Math.max(0, Math.min(1, (middle - centers[step]) / span));
    const position = step + fraction;
    const index = Math.max(0, Math.min(stations.length - 1, Math.round(position)));
    if (index !== active) {
      rail[active]?.removeAttribute('aria-current');
      rail[index]?.setAttribute('aria-current', 'location');
      active = index;
    }
    if (mode === 'full') {
      const f = Math.max(0, Math.min(1, 1 - window.scrollY / (window.innerHeight * 0.35)));
      heroEl.style.setProperty('--hf', f.toFixed(3));
      heroEl.toggleAttribute('data-faded', f <= 0);
    }
    workStops.forEach(stop => stop.classList.toggle('is-docked', Math.abs(Number(stop.dataset.station) - position) < 0.22));
    if (mode === 'full' && position < allStations.length - 1.7 && !drawer.hidden) closeDrawer(false);
    scene?.update(position, flight.getBoundingClientRect().bottom > 0 && (mode === 'full' || position < 1.4));
  }

  function schedule() {
    if (!pending && !document.hidden) pending = requestAnimationFrame(readScroll);
  }

  // ───────── 場景建立／銷毀 ─────────
  async function configure() {
    const next = wantedMode();
    if (next === mode && (scene || next === 'plain')) {
      setModeClasses(next);
      measure();
      return;
    }
    closeDrawer(false);
    scene?.destroy();
    scene = null;
    setModeClasses('plain');
    if (next === 'plain') {
      setModeClasses('plain');
      measure();
      return;
    }
    if (loading) return;
    loading = true;
    try {
      const { createExperience } = await import('./scene.js');
      if (wantedMode() !== next) return;
      scene = createExperience({
        canvas,
        stations: allStations,
        heroStage,
        pointer,
        mode: next,
        netLabels,
        netData: galaxyModel,
        onLost: () => {
          scene?.destroy();
          scene = null;
          setModeClasses('plain');
          measure();
        },
        onNetSelect: id => openNode(id),
        onNetFocus: id => { root.classList.toggle('net-zoomed', !!id); if (netReset) netReset.hidden = !id; },
        onNetLive: live => root.classList.toggle('net-live', live),
        onNetReady: api => { netApi = api; }
      });
      // 3D 版會把下方內容收進節點網：使用者正在看某一段時，切換後改用抽屜接著顯示
      const middle = window.innerHeight / 2;
      const reading = next === 'full' ? [...vaultItems.values()].find(el => {
        const rect = el.getBoundingClientRect();
        return rect.top <= middle && rect.bottom >= middle;
      }) : null;
      setModeClasses(next);
      scene.resize();
      if (reading) jump({ target: '#' + reading.id, node: reading.id });
    } catch (error) {
      console.warn('3D 場景無法啟動，改用靜態內容：', error);
      scene?.destroy();
      scene = null;
      setModeClasses('plain');
    } finally {
      loading = false;
      measure();
      // 載入途中視窗跨過斷點時，當時的呼叫被略過，這裡補跑一次
      if (wantedMode() !== next) configure();
    }
  }

  // ───────── 作品卡：展開技術重點 ─────────
  workStops.forEach(stop => {
    const details = stop.querySelector('details');
    const button = stop.querySelector('.screen-open');
    if (!details || !button) return;
    const summary = details.querySelector('summary');
    const title = stop.querySelector('h2')?.textContent || '作品';
    button.addEventListener('click', () => {
      details.open = !details.open;
      summary?.focus({ preventScroll: true });
    });
    details.addEventListener('toggle', () => {
      button.setAttribute('aria-expanded', String(details.open));
      button.setAttribute('aria-label', (details.open ? '收合' : '展開') + title + '的技術重點');
      const label = button.querySelector('span');
      if (label) label.textContent = details.open ? '收合技術重點' : '展開技術重點';
    });
  });

  // ───────── 抽屜：節點內容（把 vault 區塊借過來顯示，關閉後放回原處） ─────────

  let drawerTrigger = null;
  const pickTrigger = () => { const a = document.activeElement; return a && a !== document.body && !starmap.contains(a) ? a : starBtn; };
  function syncInset() {
    const open = !drawer.hidden && mode === 'full';
    netApi?.setInsetRight?.(open ? drawer.getBoundingClientRect().width : 0);
  }
  function closeDrawer(notify = true) {
    if (drawerSource) {
      const { el, parent, next } = drawerSource;
      drawerSource = null;
      if (parent?.isConnected) parent.insertBefore(el, next && next.parentNode === parent ? next : null);
    }
    const wasOpen = !drawer.hidden;
    drawerBody.replaceChildren();
    drawer.hidden = true;
    root.classList.remove('drawer-open');
    syncInset();
    if (notify) netApi?.resetCamera?.();
    if (wasOpen && notify && drawerTrigger?.isConnected) drawerTrigger.focus({ preventScroll: true });
    if (notify) drawerTrigger = null;
  }

  function showInDrawer(node, label) {
    if (drawer.hidden) drawerTrigger = pickTrigger();
    closeDrawer(false);
    drawerBody.setAttribute('aria-label', label || '內容詳情');
    drawerBody.replaceChildren(node);
    drawer.hidden = false;
    root.classList.add('drawer-open');
    drawerBody.scrollTop = 0;
    drawerBody.focus({ preventScroll: true });
    syncInset();
  }

  function openNode(id) {
    if (!id) {
      closeDrawer(false);
      return;
    }
    if (id.startsWith('work-')) {
      const stop = workStops[Number(id.slice(5))];
      if (!stop) return;
      const clone = stop.querySelector('.stop-inner').cloneNode(true);
      clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
      clone.querySelectorAll('.screen-open').forEach(el => el.remove());
      clone.querySelectorAll('details').forEach(el => { el.open = true; });
      const wrap = document.createElement('div');
      wrap.className = 'drawer-work';
      wrap.append(clone);
      showInDrawer(wrap, stop.querySelector('h2')?.textContent);
      return;
    }
    const key = galaxyModel.vaultOf[id] || (vaultItems.has(id) ? id : null);
    const el = key && vaultItems.get(key);
    if (!el) return;
    if (drawerSource?.el === el) return;      // 已經開著同一個區塊（點節點與星圖會各呼叫一次）
    if (drawer.hidden) drawerTrigger = pickTrigger();
    closeDrawer(false);
    drawerSource = { el, parent: el.parentNode, next: el.nextSibling };
    drawerBody.replaceChildren();
    drawer.hidden = false;
    root.classList.add('drawer-open');
    drawerBody.setAttribute('aria-label', (el.querySelector('h2')?.textContent || '內容詳情').trim());
    drawerBody.append(el);
    drawerBody.scrollTop = 0;
    drawerBody.focus({ preventScroll: true });
    syncInset();
  }

  netReset?.addEventListener('click', () => { closeDrawer(false); netApi?.resetCamera?.(); starBtn.focus({ preventScroll: true }); });
  document.querySelector('#drawer-close').addEventListener('click', () => closeDrawer());

  // ───────── 星圖：跳到任何作品或章節 ─────────
  const workItem = (s, i) => ({ label: `${String(i + 1).padStart(2, '0')}｜${(s.querySelector('h2')?.textContent || '').replace(/（.*$/, '')}`, target: '#' + s.id, node: 'work-' + i });
  const MAP_ITEMS = [
    { label: '開場', target: '#hero', group: '路線' },
    ...workStops.map((s, i) => ({ ...workItem(s, i), group: '專案' })),
    { label: 'Podcast', target: '#podcast', group: '專案', node: 'podcast' },
    { label: '其他作品', target: '#other', group: '專案', node: 'other' },
    { label: '多 Agent 運用（分工總覽）', target: '#method', group: '多 Agent 運用', node: 'agents' },
    ...[['Claude', 'ai-claude'], ['Codex', 'ai-codex'], ['Gemini', 'ai-gemini'], ['Antigravity', 'ai-antigravity'], ['Grok（早期）', 'ai-grok']]
      .map(([label, id]) => ({ label, target: '#' + id, group: '多 Agent 運用', node: id })),
    { label: '關於我（總覽）', target: '#me', group: '關於我', node: 'me' },
    { label: '關於', target: '#about', group: '關於我', node: 'about' },
    { label: '技能與經歷', target: '#skills', group: '關於我', node: 'skills' },
    { label: '聯絡', target: '#contact', group: '關於我', node: 'contact' },
    { label: '看全部星系', target: '#network', group: '路線' }
  ];
  const mapList = document.querySelector('#starmap-list');
  MAP_ITEMS.forEach(item => {
    const li = document.createElement('li');
    li.dataset.group = item.group;
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = item.label;
    b.addEventListener('click', () => {
      closeStarmap(true);
      jump(item);
    });
    li.append(b);
    mapList.append(li);
  });

  function jump(item) {
    const vaultTarget = vaultItems.has(item.target.slice(1));
    if (mode === 'full' && vaultTarget) {
      // 用 instant：'auto' 會沿用 CSS 的平滑捲動，抽屜開啟時還沒捲到節點網，會立刻被關掉
      document.querySelector('#network').scrollIntoView({ behavior: 'instant', block: 'start' });
      setTimeout(() => {
        if (item.node) { netApi?.focusNode?.(item.node); openNode(item.node); }
      }, 900);
      return;
    }
    let target = item.target;
    if (target === '#network' && mode === 'full') {
      document.querySelector('#network').scrollIntoView({ behavior: 'instant', block: 'start' });
      closeDrawer(false);
      netApi?.resetCamera?.();
      return;
    }
    if (target === '#network' && mode !== 'full') target = '.galaxy-index';     // 沒有節點網的模式：改去章節區
    const el = document.querySelector(target);
    el?.scrollIntoView({ block: 'start', behavior: reduced.matches ? 'auto' : 'smooth' });
    if (el) { if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); }
  }

  function openStarmap() {
    starmap.hidden = false;
    starBtn.setAttribute('aria-expanded', 'true');
    starmap.querySelector('button')?.focus();
  }
  function closeStarmap(skipFocus = false) {
    starmap.hidden = true;
    starBtn.setAttribute('aria-expanded', 'false');
    if (!skipFocus) starBtn.focus({ preventScroll: true });
  }
  starBtn.addEventListener('click', () => (starmap.hidden ? openStarmap() : closeStarmap()));
  document.querySelector('#starmap-close').addEventListener('click', () => closeStarmap());
  starmap.addEventListener('click', e => { if (e.target === starmap) closeStarmap(); });

  starmap.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const items = [...starmap.querySelectorAll('button')];
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!starmap.hidden) closeStarmap();
    else if (!drawer.hidden) closeDrawer();
    else if (root.classList.contains('net-zoomed')) netApi?.resetCamera?.();
  });

  // 全站內的 #podcast 等錨點：完整 3D 模式下改為開節點網抽屜
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href').slice(1);
    if (id === 'network' && mode !== 'full') {
      e.preventDefault();
      jump({ target: '#network' });
      return;
    }
    if (mode !== 'full') return;
    if (!vaultItems.has(id)) return;
    e.preventDefault();
    jump({ target: '#' + id, node: id });
  });

  // 複製信箱：成功顯示「已複製」，失敗就直接把地址顯示出來讓人自己複製
  document.querySelectorAll('.copy-email').forEach(btn => {
    const label = btn.textContent;
    const ariaLabel = btn.getAttribute('aria-label');
    let timer = 0;
    btn.addEventListener('click', async () => {
      const email = btn.dataset.email || '';
      let ok = false;
      try { await navigator.clipboard.writeText(email); ok = true; } catch { ok = false; }
      btn.textContent = ok ? '已複製 ✓' : email;
      btn.setAttribute('aria-label', ok ? 'Email 已複製' : '複製失敗，信箱是 ' + email);
      clearTimeout(timer);
      timer = setTimeout(() => { btn.textContent = label; btn.setAttribute('aria-label', ariaLabel); }, ok ? 1800 : 5000);
    });
  });

  skipBtn?.addEventListener('click', () => {
    userPlain = !userPlain;
    try { sessionStorage.setItem('home-plain', userPlain ? '1' : '0'); } catch { /* 略過 */ }
    closeDrawer(false);
    configure();
    if (userPlain) window.scrollTo({ top: 0, behavior: 'auto' });
  });

  // ───────── 輸入、可見性、尺寸 ─────────
  function point(event) {
    pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
    pointer.idle = false;
    scene?.wake();
  }
  addEventListener('pointermove', point, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { pointer.idle = true; });
  addEventListener('scroll', () => { schedule(); scene?.wake(); }, { passive: true });
  addEventListener('resize', () => {
    const wanted = wantedMode();
    if ((wanted === 'plain') !== (mode === 'plain') || (wanted !== mode && scene)) {
      configure();
      return;
    }
    measure();
    scene?.resize();
    syncInset();
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    root.classList.toggle('page-hidden', document.hidden);
    scene?.setHidden(document.hidden);
    if (document.hidden) {
      cancelAnimationFrame(pending);
      pending = 0;
    } else {
      measure();
    }
  });
  narrow.addEventListener('change', configure);
  reduced.addEventListener('change', configure);
  new ResizeObserver(() => { measure(); scene?.resize(); }).observe(flight);

  window.__home = { get mode() { return mode; }, get scene() { return scene; }, openNode, closeDrawer, get stats() { return scene?.stats; } };

  configure().then(() => {
    const id = location.hash.slice(1);
    if (id && vaultItems.has(id) && mode === 'full') setTimeout(() => jump({ target: '#' + id, node: id }), 600);
  });
})();
