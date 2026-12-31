// Module rời: Giao diện theo dõi hàng đợi Auto-Comment Facebook Reels (_cloudvideo_comment_queue.json)
// Tự gắn 1 nút gọn cạnh nút Đồng bộ, mở popup hiển thị Đang chờ / Thiếu link / Đã bình luận / Lỗi,
// hỗ trợ Sửa / gắn bổ sung link tại chỗ, Hủy/Xóa mục chưa chạy và Quét ngay.
(function () {
  "use strict";

  const SECRET_KEY = "cloudvideo_cron_secret_v1";
  const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

  let modalEl = null;
  let triggerBtnEl = null;
  let queueItems = [];
  let activeFilter = "all"; // 'all' | 'pending' | 'nolink' | 'done' | 'failed'
  let activePageFilter = "all"; // 'all' | pageId
  let collapsedPages = new Set();
  let expandedItemIds = new Set();
  let searchQuery = "";
  let editingItemId = null;
  let isBusy = false;

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function escapeHtml(str) {
    return String(str || "").replace(
      /[&<>"']/g,
      (ch) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[ch],
    );
  }

  function hasLink(text) {
    return /https?:\/\/\S+/i.test(String(text || ""));
  }

  function extractFirstLink(text) {
    const m = String(text || "").match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
    return m ? m[0] : "";
  }

  function formatShortLink(url) {
    const clean = String(url || "").replace(/^https?:\/\/(www\.)?/i, "");
    return clean.length > 34 ? `${clean.slice(0, 32)}…` : clean;
  }

  function getPageKey(item) {
    return String(item?.pageId || item?.pageName || "unknown");
  }

  function getPageLabel(item) {
    return String(item?.pageName || item?.pageId || "Page");
  }

  function isMissingLink(item) {
    return Boolean(item && !item.commented && !hasLink(item.comment));
  }

  function attachLinkToComment(commentText, linkVal) {
    const cmt = String(commentText || "").trim();
    const lnk = String(linkVal || "").trim();
    if (!lnk) return cmt;
    if (/\{link\}/i.test(cmt)) return cmt.replace(/\{link\}/gi, lnk).trim();
    if (cmt.includes(lnk)) return cmt;
    return cmt ? `${cmt}\n${lnk}` : lnk;
  }

  function formatVn(unixSec) {
    const sec = Number(unixSec);
    if (!Number.isFinite(sec) || sec <= 0) return "—";
    const d = new Date(sec * 1000 + VN_OFFSET_MS);
    return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} • ${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  }

  function getSecret() {
    try {
      return (localStorage.getItem(SECRET_KEY) || "").trim();
    } catch {
      return "";
    }
  }

  function setSecret(val) {
    try {
      localStorage.setItem(SECRET_KEY, String(val || "").trim());
    } catch {}
  }

  function buildUrl(params) {
    const qs = new URLSearchParams(params);
    const sec = getSecret();
    if (sec) qs.set("secret", sec);
    return `/api/auto-comment?${qs.toString()}`;
  }

  function updateTriggerBadge() {
    if (triggerBtnEl) {
      const badge = triggerBtnEl.querySelector(".cq-badge");
      const pending = queueItems.filter(
        (i) => !i.commented && !i.failedPermanent,
      ).length;
      if (badge) {
        if (pending > 0) {
          badge.textContent = pending > 99 ? "99+" : String(pending);
          badge.classList.remove("hidden");
        } else {
          badge.classList.add("hidden");
        }
      }
    }
    window.dispatchEvent(new CustomEvent("cloudvideo:comment-queue-updated"));
  }

  function getStatusForVideo(fbReelId) {
    const ids = String(fbReelId || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!ids.length || !queueItems.length) return null;
    const matched = queueItems.filter((i) => ids.includes(String(i.videoId)));
    if (!matched.length) return null;
    if (matched.some((i) => !i.commented && i.failedPermanent)) {
      return {
        key: "failed",
        label: "CMT lỗi",
        cls: "bg-rose-100 text-rose-700 border-rose-200",
        dot: "bg-rose-500",
      };
    }
    if (matched.some(isMissingLink)) {
      return {
        key: "nolink",
        label: "Thiếu link",
        cls: "bg-orange-100 text-orange-800 border-orange-200",
        dot: "bg-orange-500",
      };
    }
    if (matched.some((i) => !i.commented)) {
      return {
        key: "pending",
        label: "Chờ CMT",
        cls: "bg-amber-100 text-amber-800 border-amber-200",
        dot: "bg-amber-500",
      };
    }
    return {
      key: "done",
      label: "Đã CMT",
      cls: "bg-emerald-100 text-emerald-700 border-emerald-200",
      dot: "bg-emerald-500",
    };
  }

  async function prefetchQueueSilent() {
    if (!getSecret()) return;
    try {
      const res = await fetch(buildUrl({ action: "list" }), {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data.items)) {
        queueItems = data.items;
        updateTriggerBadge();
      }
    } catch {}
  }

  function setStatus(msg, type) {
    if (!modalEl) return;
    const el = modalEl.querySelector("#cqStatusBar");
    if (!el) return;
    if (!msg) {
      el.classList.add("hidden");
      el.textContent = "";
      return;
    }
    const cls =
      type === "error"
        ? "bg-red-50 border-red-200 text-red-700"
        : type === "success"
          ? "bg-emerald-50 border-emerald-200 text-emerald-700"
          : "bg-blue-50 border-blue-200 text-blue-700";
    el.className = `text-xs rounded-xl px-3 py-2 border ${cls}`;
    el.textContent = msg;
    el.classList.remove("hidden");
  }

  async function pasteLinkInto(inputEl, onAfter) {
    if (!inputEl) return;
    try {
      if (!navigator.clipboard || !navigator.clipboard.readText)
        throw new Error("no-api");
      const clip = await navigator.clipboard.readText();
      if (clip && clip.trim()) {
        inputEl.value = clip.trim();
        inputEl.focus();
        if (typeof onAfter === "function") onAfter(clip.trim());
      }
    } catch {
      inputEl.focus();
    }
  }

  function renderList() {
    if (!modalEl) return;
    const pendingCount = queueItems.filter(
      (i) => !i.commented && !i.failedPermanent,
    ).length;
    const noLinkCount = queueItems.filter(isMissingLink).length;
    const doneCount = queueItems.filter((i) => i.commented).length;
    const failedCount = queueItems.filter(
      (i) => !i.commented && i.failedPermanent,
    ).length;

    modalEl.querySelectorAll(".cq-filter-btn").forEach((btn) => {
      const f = btn.getAttribute("data-cq-filter");
      const active = f === activeFilter;
      let label = `Tất cả (${queueItems.length})`;
      if (f === "pending") label = `Đang chờ (${pendingCount})`;
      if (f === "nolink") label = `Thiếu link (${noLinkCount})`;
      if (f === "done") label = `Đã bình luận (${doneCount})`;
      if (f === "failed") label = `Lỗi (${failedCount})`;
      btn.textContent = label;

      const activeCls =
        f === "nolink"
          ? "bg-orange-500 text-white shadow-xs"
          : "bg-white text-slate-900 shadow-xs";
      const idleCls =
        f === "nolink" && noLinkCount > 0
          ? "text-orange-700 hover:bg-orange-100/70"
          : "text-slate-600 hover:text-slate-900 hover:bg-white/60";

      btn.className = `cq-filter-btn px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${active ? activeCls : idleCls}`;
    });

    const q = searchQuery.trim().toLowerCase();
    const baseFiltered = queueItems.filter((i) => {
      if (activeFilter === "pending" && (i.commented || i.failedPermanent))
        return false;
      if (activeFilter === "nolink" && !isMissingLink(i)) return false;
      if (activeFilter === "done" && !i.commented) return false;
      if (activeFilter === "failed" && (i.commented || !i.failedPermanent))
        return false;
      if (q) {
        const hay =
          `${i.fileName || ""} ${i.videoTitle || ""} ${i.pageName || ""} ${i.videoId || ""} ${i.comment || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Gom thống kê theo từng Page cho thanh pill lọc
    const pageStatsMap = new Map();
    for (const item of baseFiltered) {
      const key = getPageKey(item);
      if (!pageStatsMap.has(key)) {
        pageStatsMap.set(key, {
          key,
          label: getPageLabel(item),
          count: 0,
          missing: 0,
          failed: 0,
        });
      }
      const st = pageStatsMap.get(key);
      st.count++;
      if (isMissingLink(item)) st.missing++;
      if (!item.commented && item.failedPermanent) st.failed++;
    }
    const pageStats = Array.from(pageStatsMap.values()).sort((a, b) => {
      const aWarn = a.missing + a.failed;
      const bWarn = b.missing + b.failed;
      if (aWarn !== bWarn) return bWarn - aWarn;
      return a.label.localeCompare(b.label, "vi");
    });

    if (
      activePageFilter !== "all" &&
      !pageStatsMap.has(activePageFilter)
    ) {
      activePageFilter = "all";
    }

    const pageBar = modalEl.querySelector("#cqPageFilterBar");
    if (pageBar) {
      if (pageStats.length > 1) {
        const allActive = activePageFilter === "all";
        pageBar.classList.remove("hidden");
        pageBar.innerHTML = [
          `<button type="button" data-cq-page="all" class="cq-page-btn px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${allActive ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-700"}">Tất cả Page (${baseFiltered.length})</button>`,
          ...pageStats.map((ps) => {
            const active = activePageFilter === ps.key;
            const warnCount = ps.missing + ps.failed;
            const warnBadge =
              warnCount > 0
                ? `<span class="ml-1 px-1.5 py-0.2 rounded-full text-[9px] font-bold ${active ? "bg-white/25 text-white" : ps.failed > 0 ? "bg-rose-100 text-rose-700" : "bg-orange-100 text-orange-700"}">${warnCount}</span>`
                : "";
            return `<button type="button" data-cq-page="${escapeHtml(ps.key)}" class="cq-page-btn inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${active ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:text-indigo-700"}">${escapeHtml(ps.label)} (${ps.count})${warnBadge}</button>`;
          }),
        ].join("");
        pageBar.querySelectorAll(".cq-page-btn").forEach((btn) => {
          btn.addEventListener("click", () => {
            activePageFilter = btn.getAttribute("data-cq-page") || "all";
            editingItemId = null;
            renderList();
          });
        });
      } else {
        pageBar.classList.add("hidden");
        pageBar.innerHTML = "";
      }
    }

    const filtered = baseFiltered.filter(
      (i) => activePageFilter === "all" || getPageKey(i) === activePageFilter,
    );

    // Sắp xếp giờ tăng dần (nhỏ đến lớn) cho tất cả các tab
    filtered.sort((a, b) => {
      const ta = Number(a.scheduledAt || a.createdAt || 0);
      const tb = Number(b.scheduledAt || b.createdAt || 0);
      return ta - tb;
    });

    const body = modalEl.querySelector("#cqListBody");
    if (filtered.length === 0) {
      body.innerHTML = `
        <div class="text-center py-10 text-sm text-slate-400">
          Không có mục nào trong danh sách này.
        </div>
      `;
      updateTriggerBadge();
      return;
    }

    // Gom nhóm hiển thị theo Page
    const groupsMap = new Map();
    for (const item of filtered) {
      const key = getPageKey(item);
      if (!groupsMap.has(key)) {
        groupsMap.set(key, {
          key,
          label: getPageLabel(item),
          items: [],
          missing: 0,
          failed: 0,
        });
      }
      const g = groupsMap.get(key);
      g.items.push(item);
      if (isMissingLink(item)) g.missing++;
      if (!item.commented && item.failedPermanent) g.failed++;
    }
    const groups = Array.from(groupsMap.values()).sort((a, b) => {
      const aWarn = a.missing + a.failed;
      const bWarn = b.missing + b.failed;
      if (aWarn !== bWarn) return bWarn - aWarn;
      return a.label.localeCompare(b.label, "vi");
    });

    const renderRow = (item) => {
      const isDone = Boolean(item.commented);
      const isDeletedFb = !isDone && Boolean(item.cancelledDeleted);
      const isFailed = !isDone && Boolean(item.failedPermanent);
      const missingLink = isMissingLink(item);
      const isEditing = !isDone && editingItemId === item.id;
      const isExpanded = expandedItemIds.has(item.id);

      const rowBg = missingLink
        ? "bg-amber-50/45"
        : isDeletedFb
          ? "bg-rose-50/30"
          : isEditing
            ? "bg-indigo-50/30"
            : "bg-white hover:bg-slate-50/70";
      const badgeCls = isDone
        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
        : isDeletedFb
          ? "bg-rose-50 text-rose-700 border-rose-200"
          : isFailed
            ? "bg-red-50 text-red-700 border-red-200"
            : "bg-amber-50 text-amber-800 border-amber-200";
      const badgeText = isDone
        ? "Đã bình luận"
        : isDeletedFb
          ? "Đã xóa FB"
          : isFailed
            ? "Lỗi"
            : "Đang chờ";
      const displayText =
        isDone && item.commentText ? item.commentText : item.comment || "";
      const firstUrl = extractFirstLink(displayText);
      const hasErr = Boolean(item.lastError);

      return `
        <div class="px-3 py-2.5 ${rowBg} transition">
          <div class="flex items-start gap-2.5">
            ${
              item.thumbUrl
                ? `<img src="${escapeHtml(item.thumbUrl)}" alt="" class="w-9 h-9 rounded-lg object-cover bg-slate-200 shrink-0 mt-0.5" loading="lazy" />`
                : `<div class="w-9 h-9 rounded-lg bg-slate-200 text-slate-500 flex items-center justify-center text-[9px] font-bold shrink-0 mt-0.5">MP4</div>`
            }
            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex items-center flex-wrap gap-1.5">
                <span class="px-1.5 py-0.5 rounded-full text-[10px] font-semibold border ${badgeCls}">${badgeText}</span>
                <span class="text-[11px] font-semibold text-slate-700 whitespace-nowrap">${formatVn(item.scheduledAt)}</span>
                ${item.fileName ? `<span class="text-[11px] font-medium text-slate-500 truncate max-w-[160px]" title="${escapeHtml(item.fileName)}">${escapeHtml(item.fileName)}</span>` : ""}
                ${
                  missingLink
                    ? `<span class="px-1.5 py-0.5 rounded-full text-[10px] font-semibold border bg-orange-100 text-orange-800 border-orange-300">Thiếu link</span>`
                    : firstUrl
                      ? `<a href="${escapeHtml(firstUrl)}" target="_blank" rel="noopener noreferrer" class="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 truncate max-w-[200px]" title="${escapeHtml(firstUrl)}">${escapeHtml(formatShortLink(firstUrl))}</a>`
                      : ""
                }
              </div>

              ${
                isEditing
                  ? `
                <div class="space-y-2 rounded-lg bg-white border border-indigo-200 p-2.5 mt-1" data-cq-editor="${escapeHtml(item.id)}">
                  <div class="flex items-center gap-1.5">
                    <input
                      type="url"
                      class="cq-quick-link-input flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
                      placeholder="Dán link Shopee / tiếp thị để gắn nhanh..."
                    />
                    <button type="button" class="cq-paste-attach-btn px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 shrink-0">Dán &amp; Gắn</button>
                  </div>
                  <textarea
                    rows="3"
                    class="cq-edit-textarea w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400 resize-y"
                  >${escapeHtml(item.comment || "")}</textarea>
                  <div class="flex items-center justify-end gap-1.5">
                    <button type="button" class="cq-cancel-edit-btn px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-slate-200 text-slate-600 hover:bg-slate-50">Đóng</button>
                    <button type="button" data-cq-save="${escapeHtml(item.id)}" class="cq-save-edit-btn px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-indigo-600 text-white hover:bg-indigo-700">Lưu thay đổi</button>
                  </div>
                </div>
              `
                  : isExpanded
                    ? `
                <div class="space-y-1.5 pt-0.5">
                  ${item.videoTitle ? `<div class="text-[11px] text-slate-500 break-words">${escapeHtml(item.videoTitle)}</div>` : ""}
                  <div class="text-xs text-slate-700 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-2 whitespace-pre-wrap break-words leading-relaxed">${escapeHtml(displayText)}</div>
                  <div class="flex items-center flex-wrap justify-between gap-2 text-[10px] text-slate-400">
                    <span class="truncate">Video ID: <code class="text-slate-500">${escapeHtml(item.videoId)}</code>${item.attempts ? ` • Thử: ${item.attempts}/5` : ""}</span>
                    ${isDone && item.commentedAt ? `<span>Xong: ${formatVn(item.commentedAt)}</span>` : "<span>+90s sau giờ hẹn</span>"}
                  </div>
                </div>
              `
                    : `
                <div class="text-xs text-slate-600 truncate" title="${escapeHtml(displayText)}">${escapeHtml(displayText.replace(/\s+/g, " "))}</div>
              `
              }

              ${hasErr ? `<div class="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-2 py-1 break-words">Lỗi: ${escapeHtml(item.lastError)}</div>` : ""}
            </div>

            <div class="flex items-center gap-1 shrink-0 mt-0.5">
              ${
                !isEditing
                  ? `<button type="button" data-cq-expand="${escapeHtml(item.id)}" class="cq-expand-btn px-2 py-1 rounded-lg text-[11px] font-medium border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-white transition" title="Xem đầy đủ spintax & Video ID">${isExpanded ? "Thu" : "Xem"}</button>`
                  : ""
              }
              ${
                !isDone
                  ? `<button type="button" data-cq-edit="${escapeHtml(item.id)}" class="cq-edit-btn px-2 py-1 rounded-lg text-[11px] font-semibold border ${isEditing ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-600 hover:text-indigo-700 hover:border-indigo-300 hover:bg-indigo-50"} transition" title="Sửa nội dung / gắn bổ sung link">${isEditing ? "Đóng" : "Sửa"}</button>`
                  : ""
              }
              <button
                type="button"
                data-cq-del="${escapeHtml(item.id)}"
                class="cq-del-btn px-2 py-1 rounded-lg text-[11px] font-medium border border-slate-200 text-slate-500 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition"
                title="Xóa / hủy mục này khỏi hàng đợi"
              >${isDone || isFailed ? "Xóa" : "Hủy"}</button>
            </div>
          </div>
        </div>
      `;
    };

    body.innerHTML = groups
      .map((g) => {
        const isCollapsed =
          activePageFilter === "all" && collapsedPages.has(g.key);
        return `
        <div class="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
          <button
            type="button"
            data-cq-group-toggle="${escapeHtml(g.key)}"
            class="cq-group-header w-full px-3 py-2 bg-slate-50/90 hover:bg-slate-100/80 border-b ${isCollapsed ? "border-transparent" : "border-slate-200/80"} flex items-center justify-between gap-2 text-left transition"
          >
            <div class="flex items-center gap-2 min-w-0">
              <span class="text-slate-400 text-[11px] w-3 text-center shrink-0">${isCollapsed ? "▸" : "▾"}</span>
              <span class="text-xs font-bold text-slate-800 truncate">${escapeHtml(g.label)}</span>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-slate-200 text-slate-600 shrink-0">${g.items.length} bài</span>
              ${g.missing > 0 ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-orange-100 text-orange-800 border border-orange-200 shrink-0">${g.missing} thiếu link</span>` : ""}
              ${g.failed > 0 ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-700 border border-rose-200 shrink-0">${g.failed} lỗi</span>` : ""}
            </div>
            <span class="text-[10px] text-slate-400 shrink-0">${isCollapsed ? "Mở" : "Thu gọn"}</span>
          </button>
          ${isCollapsed ? "" : `<div class="divide-y divide-slate-100">${g.items.map(renderRow).join("")}</div>`}
        </div>
      `;
      })
      .join("");

    body.querySelectorAll(".cq-group-header").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-cq-group-toggle");
        if (!key || activePageFilter !== "all") return;
        if (collapsedPages.has(key)) collapsedPages.delete(key);
        else collapsedPages.add(key);
        renderList();
      });
    });

    body.querySelectorAll(".cq-expand-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-cq-expand");
        if (!id) return;
        if (expandedItemIds.has(id)) expandedItemIds.delete(id);
        else expandedItemIds.add(id);
        renderList();
      });
    });

    body.querySelectorAll(".cq-del-btn").forEach((btn) => {
      btn.addEventListener("click", () =>
        deleteItem(btn.getAttribute("data-cq-del")),
      );
    });

    body.querySelectorAll(".cq-edit-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-cq-edit");
        editingItemId = editingItemId === id ? null : id;
        renderList();
      });
    });

    body.querySelectorAll(".cq-cancel-edit-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        editingItemId = null;
        renderList();
      });
    });

    body.querySelectorAll("[data-cq-editor]").forEach((editor) => {
      const linkInput = editor.querySelector(".cq-quick-link-input");
      const textarea = editor.querySelector(".cq-edit-textarea");
      const pasteBtn = editor.querySelector(".cq-paste-attach-btn");
      const saveBtn = editor.querySelector(".cq-save-edit-btn");

      const applyLinkNow = (rawLink) => {
        const lnk = String(rawLink || linkInput.value || "").trim();
        if (!lnk) return;
        textarea.value = attachLinkToComment(textarea.value, lnk);
        linkInput.value = "";
        textarea.focus();
      };

      pasteBtn.addEventListener("click", () => {
        if (linkInput.value.trim()) {
          applyLinkNow(linkInput.value.trim());
        } else {
          pasteLinkInto(linkInput, (pasted) => applyLinkNow(pasted));
        }
      });

      linkInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          applyLinkNow(linkInput.value);
        }
      });

      saveBtn.addEventListener("click", () => {
        const id = saveBtn.getAttribute("data-cq-save");
        if (linkInput.value.trim()) applyLinkNow(linkInput.value.trim());
        saveItemUpdate(id, textarea.value);
      });
    });

    updateTriggerBadge();
  }

  async function saveItemUpdate(id, rawComment) {
    const newComment = String(rawComment || "").trim();
    if (!id || isBusy) return;
    if (!newComment) {
      setStatus("Nội dung bình luận không được để trống.", "error");
      return;
    }
    isBusy = true;
    setStatus("Đang lưu nội dung bình luận mới...", "info");
    try {
      const res = await fetch(buildUrl({ action: "update", id }), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, comment: newComment }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        modalEl.querySelector("#cqSecretBox").classList.remove("hidden");
        setStatus("Sai hoặc thiếu CRON_SECRET.", "error");
        return;
      }
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      queueItems = queueItems.map((i) =>
        i.id === id
          ? data.item || {
              ...i,
              comment: newComment,
              failedPermanent: false,
              attempts: 0,
              lastError: "",
            }
          : i,
      );
      editingItemId = null;
      renderList();
      setStatus("Đã cập nhật bình luận trong hàng đợi.", "success");
    } catch (err) {
      setStatus(err?.message || "Không lưu được thay đổi.", "error");
    } finally {
      isBusy = false;
    }
  }

  async function fetchQueue(showSuccessMsg) {
    if (isBusy) return;
    isBusy = true;
    setStatus("Đang tải hàng đợi...", "info");
    try {
      const res = await fetch(buildUrl({ action: "list" }), {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        modalEl.querySelector("#cqSecretBox").classList.remove("hidden");
        setStatus(
          "Sai hoặc thiếu CRON_SECRET. Hãy nhập mã bên trên rồi bấm Lưu & Tải lại.",
          "error",
        );
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      queueItems = Array.isArray(data.items) ? data.items : [];
      modalEl.querySelector("#cqSecretBox").classList.add("hidden");
      renderList();
      if (showSuccessMsg) {
        const missing = queueItems.filter(isMissingLink).length;
        setStatus(
          missing > 0
            ? `Đã tải ${queueItems.length} mục (${data.pending || 0} đang chờ, ${missing} mục thiếu link).`
            : `Đã tải ${queueItems.length} mục (${data.pending || 0} đang chờ).`,
          "success",
        );
      } else {
        setStatus("", "");
      }
    } catch (err) {
      setStatus(err?.message || "Không tải được hàng đợi.", "error");
    } finally {
      isBusy = false;
    }
  }

  async function runScanNow() {
    if (isBusy) return;
    isBusy = true;
    const btn = modalEl.querySelector("#cqRunNowBtn");
    const oldText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Đang quét...";
    setStatus("Đang kiểm tra các bài đã tới giờ đăng để bình luận...", "info");
    try {
      const res = await fetch(buildUrl({}), { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        modalEl.querySelector("#cqSecretBox").classList.remove("hidden");
        setStatus("Sai hoặc thiếu CRON_SECRET.", "error");
        return;
      }
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setStatus(
        data.due === 0
          ? "Chưa có bài nào tới giờ bình luận (0 lượt gọi FB API)."
          : `Đã quét ${data.due} bài tới giờ: ${data.posted || 0} thành công, ${data.failed || 0} lỗi.`,
        data.failed > 0 ? "error" : "success",
      );
      isBusy = false;
      await fetchQueue(false);
    } catch (err) {
      setStatus(err?.message || "Lỗi khi quét hàng đợi.", "error");
    } finally {
      btn.disabled = false;
      btn.textContent = oldText;
      isBusy = false;
    }
  }

  function confirmDeleteDoneWithVideo(item) {
    return new Promise((resolve) => {
      const publicId = String(item.cloudinaryPublicId || "").trim();
      const others = queueItems.filter(
        (i) => i.id !== item.id && i.cloudinaryPublicId === publicId,
      );
      const pendingOtherCount = others.filter(
        (i) => !i.commented && !i.failedPermanent,
      ).length;
      const doneOtherCount = others.filter((i) => i.commented).length;
      const canDeleteVideo = pendingOtherCount === 0;
      const displayName = item.fileName || item.videoTitle || item.videoId;

      const overlay = document.createElement("div");
      overlay.className =
        "fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]";
      overlay.innerHTML = `
        <div class="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm p-5 space-y-4">
          <div class="space-y-1">
            <h4 class="text-sm font-bold text-slate-900">Xóa mục đã bình luận xong?</h4>
            <p class="text-xs text-slate-600 break-words">${escapeHtml(displayName)}</p>
          </div>
          <label class="flex items-start gap-2.5 p-3 rounded-xl border ${canDeleteVideo ? "border-rose-200 bg-rose-50/70 cursor-pointer" : "border-amber-200 bg-amber-50/70 cursor-not-allowed opacity-85"}">
            <input id="cqDelVideoCheck" type="checkbox" ${canDeleteVideo ? "" : "disabled"} class="mt-0.5 accent-rose-600" />
            <span class="text-xs leading-snug ${canDeleteVideo ? "text-rose-900" : "text-amber-900"}">
              <strong>Xóa luôn video trên Cloudinary</strong>
              <span class="block text-[11px] mt-0.5 ${canDeleteVideo ? "text-rose-700" : "text-amber-700"}">${
                canDeleteVideo
                  ? "Không có thùng rác — video gốc sẽ bị xóa vĩnh viễn."
                  : `Còn ${pendingOtherCount} Page khác đang chờ CMT video này nên chưa thể xóa.`
              }</span>
            </span>
          </label>
          ${doneOtherCount > 0 ? `<p class="text-[11px] text-slate-500">Video này cũng đã dùng cho ${doneOtherCount} Page khác (đã CMT xong).</p>` : ""}
          <div class="flex items-center justify-end gap-2">
            <button type="button" id="cqDelCancelBtn" class="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100">Hủy</button>
            <button type="button" id="cqDelOkBtn" class="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-900 text-white transition">Xóa bình luận</button>
          </div>
        </div>
      `;

      const checkEl = overlay.querySelector("#cqDelVideoCheck");
      const okBtn = overlay.querySelector("#cqDelOkBtn");
      const finish = (val) => {
        overlay.remove();
        resolve(val);
      };
      checkEl?.addEventListener("change", () => {
        if (checkEl.checked) {
          okBtn.textContent = "Xóa CMT & video";
          okBtn.className =
            "px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white transition";
        } else {
          okBtn.textContent = "Xóa bình luận";
          okBtn.className =
            "px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-900 text-white transition";
        }
      });
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) finish(null);
      });
      overlay
        .querySelector("#cqDelCancelBtn")
        .addEventListener("click", () => finish(null));
      okBtn.addEventListener("click", () =>
        finish({ deleteVideo: Boolean(checkEl?.checked && canDeleteVideo) }),
      );
      document.body.appendChild(overlay);
    });
  }

  async function deleteItem(id) {
    if (!id || isBusy) return;
    const item = queueItems.find((i) => i.id === id);
    let deleteVideo = false;
    if (item && item.commented && item.cloudinaryPublicId) {
      const choice = await confirmDeleteDoneWithVideo(item);
      if (!choice) return;
      deleteVideo = Boolean(choice.deleteVideo);
    } else if (
      !window.confirm(
        "Bạn chắc chắn muốn hủy/xóa mục bình luận này khỏi hàng đợi?",
      )
    ) {
      return;
    }

    isBusy = true;
    setStatus(
      deleteVideo
        ? "Đang xóa video trên Cloudinary & mục bình luận..."
        : "Đang xóa mục khỏi hàng đợi...",
      "info",
    );
    try {
      const res = await fetch(buildUrl({ action: "delete", id }), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, deleteVideo }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      queueItems = queueItems.filter((i) => i.id !== id);
      if (editingItemId === id) editingItemId = null;
      renderList();
      if (data.videoDeleted && data.cloudinaryPublicId) {
        window.dispatchEvent(
          new CustomEvent("cloudvideo:video-deleted", {
            detail: { publicId: data.cloudinaryPublicId },
          }),
        );
        setStatus("Đã xóa bình luận và video trên Cloudinary.", "success");
      } else if (data.videoDeleteSkipped === "not_found") {
        setStatus(
          "Đã xóa bình luận (video trên Cloudinary đã được xóa trước đó).",
          "success",
        );
      } else if (data.videoDeleteSkipped === "still_pending_other_page") {
        setStatus(
          "Đã xóa bình luận (giữ video vì còn Page khác đang chờ CMT).",
          "info",
        );
      } else {
        setStatus("Đã xóa mục khỏi hàng đợi.", "success");
      }
    } catch (err) {
      setStatus(err?.message || "Không xóa được mục này.", "error");
    } finally {
      isBusy = false;
    }
  }

  function ensureModal() {
    if (modalEl) return modalEl;

    const wrap = document.createElement("div");
    wrap.id = "commentQueueModal";
    wrap.className =
      "hidden fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs";
    wrap.innerHTML = `
      <div class="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-indigo-50/70 to-blue-50/70 shrink-0">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
              </svg>
            </div>
            <div>
              <h3 class="text-sm font-bold text-slate-800">Hàng đợi Auto-Comment</h3>
              <p class="text-[11px] text-slate-500">Theo dõi, sửa gắn link, hủy hoặc quét ngay bình luận đầu tiên</p>
            </div>
          </div>
          <div class="flex items-center gap-1.5">
            <button type="button" id="cqToggleSecretBtn" class="px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-slate-200 bg-white text-slate-600 hover:text-indigo-700 hover:border-indigo-300 transition" title="Cài đặt mã CRON_SECRET">Mã khóa</button>
            <button type="button" id="cqCloseBtn" class="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white/80 transition" aria-label="Đóng">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          </div>
        </div>

        <div class="p-4 sm:p-5 space-y-3 overflow-y-auto flex-1">
          <div id="cqSecretBox" class="hidden flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
            <input
              type="password"
              id="cqSecretInput"
              class="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              placeholder="Nhập CRON_SECRET (chỉ cần nhập 1 lần trên máy này)..."
            />
            <button type="button" id="cqSaveSecretBtn" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 shrink-0">Lưu &amp; Tải</button>
          </div>

          <div class="relative">
            <input
              type="text"
              id="cqSearchInput"
              class="w-full rounded-xl border border-slate-200 bg-slate-50/80 focus:bg-white px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400 transition"
              placeholder="Tìm nhanh theo tên file (vd: 7569.mp4), tiêu đề, tên Page hoặc Video ID..."
            />
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/70">
              <button type="button" data-cq-filter="all" class="cq-filter-btn">Tất cả (0)</button>
              <button type="button" data-cq-filter="pending" class="cq-filter-btn">Đang chờ (0)</button>
              <button type="button" data-cq-filter="nolink" class="cq-filter-btn">Thiếu link (0)</button>
              <button type="button" data-cq-filter="done" class="cq-filter-btn">Đã bình luận (0)</button>
              <button type="button" data-cq-filter="failed" class="cq-filter-btn">Lỗi (0)</button>
            </div>
            <div class="flex items-center gap-1.5 sm:border-l sm:border-slate-200 sm:pl-2.5">
              <button type="button" id="cqRefreshBtn" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 transition">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>
                <span>Làm mới</span>
              </button>
              <button type="button" id="cqRunNowBtn" class="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs disabled:opacity-60 transition">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
                <span>Quét ngay</span>
              </button>
            </div>
          </div>

          <div id="cqPageFilterBar" class="hidden flex flex-wrap items-center gap-1.5"></div>
          <div id="cqStatusBar" class="hidden"></div>
          <div id="cqListBody" class="space-y-2.5"></div>
        </div>
      </div>
    `;

    document.body.appendChild(wrap);
    modalEl = wrap;

    wrap.addEventListener("click", (e) => {
      if (e.target === wrap) close();
    });
    wrap.querySelector("#cqCloseBtn").addEventListener("click", close);
    wrap
      .querySelector("#cqRefreshBtn")
      .addEventListener("click", () => fetchQueue(true));
    wrap.querySelector("#cqRunNowBtn").addEventListener("click", runScanNow);

    wrap.querySelector("#cqToggleSecretBtn").addEventListener("click", () => {
      const box = wrap.querySelector("#cqSecretBox");
      box.classList.toggle("hidden");
      wrap.querySelector("#cqSecretInput").value = getSecret();
    });

    wrap.querySelector("#cqSaveSecretBtn").addEventListener("click", () => {
      setSecret(wrap.querySelector("#cqSecretInput").value);
      fetchQueue(true);
    });

    const searchEl = wrap.querySelector("#cqSearchInput");
    if (searchEl) {
      searchEl.addEventListener("input", (e) => {
        searchQuery = e.target.value || "";
        renderList();
      });
    }

    wrap.querySelectorAll(".cq-filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeFilter = btn.getAttribute("data-cq-filter");
        editingItemId = null;
        renderList();
      });
    });

    return wrap;
  }

  function open() {
    ensureModal();
    modalEl.querySelector("#cqSecretInput").value = getSecret();
    modalEl.classList.remove("hidden");
    fetchQueue(false);
  }

  function close() {
    if (!modalEl) return;
    editingItemId = null;
    modalEl.classList.add("hidden");
  }

  function injectHeaderButton() {
    const syncBtn = document.getElementById("syncBtn");
    if (!syncBtn || triggerBtnEl) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "openCommentQueueBtn";
    btn.className =
      "relative inline-flex items-center gap-1.5 p-2 sm:px-3 sm:py-2 rounded-xl border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-300 text-slate-700 hover:text-indigo-700 text-xs sm:text-sm font-medium transition shrink-0";
    btn.title = "Theo dõi hàng đợi Auto-Comment Facebook Reels";
    btn.innerHTML = `
      <svg class="w-4 h-4 text-indigo-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
      </svg>
      <span class="hidden md:inline">Hàng đợi</span>
      <span class="cq-badge hidden absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center shadow-xs">0</span>
    `;
    btn.addEventListener("click", open);
    syncBtn.parentNode.insertBefore(btn, syncBtn);
    triggerBtnEl = btn;
  }

  window.addEventListener("DOMContentLoaded", () => {
    injectHeaderButton();
    prefetchQueueSilent();
  });
  window.CloudVideoCommentQueue = { open, close, getStatusForVideo };
})();
