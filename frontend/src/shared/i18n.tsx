import React, { createContext, useContext, useState, useEffect } from "react";

export type Locale = "vi" | "en";

const LOCALE_STORAGE_KEY = "annotra:lang:v1";

function readStoredLocale(): Locale {
  try {
    return window.localStorage.getItem(LOCALE_STORAGE_KEY) === "en"
      ? "en"
      : "vi";
  } catch {
    return "vi";
  }
}

const dict = {
  vi: {
    // Topbar / App
    queue: "Phân công",
    searchPlaceholder: "Tìm mã ảnh…",
    searchAria: "Tìm mã ảnh",
    clearSearch: "Xóa tìm kiếm",
    filterAria: "Lọc trạng thái mẫu",
    filterAll: "Tất cả",
    filterTodo: "Chưa làm",
    filterDraft: "Đang làm",
    filterDone: "Đã nộp",
    returnedPill: "Trả về",
    returnedTitle: "Mẫu bị trả về sửa",
    modeStep2: "Bước 2",
    modeIndependent: "Độc lập",
    modeAssisted: "Gợi ý",
    modeBlank: "Trống",
    noMatchingSamples: "Không tìm thấy mẫu phù hợp.",
    personalSession: "Phiên cá nhân",
    exportSubmitted: "Xuất bản đã nộp",
    logout: "Đăng xuất",
    loadingQueue: "Đang tải danh sách mẫu…",
    noReadySamples: "Chưa có mẫu sẵn sàng.",
    refresh: "Làm mới",
    retry: "Thử lại",

    // Editor steps & status
    step1: "Bước 1",
    step2: "Duyệt bước 2",
    stepIndependent: "Độc lập",
    lockedBadge: "Đã khóa",
    hideQueue: "Ẩn danh sách phân công",
    showQueue: "Hiện danh sách phân công",
    hideInspector: "Ẩn bảng thuộc tính",
    showInspector: "Hiện bảng thuộc tính",
    toolSelect: "Chọn và chỉnh sửa khung",
    toolDraw: "Vẽ khung mới",
    toolPan: "Di chuyển ảnh (Space hoặc Shift + kéo)",
    undo: "Hoàn tác thao tác",
    redo: "Làm lại thao tác",
    gridOn: "Bật lưới căn chỉnh 3×3",
    gridOff: "Tắt lưới căn chỉnh 3×3",
    boxesShow: "Hiện khung gán nhãn",
    boxesHide: "Ẩn khung gán nhãn",
    focusOn: "Bật chế độ Tập trung (làm mờ khung khác)",
    focusOff: "Tắt chế độ Tập trung",
    syncOn: "Đồng bộ thu phóng hai ảnh",
    syncOff: "Tắt đồng bộ thu phóng hai ảnh",
    resetZoom: "Đặt lại thu phóng vừa khung",
    zoomTip: "Tỷ lệ thu phóng hiện tại · Cuộn chuột để thu phóng",
    versions: "Phiên bản",
    versionsTipLocked: "Phiên bản · Thu hồi hoặc gửi yêu cầu mở khóa",
    versionsTipOpen: "Lịch sử phiên bản và thao tác quy trình",
    timerTip: "Thời gian thực hiện mẫu hiện tại",
    timerResume: "Tiếp tục tính giờ",
    timerPause: "Tạm dừng tính giờ",
    helpLabel: "Phím tắt và hướng dẫn (?)",
    helpTitle: "Phím tắt và hướng dẫn",
    helpSubtitle: "Phím thao tác nhanh và danh sách kiểm tra trước khi nộp",
    shortcutsHeading: "Phím tắt và thao tác",
    checklistHeading: "Kiểm tra trước khi nộp",
    fullscreenEnter: "Mở chế độ toàn màn hình",
    fullscreenExit: "Thoát chế độ toàn màn hình",
    pausedTitle: "Đang nghỉ",
    pausedElapsed: "Thời gian đã ghi nhận:",
    resumeWork: "Tiếp tục làm việc",
    noticeLabel: "Thông báo",
    viewHistory: "Xem lịch sử",
    loadingImage: "Đang tải ảnh…",
    loadingTask: "Đang tải…",
    expandSide: "Phóng riêng",
    sideBefore: "TRƯỚC",
    sideAfter: "SAU",
    sideReal: "ẢNH THẬT",

    // Review bar (Step 2)
    reviewBannerTitle: "Chế độ Duyệt (Bước 2)",
    reviewDiffToggle: "So sánh Bước 1",
    reviewDiffTip:
      "Hiện khung thêm / sửa / xóa so với bản nộp Bước 1 ngay trên ảnh",
    reviewReturnBtn: "Trả về sửa",
    reviewReturnTip: "Trả mẫu này về Bước 1 kèm lý do chỉnh sửa",
    reviewApproveBtn: "Chấp nhận và tiếp",
    reviewNoChanges: "Giữ nguyên Bước 1",

    // Class rail & quick bar
    classesAria: "Danh sách lớp",
    hideClass: "Ẩn lớp này trên ảnh",
    showClass: "Hiện lớp này trên ảnh",
    quickAccept: "Giữ gợi ý",
    quickRestore: "Khôi phục",
    quickReject: "Loại",
    quickDelete: "Xóa",
    quickCopy: "Sao chép",

    // Inspector tabs
    tabObjects: "Đối tượng",
    tabSummary: "Tổng kết",
    pendingCount: "chờ",
    allReviewed: "Đã duyệt hết",
    emptyObjects: "Chọn lớp bên trái rồi kéo trên ảnh để vẽ khung.",
    selectObjectHint:
      "Chọn một đối tượng trên ảnh hoặc danh sách để chỉnh thuộc tính.",
    rejectedHint: "Đề xuất này đã bị loại. Bấm Giữ gợi ý để khôi phục.",
    classField: "Lớp",
    advancedCoords: "Tọa độ nâng cao (px)",
    duplicateWarn: "Có khung trùng tọa độ",
    validField: "Đối tượng cứu hộ",
    validTrue: "Hợp lệ",
    validFalse: "Không hợp lệ",
    validAmbiguous: "Ignore · Chưa rõ",
    originField: "Nguồn gốc",
    originNew: "Mới thêm",
    originExisting: "Có sẵn",
    originAmbiguous: "Chưa rõ",
    matchBeforeField: "Liên kết Before",
    occlusionField: "Che khuất",
    occNone: "Không",
    occPartial: "Một phần",
    occHeavy: "Nhiều",
    objectNotesPlaceholder: "Ghi chú đối tượng",
    selectPlaceholder: "Chọn…",

    // Summary tab
    summaryHeading: "Kết luận mẫu",
    scannedSingle: "Đã rà toàn bộ ảnh",
    scannedPair: "Đã rà toàn bộ hai ảnh",
    viewpointField: "Góc nhìn",
    revealPromptBtn: "Xem yêu cầu và kết luận",
    genStatusField: "Kết quả sinh",
    sampleNotesPlaceholder: "Ghi chú mẫu",
    step2ReasonPlaceholder: "Kết luận / lý do sửa bước 2",
    step2ReasonHint: "Bắt buộc ghi nhận xét hoặc lý do trước khi nộp Bước 2.",

    // Decision labels
    decAccepted: "Giữ",
    decManual: "Vẽ",
    decModified: "Sửa",
    decPending: "Chờ",
    decRejected: "Loại",

    // Footer
    prev: "Trước",
    next: "Sau",
    submitAndNext: "Nộp và tiếp",
    submitted: "Đã nộp",
    readinessLabel: "Kiểm tra",
    close: "Đóng",
    switchLangAria: "Chuyển ngôn ngữ giao diện",
  },
  en: {
    // Topbar / App
    queue: "Assignments",
    searchPlaceholder: "Search sample ID…",
    searchAria: "Search sample ID",
    clearSearch: "Clear search",
    filterAria: "Filter sample status",
    filterAll: "All",
    filterTodo: "To do",
    filterDraft: "In progress",
    filterDone: "Submitted",
    returnedPill: "Returned",
    returnedTitle: "Returned for revision",
    modeStep2: "Step 2",
    modeIndependent: "Blind",
    modeAssisted: "Assisted",
    modeBlank: "Blank",
    noMatchingSamples: "No matching samples found.",
    personalSession: "Personal session",
    exportSubmitted: "Export submitted",
    logout: "Sign out",
    loadingQueue: "Loading assignments…",
    noReadySamples: "No samples ready yet.",
    refresh: "Refresh",
    retry: "Retry",

    // Editor steps & status
    step1: "Step 1",
    step2: "Step 2 Review",
    stepIndependent: "Blind",
    lockedBadge: "Locked",
    hideQueue: "Hide assignment list",
    showQueue: "Show assignment list",
    hideInspector: "Hide inspector panel",
    showInspector: "Show inspector panel",
    toolSelect: "Select & edit boxes",
    toolDraw: "Draw new box",
    toolPan: "Pan image (Space or Shift + drag)",
    undo: "Undo",
    redo: "Redo",
    gridOn: "Show 3×3 alignment grid",
    gridOff: "Hide 3×3 alignment grid",
    boxesShow: "Show annotation boxes",
    boxesHide: "Hide annotation boxes",
    focusOn: "Enable Focus mode (dim other boxes)",
    focusOff: "Disable Focus mode",
    syncOn: "Sync zoom across both images",
    syncOff: "Unsync zoom",
    resetZoom: "Reset zoom to fit",
    zoomTip: "Current zoom · Scroll to zoom",
    versions: "Versions",
    versionsTipLocked: "Versions · Recall or request unlock",
    versionsTipOpen: "Revision history & workflow actions",
    timerTip: "Elapsed time on current sample",
    timerResume: "Resume timer",
    timerPause: "Pause timer",
    helpLabel: "Shortcuts & guide (?)",
    helpTitle: "Shortcuts & guide",
    helpSubtitle: "Keyboard shortcuts and pre-submission checklist",
    shortcutsHeading: "Keyboard shortcuts",
    checklistHeading: "Pre-submit checklist",
    fullscreenEnter: "Enter fullscreen",
    fullscreenExit: "Exit fullscreen",
    pausedTitle: "Paused",
    pausedElapsed: "Recorded time:",
    resumeWork: "Resume work",
    noticeLabel: "Notice",
    viewHistory: "View history",
    loadingImage: "Loading image…",
    loadingTask: "Loading…",
    expandSide: "Focus image",
    sideBefore: "BEFORE",
    sideAfter: "AFTER",
    sideReal: "REAL IMAGE",

    // Review bar (Step 2)
    reviewBannerTitle: "Review Mode (Step 2)",
    reviewDiffToggle: "Compare Step 1",
    reviewDiffTip:
      "Overlay added / modified / removed boxes vs Step 1 on canvas",
    reviewReturnBtn: "Return to fix",
    reviewReturnTip: "Send this sample back to Step 1 with a reason",
    reviewApproveBtn: "Approve & next",
    reviewNoChanges: "Matches Step 1",

    // Class rail & quick bar
    classesAria: "Class palette",
    hideClass: "Hide class on canvas",
    showClass: "Show class on canvas",
    quickAccept: "Accept",
    quickRestore: "Restore",
    quickReject: "Reject",
    quickDelete: "Delete",
    quickCopy: "Duplicate",

    // Inspector tabs
    tabObjects: "Objects",
    tabSummary: "Summary",
    pendingCount: "pending",
    allReviewed: "All reviewed",
    emptyObjects:
      "Pick a class on the left rail and drag on the image to draw.",
    selectObjectHint:
      "Select an object on the canvas or list to edit its attributes.",
    rejectedHint: "This suggestion was rejected. Click Accept to restore it.",
    classField: "Class",
    advancedCoords: "Advanced coordinates (px)",
    duplicateWarn: "Duplicate box coordinates",
    validField: "Rescue validity",
    validTrue: "Valid",
    validFalse: "Invalid",
    validAmbiguous: "Ignore · Ambiguous",
    originField: "Origin",
    originNew: "Newly added",
    originExisting: "Pre-existing",
    originAmbiguous: "Uncertain",
    matchBeforeField: "Link to Before",
    occlusionField: "Occlusion",
    occNone: "None",
    occPartial: "Partial",
    occHeavy: "Heavy",
    objectNotesPlaceholder: "Object notes",
    selectPlaceholder: "Select…",

    // Summary tab
    summaryHeading: "Sample summary",
    scannedSingle: "Scanned entire image",
    scannedPair: "Scanned both images",
    viewpointField: "Viewpoint",
    revealPromptBtn: "Reveal prompt & conclude",
    genStatusField: "Generation status",
    sampleNotesPlaceholder: "Sample notes",
    step2ReasonPlaceholder: "Step 2 review summary / reason",
    step2ReasonHint: "Required before submitting Step 2 review.",

    // Decision labels
    decAccepted: "Kept",
    decManual: "Drawn",
    decModified: "Edited",
    decPending: "Pending",
    decRejected: "Rejected",

    // Footer
    prev: "Previous",
    next: "Next",
    submitAndNext: "Submit & next",
    submitted: "Submitted",
    readinessLabel: "Checks",
    close: "Close",
    switchLangAria: "Switch interface language",
  },
} as const;

