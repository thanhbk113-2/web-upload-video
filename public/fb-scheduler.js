// Module rời: Lên lịch đăng Facebook Reels cho CloudVideo Sync (zero build step)
// 1. Popup lên lịch từ thẻ video đã lưu (chọn 1 hoặc nhiều Fanpage, tự nhớ theo thư mục).
// 2. Khối công tắc gạt "Lên lịch đăng Facebook Reels luôn sau khi tải lên" ngay trong tab Tải lên
//    (tự nhận diện video dọc qua #uploadPreviewVideo để chọn sẵn "Giữ nguyên gốc").
(function () {
  'use strict';

  const QUICK_HOURS = [6, 11, 19, 20, 21];
  const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
  const MIN_LEAD_MS = 10 * 60 * 1000;
  const MAX_LEAD_MS = 29 * 24 * 60 * 60 * 1000;
  const PAGE_PREF_KEY = 'cloudvideo_fb_pages_by_folder_v1';
  const COMMENT_PREF_KEY = 'cloudvideo_fb_first_comment_v1';
  const TEMPLATE_PREF_KEY = 'cloudvideo_fb_spintax_template_v1';
  const FOLDER_TEMPLATE_PREF_KEY = 'cloudvideo_fb_spintax_by_folder_v1';
  const LINK_PREF_KEY = 'cloudvideo_fb_link_v1';
  const FOLDER_LINK_PREF_KEY = 'cloudvideo_fb_link_by_folder_v1';
  const CTA_PREF_KEY = 'cloudvideo_fb_cta_settings_v1';
  const CTA_FOLDER_PREF_KEY = 'cloudvideo_fb_cta_by_folder_v1';
  const DEFAULT_CTA_TEXT = 'Đừng vội lướt qua! Xem link dưới bình luận nha!';
  const DEFAULT_CTA_HAND_ID = '1798231067826_uhwfv7';
  const CTA_POS_PRESETS = {
    edge: { label: 'Sát mép video (khuyên dùng)', posY: 315, handX: 165, handOffsetY: 60 },
    low: { label: 'Thấp hơn 1 chút', posY: 380, handX: 165, handOffsetY: 60 },
    mid: { label: 'Lên cao nhẹ', posY: 255, handX: 165, handOffsetY: 60 }
  };
  function normalizeCtaObj(raw, fallback) {
    const p = raw && typeof raw === 'object' ? raw : {};
    const fb = fallback && typeof fallback === 'object' ? fallback : {};
    const preset = CTA_POS_PRESETS[p.preset]
      ? p.preset
      : (p.preset === 'custom' ? 'custom' : (CTA_POS_PRESETS[fb.preset] ? fb.preset : (fb.preset === 'custom' ? 'custom' : 'edge')));
    const base = CTA_POS_PRESETS[preset] || CTA_POS_PRESETS.edge;
    const posY = Number.isFinite(Number(p.posY)) ? Math.round(Number(p.posY)) : (Number.isFinite(Number(fb.posY)) ? Math.round(Number(fb.posY)) : base.posY);
    const handX = Number.isFinite(Number(p.handX)) ? Math.round(Number(p.handX)) : (Number.isFinite(Number(fb.handX)) ? Math.round(Number(fb.handX)) : base.handX);
    const handOffsetY = Number.isFinite(Number(p.handOffsetY))
      ? Math.round(Number(p.handOffsetY))
      : (Number.isFinite(Number(p.handY))
        ? Math.round(Number(p.handY)) - posY
        : (Number.isFinite(Number(fb.handOffsetY)) ? Math.round(Number(fb.handOffsetY)) : base.handOffsetY));
    const handWidth = Number.isFinite(Number(p.handWidth)) ? Math.round(Number(p.handWidth)) : (Number.isFinite(Number(fb.handWidth)) ? Math.round(Number(fb.handWidth)) : 105);
    const handAngle = Number.isFinite(Number(p.handAngle))
      ? Math.max(-180, Math.min(180, Math.round(Number(p.handAngle))))
      : (Number.isFinite(Number(fb.handAngle)) ? Math.max(-180, Math.min(180, Math.round(Number(fb.handAngle)))) : 0);
    const handFlipX = typeof p.handFlipX === 'boolean' ? p.handFlipX : Boolean(fb.handFlipX);
    const handPublicId = String(p.handPublicId || fb.handPublicId || DEFAULT_CTA_HAND_ID).trim() || DEFAULT_CTA_HAND_ID;
    const rawColor = String(p.bgColor || fb.bgColor || 'ea580c').replace(/^#/, '').toLowerCase();
    const bgColor = /^[0-9a-f]{6}$/.test(rawColor) ? rawColor : 'ea580c';
    const rawText = typeof p.text === 'string' ? p.text.replace(/\s+/g, ' ').trim() : '';
    return {
      enabled: Boolean(p.enabled),
      text: rawText || DEFAULT_CTA_TEXT,
      bgColor,
      showHand: typeof p.showHand === 'boolean' ? p.showHand : (fb.showHand !== false),
      preset,
      posY,
      handX,
      handOffsetY,
      handY: posY + handOffsetY,
      handWidth,
      handAngle,
      handFlipX,
      handPublicId
    };
  }
  function readFolderCtaMap() {
    try {
      const raw = localStorage.getItem(CTA_FOLDER_PREF_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  function readCtaPrefs(folderId) {
    let globalObj = {};
    try { globalObj = JSON.parse(localStorage.getItem(CTA_PREF_KEY) || '{}'); } catch {}
    const globalNorm = normalizeCtaObj(globalObj);
    const fid = folderId && folderId !== 'all' ? String(folderId).trim() : '';
    if (!fid) return globalNorm;
    const map = readFolderCtaMap();
    if (Object.prototype.hasOwnProperty.call(map, fid)) {
      return normalizeCtaObj(map[fid], globalNorm);
    }
    // Folder chưa cấu hình riêng: kế thừa vị trí/màu/GIF mặc định nhưng TẮT sẵn để không dính chữ folder khác & tránh render thừa
    return { ...globalNorm, enabled: false, text: DEFAULT_CTA_TEXT };
  }
  function saveCtaPrefs(obj, folderId) {
    const clean = normalizeCtaObj(obj);
    const fid = folderId && folderId !== 'all' ? String(folderId).trim() : '';
    try {
      if (fid) {
        const map = readFolderCtaMap();
        map[fid] = clean;
        localStorage.setItem(CTA_FOLDER_PREF_KEY, JSON.stringify(map));
      } else {
        localStorage.setItem(CTA_PREF_KEY, JSON.stringify(clean));
      }
    } catch {}
    window.dispatchEvent(new CustomEvent('cloudvideo:cta-updated', { detail: { folderId: fid || 'all', settings: clean } }));
    return clean;
  }
  function buildCtaBlockHtml(prefix, folderId) {
    const p = readCtaPrefs(folderId);
    return `
      <div class="rounded-xl bg-orange-50/50 border border-orange-200/80 p-3 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <label for="${prefix}CtaToggle" class="flex items-center gap-2 cursor-pointer select-none">
            <input id="${prefix}CtaToggle" type="checkbox" ${p.enabled ? 'checked' : ''} class="accent-orange-600 w-4 h-4" />
            <span class="text-xs font-semibold text-slate-800">Gắn banner kêu gọi + ngón tay click động</span>
          </label>
          <button type="button" id="${prefix}CtaOpenStudio" class="text-[10px] font-semibold text-orange-700 bg-orange-100 hover:bg-orange-200 px-2 py-0.5 rounded-full transition cursor-pointer shrink-0">Tự chỉnh vị trí</button>
        </div>
        <div id="${prefix}CtaBody" class="${p.enabled ? '' : 'hidden'} space-y-2 pt-1.5 border-t border-orange-200/60">
          <input
            type="text"
            id="${prefix}CtaText"
            value="${escapeHtml(p.text)}"
            class="w-full rounded-lg border border-orange-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-200 focus:border-orange-400"
            placeholder="Nhập câu kêu gọi riêng cho thư mục này..."
          />
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-1.5">
              <span class="text-[11px] text-slate-500">Màu:</span>
              ${[['ea580c','Cam'],['dc2626','Đỏ'],['7c3aed','Tím'],['0f172a','Đen']].map(([hex, lbl]) => `
                <button type="button" data-cta-color="${hex}" class="${prefix}-cta-color w-5 h-5 rounded-full border-2 ${p.bgColor === hex ? 'border-slate-900 scale-110' : 'border-white'} shadow-xs transition" style="background:#${hex}" title="${lbl}"></button>
              `).join('')}
            </div>
            <select id="${prefix}CtaPreset" class="rounded-lg border border-orange-200 bg-white px-2 py-1 text-[11px] text-slate-700 focus:outline-none focus:ring-2 focus:ring-orange-200">
              ${Object.entries(CTA_POS_PRESETS).map(([k, v]) => `<option value="${k}" ${p.preset === k ? 'selected' : ''}>${v.label}</option>`).join('')}
              ${p.preset === 'custom' ? '<option value="custom" selected>Tùy chỉnh (Banner CTA)</option>' : ''}
            </select>
          </div>
          <label class="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer select-none">
            <input type="checkbox" id="${prefix}CtaShowHand" ${p.showHand ? 'checked' : ''} class="accent-orange-600" />
            <span>Hiện ngón tay click động bên dưới thanh cam</span>
          </label>
          <p class="text-[10px] text-orange-700/75">Tự lưu riêng theo từng thư mục — giữ cố định câu chữ để tiết kiệm credit Cloudinary.</p>
        </div>
      </div>
    `;
  }
  function syncCtaBlock(root, prefix, folderId) {
    if (!root) return;
    const fid = folderId && folderId !== 'all' ? String(folderId).trim() : 'chung';
    const p = readCtaPrefs(fid);
    root._ctaFolderId = fid;
    root._ctaColor = p.bgColor;
    const toggle = root.querySelector(`#${prefix}CtaToggle`);
    const body = root.querySelector(`#${prefix}CtaBody`);
    const textEl = root.querySelector(`#${prefix}CtaText`);
    const presetEl = root.querySelector(`#${prefix}CtaPreset`);
    const handEl = root.querySelector(`#${prefix}CtaShowHand`);
    if (toggle) toggle.checked = Boolean(p.enabled);
    if (body) body.classList.toggle('hidden', !p.enabled);
    if (textEl && document.activeElement !== textEl) textEl.value = p.text;
    if (handEl) handEl.checked = Boolean(p.showHand);
    if (presetEl) {
      let customOpt = presetEl.querySelector('option[value="custom"]');
      if (p.preset === 'custom' && !customOpt) {
        customOpt = document.createElement('option');
        customOpt.value = 'custom';
        customOpt.textContent = 'Tùy chỉnh (Banner CTA)';
        presetEl.appendChild(customOpt);
      } else if (p.preset !== 'custom' && customOpt) {
        customOpt.remove();
      }
      presetEl.value = p.preset;
    }
    root.querySelectorAll(`.${prefix}-cta-color`).forEach(b => {
      const active = (b.getAttribute('data-cta-color') || '') === p.bgColor;
      b.className = `${prefix}-cta-color w-5 h-5 rounded-full border-2 ${active ? 'border-slate-900 scale-110' : 'border-white'} shadow-xs transition`;
    });
  }
  function bindCtaBlock(root, prefix, getFolderId) {
    const toggle = root.querySelector(`#${prefix}CtaToggle`);
    const body = root.querySelector(`#${prefix}CtaBody`);
    const textEl = root.querySelector(`#${prefix}CtaText`);
    const presetEl = root.querySelector(`#${prefix}CtaPreset`);
    const handEl = root.querySelector(`#${prefix}CtaShowHand`);
    const openStudioBtn = root.querySelector(`#${prefix}CtaOpenStudio`);
    if (!toggle || !body) return;
    const resolveFid = () => (typeof getFolderId === 'function' ? getFolderId() : root._ctaFolderId) || 'chung';
    root._ctaFolderId = resolveFid();
    root._ctaColor = readCtaPrefs(root._ctaFolderId).bgColor;
    const persist = (overridePresetPos) => {
      const fid = resolveFid();
      const prev = readCtaPrefs(fid);
      const selectedPreset = presetEl?.value || prev.preset || 'edge';
      const nextPos = overridePresetPos && CTA_POS_PRESETS[selectedPreset]
        ? {
            preset: selectedPreset,
            posY: CTA_POS_PRESETS[selectedPreset].posY,
            handX: CTA_POS_PRESETS[selectedPreset].handX,
            handOffsetY: CTA_POS_PRESETS[selectedPreset].handOffsetY,
            handY: CTA_POS_PRESETS[selectedPreset].posY + CTA_POS_PRESETS[selectedPreset].handOffsetY
          }
        : {
            preset: selectedPreset,
            posY: prev.posY,
            handX: prev.handX,
            handOffsetY: prev.handOffsetY,
            handY: prev.posY + prev.handOffsetY
          };
      saveCtaPrefs({
        ...prev,
        ...nextPos,
        enabled: toggle.checked,
        text: (textEl?.value || '').replace(/\s+/g, ' ').trim() || DEFAULT_CTA_TEXT,
        bgColor: root._ctaColor || prev.bgColor || 'ea580c',
        showHand: Boolean(handEl?.checked)
      }, fid);
    };
    toggle.addEventListener('change', () => { body.classList.toggle('hidden', !toggle.checked); persist(false); });
    textEl?.addEventListener('input', () => persist(false));
    presetEl?.addEventListener('change', () => persist(true));
    handEl?.addEventListener('change', () => persist(false));
    openStudioBtn?.addEventListener('click', () => {
      if (window.CloudVideoCtaStudio && typeof window.CloudVideoCtaStudio.open === 'function') {
        const fid = resolveFid();
        const extra = prefix === 'fbSched' && activeVideo
          ? { id: activeVideo.id, url: activeVideo.url, thumb: activeVideo.thumbnailUrl || '', name: activeVideo.fileName || '' }
          : {};
        window.CloudVideoCtaStudio.open({ ...extra, folderId: fid });
      }
    });
    root.querySelectorAll(`.${prefix}-cta-color`).forEach(btn => {
      btn.addEventListener('click', () => {
        root._ctaColor = btn.getAttribute('data-cta-color') || 'ea580c';
        root.querySelectorAll(`.${prefix}-cta-color`).forEach(b => {
          b.className = `${prefix}-cta-color w-5 h-5 rounded-full border-2 ${b === btn ? 'border-slate-900 scale-110' : 'border-white'} shadow-xs transition`;
        });
        persist(false);
      });
    });
    window.addEventListener('cloudvideo:cta-updated', e => {
      const updatedFid = e?.detail?.folderId;
      const curFid = resolveFid();
      if (!updatedFid || updatedFid === curFid || updatedFid === 'all') {
        syncCtaBlock(root, prefix, curFid);
      }
    });
  }
  function readCtaPayloadFrom(root, prefix, folderId) {
    const toggle = root?.querySelector(`#${prefix}CtaToggle`);
    if (!toggle || !toggle.checked) return null;
    const p = readCtaPrefs(folderId || root?._ctaFolderId);
    const presetKey = root.querySelector(`#${prefix}CtaPreset`)?.value || p.preset || 'edge';
    const presetPos = CTA_POS_PRESETS[presetKey];
    const useCustom = presetKey === 'custom' || presetKey === p.preset;
    const posY = Math.round(useCustom ? p.posY : (presetPos ? presetPos.posY : p.posY));
    const handX = Math.round(useCustom ? p.handX : (presetPos ? presetPos.handX : p.handX));
    const handOffsetY = Math.round(useCustom ? p.handOffsetY : (presetPos ? presetPos.handOffsetY : p.handOffsetY));
    return {
      enabled: true,
      text: (root.querySelector(`#${prefix}CtaText`)?.value || p.text || '').replace(/\s+/g, ' ').trim(),
      bgColor: String(p.bgColor || 'ea580c').toLowerCase(),
      showHand: Boolean(root.querySelector(`#${prefix}CtaShowHand`)?.checked),
      handPublicId: p.handPublicId || DEFAULT_CTA_HAND_ID,
      posY,
      handX,
      handY: posY + handOffsetY,
      handWidth: Math.round(p.handWidth || 105),
      handAngle: Math.round(p.handAngle || 0),
      handFlipX: Boolean(p.handFlipX)
    };
  }
  const DEFAULT_SPINTAX = '{Đạo hữu nào tò mò thì ấn vô coi thử|Cái kết thật sự nằm ở đây nè cả nhà|Mới phát hiện cái này hay xỉu, ai chưa thử xem thử nè|Ai hỏi món này thì mình để sẵn đây nha} 👇 {link}';

  function hasHttpUrl(text) {
    return /https?:\/\/\S+/i.test(String(text || ''));
  }

  function composeCommentWithLink(commentTpl, linkVal) {
    const tpl = String(commentTpl || '').trim();
    const lnk = String(linkVal || '').trim();
    if (!tpl && !lnk) return '';
    if (!lnk) return tpl.replace(/\{link\}/gi, '').trim();
    if (!tpl) return lnk;
    if (/\{link\}/i.test(tpl)) return tpl.replace(/\{link\}/gi, lnk).trim();
    return `${tpl} ${lnk}`;
  }

  function resolveSpintaxSample(text) {
    let out = String(text || '').trim();
    const re = /\{([^{}]+)\}/g;
    for (let i = 0; i < 5 && re.test(out); i++) {
      out = out.replace(/\{([^{}]+)\}/g, (_, group) => {
        const opts = group.split('|').map(s => s.trim()).filter(Boolean);
        if (opts.length === 0) return '';
        return opts[Math.floor(Math.random() * opts.length)];
      });
    }
    return out.trim();
  }

  async function pasteIntoInput(inputEl, onAfter) {
    if (!inputEl) return;
    try {
      if (!navigator.clipboard || !navigator.clipboard.readText) throw new Error('no-api');
      const clip = await navigator.clipboard.readText();
      if (clip && clip.trim()) {
        inputEl.value = clip.trim();
        inputEl.focus();
        if (typeof onAfter === 'function') onAfter();
      }
    } catch {
      inputEl.focus();
    }
  }

  function readLastComment() {
    try { return localStorage.getItem(COMMENT_PREF_KEY) || ''; } catch { return ''; }
  }
  function saveLastComment(val) {
    try { localStorage.setItem(COMMENT_PREF_KEY, String(val || '')); } catch {}
  }

  function readFolderTemplateMap() {
    try {
      const raw = localStorage.getItem(FOLDER_TEMPLATE_PREF_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }
  function readSpintaxTemplate(folderId) {
    try {
      const map = readFolderTemplateMap();
      if (folderId && map[folderId]) return map[folderId];
      return localStorage.getItem(TEMPLATE_PREF_KEY) || DEFAULT_SPINTAX;
    } catch {
      return DEFAULT_SPINTAX;
    }
  }
  function saveSpintaxTemplate(val, folderId) {
    const clean = String(val || '').trim() || DEFAULT_SPINTAX;
    try {
      if (folderId) {
        const map = readFolderTemplateMap();
        map[folderId] = clean;
        localStorage.setItem(FOLDER_TEMPLATE_PREF_KEY, JSON.stringify(map));
        window.CloudVideoCtaStudio?.pushToCloud?.({ immediate: true });
      } else {
        localStorage.setItem(TEMPLATE_PREF_KEY, clean);
      }
    } catch {}
  }

  function readFolderLinkMap() {
    try {
      const raw = localStorage.getItem(FOLDER_LINK_PREF_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }
  function readSavedLink(folderId) {
    try {
      const map = readFolderLinkMap();
      if (folderId && Object.prototype.hasOwnProperty.call(map, folderId)) {
        return String(map[folderId] || '');
      }
      return localStorage.getItem(LINK_PREF_KEY) || '';
    } catch {
      return '';
    }
  }
  function saveLinkForFolder(val, folderId) {
    const clean = String(val || '').trim();
    try {
      if (folderId) {
        const map = readFolderLinkMap();
        if (clean) {
          map[folderId] = clean;
        } else {
          delete map[folderId];
        }
        localStorage.setItem(FOLDER_LINK_PREF_KEY, JSON.stringify(map));
        window.CloudVideoCtaStudio?.pushToCloud?.({ immediate: true });
      } else {
        if (clean) localStorage.setItem(LINK_PREF_KEY, clean);
        else localStorage.removeItem(LINK_PREF_KEY);
      }
    } catch {}
  }

  function flashSavedLabel(btn, originalText, doneText) {
    if (!btn) return;
    btn.textContent = doneText || 'Đã lưu mẫu!';
    btn.disabled = true;
    setTimeout(() => {
      btn.textContent = originalText;
      btn.disabled = false;
    }, 1500);
  }

  function updateCommentPreview(commentEl, linkEl, wrapEl, textEl) {
    if (!wrapEl || !textEl) return;
    const rawTpl = (commentEl?.value || '').trim();
    const rawLink = (linkEl?.value || '').trim();
    const merged = composeCommentWithLink(rawTpl, rawLink);
    if (!merged) {
      wrapEl.classList.add('hidden');
      textEl.textContent = '';
      return;
    }
    textEl.textContent = resolveSpintaxSample(merged);
    wrapEl.classList.remove('hidden');
  }

  let activeVideo = null;
  let activeCallbacks = {};
  let isSubmitting = false;
  let modalEl = null;
  let cachedPages = null;
  let pagesLoadError = '';

  // State cho khối hẹn lịch trong tab Tải lên
  let uploadCardEl = null;
  let uploadEnabled = false;
  let uploadRatioAutoNote = '';
  let uploadGetFolderId = () => 'chung';

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));
  }

  function getVnParts(ms) {
    const d = new Date(ms + VN_OFFSET_MS);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes()
    };
  }

  function toDateInputValue(parts) {
    return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
  }

  function toTimeInputValue(parts) {
    return `${pad2(parts.hour)}:${pad2(parts.minute)}`;
  }

  function vnDateTimeToUnix(dateStr, timeStr) {
    if (!dateStr || !timeStr) return null;
    const ms = Date.parse(`${dateStr}T${timeStr}:00+07:00`);
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
  }

  function formatBadge(unixSec) {
    const sec = Number(unixSec);
    if (!Number.isFinite(sec) || sec <= 0) return '';
    const p = getVnParts(sec * 1000);
    return `${pad2(p.hour)}:${pad2(p.minute)} ${pad2(p.day)}/${pad2(p.month)}`;
  }

  function formatFullVn(unixSec) {
    const sec = Number(unixSec);
    if (!Number.isFinite(sec) || sec <= 0) return '';
    const p = getVnParts(sec * 1000);
    return `${pad2(p.hour)}:${pad2(p.minute)} • ${pad2(p.day)}/${pad2(p.month)}/${p.year}`;
  }

  function addDaysToDateStr(dateStr, days) {
    const baseMs = Date.parse(`${dateStr}T12:00:00+07:00`);
    if (!Number.isFinite(baseMs)) return dateStr;
    return toDateInputValue(getVnParts(baseMs + days * 24 * 60 * 60 * 1000));
  }

  function pickDefaultQuickSlot() {
    const nowMs = Date.now();
    const todayStr = toDateInputValue(getVnParts(nowMs));
    let defaultHour = QUICK_HOURS.find(h => {
      const u = vnDateTimeToUnix(todayStr, `${pad2(h)}:00`);
      return u && u * 1000 >= nowMs + MIN_LEAD_MS;
    });
    let rolled = false;
    let targetDate = todayStr;
    if (defaultHour === undefined) {
      defaultHour = QUICK_HOURS[0];
      targetDate = addDaysToDateStr(todayStr, 1);
      rolled = true;
    }
    return { hour: defaultHour, dateStr: targetDate, timeStr: `${pad2(defaultHour)}:00`, rolled };
  }

  function computeQuickHourTarget(hour) {
    const nowMs = Date.now();
    const todayStr = toDateInputValue(getVnParts(nowMs));
    const timeStr = `${pad2(hour)}:00`;
    const candidateUnix = vnDateTimeToUnix(todayStr, timeStr);
    if (!candidateUnix || candidateUnix * 1000 < nowMs + MIN_LEAD_MS) {
      return { dateStr: addDaysToDateStr(todayStr, 1), timeStr, rolled: true };
    }
    return { dateStr: todayStr, timeStr, rolled: false };
  }

  function readFolderPagePrefs() {
    try {
      const raw = localStorage.getItem(PAGE_PREF_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function saveFolderPagePref(folderId, pageIds) {
    if (!folderId || !Array.isArray(pageIds) || pageIds.length === 0) return;
    try {
      const map = readFolderPagePrefs();
      map[folderId] = pageIds;
      localStorage.setItem(PAGE_PREF_KEY, JSON.stringify(map));
    } catch {
      // ignore storage errors
    }
  }

  async function loadPages() {
    if (Array.isArray(cachedPages)) return cachedPages;
    pagesLoadError = '';
    try {
      const res = await fetch('/api/schedule-reel?action=pages', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        pagesLoadError = data.error || `Không tải được danh sách Fanpage (HTTP ${res.status}).`;
        return [];
      }
      cachedPages = Array.isArray(data.pages) ? data.pages : [];
      return cachedPages;
    } catch (err) {
      pagesLoadError = err?.message || 'Lỗi kết nối khi tải danh sách Fanpage.';
      return [];
    }
  }

  function renderPageCheckboxesInto(container, pages, folderId, clsPrefix) {
    if (!container) return;
    if (pagesLoadError) {
      container.innerHTML = `<div class="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">${escapeHtml(pagesLoadError)}</div>`;
      return;
    }
    if (!pages || pages.length === 0) {
      container.innerHTML = `<div class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">Chưa cấu hình Fanpage trên server. Hãy thêm <code>FB_PAGES_JSON</code> (hoặc <code>FB_PAGE_ID</code> + <code>FB_PAGE_ACCESS_TOKEN</code>).</div>`;
      return;
    }

    const prefMap = readFolderPagePrefs();
    const savedIds = Array.isArray(prefMap[folderId]) ? prefMap[folderId] : [];
    const validSaved = savedIds.filter(id => pages.some(p => p.id === id));
    const defaultSelected = validSaved.length > 0 ? validSaved : [pages[0].id];

    container.innerHTML = pages.map(p => {
      const checked = defaultSelected.includes(p.id);
      return `
        <label class="${clsPrefix}-chip inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition ${
          checked
            ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
            : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300'
        }">
          <input type="checkbox" class="${clsPrefix}-checkbox accent-indigo-600" value="${escapeHtml(p.id)}" ${checked ? 'checked' : ''} />
          <span>${escapeHtml(p.name)}</span>
        </label>
      `;
    }).join('');

    container.querySelectorAll(`.${clsPrefix}-checkbox`).forEach(cb => {
      cb.addEventListener('change', () => {
        const label = cb.closest(`.${clsPrefix}-chip`);
        if (!label) return;
        label.className = `${clsPrefix}-chip inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition ${
          cb.checked
            ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
            : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300'
        }`;
      });
    });
  }

  function renderTimeHint(hintEl, dateStr, timeStr, extraNote) {
    const unix = vnDateTimeToUnix(dateStr, timeStr);
    if (!unix) {
      hintEl.className = 'text-xs rounded-xl px-3 py-2 bg-amber-50 border border-amber-200 text-amber-800';
      hintEl.textContent = 'Hãy chọn đủ ngày và giờ đăng.';
      return null;
    }
    const diffMs = unix * 1000 - Date.now();
    if (diffMs < MIN_LEAD_MS) {
      hintEl.className = 'text-xs rounded-xl px-3 py-2 bg-red-50 border border-red-200 text-red-700';
      hintEl.textContent = `Giờ chọn (${formatFullVn(unix)}) quá sát. Facebook yêu cầu cách hiện tại ít nhất 10 phút.`;
      return null;
    }
    if (diffMs > MAX_LEAD_MS) {
      hintEl.className = 'text-xs rounded-xl px-3 py-2 bg-red-50 border border-red-200 text-red-700';
      hintEl.textContent = 'Facebook chỉ cho phép lên lịch tối đa 29 ngày kể từ hiện tại.';
      return null;
    }
    hintEl.className = 'text-xs rounded-xl px-3 py-2 bg-indigo-50/70 border border-indigo-200 text-indigo-800';
    hintEl.textContent = `Sẽ đăng lúc: ${formatFullVn(unix)} (giờ VN)${extraNote ? ' — ' + extraNote : ''}`;
    return unix;
  }

  function highlightQuickButtons(root, cls, activeHour) {
    root.querySelectorAll(`.${cls}`).forEach(btn => {
      const h = Number(btn.getAttribute('data-quick-hour'));
      const active = h === activeHour;
      btn.className = `${cls} px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
        active
          ? 'border-indigo-500 bg-indigo-600 text-white'
          : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700'
      }`;
    });
  }

  // ==================== PHẦN 1: POPUP TỪ THẺ VIDEO ====================

  function ensureModal() {
    if (modalEl) return modalEl;

    const wrap = document.createElement('div');
    wrap.id = 'fbScheduleModal';
    wrap.className = 'hidden fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs';
    wrap.innerHTML = `
      <div class="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden">
        <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-indigo-50/70 to-blue-50/70 shrink-0">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                <line x1="16" y1="2" x2="16" y2="6"></line>
                <line x1="8" y1="2" x2="8" y2="6"></line>
                <line x1="3" y1="10" x2="21" y2="10"></line>
              </svg>
            </div>
            <div class="min-w-0">
              <h3 class="text-sm font-bold text-slate-800">Lên lịch đăng Facebook Reels</h3>
              <p id="fbSchedFileName" class="text-[11px] text-slate-500 truncate"></p>
            </div>
          </div>
          <button type="button" id="fbSchedCloseBtn" class="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white/80 transition" aria-label="Đóng">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>

        <form id="fbSchedForm" class="p-5 space-y-4 overflow-y-auto">
          <div>
            <div class="flex items-center justify-between mb-1.5">
              <span class="text-xs font-semibold text-slate-700">Đăng lên Fanpage</span>
              <span class="text-[11px] text-slate-400">Có thể chọn nhiều trang</span>
            </div>
            <div id="fbSchedPagesContainer" class="flex flex-wrap gap-1.5">
              <span class="text-xs text-slate-400">Đang tải danh sách Fanpage...</span>
            </div>
          </div>

          <div>
            <label for="fbSchedCaption" class="block text-xs font-semibold text-slate-700 mb-1.5">Caption / Hashtag đăng Reels</label>
            <textarea
              id="fbSchedCaption"
              rows="3"
              class="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400 resize-y"
              placeholder="Nhập nội dung caption..."
            ></textarea>
          </div>

          <div>
            <div class="flex items-center justify-between mb-1.5">
              <span class="text-xs font-semibold text-slate-700">Chọn giờ nhanh (giờ VN UTC+7)</span>
              <span class="text-[11px] text-slate-400">Tự sang ngày mai nếu &lt; 10 phút</span>
            </div>
            <div class="flex flex-wrap gap-1.5">
              ${QUICK_HOURS.map(h => `
                <button type="button" data-quick-hour="${h}" class="fb-quick-hour-btn px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 transition">${h}h</button>
              `).join('')}
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="fbSchedDate" class="block text-xs font-semibold text-slate-700 mb-1">Ngày đăng</label>
              <input type="date" id="fbSchedDate" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400" />
            </div>
            <div>
              <label for="fbSchedTime" class="block text-xs font-semibold text-slate-700 mb-1">Giờ đăng</label>
              <input type="time" id="fbSchedTime" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400" />
            </div>
          </div>

          <div>
            <span class="block text-xs font-semibold text-slate-700 mb-1.5">Tỉ lệ video gửi sang Facebook</span>
            <div class="grid grid-cols-2 gap-2">
              <label class="flex items-center gap-2 p-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 cursor-pointer">
                <input type="radio" name="fbSchedRatio" value="9:16" checked class="accent-indigo-600" />
                <div>
                  <div class="text-xs font-semibold text-slate-800">9:16 nền mờ</div>
                  <div class="text-[10px] text-slate-500">Chèn viền mờ Cloudinary</div>
                </div>
              </label>
              <label class="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-white cursor-pointer hover:bg-slate-50">
                <input type="radio" name="fbSchedRatio" value="original" class="accent-indigo-600" />
                <div>
                  <div class="text-xs font-semibold text-slate-800">Giữ nguyên gốc</div>
                  <div class="text-[10px] text-slate-500">Đỡ tốn credit nếu đã dọc</div>
                </div>
              </label>
            </div>
            <p id="fbSchedRatioAutoNote" class="hidden text-[11px] text-indigo-700 mt-1"></p>
          </div>

          <div class="rounded-xl bg-slate-50/80 border border-slate-200/80 p-3 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <label for="fbSchedComment" class="text-xs font-semibold text-slate-700">Bình luận đầu tiên (tùy chọn — link tiếp thị)</label>
              <div class="flex items-center gap-2 shrink-0">
                <button type="button" id="fbSchedSaveTplBtn" class="text-[11px] font-medium text-slate-500 hover:text-emerald-600 hover:underline">Lưu làm mẫu</button>
                <button type="button" id="fbSchedSpintaxBtn" class="text-[11px] font-medium text-indigo-600 hover:underline">Chèn mẫu</button>
              </div>
            </div>
            <textarea
              id="fbSchedComment"
              rows="2"
              class="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400 resize-y"
              placeholder="Hỗ trợ xoay vòng: {Câu 1|Câu 2|Câu 3} 👇 {link}"
            ></textarea>
            <div class="flex items-center gap-1.5">
              <input
                type="url"
                id="fbSchedLink"
                class="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
                placeholder="Link tiếp thị liên kết (tự lưu riêng theo thư mục)..."
              />
              <button type="button" id="fbSchedPasteLinkBtn" class="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 shrink-0" title="Dán link từ clipboard">Dán</button>
              <button type="button" id="fbSchedSaveLinkBtn" class="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 shrink-0" title="Lưu link cố định cho thư mục này">Lưu</button>
              <button type="button" id="fbSchedClearLinkBtn" class="px-2 py-1.5 rounded-lg text-[11px] font-medium bg-white text-slate-500 border border-slate-200 hover:text-red-600 hover:border-red-200 shrink-0" title="Xóa trắng ô link">Xóa</button>
            </div>
            <div id="fbSchedPreviewWrap" class="hidden flex items-start justify-between gap-2 text-[11px] text-slate-600 bg-white border border-slate-200/80 rounded-lg px-2.5 py-1.5">
              <div class="min-w-0 break-words leading-relaxed"><span class="font-semibold text-indigo-600">Xem trước:</span> <span id="fbSchedPreviewText"></span></div>
              <button type="button" id="fbSchedSpinPreviewBtn" class="text-[10px] font-semibold text-indigo-600 hover:underline shrink-0 mt-0.5">Xoay thử</button>
            </div>
            <p class="text-[10px] text-slate-400">Tự đăng sau giờ hẹn ~90 giây qua /api/auto-comment (cần quyền pages_manage_engagement).</p>
          </div>

          ${buildCtaBlockHtml('fbSched')}

          <div id="fbSchedTimeHint" class="text-xs rounded-xl px-3 py-2 bg-slate-50 border border-slate-200 text-slate-600"></div>
          <div id="fbSchedError" class="hidden text-xs rounded-xl px-3 py-2 bg-red-50 border border-red-200 text-red-700"></div>

          <div class="flex items-center justify-end gap-2 pt-1">
            <button type="button" id="fbSchedCancelBtn" class="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50 transition">Hủy</button>
            <button type="submit" id="fbSchedSubmitBtn" class="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 disabled:cursor-not-allowed transition">
              <span id="fbSchedSubmitLabel">Xác nhận lên lịch</span>
            </button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(wrap);
    modalEl = wrap;

    const cmtEl = wrap.querySelector('#fbSchedComment');
    const lnkEl = wrap.querySelector('#fbSchedLink');
    const prevWrap = wrap.querySelector('#fbSchedPreviewWrap');
    const prevText = wrap.querySelector('#fbSchedPreviewText');
    const refreshModalPreview = () => updateCommentPreview(cmtEl, lnkEl, prevWrap, prevText);

    wrap.addEventListener('click', e => { if (e.target === wrap && !isSubmitting) close(); });
    wrap.querySelector('#fbSchedCloseBtn').addEventListener('click', () => { if (!isSubmitting) close(); });
    wrap.querySelector('#fbSchedCancelBtn').addEventListener('click', () => { if (!isSubmitting) close(); });

    wrap.querySelectorAll('.fb-quick-hour-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const hour = Number(btn.getAttribute('data-quick-hour'));
        const t = computeQuickHourTarget(hour);
        modalEl.querySelector('#fbSchedDate').value = t.dateStr;
        modalEl.querySelector('#fbSchedTime').value = t.timeStr;
        highlightQuickButtons(modalEl, 'fb-quick-hour-btn', hour);
        renderTimeHint(modalEl.querySelector('#fbSchedTimeHint'), t.dateStr, t.timeStr, t.rolled ? `Mốc ${hour}h hôm nay đã qua hoặc <10 phút → đã tự chuyển sang ngày mai.` : '');
      });
    });

    const onDateTimeInput = () => {
      renderTimeHint(
        modalEl.querySelector('#fbSchedTimeHint'),
        modalEl.querySelector('#fbSchedDate').value,
        modalEl.querySelector('#fbSchedTime').value,
        ''
      );
    };
    wrap.querySelector('#fbSchedDate').addEventListener('input', onDateTimeInput);
    wrap.querySelector('#fbSchedTime').addEventListener('input', onDateTimeInput);
    cmtEl.addEventListener('input', refreshModalPreview);
    lnkEl.addEventListener('input', refreshModalPreview);
    wrap.querySelector('#fbSchedSpinPreviewBtn').addEventListener('click', refreshModalPreview);

    wrap.querySelector('#fbSchedSpintaxBtn').addEventListener('click', () => {
      cmtEl.value = readSpintaxTemplate(activeVideo?.folderId || 'chung');
      refreshModalPreview();
      cmtEl.focus();
    });
    wrap.querySelector('#fbSchedSaveTplBtn').addEventListener('click', e => {
      const v = (cmtEl?.value || '').trim();
      if (!v) return;
      saveSpintaxTemplate(v, activeVideo?.folderId || 'chung');
      saveLastComment(v);
      flashSavedLabel(e.currentTarget, 'Lưu làm mẫu', 'Đã lưu mẫu!');
    });
    wrap.querySelector('#fbSchedPasteLinkBtn').addEventListener('click', () => pasteIntoInput(lnkEl, refreshModalPreview));
    wrap.querySelector('#fbSchedSaveLinkBtn').addEventListener('click', e => {
      const v = (lnkEl?.value || '').trim();
      saveLinkForFolder(v, activeVideo?.folderId || 'chung');
      flashSavedLabel(e.currentTarget, 'Lưu', v ? 'Đã lưu!' : 'Đã gỡ!');
    });
    wrap.querySelector('#fbSchedClearLinkBtn').addEventListener('click', () => {
      lnkEl.value = '';
      refreshModalPreview();
      lnkEl.focus();
    });
    bindCtaBlock(wrap, 'fbSched', () => activeVideo?.folderId || 'chung');
    wrap.querySelector('#fbSchedForm').addEventListener('submit', handleModalSubmit);
    window.addEventListener('cloudvideo:cta-updated', e => {
      if (!e?.detail?.fromCloud || !activeVideo || wrap.classList.contains('hidden')) return;
      const fid = activeVideo.folderId || 'chung';
      if (cmtEl && document.activeElement !== cmtEl) cmtEl.value = readSpintaxTemplate(fid);
      if (lnkEl && document.activeElement !== lnkEl) lnkEl.value = readSavedLink(fid);
      refreshModalPreview();
    });

    return wrap;
  }

  function setModalError(msg) {
    const el = modalEl.querySelector('#fbSchedError');
    if (!msg) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function setModalSubmitting(loading, labelText) {
    isSubmitting = loading;
    modalEl.querySelector('#fbSchedSubmitBtn').disabled = loading;
    modalEl.querySelector('#fbSchedCancelBtn').disabled = loading;
    modalEl.querySelector('#fbSchedCloseBtn').disabled = loading;
    modalEl.querySelector('#fbSchedSubmitLabel').textContent = loading
      ? (labelText || 'Đang xử lý Cloudinary & gửi FB...')
      : 'Xác nhận lên lịch';
  }

  async function handleModalSubmit(e) {
    e.preventDefault();
    if (isSubmitting || !activeVideo) return;

    setModalError('');
    const pageIds = Array.from(modalEl.querySelectorAll('.fb-page-checkbox:checked')).map(el => el.value);
    if (Array.isArray(cachedPages) && cachedPages.length > 0 && pageIds.length === 0) {
      setModalError('Vui lòng chọn ít nhất 1 Fanpage để lên lịch.');
      return;
    }

    const unix = renderTimeHint(
      modalEl.querySelector('#fbSchedTimeHint'),
      modalEl.querySelector('#fbSchedDate').value,
      modalEl.querySelector('#fbSchedTime').value,
      ''
    );
    if (!unix) {
      setModalError('Vui lòng chọn thời gian hợp lệ (cách hiện tại từ 10 phút đến 29 ngày).');
      return;
    }

    const description = modalEl.querySelector('#fbSchedCaption').value.trim();
    const rawCommentTpl = (modalEl.querySelector('#fbSchedComment')?.value || '').trim();
    const rawLink = (modalEl.querySelector('#fbSchedLink')?.value || '').trim();
    if (rawCommentTpl) saveLastComment(rawCommentTpl);
    const firstComment = composeCommentWithLink(rawCommentTpl, rawLink);
    if (firstComment && !hasHttpUrl(firstComment)) {
      const okProceed = window.confirm('Bình luận đầu tiên đang chưa có link (https://...). Bạn vẫn muốn lên lịch chứ?');
      if (!okProceed) return;
    }
    const ratioInput = modalEl.querySelector('input[name="fbSchedRatio"]:checked');
    const ratio = ratioInput ? ratioInput.value : '9:16';

    saveFolderPagePref(activeVideo.folderId, pageIds);
    window.CloudVideoCtaStudio?.pushToCloud?.({ immediate: true });
    setModalSubmitting(true, pageIds.length > 1 ? `Đang xử lý & hẹn lịch cho ${pageIds.length} trang...` : 'Đang xử lý Cloudinary & gửi FB...');

    try {
      const res = await fetch('/api/schedule-reel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pageIds,
          publicId: activeVideo.publicId || '',
          cloudinaryUrl: activeVideo.url,
          description,
          firstComment,
          cta: readCtaPayloadFrom(modalEl, 'fbSched', activeVideo?.folderId || 'chung'),
          scheduledUnixTime: unix,
          ratio,
          title: activeVideo.title || '',
          fileName: activeVideo.fileName || '',
          posted: Boolean(activeVideo.posted)
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Lỗi server (HTTP ${res.status})`);
      }

      if (typeof activeCallbacks.onScheduled === 'function') {
        activeCallbacks.onScheduled({
          videoId: activeVideo.id,
          fbReelId: data.video_id,
          fbPages: data.fbPages || '',
          scheduledAt: data.scheduledUnixTime || unix,
          warning: data.warning || ''
        });
      }
      close();
    } catch (err) {
      setModalError(err?.message || 'Không thể lên lịch đăng Reels.');
    } finally {
      setModalSubmitting(false);
    }
  }

  async function open(video, callbacks) {
    if (!video || !video.url) return;
    ensureModal();
    activeVideo = video;
    activeCallbacks = callbacks || {};

    const folderId = video.folderId || 'chung';
    modalEl.querySelector('#fbSchedFileName').textContent = video.fileName || '';
    modalEl.querySelector('#fbSchedCaption').value = video.title || '';
    const cmtEl = modalEl.querySelector('#fbSchedComment');
    const lnkEl = modalEl.querySelector('#fbSchedLink');
    if (cmtEl) cmtEl.value = readSpintaxTemplate(folderId);
    if (lnkEl) lnkEl.value = readSavedLink(folderId);
    syncCtaBlock(modalEl, 'fbSched', folderId);
    updateCommentPreview(
      cmtEl,
      lnkEl,
      modalEl.querySelector('#fbSchedPreviewWrap'),
      modalEl.querySelector('#fbSchedPreviewText')
    );

    setModalError('');
    setModalSubmitting(false);

    const vw = Number(video.width) || 0;
    const vh = Number(video.height) || 0;
    const ratioNoteEl = modalEl.querySelector('#fbSchedRatioAutoNote');
    const isVertical = vw > 0 && vh > 0 && vh > vw * 1.1;
    const autoRatioVal = isVertical ? 'original' : '9:16';
    const ratioRadio = modalEl.querySelector(`input[name="fbSchedRatio"][value="${autoRatioVal}"]`);
    if (ratioRadio) ratioRadio.checked = true;
    if (ratioNoteEl) {
      if (vw > 0 && vh > 0) {
        ratioNoteEl.textContent = isVertical
          ? `Video đã dọc (${vw}×${vh}) → tự chọn Giữ nguyên gốc để đỡ tốn credit.`
          : `Video đang ngang/vuông (${vw}×${vh}) → tự chọn 9:16 nền mờ.`;
        ratioNoteEl.classList.remove('hidden');
      } else {
        ratioNoteEl.classList.add('hidden');
      }
    }

    const def = pickDefaultQuickSlot();
    modalEl.querySelector('#fbSchedDate').value = def.dateStr;
    modalEl.querySelector('#fbSchedTime').value = def.timeStr;
    highlightQuickButtons(modalEl, 'fb-quick-hour-btn', def.hour);
    renderTimeHint(
      modalEl.querySelector('#fbSchedTimeHint'),
      def.dateStr,
      def.timeStr,
      def.rolled ? `Mốc ${def.hour}h hôm nay đã qua → đã tự chuyển sang ngày mai.` : ''
    );

    if (video.scheduledAt && Number(video.scheduledAt) > Math.floor(Date.now() / 1000)) {
      const p = getVnParts(Number(video.scheduledAt) * 1000);
      modalEl.querySelector('#fbSchedDate').value = toDateInputValue(p);
      modalEl.querySelector('#fbSchedTime').value = toTimeInputValue(p);
      highlightQuickButtons(modalEl, 'fb-quick-hour-btn', -1);
      renderTimeHint(
        modalEl.querySelector('#fbSchedTimeHint'),
        toDateInputValue(p),
        toTimeInputValue(p),
        video.fbPages ? `Đang có lịch trên: ${video.fbPages}.` : 'Video này đang có lịch hẹn.'
      );
    }

    modalEl.classList.remove('hidden');
    const pages = await loadPages();
    renderPageCheckboxesInto(modalEl.querySelector('#fbSchedPagesContainer'), pages, folderId, 'fb-page');
  }

  function close() {
    if (!modalEl) return;
    modalEl.classList.add('hidden');
    activeVideo = null;
  }

  // ==================== PHẦN 2: CÔNG TẮC GẠT TRONG TAB TẢI LÊN ====================

  function syncUploadButtonState() {
    const btn = document.getElementById('saveToCloudBtn');
    if (!btn) return;
    const span = btn.querySelector('span');
    const delOnly = Boolean(uploadCardEl && uploadCardEl.querySelector('#upFbDeleteAfter')?.checked);
    if (uploadEnabled) {
      btn.classList.remove('bg-blue-600', 'hover:bg-blue-700');
      btn.classList.add('bg-indigo-600', 'hover:bg-indigo-700');
      if (span) span.textContent = delOnly ? 'Lên lịch FB (không lưu kho Cloudinary)' : 'Tải lên & Lên lịch Facebook Reels';
    } else {
      btn.classList.remove('bg-indigo-600', 'hover:bg-indigo-700');
      btn.classList.add('bg-blue-600', 'hover:bg-blue-700');
      if (span) span.textContent = 'Lưu & Đồng bộ lên Cloudinary';
    }
  }

  function updateUploadTimeHint(extraNote) {
    if (!uploadCardEl) return null;
    return renderTimeHint(
      uploadCardEl.querySelector('#upFbTimeHint'),
      uploadCardEl.querySelector('#upFbDate').value,
      uploadCardEl.querySelector('#upFbTime').value,
      extraNote || ''
    );
  }

  function applyUploadRatioAutoDetect() {
    if (!uploadCardEl) return;
    const preview = document.getElementById('uploadPreviewVideo');
    const noteEl = uploadCardEl.querySelector('#upFbRatioAutoNote');
    if (!preview || !preview.videoWidth || !preview.videoHeight) {
      if (noteEl) noteEl.classList.add('hidden');
      return;
    }

    const isVertical = preview.videoHeight > preview.videoWidth * 1.1;
    const targetVal = isVertical ? 'original' : '9:16';
    const radio = uploadCardEl.querySelector(`input[name="upFbRatio"][value="${targetVal}"]`);
    if (radio) radio.checked = true;

    if (noteEl) {
      uploadRatioAutoNote = isVertical
        ? `Video đã dọc (${preview.videoWidth}×${preview.videoHeight}) → tự chọn Giữ nguyên gốc để đỡ tốn credit.`
        : `Video đang ngang/vuông (${preview.videoWidth}×${preview.videoHeight}) → tự chọn 9:16 nền mờ.`;
      noteEl.textContent = uploadRatioAutoNote;
      noteEl.classList.remove('hidden');
    }
  }

  function initUploadSection({ getActiveFolderId } = {}) {
    if (typeof getActiveFolderId === 'function') {
      uploadGetFolderId = getActiveFolderId;
    }
    const anchor = document.getElementById('uploadProgressWrap');
    if (!anchor || uploadCardEl) return;

    const card = document.createElement('div');
    card.id = 'uploadFbScheduleCard';
    card.className = 'rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-3 transition';
    card.innerHTML = `
      <div class="flex items-center justify-between gap-3">
        <label for="upFbScheduleToggle" class="flex items-center gap-2.5 cursor-pointer select-none">
          <input id="upFbScheduleToggle" type="checkbox" class="sr-only peer" />
          <div class="relative w-9 h-5 bg-slate-300 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-indigo-200 rounded-full peer peer-checked:bg-indigo-600 after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-4"></div>
          <span class="text-xs sm:text-sm font-medium text-slate-800">Lên lịch đăng Facebook Reels luôn sau khi tải lên</span>
        </label>
        <span class="hidden sm:inline-flex text-[11px] font-medium text-indigo-600 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-full">1 bước</span>
      </div>

      <div id="upFbScheduleBody" class="hidden space-y-3 pt-2 border-t border-slate-200/80">
        <div>
          <div class="flex items-center justify-between mb-1.5">
            <span class="text-xs font-semibold text-slate-700">Đăng lên Fanpage</span>
            <span class="text-[11px] text-slate-400">Tự nhớ theo thư mục</span>
          </div>
          <div id="upFbPagesContainer" class="flex flex-wrap gap-1.5">
            <span class="text-xs text-slate-400">Đang tải danh sách Fanpage...</span>
          </div>
        </div>

        <div>
          <div class="flex items-center justify-between mb-1.5">
            <span class="text-xs font-semibold text-slate-700">Chọn giờ nhanh (UTC+7)</span>
            <span class="text-[11px] text-slate-400">Tự sang ngày mai nếu &lt; 10 phút</span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${QUICK_HOURS.map(h => `
              <button type="button" data-quick-hour="${h}" class="up-fb-quick-hour-btn px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 transition">${h}h</button>
            `).join('')}
          </div>
        </div>

        <div class="grid grid-cols-2 gap-2.5">
          <div>
            <label for="upFbDate" class="block text-[11px] font-semibold text-slate-600 mb-1">Ngày đăng</label>
            <input type="date" id="upFbDate" class="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400" />
          </div>
          <div>
            <label for="upFbTime" class="block text-[11px] font-semibold text-slate-600 mb-1">Giờ đăng</label>
            <input type="time" id="upFbTime" class="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400" />
          </div>
        </div>

        <div>
          <span class="block text-[11px] font-semibold text-slate-600 mb-1">Tỉ lệ video gửi Facebook</span>
          <div class="grid grid-cols-2 gap-2">
            <label class="flex items-center gap-2 p-2 rounded-lg border border-indigo-200 bg-white cursor-pointer">
              <input type="radio" name="upFbRatio" value="9:16" checked class="accent-indigo-600" />
              <span class="text-xs font-semibold text-slate-800">9:16 nền mờ</span>
            </label>
            <label class="flex items-center gap-2 p-2 rounded-lg border border-slate-200 bg-white cursor-pointer">
              <input type="radio" name="upFbRatio" value="original" class="accent-indigo-600" />
              <span class="text-xs font-semibold text-slate-800">Giữ nguyên gốc</span>
            </label>
          </div>
          <p id="upFbRatioAutoNote" class="hidden text-[11px] text-indigo-700 mt-1"></p>
        </div>

        <div class="rounded-xl bg-white/80 border border-slate-200/80 p-2.5 space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <label for="upFbComment" class="text-[11px] font-semibold text-slate-600">Bình luận đầu tiên (tùy chọn — link tiếp thị)</label>
            <div class="flex items-center gap-2 shrink-0">
              <button type="button" id="upFbSaveTplBtn" class="text-[11px] font-medium text-slate-500 hover:text-emerald-600 hover:underline">Lưu làm mẫu</button>
              <button type="button" id="upFbSpintaxBtn" class="text-[11px] font-medium text-indigo-600 hover:underline">Chèn mẫu</button>
            </div>
          </div>
          <textarea
            id="upFbComment"
            rows="2"
            class="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400 resize-y"
            placeholder="Hỗ trợ xoay vòng: {Câu 1|Câu 2|Câu 3} 👇 {link}"
          ></textarea>
          <div class="flex items-center gap-1.5">
            <input
              type="url"
              id="upFbLink"
              class="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              placeholder="Link tiếp thị liên kết (tự lưu riêng theo thư mục)..."
            />
            <button type="button" id="upFbPasteLinkBtn" class="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 shrink-0" title="Dán link từ clipboard">Dán</button>
            <button type="button" id="upFbSaveLinkBtn" class="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 shrink-0" title="Lưu link cố định cho thư mục này">Lưu</button>
            <button type="button" id="upFbClearLinkBtn" class="px-2 py-1.5 rounded-lg text-[11px] font-medium bg-white text-slate-500 border border-slate-200 hover:text-red-600 hover:border-red-200 shrink-0" title="Xóa trắng ô link">Xóa</button>
          </div>
          <div id="upFbPreviewWrap" class="hidden flex items-start justify-between gap-2 text-[11px] text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-1.5">
            <div class="min-w-0 break-words leading-relaxed"><span class="font-semibold text-indigo-600">Xem trước:</span> <span id="upFbPreviewText"></span></div>
            <button type="button" id="upFbSpinPreviewBtn" class="text-[10px] font-semibold text-indigo-600 hover:underline shrink-0 mt-0.5">Xoay thử</button>
          </div>
        </div>

        ${buildCtaBlockHtml('upFb')}

        <label class="flex items-start gap-2.5 p-2.5 rounded-xl bg-amber-50/70 border border-amber-200/80 cursor-pointer select-none">
          <input id="upFbDeleteAfter" type="checkbox" class="mt-0.5 accent-amber-600" />
          <span class="text-xs text-amber-900 leading-snug">
            <strong>Chỉ đăng FB</strong> — tự xóa bản tạm trên Cloudinary sau khi Facebook nhận xong video (không chiếm dung lượng kho Đã lưu).
          </span>
        </label>

        <div id="upFbTimeHint" class="text-xs rounded-xl px-3 py-2 bg-white border border-slate-200 text-slate-600"></div>
      </div>
    `;

    anchor.parentNode.insertBefore(card, anchor);
    uploadCardEl = card;

    const toggle = card.querySelector('#upFbScheduleToggle');
    const body = card.querySelector('#upFbScheduleBody');
    const upCmt = card.querySelector('#upFbComment');
    const upLnk = card.querySelector('#upFbLink');
    const upPrevWrap = card.querySelector('#upFbPreviewWrap');
    const upPrevText = card.querySelector('#upFbPreviewText');
    const refreshUploadPreview = () => updateCommentPreview(upCmt, upLnk, upPrevWrap, upPrevText);

    const def = pickDefaultQuickSlot();
    card.querySelector('#upFbDate').value = def.dateStr;
    card.querySelector('#upFbTime').value = def.timeStr;
    highlightQuickButtons(card, 'up-fb-quick-hour-btn', def.hour);
    updateUploadTimeHint(def.rolled ? `Mốc ${def.hour}h hôm nay đã qua → đã tự chuyển sang ngày mai.` : '');

    toggle.addEventListener('change', async () => {
      uploadEnabled = toggle.checked;
      body.classList.toggle('hidden', !uploadEnabled);
      card.className = uploadEnabled
        ? 'rounded-xl bg-indigo-50/40 border border-indigo-200 p-3 space-y-3 transition'
        : 'rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-3 transition';
      syncUploadButtonState();

      if (uploadEnabled) {
        applyUploadRatioAutoDetect();
        const folderId = uploadGetFolderId() || 'chung';
        if (upCmt && !upCmt.value.trim()) upCmt.value = readSpintaxTemplate(folderId);
        if (upLnk && !upLnk.value.trim()) upLnk.value = readSavedLink(folderId);
        refreshUploadPreview();
        const pages = await loadPages();
        renderPageCheckboxesInto(card.querySelector('#upFbPagesContainer'), pages, folderId, 'up-fb-page');
      }
    });

    card.querySelectorAll('.up-fb-quick-hour-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const hour = Number(btn.getAttribute('data-quick-hour'));
        const t = computeQuickHourTarget(hour);
        card.querySelector('#upFbDate').value = t.dateStr;
        card.querySelector('#upFbTime').value = t.timeStr;
        highlightQuickButtons(card, 'up-fb-quick-hour-btn', hour);
        updateUploadTimeHint(t.rolled ? `Mốc ${hour}h hôm nay đã qua hoặc <10 phút → đã tự chuyển sang ngày mai.` : '');
      });
    });

    card.querySelector('#upFbDate').addEventListener('input', () => updateUploadTimeHint(''));
    card.querySelector('#upFbTime').addEventListener('input', () => updateUploadTimeHint(''));
    bindCtaBlock(card, 'upFb', () => uploadGetFolderId() || 'chung');
    card.querySelector('#upFbDeleteAfter').addEventListener('change', syncUploadButtonState);

    const initialFolderId = uploadGetFolderId() || 'chung';
    if (upCmt) upCmt.value = readSpintaxTemplate(initialFolderId);
    if (upLnk) upLnk.value = readSavedLink(initialFolderId);
    syncCtaBlock(card, 'upFb', initialFolderId);
    refreshUploadPreview();

    upCmt.addEventListener('input', refreshUploadPreview);
    upLnk.addEventListener('input', refreshUploadPreview);
    card.querySelector('#upFbSpinPreviewBtn').addEventListener('click', refreshUploadPreview);

    card.querySelector('#upFbSpintaxBtn').addEventListener('click', () => {
      if (!upCmt) return;
      upCmt.value = readSpintaxTemplate(uploadGetFolderId() || 'chung');
      refreshUploadPreview();
      upCmt.focus();
    });
    card.querySelector('#upFbPasteLinkBtn').addEventListener('click', () => pasteIntoInput(upLnk, refreshUploadPreview));
    card.querySelector('#upFbSaveLinkBtn').addEventListener('click', e => {
      const v = (upLnk?.value || '').trim();
      saveLinkForFolder(v, uploadGetFolderId() || 'chung');
      flashSavedLabel(e.currentTarget, 'Lưu', v ? 'Đã lưu!' : 'Đã gỡ!');
    });
    card.querySelector('#upFbClearLinkBtn').addEventListener('click', () => {
      upLnk.value = '';
      refreshUploadPreview();
      upLnk.focus();
    });
    card.querySelector('#upFbSaveTplBtn').addEventListener('click', e => {
      const v = (upCmt?.value || '').trim();
      if (!v) return;
      saveSpintaxTemplate(v, uploadGetFolderId() || 'chung');
      saveLastComment(v);
      flashSavedLabel(e.currentTarget, 'Lưu làm mẫu', 'Đã lưu mẫu!');
    });

    // Tự động nhận diện video dọc/ngang ngay khi chọn file preview
    const previewVideo = document.getElementById('uploadPreviewVideo');
    if (previewVideo) {
      previewVideo.addEventListener('loadedmetadata', () => {
        applyUploadRatioAutoDetect();
      });
    }

    syncUploadButtonState();
    window.addEventListener('cloudvideo:cta-updated', e => {
      if (!e?.detail?.fromCloud || !uploadCardEl) return;
      const fid = uploadGetFolderId() || 'chung';
      if (upCmt && document.activeElement !== upCmt) upCmt.value = readSpintaxTemplate(fid);
      if (upLnk && document.activeElement !== upLnk) upLnk.value = readSavedLink(fid);
      refreshUploadPreview();
    });
  }

  function refreshUploadPagesForFolder(folderId) {
    if (!uploadCardEl) return;
    const fid = folderId || 'chung';
    const upCmt = uploadCardEl.querySelector('#upFbComment');
    const upLnk = uploadCardEl.querySelector('#upFbLink');
    if (upCmt) upCmt.value = readSpintaxTemplate(fid);
    if (upLnk) upLnk.value = readSavedLink(fid);
    syncCtaBlock(uploadCardEl, 'upFb', fid);
    updateCommentPreview(
      upCmt,
      upLnk,
      uploadCardEl.querySelector('#upFbPreviewWrap'),
      uploadCardEl.querySelector('#upFbPreviewText')
    );
    if (uploadEnabled && Array.isArray(cachedPages)) {
      renderPageCheckboxesInto(uploadCardEl.querySelector('#upFbPagesContainer'), cachedPages, fid, 'up-fb-page');
    }
  }

  function isUploadScheduleEnabled() {
    return Boolean(uploadEnabled && uploadCardEl);
  }

  function validateUploadSchedule(folderId) {
    if (!isUploadScheduleEnabled()) return { ok: true, enabled: false };

    const pageIds = Array.from(uploadCardEl.querySelectorAll('.up-fb-page-checkbox:checked')).map(el => el.value);
    if (pagesLoadError) {
      return { ok: false, error: pagesLoadError };
    }
    if (Array.isArray(cachedPages) && cachedPages.length > 0 && pageIds.length === 0) {
      return { ok: false, error: 'Vui lòng chọn ít nhất 1 Fanpage để lên lịch.' };
    }

    const unix = updateUploadTimeHint('');
    if (!unix) {
      return { ok: false, error: 'Vui lòng chọn thời gian đăng Facebook hợp lệ (cách hiện tại từ 10 phút đến 29 ngày).' };
    }

    const ratioInput = uploadCardEl.querySelector('input[name="upFbRatio"]:checked');
    const ratio = ratioInput ? ratioInput.value : '9:16';
    const deleteFromCloudinaryAfter = Boolean(uploadCardEl.querySelector('#upFbDeleteAfter')?.checked);
    const rawCommentTpl = (uploadCardEl.querySelector('#upFbComment')?.value || '').trim();
    const rawLink = (uploadCardEl.querySelector('#upFbLink')?.value || '').trim();
    if (rawCommentTpl) saveLastComment(rawCommentTpl);
    const firstComment = composeCommentWithLink(rawCommentTpl, rawLink);
    if (firstComment && !hasHttpUrl(firstComment)) {
      const okProceed = window.confirm('Bình luận đầu tiên đang chưa có link (https://...). Bạn vẫn muốn lên lịch chứ?');
      if (!okProceed) {
        return { ok: false, error: 'Đã tạm dừng để bạn gắn thêm link tiếp thị.' };
      }
    }

    saveFolderPagePref(folderId || uploadGetFolderId() || 'chung', pageIds);
    window.CloudVideoCtaStudio?.pushToCloud?.({ immediate: true });
    const cta = readCtaPayloadFrom(uploadCardEl, 'upFb', folderId || uploadGetFolderId() || 'chung');
    return { ok: true, enabled: true, pageIds, scheduledUnixTime: unix, ratio, deleteFromCloudinaryAfter, firstComment, cta };
  }

  async function scheduleAfterUpload({ publicId, cloudinaryUrl, description, title, fileName, pageIds, scheduledUnixTime, ratio, deleteFromCloudinaryAfter, firstComment, cta }) {
    const res = await fetch('/api/schedule-reel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pageIds,
        publicId,
        cloudinaryUrl,
        description,
        scheduledUnixTime,
        ratio,
        firstComment: String(firstComment || '').trim(),
        ...(cta ? { cta } : {}),
        deleteFromCloudinaryAfter: Boolean(deleteFromCloudinaryAfter),
        title,
        fileName,
        posted: false
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || `Lỗi hẹn lịch FB (HTTP ${res.status})`);
    }
    return data;
  }

  window.CloudVideoFbScheduler = {
    open,
    close,
    formatBadge,
    formatFullVn,
    initUploadSection,
    refreshUploadPagesForFolder,
    isUploadScheduleEnabled,
    validateUploadSchedule,
    scheduleAfterUpload,
    syncUploadButtonState,
    DEFAULT_SPINTAX,
    hasHttpUrl,
    composeCommentWithLink,
    resolveSpintaxSample
  };
})();
