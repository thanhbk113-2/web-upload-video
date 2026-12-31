// Module rời: Trình tự chỉnh Banner CTA kêu gọi + Ngón tay click động (Safe Zone 9:16)
// Đồng bộ trực tiếp với popup Lên lịch FB Reels & tab Tải lên theo từng thư mục qua localStorage ('cloudvideo_fb_cta_by_folder_v1').
(function () {
  'use strict';

  const CTA_PREF_KEY = 'cloudvideo_fb_cta_settings_v1';
  const CTA_FOLDER_PREF_KEY = 'cloudvideo_fb_cta_by_folder_v1';
  const FOLDER_TEMPLATE_PREF_KEY = 'cloudvideo_fb_spintax_by_folder_v1';
  const FOLDER_LINK_PREF_KEY = 'cloudvideo_fb_link_by_folder_v1';
  const DEFAULT_HAND_ID = '1798231067826_uhwfv7';
  const DEFAULT_TEXT = 'Đừng vội lướt qua! Xem link dưới bình luận nha!';

  const PRESETS = {
    edge: { label: 'Sát mép video', posY: 315, handX: 165, handOffsetY: 60 },
    low: { label: 'Thấp hơn 1 chút', posY: 380, handX: 165, handOffsetY: 60 },
    mid: { label: 'Lên cao nhẹ', posY: 255, handX: 165, handOffsetY: 60 }
  };

  const COLORS = [
    ['ea580c', 'Cam'],
    ['dc2626', 'Đỏ'],
    ['7c3aed', 'Tím'],
    ['0f172a', 'Đen']
  ];

  let modalEl = null;
  let triggerBtnEl = null;
  let currentPreviewVideo = null; // { id, url, thumb, name, folderId, folderName }
  let activeFolderId = 'all';
  let activeFolderName = '';
  let videoObserver = null;
  let lastSyncedHash = '';
  let pushTimer = null;
  let syncInFlight = null;

  function readStringMap(key) {
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : {};
      if (!parsed || typeof parsed !== 'object') return {};
      const out = {};
      for (const [k, v] of Object.entries(parsed)) {
        const kk = String(k || '').trim();
        const vv = String(v || '').trim();
        if (kk && kk !== 'all' && vv) out[kk] = vv;
      }
      return out;
    } catch {
      return {};
    }
  }

  function sortObjKeys(obj) {
    const out = {};
    for (const k of Object.keys(obj || {}).sort()) out[k] = obj[k];
    return out;
  }

  function readLocalStateBundle() {
    let defaultObj = null;
    try {
      const parsed = JSON.parse(localStorage.getItem(CTA_PREF_KEY) || 'null');
      if (parsed && typeof parsed === 'object') defaultObj = normalizeSettings(parsed);
    } catch {}
    const rawMap = readFolderMap();
    const byFolder = {};
    for (const [k, v] of Object.entries(rawMap)) {
      if (k && k !== 'all' && v && typeof v === 'object') {
        byFolder[k] = normalizeSettings(v, defaultObj || undefined);
      }
    }
    return {
      default: defaultObj,
      byFolder,
      spintaxByFolder: readStringMap(FOLDER_TEMPLATE_PREF_KEY),
      linkByFolder: readStringMap(FOLDER_LINK_PREF_KEY)
    };
  }

  function computeStateHash(bundle) {
    return JSON.stringify({
      default: bundle?.default || null,
      byFolder: sortObjKeys(bundle?.byFolder),
      spintaxByFolder: sortObjKeys(bundle?.spintaxByFolder),
      linkByFolder: sortObjKeys(bundle?.linkByFolder)
    });
  }

  async function doPushToCloud() {
    const bundle = readLocalStateBundle();
    const hash = computeStateHash(bundle);
    if (hash === lastSyncedHash) return { ok: true, skipped: true };
    try {
      const res = await fetch('/api/cloudinary?action=save_cta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bundle)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: data.error || `HTTP ${res.status}` };
      lastSyncedHash = hash;
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Lỗi mạng khi đồng bộ Banner CTA.' };
    }
  }

  function pushToCloud({ immediate = false } = {}) {
    if (pushTimer) {
      clearTimeout(pushTimer);
      pushTimer = null;
    }
    if (immediate) return doPushToCloud();
    pushTimer = setTimeout(() => {
      pushTimer = null;
      doPushToCloud();
    }, 1200);
    return Promise.resolve({ ok: true, queued: true });
  }

  async function syncFromCloud() {
    if (syncInFlight) return syncInFlight;
    syncInFlight = (async () => {
      try {
        const res = await fetch('/api/cloudinary?action=get_cta', { cache: 'no-store' });
        if (!res.ok) return { ok: false };
        const data = await res.json().catch(() => ({}));
        const cloudDefault = data?.default && typeof data.default === 'object' ? normalizeSettings(data.default) : null;
        const cloudMap = data?.byFolder && typeof data.byFolder === 'object' ? data.byFolder : {};
        const cloudSpintax = data?.spintaxByFolder && typeof data.spintaxByFolder === 'object' ? data.spintaxByFolder : {};
        const cloudLinks = data?.linkByFolder && typeof data.linkByFolder === 'object' ? data.linkByFolder : {};
        const hasFolderPrefs = Boolean(data?.hasFolderPrefs);
        const hasCloudData = Boolean(
          cloudDefault ||
          Object.keys(cloudMap).length > 0 ||
          Object.keys(cloudSpintax).length > 0 ||
          Object.keys(cloudLinks).length > 0 ||
          hasFolderPrefs
        );
        if (!hasCloudData) {
          const localBundle = readLocalStateBundle();
          const hasLocalData = Boolean(
            localBundle.default ||
            Object.keys(localBundle.byFolder).length > 0 ||
            Object.keys(localBundle.spintaxByFolder).length > 0 ||
            Object.keys(localBundle.linkByFolder).length > 0
          );
          if (hasLocalData) {
            await doPushToCloud();
          }
          return { ok: true, empty: !hasLocalData, migrated: hasLocalData };
        }

        if (cloudDefault) {
          localStorage.setItem(CTA_PREF_KEY, JSON.stringify({
            ...cloudDefault,
            handY: Math.round(cloudDefault.posY + cloudDefault.handOffsetY)
          }));
        }
        const mergedMap = { ...readFolderMap() };
        for (const [fid, val] of Object.entries(cloudMap)) {
          if (fid && fid !== 'all' && val && typeof val === 'object') {
            const norm = normalizeSettings(val, cloudDefault || undefined);
            mergedMap[fid] = { ...norm, handY: Math.round(norm.posY + norm.handOffsetY) };
          }
        }
        localStorage.setItem(CTA_FOLDER_PREF_KEY, JSON.stringify(mergedMap));

        if (hasFolderPrefs) {
          localStorage.setItem(FOLDER_TEMPLATE_PREF_KEY, JSON.stringify(cloudSpintax));
          localStorage.setItem(FOLDER_LINK_PREF_KEY, JSON.stringify(cloudLinks));
          lastSyncedHash = computeStateHash(readLocalStateBundle());
        } else {
          const localSpintax = readStringMap(FOLDER_TEMPLATE_PREF_KEY);
          const localLinks = readStringMap(FOLDER_LINK_PREF_KEY);
          if (Object.keys(cloudSpintax).length > 0) {
            localStorage.setItem(FOLDER_TEMPLATE_PREF_KEY, JSON.stringify({ ...localSpintax, ...cloudSpintax }));
          }
          if (Object.keys(cloudLinks).length > 0) {
            localStorage.setItem(FOLDER_LINK_PREF_KEY, JSON.stringify({ ...localLinks, ...cloudLinks }));
          }
          lastSyncedHash = '';
          if (Object.keys(localSpintax).length > 0 || Object.keys(localLinks).length > 0) {
            await doPushToCloud();
          }
        }
        refreshTriggerDot();
        if (modalEl && !modalEl.classList.contains('hidden') && typeof modalEl._reloadDraft === 'function') {
          modalEl._reloadDraft();
        }
        window.dispatchEvent(new CustomEvent('cloudvideo:cta-updated', { detail: { folderId: 'all', fromCloud: true } }));
        return { ok: true };
      } catch {
        return { ok: false };
      } finally {
        syncInFlight = null;
      }
    })();
    return syncInFlight;
  }

  function resolveCurrentRouteFolder() {
    try {
      const f = window.CloudVideoRoute?.read?.().folder;
      return f && f !== 'all' ? String(f).trim() : 'all';
    } catch {
      return 'all';
    }
  }

  function normalizeSettings(raw, fallback) {
    const p = raw && typeof raw === 'object' ? raw : {};
    const fb = fallback && typeof fallback === 'object' ? fallback : {};
    const posY = Number.isFinite(Number(p.posY)) ? Math.round(Number(p.posY)) : (Number.isFinite(Number(fb.posY)) ? Math.round(Number(fb.posY)) : 315);
    const handX = Number.isFinite(Number(p.handX)) ? Math.round(Number(p.handX)) : (Number.isFinite(Number(fb.handX)) ? Math.round(Number(fb.handX)) : 165);
    const handOffsetY = Number.isFinite(Number(p.handOffsetY))
      ? Math.round(Number(p.handOffsetY))
      : (Number.isFinite(Number(p.handY))
        ? Math.round(Number(p.handY)) - posY
        : (Number.isFinite(Number(fb.handOffsetY)) ? Math.round(Number(fb.handOffsetY)) : 60));
    const handWidth = Number.isFinite(Number(p.handWidth)) ? Math.round(Number(p.handWidth)) : (Number.isFinite(Number(fb.handWidth)) ? Math.round(Number(fb.handWidth)) : 105);
    const handAngle = Number.isFinite(Number(p.handAngle))
      ? Math.max(-180, Math.min(180, Math.round(Number(p.handAngle))))
      : (Number.isFinite(Number(fb.handAngle)) ? Math.max(-180, Math.min(180, Math.round(Number(fb.handAngle)))) : 0);
    const handFlipX = typeof p.handFlipX === 'boolean' ? p.handFlipX : Boolean(fb.handFlipX);
    const rawColor = String(p.bgColor || fb.bgColor || 'ea580c').replace(/^#/, '').toLowerCase();
    const bgColor = /^[0-9a-f]{6}$/.test(rawColor) ? rawColor : 'ea580c';
    const rawText = typeof p.text === 'string' ? p.text.replace(/\s+/g, ' ').trim() : '';
    return {
      enabled: Boolean(p.enabled),
      text: rawText || DEFAULT_TEXT,
      bgColor,
      showHand: typeof p.showHand === 'boolean' ? p.showHand : (fb.showHand !== false),
      handPublicId: String(p.handPublicId || fb.handPublicId || DEFAULT_HAND_ID).trim() || DEFAULT_HAND_ID,
      preset: PRESETS[p.preset] ? p.preset : (p.preset === 'custom' ? 'custom' : (PRESETS[fb.preset] ? fb.preset : 'edge')),
      posY,
      handX,
      handOffsetY,
      handWidth,
      handAngle,
      handFlipX
    };
  }

  function readFolderMap() {
    try {
      const raw = localStorage.getItem(CTA_FOLDER_PREF_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function loadSettings(folderId) {
    let globalObj = {};
    try { globalObj = JSON.parse(localStorage.getItem(CTA_PREF_KEY) || '{}'); } catch {}
    const globalNorm = normalizeSettings(globalObj);
    const fid = folderId && folderId !== 'all' ? String(folderId).trim() : '';
    if (!fid) return globalNorm;
    const map = readFolderMap();
    if (Object.prototype.hasOwnProperty.call(map, fid)) {
      return normalizeSettings(map[fid], globalNorm);
    }
    return { ...globalNorm, enabled: false, text: DEFAULT_TEXT };
  }

  function saveSettings(s, folderId) {
    const clean = normalizeSettings(s);
    const payload = {
      ...clean,
      handY: Math.round(Number(clean.posY) + Number(clean.handOffsetY))
    };
    const fid = folderId && folderId !== 'all' ? String(folderId).trim() : '';
    try {
      if (fid) {
        const map = readFolderMap();
        map[fid] = payload;
        localStorage.setItem(CTA_FOLDER_PREF_KEY, JSON.stringify(map));
      } else {
        localStorage.setItem(CTA_PREF_KEY, JSON.stringify(payload));
      }
    } catch {}
    window.dispatchEvent(new CustomEvent('cloudvideo:cta-updated', { detail: { folderId: fid || 'all', settings: payload, fromStudio: true } }));
    updateTriggerDot(Boolean(loadSettings(resolveCurrentRouteFolder()).enabled));
    return payload;
  }

  function updateTriggerDot(active) {
    if (!triggerBtnEl) return;
    const dot = triggerBtnEl.querySelector('.cta-active-dot');
    if (dot) dot.classList.toggle('hidden', !active);
  }

  function getHandPreviewUrl(publicId) {
    // Lấy URL preview GIF trực tiếp từ Cloudinary nếu có config cloudName trên DOM/API, fallback SVG bàn tay trắng
    const clean = String(publicId || DEFAULT_HAND_ID).trim().replace(/\.(gif|png|webp|mp4)$/i, '');
    return `https://res.cloudinary.com/deeesqyam/image/upload/${clean}.gif`;
  }

  function updatePreview(state) {
    if (!modalEl) return;
    const frame = modalEl.querySelector('#ctaPrevFrame');
    const bar = modalEl.querySelector('#ctaPrevBar');
    const hand = modalEl.querySelector('#ctaPrevHand');
    const frameW = (frame && frame.clientWidth) ? frame.clientWidth : 270;
    const scale = frameW / 1080; // tự co giãn theo kích thước khung thực tế (mobile 180px / desktop 270px)

    if (bar) {
      const txt = state.text || DEFAULT_TEXT;
      bar.textContent = txt;
      bar.style.backgroundColor = `#${state.bgColor}`;
      bar.style.top = `calc(50% + ${(state.posY * scale).toFixed(1)}px)`;
      bar.style.maxWidth = `${Math.round(frameW * 0.80)}px`;
      // Mô phỏng Cloudinary c_fit,w_860: câu dài tự thu nhỏ chữ để hiện đủ, không cắt "..."
      const baseFont = txt.length > 52 ? 26 : (txt.length > 38 ? 29 : 32);
      bar.style.fontSize = `${Math.max(6.2, baseFont * scale).toFixed(1)}px`;
      bar.classList.toggle('opacity-30', !state.enabled);
    }

    if (hand) {
      const handY = state.posY + state.handOffsetY;
      const wPx = Math.max(16, state.handWidth * scale);
      hand.style.width = `${wPx.toFixed(1)}px`;
      hand.style.left = `calc(50% + ${(state.handX * scale).toFixed(1)}px)`;
      hand.style.top = `calc(50% + ${(handY * scale).toFixed(1)}px)`;
      hand.style.transform = `translate(-50%, -50%) rotate(${state.handAngle || 0}deg)${state.handFlipX ? ' scaleX(-1)' : ''}`;
      hand.classList.toggle('hidden', !state.showHand);
      hand.classList.toggle('opacity-30', !state.enabled);
    }

    const valY = modalEl.querySelector('#ctaValY');
    const valHX = modalEl.querySelector('#ctaValHX');
    const valHOY = modalEl.querySelector('#ctaValHOY');
    const valHW = modalEl.querySelector('#ctaValHW');
    const valHA = modalEl.querySelector('#ctaValHA');
    if (valY) valY.textContent = `${state.posY}px`;
    if (valHX) valHX.textContent = `${state.handX}px`;
    if (valHOY) valHOY.textContent = `+${state.handOffsetY}px`;
    if (valHW) valHW.textContent = `${state.handWidth}px`;
    if (valHA) valHA.textContent = `${state.handAngle || 0}°`;
  }

  function ensureModal() {
    if (modalEl) return modalEl;

    const wrap = document.createElement('div');
    wrap.id = 'ctaStudioModal';
    wrap.className = 'hidden fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs';
    wrap.innerHTML = `
      <div class="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-orange-50/80 to-amber-50/70 shrink-0">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-9 h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center shrink-0">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M18 11V6a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v0"></path>
                <path d="M14 10V4a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v2"></path>
                <path d="M10 10.5V6a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v8"></path>
                <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"></path>
              </svg>
            </div>
            <div>
              <div class="flex flex-wrap items-center gap-1.5">
                <h3 class="text-sm font-bold text-slate-800">Tự chỉnh Banner CTA &amp; Ngón tay động</h3>
                <span id="ctaStFolderBadge" class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-orange-100 text-orange-800 border border-orange-200">Mặc định chung</span>
              </div>
              <p class="text-[11px] text-slate-500">Cài đặt lưu riêng theo từng thư mục — xem trước ở đây miễn phí, không tốn credit Cloudinary</p>
            </div>
          </div>
          <button type="button" id="ctaStudioCloseBtn" class="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white/80 transition" aria-label="Đóng">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>

        <div class="p-4 sm:p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-[270px_1fr] gap-5 items-start">
          <!-- Left: 9:16 Safe-Zone Live Preview (sticky & compact on mobile) -->
          <div class="flex flex-col items-center gap-2 md:static sticky -top-4 z-10 bg-white/95 md:bg-transparent backdrop-blur-xs pt-1 pb-2 md:p-0 border-b border-slate-100 md:border-b-0 -mx-4 px-4 md:mx-0 md:px-0">
            <div id="ctaPrevFrame" class="relative rounded-2xl overflow-hidden shadow-lg border border-slate-300 bg-gradient-to-b from-slate-800 via-slate-700 to-slate-900 select-none w-[168px] h-[299px] md:w-[270px] md:h-[480px]">
              <!-- Real video blurred background (matches Cloudinary b_blurred:1800:-20) -->
              <img id="ctaPrevBgImg" src="" alt="" class="hidden absolute inset-0 w-full h-full object-cover blur-md brightness-75 scale-125 pointer-events-none" />

              <!-- Real playable video foreground -->
              <video id="ctaPrevVideo" src="" poster="" muted loop playsinline class="hidden absolute inset-0 w-full h-full object-contain pointer-events-none"></video>

              <!-- Fallback mock frame when no video selected -->
              <div id="ctaPrevMock" class="absolute inset-x-0 top-1/2 -translate-y-1/2 h-[152px] bg-gradient-to-br from-slate-600/80 to-indigo-900/60 border-y border-white/15 flex items-center justify-center">
                <span class="text-[11px] font-medium text-white/60">Khung video ngang 16:9</span>
              </div>

              <!-- Small play/pause toggle when real video is active -->
              <button type="button" id="ctaPrevPlayToggle" class="hidden absolute top-2.5 left-2.5 z-20 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-slate-900/65 hover:bg-slate-900/85 text-white text-[10px] font-semibold backdrop-blur-xs border border-white/15 transition">
                <span id="ctaPrevPlayLabel">Tạm dừng</span>
              </button>

              <!-- Faint FB Reels right icons (Safe-Zone guide) -->
              <div class="absolute right-2 bottom-20 flex flex-col items-center gap-3 text-white/40 pointer-events-none">
                <div class="flex flex-col items-center text-[9px]"><span class="w-6 h-6 rounded-full bg-white/15 flex items-center justify-center">👍</span><span>54</span></div>
                <div class="flex flex-col items-center text-[9px]"><span class="w-6 h-6 rounded-full bg-white/15 flex items-center justify-center">💬</span><span>3</span></div>
                <div class="flex flex-col items-center text-[9px]"><span class="w-6 h-6 rounded-full bg-white/15 flex items-center justify-center">↗</span><span>2</span></div>
                <div class="flex flex-col items-center text-[9px]"><span class="w-6 h-6 rounded-full bg-white/15 flex items-center justify-center">🔖</span><span>3</span></div>
              </div>

              <!-- Faint caption guide bottom -->
              <div class="absolute left-3 right-12 bottom-4 space-y-1 pointer-events-none">
                <div class="w-24 h-2 rounded bg-white/25"></div>
                <div class="w-40 h-2 rounded bg-white/15"></div>
              </div>

              <!-- Live CTA pill -->
              <div
                id="ctaPrevBar"
                class="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded-md text-white font-bold text-center shadow-md leading-tight break-words transition-opacity"
                style="background:#ea580c;top:calc(50% + 78.8px);font-size:8px;max-width:80%;"
              ></div>

              <!-- Live Animated Hand GIF -->
              <img
                id="ctaPrevHand"
                src=""
                alt="Ngón tay click"
                class="absolute pointer-events-none drop-shadow transition-opacity"
                style="width:26px;left:calc(50% + 41.3px);top:calc(50% + 93.8px);transform:translate(-50%,-50%);"
              />
            </div>
            <div id="ctaPrevVideoMeta" class="hidden w-full max-w-[270px] flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[10px] text-slate-600">
              <span id="ctaPrevVideoName" class="truncate font-medium"></span>
              <button type="button" id="ctaPrevClearVideo" class="text-orange-600 hover:underline font-semibold shrink-0">Bỏ video</button>
            </div>
            <p class="text-[10px] text-slate-400 text-center">Mô phỏng Safe Zone Reels 9:16 — tránh đè cột nút bên phải</p>
          </div>

          <!-- Right: Controls -->
          <div class="space-y-3.5">
            <label class="flex items-center justify-between gap-3 p-3 rounded-xl bg-orange-50/70 border border-orange-200 cursor-pointer select-none">
              <div>
                <div class="text-xs font-bold text-slate-800">Bật gắn banner CTA + ngón tay</div>
                <div class="text-[11px] text-slate-500">Tự động áp dụng khi lên lịch FB &amp; tải lên</div>
              </div>
              <input id="ctaStEnabled" type="checkbox" class="accent-orange-600 w-5 h-5" />
            </label>

            <div>
              <label for="ctaStText" class="block text-xs font-semibold text-slate-700 mb-1">Câu kêu gọi click</label>
              <input
                type="text"
                id="ctaStText"
                class="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-200 focus:border-orange-400"
                placeholder="Đừng vội lướt qua! Xem link dưới bình luận nha!"
              />
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="text-xs font-semibold text-slate-700">Màu nền:</span>
                ${COLORS.map(([hex, lbl]) => `
                  <button type="button" data-st-color="${hex}" class="cta-st-color w-6 h-6 rounded-full border-2 border-white shadow-sm transition" style="background:#${hex}" title="${lbl}"></button>
                `).join('')}
              </div>
              <div class="flex items-center gap-1.5">
                ${Object.entries(PRESETS).map(([k, v]) => `
                  <button type="button" data-st-preset="${k}" class="cta-st-preset px-2 py-1 rounded-lg text-[11px] font-medium border border-slate-200 bg-white text-slate-600 hover:border-orange-300 hover:text-orange-700 transition">${v.label}</button>
                `).join('')}
              </div>
            </div>

            <div class="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2.5">
              <div class="flex items-center justify-between">
                <label class="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                  <input type="checkbox" id="ctaStShowHand" class="accent-orange-600 w-4 h-4" />
                  <span>Hiện ngón tay click động</span>
                </label>
                <button type="button" id="ctaStResetBtn" class="text-[11px] font-medium text-slate-500 hover:text-orange-600 hover:underline">Đặt lại mặc định</button>
              </div>

              <div>
                <div class="flex justify-between text-[11px] text-slate-600 mb-0.5"><span>Vị trí dọc thanh cam (Y)</span><strong id="ctaValY">315px</strong></div>
                <input type="range" id="ctaStPosY" min="-150" max="620" step="5" class="w-full accent-orange-500" />
              </div>

              <div class="grid grid-cols-2 gap-3">
                <div>
                  <div class="flex justify-between text-[11px] text-slate-600 mb-0.5"><span>Lệch ngang tay (X)</span><strong id="ctaValHX">165px</strong></div>
                  <input type="range" id="ctaStHandX" min="-320" max="320" step="5" class="w-full accent-orange-500" />
                </div>
                <div>
                  <div class="flex justify-between text-[11px] text-slate-600 mb-0.5"><span>Lệch dọc dưới thanh</span><strong id="ctaValHOY">+60px</strong></div>
                  <input type="range" id="ctaStHandOffsetY" min="15" max="140" step="5" class="w-full accent-orange-500" />
                </div>
              </div>

              <div>
                <div class="flex justify-between text-[11px] text-slate-600 mb-0.5"><span>Kích thước ngón tay</span><strong id="ctaValHW">105px</strong></div>
                <input type="range" id="ctaStHandWidth" min="60" max="200" step="5" class="w-full accent-orange-500" />
              </div>

              <div class="space-y-1.5">
                <div class="flex items-center justify-between text-[11px] text-slate-600">
                  <span>Xoay hướng ngón tay</span>
                  <strong id="ctaValHA">0°</strong>
                </div>
                <input type="range" id="ctaStHandAngle" min="-180" max="180" step="5" class="w-full accent-orange-500" />
                <div class="flex flex-wrap items-center justify-between gap-1.5">
                  <div class="flex flex-wrap items-center gap-1">
                    ${[-90, -45, 0, 45, 90, 180].map(deg => `
                      <button type="button" data-st-angle="${deg}" class="cta-st-angle px-1.5 py-0.5 rounded-md text-[10px] font-medium border border-slate-200 bg-white text-slate-600 hover:border-orange-300 hover:text-orange-700 transition">${deg}°</button>
                    `).join('')}
                  </div>
                  <label class="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer select-none">
                    <input type="checkbox" id="ctaStHandFlipX" class="accent-orange-600 w-3.5 h-3.5" />
                    <span>Lật ngang</span>
                  </label>
                </div>
              </div>

              <div>
                <label for="ctaStHandId" class="block text-[11px] font-medium text-slate-500 mb-0.5">Public ID file GIF trên Cloudinary</label>
                <input
                  type="text"
                  id="ctaStHandId"
                  class="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-mono text-slate-700 focus:outline-none focus:ring-2 focus:ring-orange-200 focus:border-orange-400"
                  placeholder="1798231067826_uhwfv7"
                />
              </div>
            </div>

            <div class="flex items-center justify-between gap-2 pt-1">
              <span id="ctaStSavedHint" class="text-[11px] font-medium text-emerald-600 opacity-0 transition">Đã lưu &amp; đồng bộ!</span>
              <div class="flex items-center gap-2">
                <button type="button" id="ctaStCancelBtn" class="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50 transition">Đóng</button>
                <button type="button" id="ctaStSaveBtn" class="px-4 py-2 rounded-xl text-xs font-semibold bg-orange-500 text-white hover:bg-orange-600 transition">Lưu cài đặt</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(wrap);
    modalEl = wrap;

    let draft = loadSettings(activeFolderId);

    const refreshFolderBadge = () => {
      const badge = wrap.querySelector('#ctaStFolderBadge');
      if (!badge) return;
      if (activeFolderId && activeFolderId !== 'all') {
        badge.textContent = `Thư mục: ${activeFolderName || activeFolderId}`;
      } else {
        badge.textContent = 'Mặc định chung';
      }
    };

    const refreshColorRings = () => {
      wrap.querySelectorAll('.cta-st-color').forEach(b => {
        const active = b.getAttribute('data-st-color') === draft.bgColor;
        b.className = `cta-st-color w-6 h-6 rounded-full border-2 ${active ? 'border-slate-900 scale-110' : 'border-white'} shadow-sm transition`;
      });
    };

    const syncInputsFromDraft = () => {
      wrap.querySelector('#ctaStEnabled').checked = draft.enabled;
      wrap.querySelector('#ctaStText').value = draft.text;
      wrap.querySelector('#ctaStShowHand').checked = draft.showHand;
      wrap.querySelector('#ctaStPosY').value = draft.posY;
      wrap.querySelector('#ctaStHandX').value = draft.handX;
      wrap.querySelector('#ctaStHandOffsetY').value = draft.handOffsetY;
      wrap.querySelector('#ctaStHandWidth').value = draft.handWidth;
      wrap.querySelector('#ctaStHandAngle').value = draft.handAngle || 0;
      wrap.querySelector('#ctaStHandFlipX').checked = Boolean(draft.handFlipX);
      wrap.querySelector('#ctaStHandId').value = draft.handPublicId;
      wrap.querySelector('#ctaPrevHand').src = getHandPreviewUrl(draft.handPublicId);
      refreshColorRings();
      updatePreview(draft);
    };

    wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
    wrap.querySelector('#ctaStudioCloseBtn').addEventListener('click', close);
    wrap.querySelector('#ctaStCancelBtn').addEventListener('click', close);

    wrap.querySelector('#ctaStEnabled').addEventListener('change', e => { draft.enabled = e.target.checked; updatePreview(draft); });
    wrap.querySelector('#ctaStText').addEventListener('input', e => { draft.text = e.target.value; updatePreview(draft); });
    wrap.querySelector('#ctaStShowHand').addEventListener('change', e => { draft.showHand = e.target.checked; updatePreview(draft); });
    wrap.querySelector('#ctaStPosY').addEventListener('input', e => { draft.posY = Number(e.target.value); draft.preset = 'custom'; updatePreview(draft); });
    wrap.querySelector('#ctaStHandX').addEventListener('input', e => { draft.handX = Number(e.target.value); draft.preset = 'custom'; updatePreview(draft); });
    wrap.querySelector('#ctaStHandOffsetY').addEventListener('input', e => { draft.handOffsetY = Number(e.target.value); draft.preset = 'custom'; updatePreview(draft); });
    wrap.querySelector('#ctaStHandWidth').addEventListener('input', e => { draft.handWidth = Number(e.target.value); updatePreview(draft); });
    wrap.querySelector('#ctaStHandAngle').addEventListener('input', e => { draft.handAngle = Number(e.target.value); updatePreview(draft); });
    wrap.querySelector('#ctaStHandFlipX').addEventListener('change', e => { draft.handFlipX = e.target.checked; updatePreview(draft); });
    wrap.querySelectorAll('.cta-st-angle').forEach(btn => {
      btn.addEventListener('click', () => {
        draft.handAngle = Number(btn.getAttribute('data-st-angle')) || 0;
        wrap.querySelector('#ctaStHandAngle').value = draft.handAngle;
        updatePreview(draft);
      });
    });
    wrap.querySelector('#ctaStHandId').addEventListener('change', e => {
      draft.handPublicId = e.target.value.trim() || DEFAULT_HAND_ID;
      wrap.querySelector('#ctaPrevHand').src = getHandPreviewUrl(draft.handPublicId);
    });

    wrap.querySelectorAll('.cta-st-color').forEach(btn => {
      btn.addEventListener('click', () => {
        draft.bgColor = btn.getAttribute('data-st-color') || 'ea580c';
        refreshColorRings();
        updatePreview(draft);
      });
    });

    wrap.querySelectorAll('.cta-st-preset').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-st-preset');
        const p = PRESETS[key];
        if (!p) return;
        draft.preset = key;
        draft.posY = p.posY;
        draft.handX = p.handX;
        draft.handOffsetY = p.handOffsetY;
        syncInputsFromDraft();
      });
    });

    wrap.querySelector('#ctaStResetBtn').addEventListener('click', () => {
      draft = {
        enabled: true,
        text: DEFAULT_TEXT,
        bgColor: 'ea580c',
        showHand: true,
        handPublicId: DEFAULT_HAND_ID,
        preset: 'edge',
        posY: 315,
        handX: 165,
        handOffsetY: 60,
        handWidth: 105,
        handAngle: 0,
        handFlipX: false
      };
      syncInputsFromDraft();
    });

    wrap.querySelector('#ctaStSaveBtn').addEventListener('click', async () => {
      draft.handPublicId = wrap.querySelector('#ctaStHandId').value.trim() || DEFAULT_HAND_ID;
      saveSettings(draft, activeFolderId);
      const hint = wrap.querySelector('#ctaStSavedHint');
      const saveBtn = wrap.querySelector('#ctaStSaveBtn');
      if (saveBtn) saveBtn.disabled = true;
      hint.className = 'text-[11px] font-medium text-slate-500 transition';
      hint.textContent = 'Đang đồng bộ Cloudinary...';
      const res = await pushToCloud({ immediate: true });
      if (saveBtn) saveBtn.disabled = false;
      if (res && res.ok) {
        hint.className = 'text-[11px] font-medium text-emerald-600 transition';
        hint.textContent = 'Đã lưu & đồng bộ mọi thiết bị!';
      } else {
        hint.className = 'text-[11px] font-medium text-amber-600 transition';
        hint.textContent = `Đã lưu local (chưa lên cloud: ${res?.error || 'lỗi mạng'})`;
      }
      setTimeout(() => hint.classList.add('opacity-0'), 2400);
    });

    const applyPreviewVideo = (videoInfo) => {
      currentPreviewVideo = videoInfo && videoInfo.url ? videoInfo : null;
      const bgImg = wrap.querySelector('#ctaPrevBgImg');
      const vid = wrap.querySelector('#ctaPrevVideo');
      const mock = wrap.querySelector('#ctaPrevMock');
      const playToggle = wrap.querySelector('#ctaPrevPlayToggle');
      const playLabel = wrap.querySelector('#ctaPrevPlayLabel');
      const meta = wrap.querySelector('#ctaPrevVideoMeta');
      const nameEl = wrap.querySelector('#ctaPrevVideoName');

      if (currentPreviewVideo) {
        const poster = currentPreviewVideo.thumb || '';
        if (bgImg) {
          if (poster) {
            bgImg.src = poster;
            bgImg.classList.remove('hidden');
          } else {
            bgImg.removeAttribute('src');
            bgImg.classList.add('hidden');
          }
        }
        if (vid) {
          if (vid.getAttribute('src') !== currentPreviewVideo.url) {
            vid.src = currentPreviewVideo.url;
          }
          vid.poster = poster;
          vid.classList.remove('hidden');
          vid.play().catch(() => {});
        }
        if (mock) mock.classList.add('hidden');
        if (playToggle) playToggle.classList.remove('hidden');
        if (playLabel) playLabel.textContent = 'Tạm dừng';
        if (meta) meta.classList.remove('hidden');
        if (nameEl) {
          nameEl.textContent = `Đang xem: ${currentPreviewVideo.name || 'Video'}`;
          nameEl.title = currentPreviewVideo.name || '';
        }
      } else {
        if (vid) {
          vid.pause();
          vid.removeAttribute('src');
          vid.load();
          vid.classList.add('hidden');
        }
        if (bgImg) {
          bgImg.removeAttribute('src');
          bgImg.classList.add('hidden');
        }
        if (mock) mock.classList.remove('hidden');
        if (playToggle) playToggle.classList.add('hidden');
        if (meta) meta.classList.add('hidden');
      }
    };

    wrap.querySelector('#ctaPrevPlayToggle').addEventListener('click', () => {
      const vid = wrap.querySelector('#ctaPrevVideo');
      const playLabel = wrap.querySelector('#ctaPrevPlayLabel');
      if (!vid || vid.classList.contains('hidden')) return;
      if (vid.paused) {
        vid.play().catch(() => {});
        if (playLabel) playLabel.textContent = 'Tạm dừng';
      } else {
        vid.pause();
        if (playLabel) playLabel.textContent = 'Phát';
      }
    });

    wrap.querySelector('#ctaPrevClearVideo').addEventListener('click', () => applyPreviewVideo(null));

    wrap._applyPreviewVideo = applyPreviewVideo;
    wrap._refreshPreview = () => updatePreview(draft);
    wrap._reloadDraft = () => {
      draft = loadSettings(activeFolderId);
      refreshFolderBadge();
      syncInputsFromDraft();
    };

    return wrap;
  }

  function open(videoInfo) {
    ensureModal();
    const routeFolder = resolveCurrentRouteFolder();
    const incomingFolder = videoInfo && videoInfo.folderId ? String(videoInfo.folderId).trim() : '';
    activeFolderId = incomingFolder || routeFolder || 'all';
    if (videoInfo && videoInfo.folderName) {
      activeFolderName = String(videoInfo.folderName).trim();
    } else if (activeFolderId !== 'all' && activeFolderId === routeFolder) {
      activeFolderName = (document.getElementById('activeFolderName')?.textContent || '').trim();
    } else {
      activeFolderName = '';
    }
    if (typeof modalEl._reloadDraft === 'function') modalEl._reloadDraft();
    if (typeof modalEl._applyPreviewVideo === 'function') {
      if (videoInfo && videoInfo.url) {
        modalEl._applyPreviewVideo(videoInfo);
      } else if (currentPreviewVideo && currentPreviewVideo.url) {
        const vid = modalEl.querySelector('#ctaPrevVideo');
        if (vid && !vid.classList.contains('hidden')) vid.play().catch(() => {});
      } else {
        modalEl._applyPreviewVideo(null);
      }
    }
    modalEl.classList.remove('hidden');
    requestAnimationFrame(() => {
      if (typeof modalEl._refreshPreview === 'function') modalEl._refreshPreview();
    });
  }

  function close() {
    if (modalEl) {
      const vid = modalEl.querySelector('#ctaPrevVideo');
      if (vid) vid.pause();
      modalEl.classList.add('hidden');
    }
  }

  function injectHeaderButton() {
    const syncBtn = document.getElementById('syncBtn');
    if (!syncBtn || triggerBtnEl) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'openCtaStudioBtn';
    btn.className = 'relative hidden sm:inline-flex items-center gap-1.5 p-2 sm:px-3 sm:py-2 rounded-xl border border-slate-200 bg-white hover:bg-orange-50 hover:border-orange-300 text-slate-700 hover:text-orange-700 text-xs sm:text-sm font-medium transition shrink-0';
    btn.title = 'Tự chỉnh Banner CTA & Ngón tay click động';
    btn.innerHTML = `
      <svg class="w-4 h-4 text-orange-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M18 11V6a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v0"></path>
        <path d="M14 10V4a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v2"></path>
        <path d="M10 10.5V6a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v8"></path>
        <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"></path>
      </svg>
      <span class="hidden md:inline">Banner CTA</span>
      <span class="cta-active-dot ${loadSettings(resolveCurrentRouteFolder()).enabled ? '' : 'hidden'} absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-orange-500 border-2 border-white"></span>
    `;
    btn.addEventListener('click', () => open());
    syncBtn.parentNode.insertBefore(btn, syncBtn);
    triggerBtnEl = btn;
  }

  function injectCardPreviewButtons() {
    const grid = document.getElementById('videoGrid');
    if (!grid) return;
    grid.querySelectorAll('.fb-schedule-btn').forEach(schedBtn => {
      if (schedBtn.parentNode.querySelector('.cta-preview-card-btn')) return;
      const cardBox = schedBtn.closest('.video-card-box');
      if (!cardBox) return;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cta-preview-card-btn inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-orange-200 bg-orange-50/70 text-orange-700 hover:bg-orange-100 hover:border-orange-300 text-[11px] font-semibold transition shrink-0';
      btn.title = 'Xem thử gắn Banner CTA + ngón tay lên video này';
      btn.innerHTML = `
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
          <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"></path>
          <circle cx="12" cy="12" r="3"></circle>
        </svg>
        <span class="hidden sm:inline">CTA</span>
      `;
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const url = cardBox.getAttribute('data-video-url') || cardBox.querySelector('video')?.getAttribute('src') || '';
        const thumb = cardBox.getAttribute('data-video-thumb') || cardBox.querySelector('img')?.getAttribute('src') || '';
        const name = cardBox.getAttribute('data-video-name') || cardBox.querySelector('[title]')?.getAttribute('title') || 'Video';
        const id = cardBox.getAttribute('data-video-id') || schedBtn.getAttribute('data-fb-schedule-id') || '';
        const folderId = cardBox.getAttribute('data-folder-id') || '';
        const folderName = cardBox.getAttribute('data-folder-name') || '';
        open({ id, url, thumb, name, folderId, folderName });
      });
      schedBtn.parentNode.insertBefore(btn, schedBtn.nextSibling);
    });
  }

  function observeVideoGrid() {
    const grid = document.getElementById('videoGrid');
    if (!grid || videoObserver) return;
    injectCardPreviewButtons();
    videoObserver = new MutationObserver(() => injectCardPreviewButtons());
    videoObserver.observe(grid, { childList: true, subtree: true });
  }

  function refreshTriggerDot(folderId) {
    const fid = folderId || resolveCurrentRouteFolder();
    updateTriggerDot(Boolean(loadSettings(fid).enabled));
  }

  window.addEventListener('DOMContentLoaded', () => {
    injectHeaderButton();
    observeVideoGrid();
    window.addEventListener('cloudvideo:cta-updated', e => {
      refreshTriggerDot();
      if (!e?.detail?.fromCloud && !e?.detail?.fromStudio) {
        pushToCloud({ immediate: false });
      }
    });
  });
  window.CloudVideoCtaStudio = { open, close, loadSettings, saveSettings, refreshTriggerDot, syncFromCloud, pushToCloud };
})();