export type DictKey = keyof (typeof dict)["vi"];

const LocaleContext = createContext<{
  lang: Locale;
  setLang: (next: Locale) => void;
  t: (key: DictKey) => string;
}>({
  lang: "vi",
  setLang: () => {},
  t: (key) => dict.vi[key],
});

export function useLocale() {
  return useContext(LocaleContext);
}

export function StudioLocale({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Locale>(() => readStoredLocale());

  function setLang(next: Locale) {
    setLangState(next);
    if (typeof document !== "undefined") {
      document.documentElement.lang = next;
    }
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors
    }
  }

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCALE_STORAGE_KEY) {
        setLangState(e.newValue === "en" ? "en" : "vi");
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const t = (key: DictKey) => dict[lang][key];

  return (
    <LocaleContext.Provider value={{ lang, setLang, t }}>
      {children}
    </LocaleContext.Provider>
  );
}

export function LocaleToggle() {
  const { lang, setLang, t } = useLocale();
  const next: Locale = lang === "vi" ? "en" : "vi";
  return (
    <button
      type="button"
      className="locale-toggle-btn"
      aria-label={t("switchLangAria")}
      title={lang === "vi" ? "Switch to English" : "Chuyển sang Tiếng Việt"}
      onClick={() => setLang(next)}
    >
      <span className={lang === "vi" ? "is-active" : ""}>VI</span>
      <span className="locale-sep" aria-hidden="true">
        /
      </span>
      <span className={lang === "en" ? "is-active" : ""}>EN</span>
    </button>
  );
}
