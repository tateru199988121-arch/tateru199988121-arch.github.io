// 分類星系的設定與資料模型（這段是 Claude 寫的）。
// 文字內容只存在 index.html：作品名稱讀自各作品區段的 h2，其餘節點的內容是 #vault 裡對應的區段。
// 這裡只放「哪個節點屬於哪個星系、誰是大星球、軌道大小」這類結構設定。

// 作品清單、大星球、主打作品與短名稱都來自 home/works.json（生成到各作品區段的 data-* 屬性）。

// 三個星系：位置、色調、其餘節點。作品行星由頁面上的作品區段自動產生。
export const GALAXIES = [
  {
    id: 'projects',
    name: '專案',
    hint: '{count}個作品，大星球是主打',
    tone: 'amber',
    center: [0, 0, 0],
    bigRadius: 2.15,
    extras: [
      { id: 'podcast', label: 'Podcast', vault: 'podcast', role: 'moon', parent: 'BIG', radius: 0.24, orbit: 3.15, speed: 0.55, tex: 'rock' },
      { id: 'other', label: '其他作品', vault: 'other', role: 'planet', radius: 0.5, speed: 0.045, tex: 'ice' }
    ]
  },
  {
    id: 'agents',
    name: '多 Agent 運用',
    hint: '誰負責什麼',
    tone: 'mint',
    center: [-13.6, 0.9, 1.5],
    bigRadius: 1.3,
    big: { id: 'agents', label: '多 Agent 運用', vault: 'method', tex: 'gas' },
    planets: [
      { id: 'ai-claude', label: 'Claude', vault: 'ai-claude', radius: 0.55, orbit: 2.85, speed: 0.2, tex: 'gas' },
      { id: 'ai-codex', label: 'Codex', vault: 'ai-codex', radius: 0.5, orbit: 3.5, speed: 0.16, tex: 'rock' },
      { id: 'ai-gemini', label: 'Gemini', vault: 'ai-gemini', radius: 0.52, orbit: 4.15, speed: 0.13, tex: 'ice' },
      { id: 'ai-antigravity', label: 'Antigravity', vault: 'ai-antigravity', radius: 0.46, orbit: 4.8, speed: 0.105, tex: 'gas' },
      { id: 'ai-grok', label: 'Grok（早期）', vault: 'ai-grok', radius: 0.28, orbit: 5.4, speed: 0.085, tex: 'rock' }
    ]
  },
  {
    id: 'about',
    name: '關於我',
    hint: '背景、技能、聯絡',
    tone: 'ivory',
    center: [13.4, -0.6, 2.0],
    bigRadius: 1.1,
    big: { id: 'me', label: '關於我', vault: 'me', tex: 'ice' },
    planets: [
      { id: 'about', label: '關於', vault: 'about', radius: 0.42, orbit: 2.5, speed: 0.19, tex: 'rock' },
      { id: 'skills', label: '技能', vault: 'skills', radius: 0.4, orbit: 3.15, speed: 0.15, tex: 'gas' },
      { id: 'experience', label: '經歷', vault: 'skills', radius: 0.4, orbit: 3.8, speed: 0.12, tex: 'ice' },
      { id: 'contact', label: '聯絡', vault: 'contact', radius: 0.44, orbit: 4.45, speed: 0.1, tex: 'rock' }
    ]
  }
];

function chineseNumber(n) {
  const digits = '零一二三四五六七八九';
  if (n < 10) return digits[n];
  return (n >= 20 ? digits[Math.floor(n / 10)] : '') + '十' + (n % 10 ? digits[n % 10] : '');
}

// 從頁面 DOM 組出節點模型：{ galaxies:[{…, nodes:[…]}], vaultOf:{節點id: vault 區段id} }
export function readGalaxyModel(doc = document) {
  const stops = [...doc.querySelectorAll('.station.stop')];
  const works = stops.map((stop, index) => {
    const title = (stop.querySelector('h2')?.textContent || '').trim();
    return { id: `work-${index}`, stopId: stop.id, index, title, big: 'big' in stop.dataset, featured: 'featured' in stop.dataset, label: `F-${String(index + 1).padStart(2, '0')} · ${stop.dataset.short}` };
  });
  const bigWork = works.find(w => w.big) || works[0];
  const vaultOf = {};
  const galaxies = GALAXIES.map(def => {
    const nodes = [];
    const base = { galaxy: def.id, tone: def.tone };
    if (def.id === 'projects') {
      nodes.push({ ...base, id: bigWork.id, label: bigWork.label, role: 'big', radius: def.bigRadius, tex: 'gas', ring: true, work: bigWork.index });
      const others = works.filter(w => w !== bigWork);
      const featured = others.filter(w => w.featured);
      const regular = others.filter(w => !w.featured);
      featured.forEach((w, i) => {
        nodes.push({ ...base, id: w.id, label: w.label, role: 'planet', featured: true, radius: 0.82, orbit: 4.5 + i * 1.15, speed: 0.17 - i * 0.02, tex: 'gas', ring: i === 0, work: w.index });
      });
      regular.forEach((w, i) => {
        const tex = ['rock', 'ice', 'rock', 'ice', 'rock'][i % 5];
        nodes.push({ ...base, id: w.id, label: w.label, role: 'planet', radius: 0.46 + (i % 3) * 0.04, orbit: 6.8 + i * 0.7, speed: 0.1 - i * 0.006, tex, work: w.index });
      });
      // 沒指定軌道的（其他作品）排在最外層作品之外，作品數增加也不會互撞
      const outer = Math.max(...nodes.map(n => n.orbit || 0)) + 1.3;
      def.extras.forEach(extra => nodes.push({ ...base, orbit: outer, ...extra, parent: extra.parent === 'BIG' ? bigWork.id : extra.parent }));
    } else {
      nodes.push({ ...base, id: def.big.id, label: def.big.label, role: 'big', radius: def.bigRadius, tex: def.big.tex, ring: def.id === 'agents', vault: def.big.vault });
      def.planets.forEach(p => nodes.push({ ...base, ...p, role: 'planet' }));
    }
    // 起始角度用黃金角度錯開，避免小行星一開始擠在同一側
    nodes.filter(n => n.role !== 'big' && !n.parent).forEach((n, i) => { n.phase = n.phase ?? (i * 2.399963 + 0.6); });
    nodes.forEach(n => { if (n.vault) vaultOf[n.id] = n.vault; });
    return { id: def.id, name: def.name, hint: def.hint.replace('{count}', chineseNumber(works.length)), tone: def.tone, center: def.center, nodes };
  });
  return { galaxies, vaultOf, works };
}
