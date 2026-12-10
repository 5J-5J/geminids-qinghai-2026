'use strict';
(() => {
  const $ = (q, root = document) => root.querySelector(q);
  const $$ = (q, root = document) => [...root.querySelectorAll(q)];
  const DAYS = ['12', '13', '14', '15'];
  const PLAN_ID = 'geminids-qinghai-2026';
  const MAX_PHOTOS = 12;
  const MAX_BACKUP = 40 * 1024 * 1024;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const mapURL = s => `https://www.darkmap.cn/?latitude=${s.lat.toFixed(3)}&longitude=${s.lon.toFixed(3)}&zoom=11`;
  const emptyState = () => ({version:1, plan:PLAN_ID, days:Object.fromEntries(DAYS.map(d => [d, {hotel:'', site:'', notes:'', checks:[false,false,false,false], photos:[]}]))});
  let state = emptyState(), db, currentDay = DAYS.includes(location.hash.slice(5)) && location.hash.startsWith('#day-') ? location.hash.slice(5) : '12';
  let saveTimer, toastTimer, saveQueue = Promise.resolve(), lastSaveOK = false, importCandidate;
  const seed = $('#shared-record');
  const storageKey = seed?.dataset.record || 'personal';
  function toast(message) {
    $('#toast').textContent = message;
    $('#toast').classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 4500);
  }
  function status(message) { const el = $('.save-status'); if (el) el.textContent = message; }
  function validateState(raw) {
    if (!raw || raw.version !== 1 || raw.plan !== PLAN_ID || !raw.days) throw new Error('这不是本行程的有效记录备份');
    const clean = emptyState();
    for (const d of DAYS) {
      const item = raw.days[d];
      if (!item || !Array.isArray(item.checks) || item.checks.length !== 4 || !item.checks.every(v => typeof v === 'boolean') || !Array.isArray(item.photos) || item.photos.length > MAX_PHOTOS) throw new Error('记录格式不完整，请选择原始导出文件');
      for (const key of ['hotel','site','notes']) {
        if (typeof item[key] !== 'string' || item[key].length > (key === 'notes' ? 10000 : 300)) throw new Error('记录文字格式不正确或过长');
        clean.days[d][key] = item[key];
      }
      clean.days[d].checks = item.checks.slice();
      clean.days[d].photos = item.photos.map((photo, i) => {
        if (!photo || typeof photo.src !== 'string' || photo.src.length > 7 * 1024 * 1024 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(photo.src) || typeof photo.caption !== 'string' || photo.caption.length > 300) throw new Error('备份中的图片格式无效');
        const id = `${d}-${i}`;
        return {id, src:photo.src, caption:photo.caption};
      });
    }
    if (JSON.stringify(clean).length > MAX_BACKUP) throw new Error('备份超过 40MB，请减少图片');
    return clean;
  }
  function openDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('qinghai-geminids-fieldbook', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('records');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  function dbRead() {
    return new Promise((resolve, reject) => {
      const request = db.transaction('records').objectStore('records').get(storageKey);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    const snapshot = JSON.parse(JSON.stringify(state));
    saveQueue = saveQueue.then(() => new Promise((resolve, reject) => {
      if (!db) { reject(new Error('storage-unavailable')); return; }
      const tx = db.transaction('records', 'readwrite');
      tx.objectStore('records').put(snapshot, storageKey);
      tx.oncomplete = resolve;
      tx.onerror = tx.onabort = () => reject(tx.error);
    })).then(() => { lastSaveOK = true; status('已保存到本浏览器'); return true; }).catch(() => {
      lastSaveOK = false; status('未能本地保存 · 请导出备份'); return false;
    });
    return saveQueue;
  }
  function scheduleSave() { status('正在保存…'); clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 250); }
  function siteHTML(id) {
    const s = TRIP.sites[id];
    return `<a class="site" href="${mapURL(s)}" target="_blank" rel="noopener noreferrer" aria-label="${s.name}，SQM ${s.sqm.toFixed(2)}，打开天文通"><div><div class="site-name">${s.name}<span>${s.kind}</span></div><p>${s.detail}</p></div><div class="site-value"><b>${s.sqm.toFixed(2)}</b><small>SQM · 波特尔 ${s.bortle} ↗</small></div></a>`;
  }
  function dayHTML(day, print = false) {
    const d = TRIP.days[day], record = state.days[day];
    const aside = d.map ? `<button class="map-preview" data-map aria-label="放大贵德光污染地图截图"><img src="assets/maps/guide-darkmap.jpg" alt="天文通贵德周边光污染地图，北侧查询点 SQM 21.69" loading="lazy"><span class="map-overlay">天文通 · 光污染 2025 · 12.11 截图 <b>放大 ↗</b></span></button>` : `<div class="return-panel"><span class="eyebrow">${day === '14' ? 'RETURN BASE ≠ DARK SKY' : 'AIRPORT CHECKPOINTS'}</span><h4>${day === '14' ? '城镇用来休息，<br>暗空需要另找。' : '不再绕路，<br>带着作品回家。'}</h4><p>${day === '14' ? '平安与西宁的参考点均未达到本次主拍暗空目标。只有另行落实安全可达的暗区，才安排正式主拍。' : '如果昨夜例外留在贵德：00:30 收工、01:30 入睡、09:30 出发。默认住平安 / 西宁则约 11:00 出发。'}</p>${day === '15' ? '<div class="return-deadlines"><div><b>13:00 前</b><span>到达实际还车点 · 含验车与摆渡余量</span></div><div><b>14:00—14:30</b><span>到达航站楼 · 17 点多返京</span></div><div><b>2 份</b><span>独立素材备份 · 不在路上清卡</span></div></div>' : ''}</div>`;
    return `<div class="day-grid"><div class="day-intro"><div><h3>${d.title}</h3><p>${d.subtitle}</p></div><div class="weather">${d.weather}<span>${day === '15' ? '行程时刻是预算，非实际导航' : '日级预报 · 12.10 20:00 批次'}</span></div></div><article class="panel"><div class="panel-title"><h3>路线与节奏</h3><small>DEC ${day} / BEIJING TIME</small></div><div class="route"><div class="route-flow">${d.route.map(r => `<span>${r}</span>`).join('')}</div><p>${d.routeNote}</p></div><div class="timeline">${d.timeline.map(t => `<div class="time-row"><time>${t[0]}</time><div><h4>${t[1]}</h4><p>${t[2]}</p></div></div>`).join('')}</div><div class="night-slot"><div><b>${d.night}</b><span>${d.nightLabel}</span></div><p>${d.base}</p></div></article><article class="panel site-panel"><div class="panel-title"><h3>${d.sites.length ? '光污染与候选机位' : '返程倒计时'}</h3><small>${d.sites.length ? 'SQM · 越大越暗' : 'LEAVE ENOUGH TIME'}</small></div>${aside}<div class="site-list">${d.sites.map(siteHTML).join('')}</div>${d.sites.length ? '<div class="site-footer"><div class="mini-scale"><span>城镇亮光</span><span class="scale-line"></span><span>较暗天空</span></div>模型估值，非实测；候选坐标不是已验收机位。主拍优先 SQM ≥21.5。<br><a href="https://www.darkmap.cn/" target="_blank" rel="noopener noreferrer">打开天文通查询更多点位 ↗</a></div>' : ''}</article><div class="day-warning"><b>↳</b><p>${d.note}</p></div>${print ? '' : `<section class="fieldbook" aria-label="12月${day}日随行记录"><div class="field-head"><h3>随行记录</h3><span class="save-status" role="status">${lastSaveOK ? '已保存到本浏览器' : db ? '本浏览器自动保存 · 不上传' : '请导出备份以保留记录'}</span></div><div class="field-grid"><div class="field-form"><label>住宿 / 还车安排<input data-field="hotel" maxlength="300" placeholder="酒店、停车或还车点" value="${esc(record.hotel)}"></label><label>确认的机位<input data-field="site" maxlength="300" placeholder="位置、坐标或地图链接" value="${esc(record.site)}"></label><label class="full">当天备注<textarea data-field="notes" rows="3" maxlength="10000" placeholder="补充路线、天气变化、实拍参数或同行分工…">${esc(record.notes)}</textarea></label></div><div><div class="checklist">${d.checks.map((c,i) => `<label><input type="checkbox" data-check="${i}" ${record.checks[i] ? 'checked' : ''}><span>${c}</span></label>`).join('')}</div><label class="upload-label" for="day-upload">＋ 添加地图截图 / 现场照片<span>本地保存 · 自动压缩</span></label><input class="file-input" id="day-upload" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label="选择地图截图或现场照片"><p class="empty-gallery">每张 ≤10MB，每天最多 12 张。支持 JPG / PNG / WebP，可预览、写说明和删除。</p></div></div><div class="gallery">${galleryHTML(day)}</div></section>`}</div>`;
  }
  function galleryHTML(day) {
    return state.days[day].photos.map(p => `<div class="photo"><button class="photo-open" data-photo="${esc(p.id)}" aria-label="查看${esc(p.caption || '地图截图')}"><img src="${p.src}" alt="${esc(p.caption || '上传的地图截图或现场照片')}" loading="lazy"></button><button class="photo-remove" data-remove="${esc(p.id)}" aria-label="删除${esc(p.caption || '这张图片')}">×</button><input data-caption="${esc(p.id)}" value="${esc(p.caption)}" maxlength="300" placeholder="为图片添加说明" aria-label="图片说明"></div>`).join('');
  }
  function renderDay(day, updateHash = false) {
    currentDay = day;
    $$('.day-tabs button').forEach(b => { const active = b.dataset.day === day; b.setAttribute('aria-selected', active); b.tabIndex = active ? 0 : -1; });
    $('#day-panel').setAttribute('aria-labelledby', `tab-${day}`);
    $('#day-panel').innerHTML = dayHTML(day);
    if (window.EMBEDDED_MAP) $$('.map-preview img').forEach(img => { img.src = window.EMBEDDED_MAP; });
    if (updateHash) history.replaceState(null, '', `#day-${day}`);
  }
  function openImage(src, caption) {
    $('#large-image').src = src; $('#large-image').alt = caption;
    $('#large-caption').textContent = caption;
    $('#image-dialog').showModal();
  }
  function confirmAction(title, text) {
    $('#confirm-title').textContent = title; $('#confirm-text').textContent = text;
    const dialog = $('#confirm-dialog'); dialog.showModal();
    return new Promise(resolve => {
      const cleanup = result => { dialog.close(); $('#confirm-ok').onclick = null; $('#confirm-cancel').onclick = null; dialog.removeEventListener('cancel', cancel); resolve(result); };
      const cancel = event => { event.preventDefault(); cleanup(false); };
      $('#confirm-ok').onclick = () => cleanup(true);
      $('#confirm-cancel').onclick = () => cleanup(false);
      dialog.addEventListener('cancel', cancel);
    });
  }
  function toDataURL(blob) {
    return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob); });
  }
  async function compressImage(file) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('只支持 JPG、PNG、WebP 图片');
    if (file.size > 10 * 1024 * 1024) throw new Error('单张图片不能超过 10MB');
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const ratio = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas'); canvas.width = Math.round(img.naturalWidth * ratio); canvas.height = Math.round(img.naturalHeight * ratio);
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(img,0,0,canvas.width,canvas.height);
      return canvas.toDataURL('image/jpeg', .86);
    } finally { URL.revokeObjectURL(url); }
  }
  function download(content, type, name) {
    const url = URL.createObjectURL(new Blob([content], {type}));
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  async function exportHTML() {
    const button = $('#export-html'); button.disabled = true; const before = button.innerHTML; button.textContent = '正在打包手册与图片…';
    try {
      let html;
      if ($('#bundled-source')) {
        html = $('#bundled-source').textContent;
      } else {
        const paths = ['index.html','styles.css','data.js','app.js','assets/maps/guide-darkmap.jpg'];
        const responses = await Promise.all(paths.map(p => fetch(new URL(p, location.href))));
        if (responses.some(r => !r.ok)) throw new Error('页面文件读取失败，请联网后重试');
        const [template, css, data, app, map] = await Promise.all(responses.map((r,i) => i === 4 ? r.blob().then(toDataURL) : r.text()));
        html = template.replace('<link rel="stylesheet" href="styles.css">', () => `<style>${css}</style>`)
          .replace('<script src="data.js" defer></script>', () => `<script>${data.replace(/<\/script/gi,'<\\/script')}</script>`)
          .replace('<script src="app.js" defer></script>', '')
          .replace('</body>', () => `<script>window.EMBEDDED_MAP=${JSON.stringify(map)};</script><script>${app.replace(/<\/script/gi,'<\\/script')}</script></body>`);
        html = html.replace('href="青海双子座流星雨拍摄计划_2026-12-12至15.md"', 'href="https://github.com/5J-5J/geminids-qinghai-2026/blob/main/青海双子座流星雨拍摄计划_2026-12-12至15.md"');
      }
      // Keep a pristine template so an offline copy can be exported again without nested snapshots.
      const json = value => JSON.stringify(value).replace(/</g,'\\u003c');
      const id = `shared-${Date.now()}`;
      const bundle = `<script id="shared-record" type="application/json" data-record="${id}">${json(state)}</script><script id="bundled-source" type="application/json">${json(html)}</script>`;
      html = html.replace('<body>', () => `<body>${bundle}`);
      download(html, 'text/html;charset=utf-8', '青海流星计划-离线手册.html'); toast('离线手册已生成，包含当前四天记录与图片');
    } catch (error) { toast(error.message || '导出失败，请先导出 JSON 备份'); }
    finally { button.disabled = false; button.innerHTML = before; }
  }
  function preparePrint() {
    if ($('#print-all-days')) return;
    const section = document.createElement('section'); section.id = 'print-all-days';
    section.innerHTML = DAYS.map(d => `<article class="print-day"><h2 class="print-date">2026 年 12 月 ${d} 日 · 青海双子座流星计划</h2>${dayHTML(d,true)}${state.days[d].notes ? `<p class="footnote">当天备注：${esc(state.days[d].notes)}</p>` : ''}</article>`).join('');
    $('#itinerary').after(section);
    if (window.EMBEDDED_MAP) $$('.map-preview img', section).forEach(img => { img.src = window.EMBEDDED_MAP; });
  }
  async function init() {
    let seedState;
    try { if (seed) seedState = validateState(JSON.parse(seed.textContent)); } catch { toast('分享文件中的记录无效，已载入空白记录'); }
    try { db = await openDB(); const stored = await dbRead(); state = stored ? validateState(stored) : seedState || emptyState(); lastSaveOK = Boolean(stored); }
    catch { state = seedState || emptyState(); db = null; toast('本地存储不可用；填写后请导出备份'); }
    // Export templates are text, never evaluated. Parse the embedded JSON string only once.
    const bundled = $('#bundled-source');
    if (bundled) { try { bundled.textContent = JSON.parse(bundled.textContent); } catch { bundled.remove(); } }
    renderDay(currentDay);
    $('#plan-options').innerHTML = TRIP.plans.map(p => `<details class="plan-option" ${p.id === 'C' ? 'open' : ''}><summary><span class="plan-letter">${p.id}</span><b>${p.title}</b><small>${p.label}</small></summary><p>${p.text}</p></details>`).join('');
    $$('.day-tabs button').forEach(button => {
      button.addEventListener('click', () => renderDay(button.dataset.day,true));
      button.addEventListener('keydown', e => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
        e.preventDefault(); const i = DAYS.indexOf(currentDay);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? 3 : (i + (e.key === 'ArrowRight' ? 1 : 3)) % 4;
        renderDay(DAYS[next],true); $(`#tab-${DAYS[next]}`).focus();
      });
    });
    window.addEventListener('hashchange', () => { const day = location.hash.slice(5); if (location.hash.startsWith('#day-') && DAYS.includes(day)) renderDay(day); });
    $('#day-panel').addEventListener('input', event => {
      const el = event.target, record = state.days[currentDay];
      if (el.dataset.field) record[el.dataset.field] = el.value;
      else if (el.dataset.check !== undefined) record.checks[Number(el.dataset.check)] = el.checked;
      else if (el.dataset.caption) { const photo = record.photos.find(p => p.id === el.dataset.caption); if (photo) photo.caption = el.value; }
      else return;
      scheduleSave();
    });
    $('#day-panel').addEventListener('change', async event => {
      if (event.target.id !== 'day-upload') return;
      const input = event.target, day = currentDay, files = [...input.files];
      if (!files.length) return;
      if (state.days[day].photos.length + files.length > MAX_PHOTOS) { toast('每天最多 12 张图片，请先删除一些'); input.value = ''; return; }
      input.disabled = true; status('正在处理图片…');
      let added = 0;
      for (const file of files) {
        try {
          const src = await compressImage(file);
          if (JSON.stringify(state).length + src.length > MAX_BACKUP) throw new Error('记录已接近 40MB，请减少图片');
          state.days[day].photos.push({id:`p-${Date.now()}-${Math.random().toString(36).slice(2,8)}`,src,caption:file.name.slice(0,300)}); added++;
        } catch (error) { toast(`${file.name}：${error.message || '图片读取失败'}`); }
      }
      input.value = ''; input.disabled = false;
      if (currentDay === day) $('.gallery').innerHTML = galleryHTML(day);
      const saved = await saveNow();
      if (added) toast(`已添加 ${added} 张图片${saved ? '并保存' : '，请立即导出备份'}`);
    });
    $('#day-panel').addEventListener('click', async event => {
      const map = event.target.closest('[data-map]');
      if (map) { openImage(window.EMBEDDED_MAP || 'assets/maps/guide-darkmap.jpg','天文通「光污染·2025」· 贵德北侧查询点 SQM 21.69 · 2026-12-11 截图 · 非实时地图'); return; }
      const open = event.target.closest('[data-photo]'), remove = event.target.closest('[data-remove]');
      const day = currentDay;
      if (open) { const p = state.days[day].photos.find(p => p.id === open.dataset.photo); if (p) openImage(p.src,p.caption || '地图截图 / 现场照片'); }
      if (remove && await confirmAction('删除这张图片？','图片及其说明将从本浏览器的当天记录中删除。')) {
        state.days[day].photos = state.days[day].photos.filter(p => p.id !== remove.dataset.remove);
        if (currentDay === day) $('.gallery').innerHTML = galleryHTML(day);
        await saveNow(); toast('图片已删除');
      }
    });
    $$('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
    $('#open-tools').addEventListener('click', () => $('#tools-dialog').showModal());
    $('#export-json').addEventListener('click', () => { download(JSON.stringify(state,null,2), 'application/json', '青海流星计划-记录备份.json'); toast('记录备份已生成，包含四天记录和图片'); });
    $('#export-html').addEventListener('click', exportHTML);
    $('#import-json').addEventListener('change', async event => {
      const input = event.target, file = input.files[0]; if (!file) return;
      try {
        if (file.size > MAX_BACKUP) throw new Error('备份文件超过 40MB');
        importCandidate = validateState(JSON.parse(await file.text()));
        if (await confirmAction('替换当前四天记录？','将导入备份中的备注、勾选与图片，并替换本浏览器当前记录。建议先取消并导出当前备份。')) {
          state = importCandidate; const saved = await saveNow(); renderDay(currentDay);
          toast(saved ? '四天记录已导入并保存' : '记录已导入，但本地保存失败，请保留原备份');
        }
      } catch (error) { toast(error instanceof SyntaxError ? '无法读取 JSON，请选择原始导出文件' : error.message); }
      finally { input.value = ''; importCandidate = undefined; }
    });
    $('#record-hours').addEventListener('input', event => { const h = Number(event.target.value); $('#hours-label').value = `${h} 小时`; $('#storage-value').textContent = (h * 85.5).toLocaleString('zh-CN',{maximumFractionDigits:1}); });
    $('#print-plan').addEventListener('click', () => window.print());
    window.addEventListener('beforeprint', preparePrint);
    window.addEventListener('afterprint', () => $('#print-all-days')?.remove());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && saveTimer) saveNow(); });
  }
  init().catch(() => toast('页面加载遇到问题，请刷新后重试；已有本地记录不会被清除'));
})();
