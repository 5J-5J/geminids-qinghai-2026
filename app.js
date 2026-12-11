'use strict';
(() => {
  const $ = (q, root = document) => root.querySelector(q);
  const $$ = (q, root = document) => [...root.querySelectorAll(q)];
  const DAYS = ['12', '13', '14', '15'];
  const PLAN_ID = 'geminids-qinghai-2026';
  const CHECKLIST_REVISION = '2026-12-12-routes';
  const selected = () => TRIP.plans.find(p=>p.id===state.activePlan) || TRIP.plans[0];
  const asset = path => window.EMBEDDED_MAPS?.[path] || path;
  const OVERVIEW = 'assets/maps/四线合一_双子座流星雨交通与机位总图.svg';
  const MAX_PHOTOS = 12;
  const MAX_BACKUP = 40 * 1024 * 1024;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const mapURL = s => `https://www.darkmap.cn/?latitude=${s.lat.toFixed(3)}&longitude=${s.lon.toFixed(3)}&zoom=11`;
  const emptyState = () => ({version:1, plan:PLAN_ID, activePlan:'north', checklistRevision:CHECKLIST_REVISION, days:Object.fromEntries(DAYS.map(d => [d, {hotel:'', site:'', notes:'', checks:[false,false,false,false], photos:[]}]))});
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
    if (TRIP.plans.some(p=>p.id===raw.activePlan)) clean.activePlan=raw.activePlan;
    for (const d of DAYS) {
      const item = raw.days[d];
      if (!item || !Array.isArray(item.checks) || item.checks.length !== 4 || !item.checks.every(v => typeof v === 'boolean') || !Array.isArray(item.photos) || item.photos.length > MAX_PHOTOS) throw new Error('记录格式不完整，请选择原始导出文件');
      for (const key of ['hotel','site','notes']) {
        if (typeof item[key] !== 'string' || item[key].length > (key === 'notes' ? 10000 : 300)) throw new Error('记录文字格式不正确或过长');
        clean.days[d][key] = item[key];
      }
      clean.days[d].checks = raw.checklistRevision === CHECKLIST_REVISION ? item.checks.slice() : [false,false,false,false];
      clean.days[d].planChecks = {};
      if (raw.checklistRevision===CHECKLIST_REVISION) for (const p of TRIP.plans) {
        const mask=item.planChecks?.[p.id];
        if(Array.isArray(mask) && mask.length===4 && mask.every(v=>typeof v==='boolean')) clean.days[d].planChecks[p.id]=mask.slice();
      }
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
  const ext = (label,url) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
  function renderPlan() {
    const p=selected();
    $('#plan-picker').innerHTML=TRIP.plans.map((v,i)=>`<button type="button" data-plan="${v.id}" aria-pressed="${v.id===p.id}"><strong>${i+1} · ${esc(v.name)}</strong><small>${esc(v.tag.split('｜')[1])}</small></button>`).join('');
    $('#which-plan').textContent=p.title;
    $$('.day-tabs button').forEach((b,i)=>b.querySelector('.day-name').textContent=p.days[i].tab);
    const captions=['全程交通图','当地公路路线','光污染点位图','贵德天文通原图'];
    const maps=p.images.map((path,i)=>`<figure><button class="map-thumb" type="button" data-map-path="${esc(path)}" aria-label="放大${esc(p.name+captions[i])}"><img src="${esc(asset(path))}" alt="${esc(p.name+captions[i])}" loading="eager"></button><figcaption>${captions[i]} · 点图放大</figcaption></figure>`).join('');
    $('#plan-brief').innerHTML=`<div class="plan-facts"><h3>${esc(p.title)}</h3><p>${esc(p.summary)}</p><dl>${[['天气',p.reason],['取舍',p.cost],['出发条件',p.gate],['15 日返京',p.ret]].map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div><div class="map-head"><h3>路线与光污染</h3><span>${esc(p.transfer)}</span></div><div class="atlas">${maps}</div><p class="map-foot">${esc(p.local)} 暗区图标的是查询坐标，停车和夜间准入须白天确认。</p><div class="action-links">${ext('查实际驾车路线',p.mapURL)}${ext('查县站天气',p.nmc)}${ext('查机位云量',p.cloudSource)}</div>`;
  }
  function siteHTML(id){
    const s=TRIP.sites[id];
    return `<div class="site"><div><b>${esc(s.name)}</b><p>${s.lat.toFixed(3)}°N, ${s.lon.toFixed(3)}°E · ${ext('天文通',mapURL(s))} · ${ext('读数来源',s.src)}</p></div><div class="site-value"><b>${s.sqm.toFixed(2)}</b><small>SQM · 波特尔 ${s.bortle}</small></div></div>`;
  }
  function dayHTML(day,print=false){
    const p=selected(),d=p.days[DAYS.indexOf(day)],record=state.days[day];
    return `<div class="day-grid"><div class="day-intro"><div><h3>${esc(d.title)}</h3><p>${esc(d.base)} · ${esc(d.night)}</p></div><div class="weather">${esc(d.weather)}<span>北京时间 · 12 月 ${day} 日</span></div></div><article class="panel"><div class="panel-title"><h3>路线与时间</h3></div><div class="route"><div class="route-flow">${d.route.map(r=>`<span>${esc(r)}</span>`).join('')}</div></div><div class="timeline">${d.timeline.map(t=>`<div class="time-row"><time>${esc(t[0])}</time><div><h4>${esc(t[1])}</h4><p>${esc(t[2])}</p></div></div>`).join('')}</div></article><article class="panel site-panel"><div class="panel-title"><h3>${day==='15'?'返京安排':'暗空参考点'}</h3><small>${day==='15'?'周二当天抵达':'SQM 越大越暗'}</small></div>${day==='15'?`<div class="return-panel"><p>${esc(p.ret)}</p></div>`:`<div class="site-list">${p.points.map(siteHTML).join('')}</div><p class="site-footer">地图模型值，非现场实测。${p.id==='local'?'天文通「光污染·2025」。':'Clear Outside 点位估值；天文通供交叉查看，两套模型可能不同。'}</p>`}</article><div class="day-warning"><b>↳</b><p>${esc(d.note)}</p></div>${print ? '' : `<section class="fieldbook" aria-label="12月${day}日随行记录"><div class="field-head"><h3>当天记录</h3><span class="save-status" role="status">${lastSaveOK ? '已保存到本浏览器' : db ? '本浏览器自动保存 · 不上传' : '请导出备份以保留记录'}</span></div><div class="field-grid"><div class="field-form"><label>住宿 / 还车安排<input data-field="hotel" maxlength="300" placeholder="酒店、停车或还车点" value="${esc(record.hotel)}"></label><label>确认的机位<input data-field="site" maxlength="300" placeholder="位置、坐标或地图链接" value="${esc(record.site)}"></label><label class="full">当天备注<textarea data-field="notes" rows="3" maxlength="10000" placeholder="按日期保存，切换方案仍可查看；清单按方案独立勾选">${esc(record.notes)}</textarea></label></div><div><div class="checklist">${d.checks.map((c,i) => `<label><input type="checkbox" data-check="${i}" ${record.planChecks?.[p.id]?.[i] ? 'checked' : ''}><span>${c}</span></label>`).join('')}</div><label class="upload-label" for="day-upload">＋ 添加地图截图 / 现场照片<span>本地保存 · 自动压缩</span></label><input class="file-input" id="day-upload" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label="选择地图截图或现场照片"><p class="empty-gallery">每张 ≤10MB，每天最多 12 张。支持 JPG / PNG / WebP，可预览、写说明和删除。</p></div></div><div class="gallery">${galleryHTML(day)}</div></section>`}</div>`;
  }
  function galleryHTML(day) {
    return state.days[day].photos.map(p => `<div class="photo"><button class="photo-open" data-photo="${esc(p.id)}" aria-label="查看${esc(p.caption || '地图截图')}"><img src="${p.src}" alt="${esc(p.caption || '上传的地图截图或现场照片')}" loading="lazy"></button><button class="photo-remove" data-remove="${esc(p.id)}" aria-label="删除${esc(p.caption || '这张图片')}">×</button><input data-caption="${esc(p.id)}" value="${esc(p.caption)}" maxlength="300" placeholder="为图片添加说明" aria-label="图片说明"></div>`).join('');
  }
  function renderDay(day, updateHash = false) {
    currentDay = day;
    $$('.day-tabs button').forEach(b => { const active = b.dataset.day === day; b.setAttribute('aria-selected', active); b.tabIndex = active ? 0 : -1; });
    $('#day-panel').setAttribute('aria-labelledby', `tab-${day}`);
    $('#day-panel').innerHTML = dayHTML(day);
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
        const imgPaths=[OVERVIEW,'windy.html',...TRIP.plans.flatMap(p=>p.images)];
        const paths=['index.html','styles.css','data.js','app.js',...imgPaths];
        const responses=await Promise.all(paths.map(p=>fetch(new URL(p,location.href))));
        if(responses.some(r=>!r.ok)) throw new Error('文件读取失败，请联网后重试');
        const [template,css,data,app,...pictures]=await Promise.all(responses.map((r,i)=>i<4?r.text():r.blob().then(toDataURL)));
        const maps=Object.fromEntries(imgPaths.map((path,i)=>[path,pictures[i]]));
        html = template.replace('<link rel="stylesheet" href="styles.css">', () => `<style>${css}</style>`)
          .replace('<script src="data.js" defer></script>', () => `<script>${data.replace(/<\/script/gi,'<\\/script')}</script>`)
          .replace('  <script src="app.js" defer></script>', '')
          .replace('</body>', () => `<script>window.EMBEDDED_MAPS=${JSON.stringify(maps)};</script><script>${app.replace(/<\/script/gi,'<\\/script')}</script></body>`);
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
    section.innerHTML = DAYS.map(d => `<article class="print-day"><h2 class="print-date">2026 年 12 月 ${d} 日 · ${esc(selected().title)}</h2>${dayHTML(d,true)}${state.days[d].notes ? `<p class="footnote">当天备注：${esc(state.days[d].notes)}</p>` : ''}</article>`).join('');
    $('#itinerary').after(section);
  }
  async function init() {
    let seedState;
    try { if (seed) seedState = validateState(JSON.parse(seed.textContent)); } catch { toast('分享文件中的记录无效，已载入空白记录'); }
    try { db = await openDB(); const stored = await dbRead(); state = stored ? validateState(stored) : seedState || emptyState(); lastSaveOK = Boolean(stored); if (stored && stored.checklistRevision !== CHECKLIST_REVISION) toast('行程已更新，清单请重新核对；备注和图片已保留'); }
    catch { state = seedState || emptyState(); db = null; toast('本地存储不可用；填写后请导出备份'); }
    // Export templates are text, never evaluated. Parse the embedded JSON string only once.
    const bundled = $('#bundled-source');
    if (bundled) { try { bundled.textContent = JSON.parse(bundled.textContent); } catch { bundled.remove(); } }
    const requested=new URLSearchParams(location.search).get('plan');
    if(TRIP.plans.some(p=>p.id===requested)) state.activePlan=requested;
    if (window.EMBEDDED_MAPS?.[OVERVIEW]) {
      // Opening a data: URL in a new tab is blocked in some browsers; a local SVG blob stays zoomable offline.
      const bytes=Uint8Array.from(atob(window.EMBEDDED_MAPS[OVERVIEW].split(',')[1]), c=>c.charCodeAt(0));
      $('#atlas-vector').href=URL.createObjectURL(new Blob([bytes],{type:'image/svg+xml'}));
      $$('.atlas-online').forEach(a=>a.hidden=true);
    }
    const windySupplement=window.EMBEDDED_MAPS?.['windy.html'];
    if (windySupplement) {
      const bytes=Uint8Array.from(atob(windySupplement.split(',')[1]),c=>c.charCodeAt(0));
      $('#windy-picks').href=URL.createObjectURL(new Blob([bytes],{type:'text/html;charset=utf-8'}));
    }
    renderPlan(); renderDay(currentDay);
    $('#plan-picker').addEventListener('click',e=>{
      const b=e.target.closest('[data-plan]');if(!b || b.dataset.plan===selected().id)return;
      state.activePlan=b.dataset.plan;renderPlan();renderDay(currentDay);saveNow();
      if(location.protocol!=='file:'){const url=new URL(location.href);url.searchParams.set('plan',state.activePlan);history.replaceState(null,'',url);}
    });
    $('#plan-brief').addEventListener('click',e=>{
      const b=e.target.closest('[data-map-path]');if(b)openImage(asset(b.dataset.mapPath),b.querySelector('img').alt);
    });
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
      else if (el.dataset.check !== undefined) { record.planChecks ||= {}; record.planChecks[selected().id] ||= [false,false,false,false]; record.planChecks[selected().id][Number(el.dataset.check)] = el.checked; }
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
          state = importCandidate; const saved = await saveNow(); renderPlan(); renderDay(currentDay);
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
