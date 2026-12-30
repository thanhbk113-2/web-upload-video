(function () {
  const QUICK_HOURS = [6, 11, 19, 20, 21];
  const STORAGE_KEY_CFG = "cloudvideo_tiktok_cfg_v1";
  const STORAGE_KEY_HIST = "cloudvideo_tiktok_history_v1";
  const STORAGE_KEY_URLS = "cloudvideo_tiktok_urls_v1";
  const STORAGE_KEY_META = "cloudvideo_tiktok_cloud_meta_v1";
  const CLOUD_CACHE_TTL_MS = 5 * 60 * 1000;
  const MAX_HISTORY = 200;

  function loadSavedUrls() {
    try {
      return localStorage.getItem(STORAGE_KEY_URLS) || "";
    } catch {
      return "";
    }
  }

  function saveUrls(val) {
    state.urlsText = String(val || "");
    try {
      if (state.urlsText) localStorage.setItem(STORAGE_KEY_URLS, state.urlsText);
      else localStorage.removeItem(STORAGE_KEY_URLS);
    } catch {}
  }

  function loadCloudMeta() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY_META) || "{}");
    } catch {
      return {};
    }
  }

  function saveCloudMeta(patch) {
    const next = { ...loadCloudMeta(), ...patch };
    try {
      localStorage.setItem(STORAGE_KEY_META, JSON.stringify(next));
    } catch {}
    return next;
  }

  function loadCfg() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY_CFG) || "{}");
    } catch {
      return {};
    }
  }

  function saveCfg(cfg) {
    try {
      localStorage.setItem(STORAGE_KEY_CFG, JSON.stringify(cfg));
    } catch {}
  }

  function loadHistory() {
    try {
      const arr = JSON.parse(localStorage.getItem(STORAGE_KEY_HIST) || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function saveHistoryLocal(items) {
    const trimmed = (Array.isArray(items) ? items : []).slice(0, MAX_HISTORY);
    try {
      localStorage.setItem(STORAGE_KEY_HIST, JSON.stringify(trimmed));
    } catch {}
    return trimmed;
  }

  function mergeHistory(a, b) {
    const map = new Map();
    for (const h of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
      if (!h || typeof h !== "object") continue;
      const key = `${h.pageId || ""}|${h.tiktokVideoId || h.sourceUrl || h.title || ""}|${h.scheduledAt || 0}`;
      if (!map.has(key)) map.set(key, h);
    }
    return Array.from(map.values())
      .sort((x, y) => Number(y.createdAt || y.scheduledAt || 0) - Number(x.createdAt || x.scheduledAt || 0))
      .slice(0, MAX_HISTORY);
  }

  function pushHistory(entries) {
    return saveHistoryLocal(mergeHistory(entries, loadHistory()));
  }

  function getFbHelpers() {
    const h = window.CloudVideoFbScheduler || {};
    return {
      DEFAULT_SPINTAX: h.DEFAULT_SPINTAX || "",
      hasHttpUrl: h.hasHttpUrl || ((t) => /https?:\/\/\S+/i.test(String(t || ""))),
      composeCommentWithLink:
        h.composeCommentWithLink ||
        ((tpl, lnk) => {
          const a = String(tpl || "").trim();
          const b = String(lnk || "").trim();
          if (!b) return a.replace(/\{link\}/gi, "").trim();
          if (!a) return b;
          return /\{link\}/i.test(a) ? a.replace(/\{link\}/gi, b).trim() : `${a} ${b}`;
        }),
      resolveSpintaxSample: h.resolveSpintaxSample || ((t) => String(t || "").trim()),
    };
  }

  function flashSaved(btn, origLabel, doneLabel) {
    if (!btn) return;
    btn.textContent = doneLabel;
    btn.disabled = true;
    setTimeout(() => {
      btn.textContent = origLabel;
      btn.disabled = false;
    }, 1500);
  }

  const initialCfg = loadCfg();
  const state = {
    active: false,
    subTab: "bulk", // bulk | api | history
    urlsText: loadSavedUrls(),
    videos: [],
    pages: [],
    selectedPageIds: new Set(
      Array.isArray(initialCfg.selectedPageIds)
        ? initialCfg.selectedPageIds.map(String)
        : [],
    ),
    pageOverrides: {}, // pageId -> 'YYYY-MM-DDTHH:mm'
    mode: initialCfg.mode === "same" ? "same" : "spread", // spread | same
    intervalMinutes: Math.max(10, Number(initialCfg.intervalMinutes) || 120),
    startDate: "",
    selectedHours:
      Array.isArray(initialCfg.selectedHours) && initialCfg.selectedHours.length
        ? initialCfg.selectedHours.map(Number)
        : [6],
    startMinute: 0,
    autoComment: initialCfg.autoComment !== false,
    firstCommentTemplate:
      typeof initialCfg.firstCommentTemplate === "string"
        ? initialCfg.firstCommentTemplate
        : "",
    affiliateLink: String(initialCfg.affiliateLink || ""),
    ctaPreset: "",
    noWatermark: initialCfg.noWatermark !== false,
    hashtagMode: initialCfg.hashtagMode === "custom" ? "custom" : "keep", // keep | custom
    customHashtags: String(initialCfg.customHashtags || ""),
    folderSlug: "tiktok-imported",
    loadingResolve: false,
    loadingSchedule: false,
    syncingCloud: false,
    cloudHint: "",
    notice: null, // { msg, type: 'success'|'error'|'info' }
    apiStatus: null,
  };

  function setNotice(msg, type = "info") {
    state.notice = msg ? { msg: String(msg), type } : null;
  }

  function updateSidebarNavActive() {
    document.querySelectorAll("[data-tt-nav]").forEach((btn) => {
      const isMatch = state.active && btn.getAttribute("data-tt-nav") === state.subTab;
      btn.className = isMatch
        ? "w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium bg-blue-50 text-blue-700 transition"
        : "w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition";
    });
  }

  function buildConfigSnapshot() {
    const existingCfg = loadCfg();
    return {
      hashtagMode: state.hashtagMode === "custom" ? "custom" : "keep",
      customHashtags: String(state.customHashtags || ""),
      mode: state.mode === "same" ? "same" : "spread",
      selectedHours: getSortedHours(),
      intervalMinutes: Math.max(10, Number(state.intervalMinutes || 120)),
      noWatermark: Boolean(state.noWatermark),
      autoComment: Boolean(state.autoComment),
      selectedPageIds: Array.from(state.selectedPageIds).map(String).sort(),
      tiktokApiUrl: String(existingCfg.tiktokApiUrl || "").trim(),
      firstCommentTemplate: String(state.firstCommentTemplate || ""),
      affiliateLink: String(state.affiliateLink || "").trim(),
    };
  }

  function applyConfigToState(cfg) {
    if (!cfg || typeof cfg !== "object") return;
    if (cfg.hashtagMode === "custom" || cfg.hashtagMode === "keep")
      state.hashtagMode = cfg.hashtagMode;
    if (typeof cfg.customHashtags === "string")
      state.customHashtags = cfg.customHashtags;
    if (cfg.mode === "same" || cfg.mode === "spread") state.mode = cfg.mode;
    if (Array.isArray(cfg.selectedHours) && cfg.selectedHours.length) {
      state.selectedHours = cfg.selectedHours.map(Number);
    }
    if (Number.isFinite(Number(cfg.intervalMinutes)) && Number(cfg.intervalMinutes) >= 10) {
      state.intervalMinutes = Math.round(Number(cfg.intervalMinutes));
    }
    if (typeof cfg.noWatermark === "boolean") state.noWatermark = cfg.noWatermark;
    if (typeof cfg.autoComment === "boolean") state.autoComment = cfg.autoComment;
    if (typeof cfg.firstCommentTemplate === "string")
      state.firstCommentTemplate = cfg.firstCommentTemplate;
    if (typeof cfg.affiliateLink === "string")
      state.affiliateLink = cfg.affiliateLink;
    if (Array.isArray(cfg.selectedPageIds)) {
      state.selectedPageIds = new Set(cfg.selectedPageIds.map(String));
    }
    saveCfg({ ...loadCfg(), ...cfg });
  }

  function persistLocalConfig() {
    saveCfg(buildConfigSnapshot());
  }

  function computeStateHash(config, history) {
    return JSON.stringify({ config, history });
  }

  function isCloudDirty() {
    const meta = loadCloudMeta();
    const curHash = computeStateHash(buildConfigSnapshot(), loadHistory());
    return Boolean(meta.lastSavedHash && meta.lastSavedHash !== curHash);
  }

  async function syncFromCloud(force = false) {
    const meta = loadCloudMeta();
    if (!force && meta.lastFetchedAt && Date.now() - meta.lastFetchedAt < CLOUD_CACHE_TTL_MS) {
      return;
    }
    state.syncingCloud = true;
    state.cloudHint = "Đang đồng bộ...";
    if (state.active) render();
    try {
      const res = await fetch("/api/tiktok-bulk?action=get_state", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Lỗi đồng bộ");
      const cloudHistory = Array.isArray(data.history) ? data.history : [];
      const mergedHistory = saveHistoryLocal(mergeHistory(loadHistory(), cloudHistory));
      const localDirty = isCloudDirty();
      if (data.config && (force || !localDirty)) {
        applyConfigToState(data.config);
      }
      const nextHash = computeStateHash(buildConfigSnapshot(), mergedHistory);
      saveCloudMeta({
        lastFetchedAt: Date.now(),
        updatedAt: data.updatedAt || meta.updatedAt || null,
        lastSavedHash: data.config ? computeStateHash(data.config, mergedHistory) : nextHash,
      });
      state.cloudHint = data.updatedAt
        ? `Cloud: ${new Date(data.updatedAt).toLocaleTimeString("vi-VN")}`
        : "Chưa có bản lưu cloud";
    } catch (err) {
      state.cloudHint = `Lỗi đồng bộ: ${err.message}`;
    } finally {
      state.syncingCloud = false;
      if (state.active) render();
    }
  }

  async function saveStateToCloud(force = false) {
    const config = buildConfigSnapshot();
    const history = loadHistory();
    saveCfg(config);
    const hash = computeStateHash(config, history);
    const meta = loadCloudMeta();
    if (!force && meta.lastSavedHash === hash) {
      state.cloudHint = "Đã khớp cloud (0 lượt ghi)";
      if (state.active) render();
      return { skipped: true };
    }
    state.syncingCloud = true;
    state.cloudHint = "Đang lưu cloud...";
    if (state.active) render();
    try {
      const res = await fetch("/api/tiktok-bulk?action=save_state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config, history }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Lỗi lưu cloud");
      const savedHistory = saveHistoryLocal(data.history || history);
      saveCloudMeta({
        updatedAt: data.updatedAt || new Date().toISOString(),
        lastFetchedAt: Date.now(),
        lastSavedHash: computeStateHash(data.config || config, savedHistory),
      });
      state.cloudHint = `Đã lưu cloud ${new Date().toLocaleTimeString("vi-VN")}`;
      return { skipped: false, ok: true };
    } catch (err) {
      state.cloudHint = `Lỗi lưu cloud: ${err.message}`;
      return { skipped: false, ok: false, error: err.message };
    } finally {
      state.syncingCloud = false;
      if (state.active) render();
    }
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function defaultDateStr() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function formatDisplayDate(dt) {
    return `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  }

  function normalizeHashtags(raw) {
    const tokens = String(raw || "")
      .trim()
      .split(/[\s,]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => (t.startsWith("#") ? t : `#${t}`));
    return Array.from(new Set(tokens)).join(" ");
  }

  function applyTitleHashtagMode(rawTitle) {
    const base = String(rawTitle || "").trim();
    const cleanedNoTags = base
      .replace(/(?:^|\s)#[^\s#]+/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();
    if (state.hashtagMode === "custom") {
      const tags = normalizeHashtags(state.customHashtags);
      const head = cleanedNoTags || base || "Video TikTok";
      return tags ? `${head} ${tags}`.trim() : head;
    }
    return base || "Video TikTok";
  }

  function getSortedHours() {
    const arr = Array.from(
      new Set(
        (state.selectedHours || [])
          .map(Number)
          .filter((h) => Number.isFinite(h) && h >= 0 && h <= 23),
      ),
    );
    return arr.length ? arr.sort((a, b) => a - b) : [6];
  }

  function getVideoBaseTime(baseDateStr, vIdx) {
    const hours = getSortedHours();
    const [y, m, day] = (baseDateStr || defaultDateStr()).split("-").map(Number);
    const min = Number(state.startMinute ?? 0);
    if (hours.length > 1 || state.mode === "same") {
      const dayOffset = Math.floor(vIdx / hours.length);
      const hour = hours[vIdx % hours.length];
      return new Date(
        y || new Date().getFullYear(),
        (m || 1) - 1,
        (day || new Date().getDate()) + dayOffset,
        hour,
        min,
        0,
      ).getTime();
    }
    const stepMs =
      Math.max(10, Number(state.intervalMinutes || 120)) * 60 * 1000;
    return (
      new Date(
        y || new Date().getFullYear(),
        (m || 1) - 1,
        day || new Date().getDate(),
        hours[0],
        min,
        0,
      ).getTime() +
      vIdx * stepMs
    );
  }

  function computeSchedulePlan() {
    const selectedPages = state.pages.filter((p) =>
      state.selectedPageIds.has(String(p.id)),
    );
    const baseDate = state.startDate || defaultDateStr();
    const baseTime = getVideoBaseTime(baseDate, 0);
    const stepMs =
      Math.max(10, Number(state.intervalMinutes || 120)) * 60 * 1000;
    const pageTimes = {};
    selectedPages.forEach((p, idx) => {
      const pid = String(p.id);
      if (state.pageOverrides[pid]) {
        pageTimes[pid] = new Date(state.pageOverrides[pid]).getTime();
      } else if (state.mode === "same") {
        pageTimes[pid] = baseTime;
      } else {
        pageTimes[pid] = baseTime + idx * stepMs;
      }
    });

    const videoTimes = {};
    const jobs = [];
    state.videos.forEach((vid, vIdx) => {
      const vBase = getVideoBaseTime(baseDate, vIdx);
      videoTimes[vIdx] = vBase;
      const srcUrl = vid.videoUrl || vid.cloudinaryUrl;
      if (!srcUrl) return;
      selectedPages.forEach((p, pIdx) => {
        const pid = String(p.id);
        const pageOffset = state.mode === "same" ? 0 : pIdx * stepMs;
        const ts = state.pageOverrides[pid]
          ? new Date(state.pageOverrides[pid]).getTime() + (vBase - baseTime)
          : vBase + pageOffset;
        const scheduledAt = Math.floor(ts / 1000);
        const caption = applyTitleHashtagMode(vid.title);
        const fbH = getFbHelpers();
        const firstComment = state.autoComment
          ? fbH.composeCommentWithLink(
              state.firstCommentTemplate || fbH.DEFAULT_SPINTAX,
              state.affiliateLink,
            )
          : "";
        jobs.push({
          pageId: pid,
          pageName: p.name || pid,
          videoUrl: srcUrl,
          sourceUrl: vid.sourceUrl || "",
          tiktokVideoId: String(vid.id || ""),
          fileName: vid.author || "tiktok",
          thumbUrl: vid.cover || "",
          title: caption,
          description: caption,
          scheduledAt,
          scheduledUnixTime: scheduledAt,
          ratio: "original",
          autoComment: state.autoComment,
          firstComment,
          ctaPreset: state.ctaPreset || undefined,
          videoIndex: vIdx,
          pageIndex: pIdx,
        });
      });
    });

    return { selectedPages, pageTimes, videoTimes, jobs };
  }

  async function fetchPages() {
    try {
      const res = await fetch("/api/schedule-reel?action=pages");
      const data = await res.json();
      const list = Array.isArray(data.pages)
        ? data.pages
        : Array.isArray(data)
          ? data
          : [];
      state.pages = list;
      const validIds = new Set(list.map((p) => String(p.id)));
      const kept = Array.from(state.selectedPageIds).filter((id) => validIds.has(id));
      state.selectedPageIds = new Set(
        kept.length ? kept : list.map((p) => String(p.id)),
      );
    } catch {
      state.pages = [];
    }
  }

  async function fetchApiStatus() {
    try {
      const res = await fetch("/api/tiktok-bulk?action=status");
      state.apiStatus = await res.json();
    } catch {
      state.apiStatus = null;
    }
  }

  function render() {
    const container = document.getElementById("tiktokSchedulerView");
    if (!container) return;

    const cfg = loadCfg();
    const sortedHours = getSortedHours();
    const { selectedPages, pageTimes, videoTimes, jobs } = computeSchedulePlan();
    const history = loadHistory();
    const dirty = isCloudDirty();

    container.innerHTML = `
      <div class="space-y-5">
        <!-- Header -->
        <div class="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <div>
            <div class="flex items-center gap-2.5">
              <h1 class="text-xl font-bold text-slate-900">Lên lịch Video hàng loạt từ Link TikTok</h1>
              <span class="text-xs font-medium px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                API bên thứ 3 • TikWM
              </span>
            </div>
            <p class="text-xs text-slate-500 mt-0.5">Tách riêng khỏi thư viện video — lên lịch trực tiếp bằng link video TikTok, không lưu lại trên Cloudinary.</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button id="ttSyncCloudBtn" type="button" ${state.syncingCloud ? "disabled" : ""} class="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition" title="${escapeHtml(state.cloudHint || "Tải cấu hình & lịch sử từ Cloudinary")}">
              Đồng bộ cloud
            </button>
            <button id="ttSaveCloudBtn" type="button" ${state.syncingCloud ? "disabled" : ""} class="relative px-3 py-2 rounded-xl text-xs font-semibold border transition disabled:opacity-60 ${dirty ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100" : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"}" title="${escapeHtml(state.cloudHint || "Lưu cấu hình & lịch sử lên Cloudinary")}">
              ${dirty ? "Lưu cloud •" : "Đã lưu cloud"}
            </button>
            <button data-tt-tab="bulk" class="px-3.5 py-2 rounded-xl text-sm font-medium border transition ${state.subTab === "bulk" ? "bg-blue-600 text-white border-blue-600" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"}">
              Tải & Lên lịch bulk
            </button>
            <button data-tt-tab="api" class="px-3.5 py-2 rounded-xl text-sm font-medium border transition ${state.subTab === "api" ? "bg-blue-600 text-white border-blue-600" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"}">
              Cấu hình API
            </button>
            <button data-tt-tab="history" class="px-3.5 py-2 rounded-xl text-sm font-medium border transition ${state.subTab === "history" ? "bg-blue-600 text-white border-blue-600" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"}">
              Lịch sử (${history.length})
            </button>
          </div>
        </div>

        ${
          state.notice
            ? `
          <div class="rounded-xl px-4 py-2.5 border text-xs sm:text-sm flex items-start justify-between gap-3 ${
            state.notice.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-800"
              : state.notice.type === "success"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-blue-50 border-blue-200 text-blue-800"
          }">
            <div class="whitespace-pre-line break-words min-w-0">${escapeHtml(state.notice.msg)}</div>
            <button id="ttNoticeCloseBtn" type="button" class="text-current opacity-60 hover:opacity-100 font-bold leading-none shrink-0" aria-label="Đóng">×</button>
          </div>
        `
            : ""
        }

        ${
          state.subTab === "bulk"
            ? `
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <!-- Left column: Import + Page & Time Config -->
            <div class="lg:col-span-5 space-y-5">
              <div class="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <h2 class="text-sm font-semibold text-slate-900">1. Nhập danh sách link TikTok</h2>
                  <div class="flex items-center gap-1.5">
                    <button id="ttPasteClipboardBtn" type="button" class="px-2.5 py-1 rounded-lg text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100">Dán clipboard</button>
                    <button id="ttClearUrlsBtn" type="button" class="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-200">Xóa hết</button>
                    <span class="text-xs text-slate-500">Mỗi link 1 dòng</span>
                  </div>
                </div>
                <textarea id="ttUrlsInput" rows="5" placeholder="https://www.tiktok.com/@user/video/123...\nhttps://vt.tiktok.com/ZS.../" class="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500">${escapeHtml(state.urlsText)}</textarea>
                <label class="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input id="ttNoWmInput" type="checkbox" ${state.noWatermark ? "checked" : ""} class="rounded border-slate-300 text-blue-600" />
                  <span>Bỏ watermark (HD)</span>
                </label>
                <div class="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div class="flex flex-wrap items-center gap-3 text-xs text-slate-700">
                    <span class="font-semibold text-slate-800">Hashtag tiêu đề:</span>
                    <label class="inline-flex items-center gap-1 cursor-pointer">
                      <input type="radio" name="ttHashtagMode" value="keep" ${state.hashtagMode !== "custom" ? "checked" : ""} />
                      <span>Giữ gốc</span>
                    </label>
                    <label class="inline-flex items-center gap-1 cursor-pointer">
                      <input type="radio" name="ttHashtagMode" value="custom" ${state.hashtagMode === "custom" ? "checked" : ""} />
                      <span>Thay thế / nối hashtag riêng</span>
                    </label>
                  </div>
                  <input id="ttCustomHashtags" type="text" value="${(state.customHashtags || "").replace(/"/g, "&quot;")}" placeholder="#meme #cat #xuhuong" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800" />
                </div>
                <button id="ttResolveBtn" ${state.loadingResolve ? "disabled" : ""} class="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition">
                  ${state.loadingResolve ? "Đang quét & tải thông tin TikTok..." : "Quét & Tải thông tin TikTok"}
                </button>
              </div>

              <div class="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-4">
                <h2 class="text-sm font-semibold text-slate-900">2. Chọn Page & Cấu hình Hẹn giờ</h2>

                <!-- Mode toggle -->
                <div class="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100">
                  <button data-tt-mode="spread" class="py-1.5 rounded-lg text-xs font-semibold transition ${state.mode === "spread" ? "bg-white text-blue-700 shadow-sm" : "text-slate-600"}">
                    Rải đều thời gian
                  </button>
                  <button data-tt-mode="same" class="py-1.5 rounded-lg text-xs font-semibold transition ${state.mode === "same" ? "bg-white text-blue-700 shadow-sm" : "text-slate-600"}">
                    Cùng một giờ
                  </button>
                </div>

                <!-- Quick hours: 6h, 11h, 19h, 20h, 21h (multi-select) -->
                <div>
                  <div class="flex items-center justify-between mb-1.5">
                    <span class="text-xs font-medium text-slate-600">Chọn khung giờ (chọn nhiều mốc)</span>
                    <span class="text-xs text-blue-600 font-medium">Đang chọn: ${sortedHours.map((h) => `${h}h`).join(", ")}</span>
                  </div>
                  <div class="flex flex-wrap gap-1.5">
                    ${QUICK_HOURS.map((h) => {
                      const active = sortedHours.includes(h);
                      return `<button type="button" data-tt-hour="${h}" class="px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${active ? "bg-blue-600 text-white border-blue-600" : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50 hover:border-blue-300"}">${h}h</button>`;
                    }).join("")}
                  </div>
                  ${
                    sortedHours.length > 1
                      ? `<p class="text-[11px] text-slate-500 mt-1.5">${sortedHours.map((h, i) => `Video ${i + 1} → ${h}h`).join(" • ")} (dư tự sang ngày sau)</p>`
                      : ""
                  }
                </div>

                <div class="grid grid-cols-2 gap-3">
                  <div>
                    <label class="block text-xs font-medium text-slate-600 mb-1">Ngày bắt đầu</label>
                    <input id="ttStartDate" type="date" value="${state.startDate || defaultDateStr()}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label class="block text-xs font-medium text-slate-600 mb-1">Khoảng cách (phút)</label>
                    <input id="ttInterval" type="number" min="10" step="5" value="${state.intervalMinutes}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                </div>

                <!-- Page selection -->
                <div class="space-y-2">
                  <div class="flex items-center justify-between">
                    <label class="text-xs font-semibold text-slate-700">Facebook Page muốn lên lịch (${selectedPages.length}/${state.pages.length})</label>
                    <div class="flex gap-2 text-xs">
                      <button type="button" id="ttSelectAllPages" class="text-blue-600 hover:underline">Chọn tất cả</button>
                      <button type="button" id="ttClearPages" class="text-slate-500 hover:underline">Bỏ chọn</button>
                    </div>
                  </div>
                  <div class="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                    ${
                      state.pages.length
                        ? state.pages
                            .map((p) => {
                              const pid = String(p.id);
                              const checked = state.selectedPageIds.has(pid);
                              const ts = pageTimes[pid];
                              const preview = ts
                                ? formatDisplayDate(new Date(ts))
                                : "--";
                              return `
                        <div class="flex items-center justify-between gap-2 p-2 rounded-xl border ${checked ? "border-blue-200 bg-blue-50/40" : "border-slate-200 bg-white"}">
                          <label class="flex items-center gap-2 text-sm text-slate-800 cursor-pointer min-w-0">
                            <input type="checkbox" data-tt-page="${escapeHtml(pid)}" ${checked ? "checked" : ""} class="rounded border-slate-300 text-blue-600" />
                            <span class="truncate font-medium">${escapeHtml(p.name || pid)}</span>
                          </label>
                          <span class="text-[11px] font-medium px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 shrink-0">${preview}</span>
                        </div>
                      `;
                            })
                            .join("")
                        : `<div class="text-xs text-slate-500 p-3 rounded-xl bg-slate-50 border border-slate-200">Chưa tải được danh sách Page (kiểm tra FB_PAGES_JSON trên server).</div>`
                    }
                  </div>
                </div>

                <div class="rounded-xl bg-slate-50/80 border border-slate-200/80 p-3 space-y-2">
                  <label class="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input id="ttAutoComment" type="checkbox" ${state.autoComment ? "checked" : ""} class="rounded border-slate-300 text-indigo-600" />
                    <span>Bình luận đầu tiên (tùy chọn — link tiếp thị)</span>
                  </label>
                  <div id="ttCommentBody" class="${state.autoComment ? "" : "hidden"} space-y-2 pt-1 border-t border-slate-200/60">
                    <div class="flex items-center justify-end gap-2">
                      <button type="button" id="ttSaveTplBtn" class="text-[11px] font-medium text-slate-500 hover:text-emerald-600 hover:underline">Lưu làm mẫu</button>
                      <button type="button" id="ttSpintaxBtn" class="text-[11px] font-medium text-indigo-600 hover:underline">Chèn mẫu</button>
                    </div>
                    <textarea
                      id="ttCommentTpl"
                      rows="3"
                      class="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400 resize-y"
                      placeholder="Hỗ trợ xoay vòng: {Câu 1|Câu 2|Câu 3} 👇 {link}"
                    >${escapeHtml(state.firstCommentTemplate || getFbHelpers().DEFAULT_SPINTAX)}</textarea>
                    <div class="flex items-center gap-1.5">
                      <input
                        type="url"
                        id="ttAffLink"
                        value="${escapeHtml(state.affiliateLink)}"
                        class="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
                        placeholder="Link tiếp thị liên kết (tự lưu riêng tab TikTok)..."
                      />
                      <button type="button" id="ttPasteLinkBtn" class="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 shrink-0" title="Dán link từ clipboard">Dán</button>
                      <button type="button" id="ttSaveLinkBtn" class="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 shrink-0" title="Lưu link cố định cho tab TikTok">Lưu</button>
                      <button type="button" id="ttClearLinkBtn" class="px-2 py-1.5 rounded-lg text-[11px] font-medium bg-white text-slate-500 border border-slate-200 hover:text-red-600 hover:border-red-200 shrink-0" title="Xóa trắng ô link">Xóa</button>
                    </div>
                    <div id="ttCommentPreviewWrap" class="hidden flex items-start justify-between gap-2 text-[11px] text-slate-600 bg-white border border-slate-200/80 rounded-lg px-2.5 py-1.5">
                      <div class="min-w-0 break-words leading-relaxed"><span class="font-semibold text-indigo-600">Xem trước:</span> <span id="ttCommentPreviewText"></span></div>
                      <button type="button" id="ttSpinPreviewBtn" class="text-[10px] font-semibold text-indigo-600 hover:underline shrink-0 mt-0.5">Xoay thử</button>
                    </div>
                    <p class="text-[10px] text-slate-400">Tự đăng sau giờ hẹn ~90 giây qua /api/auto-comment (cần quyền pages_manage_engagement).</p>
                  </div>
                </div>
              </div>
            </div>

            <!-- Right column: Downloaded TikTok list + Action bar -->
            <div class="lg:col-span-7 space-y-4">
              <div class="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                <div class="flex items-center justify-between">
                  <h2 class="text-sm font-semibold text-slate-900">Danh sách Video TikTok đã tải (${state.videos.length})</h2>
                  <span class="text-xs px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 font-medium">Lên lịch trực tiếp (không lưu kho)</span>
                </div>

                ${
                  state.videos.length
                    ? `
                  <div class="space-y-3">
                    ${state.videos
                      .map((v, idx) => {
                        const slotMs = videoTimes[idx];
                        const isTooSoon =
                          Number.isFinite(slotMs) &&
                          slotMs < Date.now() + 10 * 60 * 1000;
                        const slotLabel = Number.isFinite(slotMs)
                          ? formatDisplayDate(new Date(slotMs))
                          : "--";
                        const spreadNote =
                          state.mode === "spread" && selectedPages.length > 1
                            ? ` (+${state.intervalMinutes}p/page)`
                            : "";
                        const wasScheduled = history.some(
                          (h) =>
                            h.ok &&
                            ((v.id && h.tiktokVideoId === String(v.id)) ||
                              (v.sourceUrl && h.sourceUrl === v.sourceUrl)),
                        );
                        return `
                      <div class="border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row gap-3 items-start">
                        <img src="${escapeHtml(v.cover || "/icon.png")}" alt="cover" class="w-24 h-16 object-cover rounded-lg bg-slate-100 shrink-0" />
                        <div class="flex-1 min-w-0 space-y-1.5 w-full">
                          <div class="flex items-center justify-between gap-2 flex-wrap">
                            <span class="text-xs font-semibold text-slate-500">Video ${idx + 1} • ${escapeHtml(v.author || "@tiktok")} • ${v.duration || 0}s</span>
                            <div class="flex items-center gap-1.5 flex-wrap">
                              ${wasScheduled ? `<span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">Đã lên lịch trước đó</span>` : ""}
                              <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full ${isTooSoon ? "bg-amber-50 text-amber-700 border border-amber-200" : "bg-blue-50 text-blue-700 border border-blue-200"}">
                                ${slotLabel}${spreadNote}${isTooSoon ? " • quá sát/đã qua" : ""}
                              </span>
                            </div>
                          </div>
                          <textarea data-tt-title="${idx}" rows="2" class="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-800">${escapeHtml(v.title || "")}</textarea>
                          <div class="flex flex-wrap items-center gap-2 pt-1">
                            <button type="button" data-tt-remove="${idx}" class="text-xs px-2.5 py-1 rounded-lg text-rose-600 hover:bg-rose-50 font-medium">Xóa</button>
                          </div>
                        </div>
                      </div>
                    `;
                      })
                      .join("")}
                  </div>
                `
                    : `
                  <div class="text-center py-12 text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
                    Dán link TikTok bên trái và bấm <strong>Quét & Tải thông tin TikTok</strong> để bắt đầu.
                  </div>
                `
                }

                <div class="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <div class="text-xs text-slate-600">
                    Dự kiến: <strong>${state.videos.length}</strong> video × <strong>${selectedPages.length}</strong> Page = <strong>${jobs.length}</strong> bài đăng
                  </div>
                  <button id="ttScheduleBtn" ${state.loadingSchedule || !jobs.length ? "disabled" : ""} class="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold transition">
                    ${state.loadingSchedule ? "Đang lên lịch..." : `Lên lịch cho ${selectedPages.length} Page đã chọn`}
                  </button>
                </div>
              </div>
            </div>
          </div>
        `
            : state.subTab === "api"
              ? `
          <div class="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm max-w-2xl space-y-4">
            <h2 class="text-base font-semibold text-slate-900">Cấu hình API bên thứ 3</h2>
            <p class="text-xs text-slate-500">Server dùng biến môi trường <code>TIKTOK_API_URL</code> (mặc định TikWM) để đảm bảo an toàn khi deploy. Ô bên dưới chỉ lưu ghi chú tham chiếu vào cấu hình cloud.</p>
            <div class="space-y-3">
              <div>
                <label class="block text-xs font-medium text-slate-700 mb-1">Endpoint API TikTok tham chiếu</label>
                <input id="ttCfgApiUrl" type="text" value="${escapeHtml(cfg.tiktokApiUrl || "https://www.tikwm.com/api/")}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <button id="ttSaveCfgBtn" class="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700">Lưu cấu hình</button>
            </div>
            <div class="text-xs text-slate-700 bg-slate-50 rounded-xl p-3 border border-slate-200 space-y-1">
              ${
                state.apiStatus
                  ? `<div>API mặc định trên server: <strong>${escapeHtml(state.apiStatus.tiktokApiUrl || "—")}</strong></div>
                     <div>Cloudinary: <strong class="${state.apiStatus.cloudinaryConfigured ? "text-emerald-700" : "text-rose-700"}">${state.apiStatus.cloudinaryConfigured ? "Đã cấu hình" : "Chưa cấu hình"}</strong></div>`
                  : `<div>Đang kiểm tra trạng thái server...</div>`
              }
            </div>
          </div>
        `
              : `
          <div class="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-base font-semibold text-slate-900">Lịch sử lên lịch TikTok</h2>
              ${history.length ? `<button id="ttClearHistoryBtn" type="button" class="px-3 py-1.5 rounded-lg text-xs font-semibold border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition">Xóa hết</button>` : ""}
            </div>
            ${
              history.length
                ? `
              <div class="divide-y divide-slate-100 text-sm">
                ${history
                  .map(
                    (h, idx) => `
                  <div class="py-2.5 flex items-start justify-between gap-3">
                    <div class="min-w-0">
                      <div class="font-medium text-slate-800 truncate">${escapeHtml(h.title)}</div>
                      <div class="text-xs text-slate-500">Page: ${escapeHtml(h.pageName || h.pageId)} • ${new Date((h.scheduledAt || 0) * 1000).toLocaleString("vi-VN")}${h.fbVideoId ? ` • ID: ${escapeHtml(h.fbVideoId)}` : ""}</div>
                      ${!h.ok && h.error ? `<div class="text-xs text-rose-600 mt-0.5 break-words">${escapeHtml(h.error)}</div>` : ""}
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                      <span class="text-xs px-2.5 py-0.5 rounded-full ${h.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}">${h.ok ? "Thành công" : "Lỗi"}</span>
                      <button type="button" data-tt-hist-del="${idx}" class="px-2 py-0.5 rounded-lg text-xs font-medium border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition">Xóa</button>
                    </div>
                  </div>
                `,
                  )
                  .join("")}
              </div>
            `
                : `<div class="text-sm text-slate-500">Chưa có lịch sử lên lịch TikTok.</div>`
            }
          </div>
        `
        }
      </div>
    `;

    bindEvents();
    updateSidebarNavActive();
  }

  function bindEvents() {
    const container = document.getElementById("tiktokSchedulerView");
    if (!container) return;

    const noticeCloseBtn = document.getElementById("ttNoticeCloseBtn");
    if (noticeCloseBtn) {
      noticeCloseBtn.addEventListener("click", () => {
        setNotice(null);
        render();
      });
    }

    const syncCloudBtn = document.getElementById("ttSyncCloudBtn");
    if (syncCloudBtn) {
      syncCloudBtn.addEventListener("click", () => {
        if (
          isCloudDirty() &&
          !window.confirm(
            "Bạn đang có thay đổi chưa lưu lên cloud. Đồng bộ từ cloud có thể ghi đè cấu hình hiện tại — tiếp tục?",
          )
        ) {
          return;
        }
        syncFromCloud(true);
      });
    }

    const saveCloudBtn = document.getElementById("ttSaveCloudBtn");
    if (saveCloudBtn) {
      saveCloudBtn.addEventListener("click", async () => {
        const res = await saveStateToCloud(false);
        if (res.skipped) setNotice("Dữ liệu đã khớp cloud, không cần ghi thêm.", "info");
        else if (res.ok) setNotice("Đã lưu cấu hình & lịch sử TikTok lên Cloudinary.", "success");
        else setNotice(res.error || "Lưu cloud thất bại.", "error");
        render();
      });
    }

    container.querySelectorAll("[data-tt-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.subTab = btn.getAttribute("data-tt-tab");
        if (window.CloudVideoRoute) {
          window.CloudVideoRoute.sync({ view: "tiktok", sub: state.subTab });
        }
        if (state.subTab === "api") fetchApiStatus().then(render);
        render();
      });
    });

    container.querySelectorAll("[data-tt-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.mode = btn.getAttribute("data-tt-mode");
        persistLocalConfig();
        render();
      });
    });

    container.querySelectorAll("[data-tt-hour]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const h = Number(btn.getAttribute("data-tt-hour"));
        const cur = getSortedHours();
        if (cur.includes(h)) {
          if (cur.length === 1) return;
          state.selectedHours = cur.filter((x) => x !== h);
        } else {
          state.selectedHours = [...cur, h].sort((a, b) => a - b);
        }
        state.startMinute = 0;
        persistLocalConfig();
        render();
      });
    });

    const dateEl = document.getElementById("ttStartDate");
    if (dateEl)
      dateEl.addEventListener("change", (e) => {
        state.startDate = e.target.value;
        render();
      });

    const intervalEl = document.getElementById("ttInterval");
    if (intervalEl)
      intervalEl.addEventListener("change", (e) => {
        state.intervalMinutes = Math.max(10, Number(e.target.value) || 120);
        persistLocalConfig();
        render();
      });

    const autoCommentEl = document.getElementById("ttAutoComment");
    const cmtTplEl = document.getElementById("ttCommentTpl");
    const affLinkEl = document.getElementById("ttAffLink");
    const cmtPrevWrap = document.getElementById("ttCommentPreviewWrap");
    const cmtPrevText = document.getElementById("ttCommentPreviewText");
    const fbH = getFbHelpers();

    const refreshCmtPreview = () => {
      if (!cmtPrevWrap || !cmtPrevText) return;
      const merged = fbH.composeCommentWithLink(
        cmtTplEl?.value || "",
        affLinkEl?.value || "",
      );
      if (!merged) {
        cmtPrevWrap.classList.add("hidden");
        cmtPrevText.textContent = "";
        return;
      }
      cmtPrevText.textContent = fbH.resolveSpintaxSample(merged);
      cmtPrevWrap.classList.remove("hidden");
    };
    refreshCmtPreview();

    if (autoCommentEl)
      autoCommentEl.addEventListener("change", (e) => {
        state.autoComment = e.target.checked;
        if (state.autoComment && !state.firstCommentTemplate && fbH.DEFAULT_SPINTAX) {
          state.firstCommentTemplate = fbH.DEFAULT_SPINTAX;
        }
        persistLocalConfig();
        render();
      });

    if (cmtTplEl)
      cmtTplEl.addEventListener("input", () => {
        state.firstCommentTemplate = cmtTplEl.value;
        persistLocalConfig();
        refreshCmtPreview();
      });

    if (affLinkEl)
      affLinkEl.addEventListener("input", () => {
        state.affiliateLink = affLinkEl.value;
        persistLocalConfig();
        refreshCmtPreview();
      });

    const spinPrevBtn = document.getElementById("ttSpinPreviewBtn");
    if (spinPrevBtn) spinPrevBtn.addEventListener("click", refreshCmtPreview);

    const saveTplBtn = document.getElementById("ttSaveTplBtn");
    if (saveTplBtn)
      saveTplBtn.addEventListener("click", () => {
        state.firstCommentTemplate = (cmtTplEl?.value || "").trim();
        persistLocalConfig();
        flashSaved(saveTplBtn, "Lưu làm mẫu", "Đã lưu mẫu!");
      });

    const insertTplBtn = document.getElementById("ttSpintaxBtn");
    if (insertTplBtn)
      insertTplBtn.addEventListener("click", () => {
        const val = state.firstCommentTemplate || fbH.DEFAULT_SPINTAX;
        state.firstCommentTemplate = val;
        if (cmtTplEl) {
          cmtTplEl.value = val;
          cmtTplEl.focus();
        }
        persistLocalConfig();
        refreshCmtPreview();
      });

    const pasteLinkBtn = document.getElementById("ttPasteLinkBtn");
    if (pasteLinkBtn)
      pasteLinkBtn.addEventListener("click", async () => {
        try {
          const clip = await navigator.clipboard.readText();
          if (clip && clip.trim() && affLinkEl) {
            affLinkEl.value = clip.trim();
            state.affiliateLink = clip.trim();
            persistLocalConfig();
            refreshCmtPreview();
            affLinkEl.focus();
          }
        } catch {
          affLinkEl?.focus();
        }
      });

    const saveLinkBtn = document.getElementById("ttSaveLinkBtn");
    if (saveLinkBtn)
      saveLinkBtn.addEventListener("click", () => {
        state.affiliateLink = (affLinkEl?.value || "").trim();
        persistLocalConfig();
        flashSaved(saveLinkBtn, "Lưu", state.affiliateLink ? "Đã lưu!" : "Đã gỡ!");
      });

    const clearLinkBtn = document.getElementById("ttClearLinkBtn");
    if (clearLinkBtn)
      clearLinkBtn.addEventListener("click", () => {
        state.affiliateLink = "";
        if (affLinkEl) {
          affLinkEl.value = "";
          affLinkEl.focus();
        }
        persistLocalConfig();
        refreshCmtPreview();
      });

    const noWmEl = document.getElementById("ttNoWmInput");
    if (noWmEl)
      noWmEl.addEventListener("change", (e) => {
        state.noWatermark = e.target.checked;
        persistLocalConfig();
        render();
      });

    container.querySelectorAll("[data-tt-page]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const pid = cb.getAttribute("data-tt-page");
        if (cb.checked) state.selectedPageIds.add(pid);
        else state.selectedPageIds.delete(pid);
        persistLocalConfig();
        render();
      });
    });

    const selAll = document.getElementById("ttSelectAllPages");
    if (selAll)
      selAll.addEventListener("click", () => {
        state.pages.forEach((p) => state.selectedPageIds.add(String(p.id)));
        persistLocalConfig();
        render();
      });

    const clrAll = document.getElementById("ttClearPages");
    if (clrAll)
      clrAll.addEventListener("click", () => {
        state.selectedPageIds.clear();
        persistLocalConfig();
        render();
      });

    container.querySelectorAll("[data-tt-title]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const idx = Number(inp.getAttribute("data-tt-title"));
        if (state.videos[idx]) state.videos[idx].title = inp.value;
      });
    });

    container.querySelectorAll("[data-tt-remove]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-tt-remove"));
        const [removed] = state.videos.splice(idx, 1);
        if (removed?.sourceUrl) {
          const kept = String(state.urlsText || "")
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter((s) => s && s !== removed.sourceUrl.trim());
          saveUrls(kept.length ? kept.join("\n") + "\n" : "");
        }
        render();
      });
    });

    const resolveBtn = document.getElementById("ttResolveBtn");
    if (resolveBtn) {
      const urlsEl = document.getElementById("ttUrlsInput");
      const pasteBtn = document.getElementById("ttPasteClipboardBtn");
      const clearBtn = document.getElementById("ttClearUrlsBtn");
      const customTagInput = document.getElementById("ttCustomHashtags");

      function splitUrlLines(raw) {
        return String(raw || "")
          .replace(/(https?:\/\/)/gi, "\n$1")
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
      }

      function normalizeGluedUrls(raw) {
        const str = String(raw || "");
        const lines = str.split(/\r?\n/);
        let changed = false;
        const out = [];
        for (const line of lines) {
          const matches = line.match(/https?:\/\//gi);
          if (matches && matches.length > 1) {
            changed = true;
            out.push(...splitUrlLines(line));
          } else {
            out.push(line);
          }
        }
        return changed ? out.join("\n") + "\n" : str;
      }

      function appendLinkWithSmartNewline(incomingText) {
        if (!urlsEl) return;
        const incomingLines = splitUrlLines(incomingText);
        if (!incomingLines.length) return;
        const existingLines = splitUrlLines(urlsEl.value);
        const setExisting = new Set(existingLines);
        const merged = [...existingLines];
        for (const line of incomingLines) {
          if (!setExisting.has(line)) {
            setExisting.add(line);
            merged.push(line);
          }
        }
        const nextUrls = merged.join("\n") + "\n";
        urlsEl.value = nextUrls;
        saveUrls(nextUrls);
      }

      if (urlsEl) {
        urlsEl.addEventListener("input", () => {
          const next = normalizeGluedUrls(urlsEl.value);
          if (next !== urlsEl.value) {
            urlsEl.value = next;
            urlsEl.selectionStart = urlsEl.selectionEnd = next.length;
          }
          saveUrls(next);
        });
        urlsEl.addEventListener("paste", (e) => {
          const text =
            e.clipboardData?.getData("text/plain") ||
            e.clipboardData?.getData("text");
          if (!text) return;
          e.preventDefault();
          appendLinkWithSmartNewline(text);
        });
      }
      if (pasteBtn) {
        pasteBtn.addEventListener("click", async () => {
          try {
            const text = await navigator.clipboard.readText();
            if (!text) {
              setNotice("Clipboard đang trống.", "info");
              return render();
            }
            appendLinkWithSmartNewline(text);
            urlsEl?.focus();
          } catch {
            setNotice("Trình duyệt chặn đọc clipboard. Hãy bấm Ctrl+V trực tiếp.", "error");
            render();
          }
        });
      }
      if (clearBtn) {
        clearBtn.addEventListener("click", () => {
          saveUrls("");
          state.videos = [];
          render();
        });
      }
      container
        .querySelectorAll('input[name="ttHashtagMode"]')
        .forEach((radio) => {
          radio.addEventListener("change", () => {
            state.hashtagMode = radio.value === "custom" ? "custom" : "keep";
            persistLocalConfig();
            state.videos = state.videos.map((v) => {
              const base = v.rawTitle || v.title || "";
              return {
                ...v,
                rawTitle: base,
                title: applyTitleHashtagMode(base),
              };
            });
            render();
          });
        });
      if (customTagInput) {
        customTagInput.addEventListener("input", () => {
          state.customHashtags = customTagInput.value;
          persistLocalConfig();
          if (state.hashtagMode === "custom") {
            state.videos = state.videos.map((v) => {
              const base = v.rawTitle || v.title || "";
              return {
                ...v,
                rawTitle: base,
                title: applyTitleHashtagMode(base),
              };
            });
            container.querySelectorAll("[data-tt-title]").forEach((ta) => {
              const idx = Number(ta.getAttribute("data-tt-title"));
              if (state.videos[idx]) ta.value = state.videos[idx].title;
            });
          }
        });
      }

      resolveBtn.addEventListener("click", async () => {
        const currentRaw = document.getElementById("ttUrlsInput")?.value ?? state.urlsText;
        saveUrls(currentRaw);
        const allUrls = Array.from(new Set(splitUrlLines(currentRaw)));
        if (!allUrls.length) {
          setNotice("Vui lòng nhập ít nhất 1 link TikTok.", "error");
          return render();
        }
        const existingUrls = new Set(
          state.videos.map((v) => String(v.sourceUrl || "").trim()).filter(Boolean),
        );
        const urls = allUrls.filter((u) => !existingUrls.has(u));
        if (!urls.length) {
          setNotice("Tất cả link này đã có trong danh sách video đã tải.", "info");
          return render();
        }
        setNotice(null);
        state.loadingResolve = true;
        render();
        try {
          const res = await fetch("/api/tiktok-bulk?action=resolve", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ urls, noWatermark: state.noWatermark }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Lỗi quét link");
          const okItems = (data.items || []).filter((i) => i.ok);
          const failItems = (data.items || []).filter((i) => !i.ok);
          const existingIds = new Set(
            state.videos.map((v) => String(v.id || "")).filter(Boolean),
          );
          const mappedItems = [];
          for (const item of okItems) {
            const vidId = String(item.id || "");
            const srcUrl = String(item.sourceUrl || "").trim();
            if ((vidId && existingIds.has(vidId)) || (srcUrl && existingUrls.has(srcUrl))) {
              continue;
            }
            if (vidId) existingIds.add(vidId);
            if (srcUrl) existingUrls.add(srcUrl);
            mappedItems.push({
              ...item,
              rawTitle: item.rawTitle || item.title || "",
              title: applyTitleHashtagMode(item.rawTitle || item.title || ""),
            });
          }
          state.videos = [...state.videos, ...mappedItems];
          if (failItems.length) {
            const details = failItems
              .map((f) => `• ${f.sourceUrl}: ${f.error || "Lỗi không xác định"}`)
              .join("\n");
            setNotice(
              `Đã tải thêm ${mappedItems.length} video, ${failItems.length} link lỗi:\n${details}`,
              "error",
            );
          } else {
            setNotice(`Đã tải thêm ${mappedItems.length} video TikTok.`, "success");
          }
        } catch (err) {
          setNotice(err.message, "error");
        } finally {
          state.loadingResolve = false;
          render();
        }
      });
    }

    const scheduleBtn = document.getElementById("ttScheduleBtn");
    if (scheduleBtn) {
      scheduleBtn.addEventListener("click", async () => {
        const { jobs } = computeSchedulePlan();
        if (!jobs.length) return;
        const firstCmt = jobs[0]?.firstComment || "";
        if (state.autoComment && firstCmt && !getFbHelpers().hasHttpUrl(firstCmt)) {
          const okProceed = window.confirm(
            "Bình luận đầu tiên đang chưa có link (https://...). Bạn vẫn muốn lên lịch chứ?",
          );
          if (!okProceed) return;
        }
        state.loadingSchedule = true;
        render();
        try {
          const res = await fetch("/api/tiktok-bulk?action=schedule_bulk", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jobs }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Lỗi lên lịch");
          pushHistory(data.results || []);
          await saveStateToCloud(false);
          const firstErr = (data.results || []).find((r) => !r.ok)?.error;
          setNotice(
            `Đã lên lịch thành công ${data.successCount}/${data.total} bài đăng.` +
              (firstErr ? `\nLỗi: ${firstErr}` : ""),
            firstErr ? "error" : "success",
          );
          state.subTab = "history";
          if (window.CloudVideoRoute) {
            window.CloudVideoRoute.sync({ view: "tiktok", sub: "history" });
          }
        } catch (err) {
          setNotice(err.message, "error");
        } finally {
          state.loadingSchedule = false;
          render();
        }
      });
    }

    const clearHistBtn = document.getElementById("ttClearHistoryBtn");
    if (clearHistBtn) {
      clearHistBtn.addEventListener("click", () => {
        if (!window.confirm("Xóa toàn bộ lịch sử lên lịch TikTok?")) return;
        saveHistoryLocal([]);
        render();
      });
    }

    container.querySelectorAll("[data-tt-hist-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-tt-hist-del"));
        const next = loadHistory().filter((_, i) => i !== idx);
        saveHistoryLocal(next);
        render();
      });
    });

    const saveCfgBtn = document.getElementById("ttSaveCfgBtn");
    if (saveCfgBtn) {
      saveCfgBtn.addEventListener("click", async () => {
        saveCfg({
          ...buildConfigSnapshot(),
          tiktokApiUrl:
            document.getElementById("ttCfgApiUrl")?.value?.trim() || "",
        });
        const res = await saveStateToCloud(false);
        setNotice(
          res.ok || res.skipped
            ? "Đã lưu cấu hình API & đồng bộ cloud."
            : `Đã lưu máy này, lỗi lưu cloud: ${res.error || ""}`,
          res.ok || res.skipped ? "success" : "error",
        );
        render();
      });
    }
  }

  async function showView(subTab = "bulk", opts = {}) {
    state.active = true;
    state.subTab = subTab;
    if (!opts?.skipRoute && window.CloudVideoRoute) {
      window.CloudVideoRoute.sync(
        { view: "tiktok", sub: state.subTab },
        { replace: Boolean(opts?.replace) },
      );
    }
    const libraryView =
      document.getElementById("libraryView") ||
      document.querySelector("main > .flex-1") ||
      null;
    const viewEl = document.getElementById("tiktokSchedulerView");
    if (viewEl) viewEl.classList.remove("hidden");
    document
      .querySelectorAll("[data-main-view]")
      .forEach((el) => el.classList.add("hidden"));
    render();
    await syncFromCloud(false);
    if (!state.pages.length) await fetchPages();
    render();
  }

  function hideView(opts = {}) {
    state.active = false;
    updateSidebarNavActive();
    if (!opts?.skipRoute && window.CloudVideoRoute) {
      window.CloudVideoRoute.sync({ view: "library" });
    }
    const viewEl = document.getElementById("tiktokSchedulerView");
    if (viewEl) viewEl.classList.add("hidden");
    document.querySelectorAll("[data-main-view]").forEach((el) => {
      if (el.id !== "envWarningBanner") el.classList.remove("hidden");
    });
  }

  window.CloudVideoTikTokScheduler = {
    showView,
    hideView,
    isActive: () => Boolean(state.active),
    setQuickHour(h) {
      state.selectedHours = [Number(h)];
      state.startMinute = 0;
      if (state.active) render();
    },
  };
})();
