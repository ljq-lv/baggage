(async function () {
  const STORAGE_KEY = "baggage-point-finder-v1";
  const DEVICE_INFO_URL = "data/device-info.json";
  const REFERENCE_POINTS_URL = "data/reference-points.json";
  const RESPONSIBILITY_URL = "data/responsibility-zones.json";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const RENDER_LIMIT = 200;
  const VIEW_ONLY = false;
  const APP_VERSION = "20261212-v14";
  const FIXED_DRAWING_ORDER = ["f4", "f3", "f2", "f1", "b1", "f3-transfer", "overview-2d", "overview-3d"];

  const defaultDrawings = [
    { id: "f4", title: "4层", image: "assets/floors/f4.jpg" },
    { id: "f3", title: "3层", image: "assets/floors/f3.jpg" },
    { id: "f2", title: "2层", image: "assets/floors/f2.jpg" },
    { id: "f1", title: "1层", image: "assets/floors/f1.jpg" },
    { id: "b1", title: "B1层", image: "assets/floors/b1.jpg" },
    { id: "f3-transfer", title: "3层开包间", image: "assets/floors/f3-transfer.jpg" },
    { id: "overview-2d", title: "2D总览", image: "assets/floors/overview-2d.jpg" },
    { id: "overview-3d", title: "3D总览", image: "assets/floors/overview-3d.jpg" }
  ];
  let drawings = defaultDrawings.slice();

  const state = {
    currentDrawingId: defaultDrawings[0].id,
    tool: "pan",
    annotationsVisible: true,
    labelsVisible: false,
    deviceInfoVisible: true,
    annotations: [],
    groups: [],
    collapsedGroups: {},
    groupSortOrders: {},
    selectedForGroupMove: new Set(),
    groupMoveSelectionAnchorId: null,
    activeGroupId: "",
    renderPrefix: "",
    renderPrefixes: new Set(),
    mobilePlcBucket: "",
    mobilePlcSubBucket: "",
    bulkHighlightIds: new Set(),
    bulkHighlightLabelsVisible: true,
    selectedId: null,
    highlightedId: null,
    transform: { x: 0, y: 0, scale: 1 },
    imageSize: { width: 1, height: 1 },
    activePointers: new Map(),
    drag: null,
    draft: null,
    batchCodes: [],
    batchCodeIndex: 0,
    batchCodeActive: false,
    lastPointCodeSource: "",
    duplicateReviewActive: false
  };
  const deviceInfo = {
    loaded: false,
    loading: false,
    promise: null,
    columns: [],
    items: {},
    count: 0
  };
  const responsibilityInfo = {
    loaded: false,
    items: {},
    teams: {}
  };
  const referencePoints = {
    loaded: false,
    loading: false,
    promise: null,
    items: {}
  };

  const el = {
    drawingList: document.getElementById("drawingList"),
    drawingTotalCount: document.getElementById("drawingTotalCount"),
    searchInput: document.getElementById("searchInput"),
    searchButton: document.getElementById("searchButton"),
    searchResults: document.getElementById("searchResults"),
    bulkHighlightInput: document.getElementById("bulkHighlightInput"),
    bulkHighlightButton: document.getElementById("bulkHighlightButton"),
    bulkHighlightLabels: document.getElementById("bulkHighlightLabels"),
    bulkHighlightResults: document.getElementById("bulkHighlightResults"),
    mobileUiToggle: document.getElementById("mobileUiToggle"),
    showAnnotations: document.getElementById("showAnnotations"),
    showLabels: document.getElementById("showLabels"),
    annotationForm: document.getElementById("annotationForm"),
    emptyEditor: document.getElementById("emptyEditor"),
    pointCode: document.getElementById("pointCode"),
    pointNote: document.getElementById("pointNote"),
    deleteAnnotation: document.getElementById("deleteAnnotation"),
    exportButton: document.getElementById("exportButton"),
    importInput: document.getElementById("importInput"),
    clearPlcFilterButton: document.getElementById("clearPlcFilterButton"),
    statusText: document.getElementById("statusText"),
    currentDrawingTitle: document.getElementById("currentDrawingTitle"),
    annotationCount: document.getElementById("annotationCount"),
    modeHint: document.getElementById("modeHint"),
    viewport: document.getElementById("viewport"),
    stage: document.getElementById("stage"),
    image: document.getElementById("drawingImage"),
    overlay: document.getElementById("overlay"),
    fitButton: document.getElementById("fitButton"),
    minimap: document.querySelector(".minimap"),
    minimapCount: document.getElementById("minimapCount"),
    minimapBody: document.getElementById("minimapBody"),
    minimapImage: document.getElementById("minimapImage"),
    groupNameInput: document.getElementById("groupNameInput"),
    addGroupButton: document.getElementById("addGroupButton"),
    minimapList: document.getElementById("minimapList"),
    deviceInfoPanel: document.getElementById("deviceInfoPanel"),
    mobileDeviceInfoPanel: document.getElementById("mobileDeviceInfoPanel"),
    minimapOverlay: document.getElementById("minimapOverlay"),
    mobilePlcList: document.getElementById("mobilePlcList"),
    setBackupButton: document.getElementById("setBackupButton"),
    batchCodeInput: document.getElementById("batchCodeInput"),
    batchCodePreview: document.getElementById("batchCodePreview"),
    batchCodeQueue: document.getElementById("batchCodeQueue"),
    startBatchCodeButton: document.getElementById("startBatchCodeButton"),
    clearBatchCodeButton: document.getElementById("clearBatchCodeButton"),
    findDuplicatesButton: document.getElementById("findDuplicatesButton"),
    duplicateSummary: document.getElementById("duplicateSummary"),
    duplicateList: document.getElementById("duplicateList")
  };

  var LEGACY_BACKUP_KEY = STORAGE_KEY + "-backup";
  var drawingManifestSignature = "";
  var CURRENT_DRAWING_KEY = STORAGE_KEY + "-current-drawing";
  var MOBILE_UI_HIDDEN_KEY = STORAGE_KEY + "-mobile-ui-hidden";
  var SYNC_META_KEY = STORAGE_KEY + "-sync-meta";
  var SYNC_ENDPOINT = "/api/data";
  var MAX_UNDO_STEPS = 25;
  var customDrawingOrder = [];
  var drawingPointerDrag = null;
  var suppressDrawingClick = false;
  var IS_MAC = /Mac/i.test(navigator.platform || "") || /Macintosh/i.test(navigator.userAgent || "");
  var spacePanning = false;
  var panMomentumRaf = 0;
  var lastTouchTap = { time: 0, x: 0, y: 0 };
  var trackpadPanUntil = 0;
  var safariGesture = null;
  function stopPanMomentum() {
    if (panMomentumRaf) {
      window.cancelAnimationFrame(panMomentumRaf);
      panMomentumRaf = 0;
    }
  }
  var IS_NATIVE_APP = Boolean(
    window.Capacitor &&
    typeof window.Capacitor.isNativePlatform === "function" &&
    window.Capacitor.isNativePlatform()
  );
  var IS_STATIC_HOST = location.hostname.endsWith("github.io") || IS_NATIVE_APP;
  var syncState = {
    enabled: !VIEW_ONLY && (location.protocol === "http:" || location.protocol === "https:"),
    applyingRemote: false,
    pushTimer: null,
    syncedAt: "",
    apiUnavailable: IS_STATIC_HOST
  };
  var lazyPoints = {
    enabled: false,
    manifest: null,
    searchItems: null,
    loadedDrawingIds: new Set(),
    loadingDrawings: new Map(),
    backgroundStarted: false
  };

  function consumePreloadedJson(key) {
    var preloads = window.__baggagePreloads;
    if (!preloads || !preloads[key]) return null;
    var value = preloads[key];
    delete preloads[key];
    return value;
  }
  var undoStack = [];
  var duplicateReview = {
    groups: [],
    ids: new Set(),
    codes: new Set()
  };

  try {
    var syncMeta = JSON.parse(localStorage.getItem(SYNC_META_KEY) || "{}");
    syncState.syncedAt = syncMeta.syncedAt || "";
  } catch (error) {}

  function getPointsPayload() {
    return {
      version: 1,
      currentDrawingId: state.currentDrawingId,
      drawings: drawings.map(function(d) { return { id: d.id, title: d.title, image: d.image }; }),
      groups: state.groups,
      collapsedGroups: state.collapsedGroups,
      groupSortOrders: state.groupSortOrders,
      annotations: state.annotations,
      batchCodes: state.batchCodes,
      batchCodeIndex: state.batchCodeIndex,
      batchCodeActive: state.batchCodeActive
    };
  }

  function openPointsDb() {
    return new Promise(function(resolve, reject) {
      if (!("indexedDB" in window)) {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      var req = indexedDB.open("baggage-points-db", 1);
      req.onupgradeneeded = function(event) {
        var db = event.target.result;
        if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
      };
      req.onsuccess = function(event) { resolve(event.target.result); };
      req.onerror = function() { reject(req.error || new Error("IndexedDB open failed")); };
    });
  }

  async function idbReadPoints() {
    try {
      var db = await openPointsDb();
      return await new Promise(function(resolve) {
        var tx = db.transaction("kv", "readonly");
        var req = tx.objectStore("kv").get(STORAGE_KEY);
        req.onsuccess = function() { resolve(req.result || null); };
        req.onerror = function() { resolve(null); };
      });
    } catch (error) {
      return null;
    }
  }

  async function idbWritePoints(payload) {
    try {
      var db = await openPointsDb();
      return await new Promise(function(resolve) {
        var tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(payload, STORAGE_KEY);
        tx.oncomplete = function() { resolve(true); };
        tx.onerror = function() { resolve(false); };
      });
    } catch (error) {
      return false;
    }
  }

  function savePointsLocal() {
    var payload = getPointsPayload();
    saveCurrentDrawingLocal();
    idbWritePoints(payload).then(function(ok) {
      if (ok) {
        try { localStorage.removeItem(LEGACY_BACKUP_KEY); } catch (e) {}
        return;
      }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch (error) {
        setStatus("本地存储空间不足，请导出数据备份。");
        console.error("Save failed:", error);
      }
    });
    if (backupFileHandle) writeBackupFile(JSON.stringify(payload));
  }

  function getCombinedPayload() {
    return {
      version: 1,
      points: getPointsPayload()
    };
  }

  function hasLocalData() {
    return state.annotations.length > 0 || state.groups.length > 0;
  }

  function payloadHasData(payload) {
    return payloadHasPointData(payload);
  }

  function hasPointData() {
    return state.annotations.length > 0 || state.groups.length > 0;
  }

  function payloadHasPointData(payload) {
    if (!payload || typeof payload !== "object") return false;
    const points = payload.points || payload;
    return (
      (Array.isArray(points.annotations) && points.annotations.length > 0) ||
      (Array.isArray(points.groups) && points.groups.length > 0)
    );
  }

  function saveSyncMeta(updatedAt) {
    syncState.syncedAt = updatedAt || new Date().toISOString();
    try {
      localStorage.setItem(SYNC_META_KEY, JSON.stringify({ syncedAt: syncState.syncedAt }));
    } catch (error) {}
  }

  function applyDrawingOrder(orderIds) {
    var orderMap = new Map();
    FIXED_DRAWING_ORDER.forEach(function(id, index) {
      if (id && !orderMap.has(id)) orderMap.set(id, index);
    });
    drawings.sort(function(a, b) {
      var aIndex = orderMap.has(a.id) ? orderMap.get(a.id) : Number.MAX_SAFE_INTEGER;
      var bIndex = orderMap.has(b.id) ? orderMap.get(b.id) : Number.MAX_SAFE_INTEGER;
      if (aIndex !== bIndex) return aIndex - bIndex;
      return String(a.title || a.id).localeCompare(String(b.title || b.id), "zh-CN");
    });
  }

  function saveCurrentDrawingLocal() {
    try {
      localStorage.setItem(CURRENT_DRAWING_KEY, state.currentDrawingId || "");
    } catch (error) {}
  }

  function restoreCurrentDrawingLocal() {
    try {
      var drawingId = localStorage.getItem(CURRENT_DRAWING_KEY);
      if (drawingId && drawings.some(function(drawing) { return drawing.id === drawingId; })) {
        state.currentDrawingId = drawingId;
        return true;
      }
    } catch (error) {}
    return false;
  }

  function scheduleSyncPush() {
    if (!syncState.enabled || syncState.applyingRemote) return;
    window.clearTimeout(syncState.pushTimer);
    syncState.pushTimer = window.setTimeout(pushSyncData, 650);
  }

  async function pushSyncData() {
    if (!syncState.enabled || syncState.applyingRemote) return;
    try {
      const response = await fetch(SYNC_ENDPOINT, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: getCombinedPayload() })
      });
      if (!response.ok) throw new Error("Sync save failed: " + response.status);
      const result = await response.json();
      saveSyncMeta(result.updatedAt);
      setStatus("已同步到服务器。");
    } catch (error) {
      console.warn("Sync push failed:", error);
      setStatus("本地已保存，服务器同步失败。");
    }
  }

  function applyRemoteData(remoteData) {
    if (!remoteData || typeof remoteData !== "object") return;
    syncState.applyingRemote = true;
    try {
      var points = remoteData.points && typeof remoteData.points === "object" ? remoteData.points : remoteData;
      if (Array.isArray(points.groups)) {
        state.groups = points.groups.map(toGroup).filter(Boolean);
      }
      if (points.collapsedGroups && typeof points.collapsedGroups === "object") {
        state.collapsedGroups = points.collapsedGroups;
      }
      if (points.groupSortOrders && typeof points.groupSortOrders === "object") {
        state.groupSortOrders = points.groupSortOrders;
      }
      if (Array.isArray(points.annotations)) {
        state.annotations = points.annotations.map(toPointAnnotation).filter(Boolean);
      }
      applyDrawingOrder();
      syncAutoGroupsForAllDrawings();
      savePointsLocal();
    } finally {
      syncState.applyingRemote = false;
    }
    renderDrawingList();
    switchDrawing(state.currentDrawingId);
    setTool(state.tool || "pan");
    updateBatchCodePanel();
  }

  async function loadStaticSyncData() {
    try {
      var staticUrl = new URL("data/sync-data.json", document.baseURI).href;
      var response = await fetch(staticUrl);
      if (!response.ok) return false;
      var payload = await response.json();
      if (!payloadHasData(payload && payload.data)) return false;
      applyRemoteData(payload.data);
      if (payload.updatedAt) saveSyncMeta(payload.updatedAt);
      return true;
    } catch (error) {
      console.warn("Static sync data load failed:", error.message);
      return false;
    }
  }

  function mergeDrawingAnnotations(drawingId, annotations) {
    var valid = Array.isArray(annotations)
      ? annotations.map(toPointAnnotation).filter(Boolean)
      : [];
    state.annotations = state.annotations.filter(function(annotation) {
      return annotation.drawingId !== drawingId;
    }).concat(valid);
    lazyPoints.loadedDrawingIds.add(drawingId);
    return valid.length;
  }

  async function loadLazyDrawing(drawingId) {
    if (!lazyPoints.enabled || !drawingId) return false;
    if (lazyPoints.loadedDrawingIds.has(drawingId)) return true;
    if (lazyPoints.loadingDrawings.has(drawingId)) return lazyPoints.loadingDrawings.get(drawingId);
    var task = (async function() {
      try {
        var preloadedDrawing = window.__baggagePreloads && window.__baggagePreloads.drawing;
        var payload;
        if (preloadedDrawing && preloadedDrawing.id === drawingId) {
          delete window.__baggagePreloads.drawing;
          payload = await preloadedDrawing.promise;
        } else {
          var url = "data/drawings/" + encodeURIComponent(drawingId) + ".json";
          var response = await fetch(url);
          if (!response.ok) return false;
          payload = await response.json();
        }
        if (!payload) return false;
        mergeDrawingAnnotations(drawingId, payload.annotations || []);
        if (state.duplicateReviewActive) {
          setDuplicateReview(buildDuplicateGroups(allKnownAnnotations()));
        }
        renderDrawingList();
        if (drawingId === state.currentDrawingId) {
          renderOverlay();
          renderMinimapList();
        }
        return true;
      } catch (error) {
        console.warn("Lazy drawing load failed:", drawingId, error.message);
        return false;
      } finally {
        lazyPoints.loadingDrawings.delete(drawingId);
      }
    })();
    lazyPoints.loadingDrawings.set(drawingId, task);
    return task;
  }

  async function loadSearchIndex() {
    if (lazyPoints.searchItems) return lazyPoints.searchItems;
    try {
      var response = await fetch("data/search-index.json");
      if (!response.ok) return [];
      var payload = await response.json();
      lazyPoints.searchItems = Array.isArray(payload.items) ? payload.items : [];
      return lazyPoints.searchItems;
    } catch (error) {
      console.warn("Search index load failed:", error.message);
      lazyPoints.searchItems = [];
      return lazyPoints.searchItems;
    }
  }

  function normalizeReferenceCode(value) {
    return String(value == null ? "" : value)
      .trim()
      .split(".")
      .map(function(segment) {
        return /^\d+$/.test(segment) ? String(Number(segment)) : segment.toUpperCase();
      })
      .join(".");
  }

  async function loadReferencePoints() {
    if (referencePoints.loaded) return referencePoints.items;
    if (referencePoints.loading && referencePoints.promise) return referencePoints.promise;
    referencePoints.loading = true;
    referencePoints.promise = (async function() {
      try {
        var response = await fetch(REFERENCE_POINTS_URL);
        if (!response.ok) return {};
        var payload = await response.json();
        referencePoints.items = payload && payload.items && typeof payload.items === "object"
          ? payload.items
          : {};
        referencePoints.loaded = true;
        return referencePoints.items;
      } catch (error) {
        console.warn("Reference point load failed:", error.message);
        return {};
      } finally {
        referencePoints.loading = false;
      }
    })();
    return referencePoints.promise;
  }

  function startLazyBackgroundLoad() {
    if (!lazyPoints.enabled || lazyPoints.backgroundStarted) return;
    lazyPoints.backgroundStarted = true;
    var compact = isCompactViewport();
    var ids = FIXED_DRAWING_ORDER.filter(function(id) {
      return drawings.some(function(drawing) { return drawing.id === id; });
    });
    // Sort by proximity to current drawing on mobile for better perceived performance
    if (compact) {
      var currentIdx = ids.indexOf(state.currentDrawingId);
      if (currentIdx >= 0) {
        ids = ids.slice().sort(function(a, b) {
          return Math.abs(ids.indexOf(a) - currentIdx) - Math.abs(ids.indexOf(b) - currentIdx);
        });
      }
    }
    var index = 0;
    var gap = compact ? 1000 : 450;       // slower pacing on mobile
    function loadNext() {
      while (index < ids.length && lazyPoints.loadedDrawingIds.has(ids[index])) index += 1;
      if (index >= ids.length) return;
      var drawingId = ids[index++];
      loadLazyDrawing(drawingId).finally(function() {
        window.setTimeout(loadNext, gap);
      });
    }
    var delay = compact ? 2000 : 800;     // longer initial delay on mobile
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(loadNext, { timeout: delay });
    } else {
      window.setTimeout(loadNext, delay);
    }
  }

  async function loadLazyPointData() {
    try {
      var preloadedManifest = consumePreloadedJson("pointsManifest");
      var manifest;
      if (preloadedManifest) {
        manifest = await preloadedManifest;
      } else {
        var response = await fetch("data/points-manifest.json");
        if (!response.ok) return false;
        manifest = await response.json();
      }
      if (!manifest || !manifest.counts) return false;
      lazyPoints.enabled = true;
      lazyPoints.manifest = manifest;
      state.groups = Array.isArray(manifest.groups) ? manifest.groups.map(toGroup).filter(Boolean) : [];
      state.collapsedGroups = manifest.collapsedGroups && typeof manifest.collapsedGroups === "object" ? manifest.collapsedGroups : {};
      state.groupSortOrders = manifest.groupSortOrders && typeof manifest.groupSortOrders === "object" ? manifest.groupSortOrders : state.groupSortOrders;
      if (
        (!state.currentDrawingId || !drawings.some(function(drawing) { return drawing.id === state.currentDrawingId; })) &&
        typeof manifest.currentDrawingId === "string" &&
        manifest.currentDrawingId &&
        drawings.some(function(drawing) { return drawing.id === manifest.currentDrawingId; })
      ) {
        state.currentDrawingId = manifest.currentDrawingId;
      }
      applyDrawingOrder();
      await loadLazyDrawing(state.currentDrawingId);
      if (!isCompactViewport()) {
        loadSearchIndex();
      }
      startLazyBackgroundLoad();
      return true;
    } catch (error) {
      console.warn("Lazy point data load failed:", error.message);
      return false;
    }
  }

  async function initSync() {
    var loaded = false;

    if (syncState.enabled && !syncState.apiUnavailable) {
      try {
        var controller = new AbortController();
        var timeout = setTimeout(function() { controller.abort(); }, 3000);
        var response = await fetch(SYNC_ENDPOINT, { cache: "no-store", signal: controller.signal });
        clearTimeout(timeout);
        if (response.ok) {
          var remote = await response.json();
          if (payloadHasData(remote.data)) {
            applyRemoteData(remote.data);
            saveSyncMeta(remote.updatedAt);
            loaded = true;
          }
        }
      } catch (e) {
        syncState.apiUnavailable = true;
        console.warn("Sync API unavailable, using local data:", e.message);
      }
    }

    if (!loaded) {
      loaded = await loadLazyPointData() || loaded;
    }

    if (!loaded) {
      loaded = await loadStaticSyncData() || loaded;
    }

    if (!loaded && hasLocalData() && syncState.enabled) {
      try {
        await pushSyncData();
        loaded = true;
      } catch (error) {
        console.warn("Initial sync push failed:", error.message);
      }
    }

    if (!loaded && hasLocalData()) {}
  }
  async function loadData() {
    var parsed = await idbReadPoints();
    if (!parsed) {
      var raw = null;
      try {
        raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_BACKUP_KEY);
      } catch (e) {}
      if (!raw) return;
      try {
        parsed = JSON.parse(raw);
        idbWritePoints(parsed).then(function(ok) {
          if (ok) {
            try {
              localStorage.removeItem(STORAGE_KEY);
              localStorage.removeItem(LEGACY_BACKUP_KEY);
            } catch (e) {}
          }
        });
      } catch (error) {
        console.error("JSON parse failed:", error);
        setStatus("本地数据读取失败。");
        return;
      }
    }

    if (Array.isArray(parsed.groups)) {
      state.groups = parsed.groups.map(toGroup).filter(Boolean);
    }
    if (typeof parsed.currentDrawingId === "string") {
      state.currentDrawingId = parsed.currentDrawingId;
    }
    applyDrawingOrder();
    if (parsed.collapsedGroups && typeof parsed.collapsedGroups === "object") {
      state.collapsedGroups = parsed.collapsedGroups;
    }
    if (parsed.groupSortOrders && typeof parsed.groupSortOrders === "object") {
      state.groupSortOrders = parsed.groupSortOrders;
    }
    if (Array.isArray(parsed.annotations)) {
      var validAnnotations = [];
      var failedCount = 0;
      for (var i = 0; i < parsed.annotations.length; i++) {
        try {
          var result = toPointAnnotation(parsed.annotations[i]);
          if (result) validAnnotations.push(result);
          else failedCount++;
        } catch (error) {
          failedCount++;
          console.error("Annotation validation failed:", parsed.annotations[i], error);
        }
      }
      state.annotations = validAnnotations;
      if (failedCount > 0) {
        setStatus(failedCount + " 个标注数据异常已跳过。");
      }
    }

    if (Array.isArray(parsed.batchCodes)) {
      state.batchCodes = parseBatchCodes(parsed.batchCodes.join("\n"));
      state.batchCodeIndex = clamp(Number(parsed.batchCodeIndex) || 0, 0, state.batchCodes.length);
      state.batchCodeActive = Boolean(parsed.batchCodeActive && state.batchCodeIndex < state.batchCodes.length);
      if (el.batchCodeInput) el.batchCodeInput.value = state.batchCodes.join("\n");
    }

    var totalAnnotations = Array.isArray(parsed.annotations) ? parsed.annotations.length : 0;
    console.log(
      "Data loaded: " + state.annotations.length + "/" + totalAnnotations + " annotations, " +
      state.groups.length + " groups"
    );
    syncAutoGroupsForAllDrawings();
  }

  async function loadDrawingManifest() {
    try {
      const preloadedManifest = consumePreloadedJson("drawingManifest");
      let manifest;
      if (preloadedManifest) {
        manifest = await preloadedManifest;
      } else {
        const response = await fetch("assets/floors/manifest.json");
        if (!response.ok) return;
        manifest = await response.json();
      }
      if (!manifest || !Array.isArray(manifest.drawings) || manifest.drawings.length === 0) return;
      const signature = JSON.stringify(manifest.drawings.map((item) => ({
        id: item.id,
        title: item.title,
        image: item.image,
        mobileImage: item.mobileImage,
        pdf: item.pdf,
        width: item.width,
        height: item.height
      })));
      if (signature === drawingManifestSignature) return false;
      drawingManifestSignature = signature;

      drawings = manifest.drawings.map((item) => ({
        id: item.id,
        title: item.title || item.id,
        image: item.image && item.image.includes("/")
          ? item.image
          : `assets/floors/${item.image}`,
        pdf: item.pdf || "",
        width: item.width,
        height: item.height
      })).filter((item) => item.id && item.image);
      applyDrawingOrder();

      if (!drawings.some((drawing) => drawing.id === state.currentDrawingId)) {
        state.currentDrawingId = drawings[0].id;
      }
      return true;
    } catch (error) {
      console.warn("Drawing manifest load failed:", error);
    }
    return false;
  }

  var backupFileHandle = null;

  // Try to restore the file handle from IndexedDB on startup
  (function restoreFileHandle() {
    if (!window.showSaveFilePicker) return; // Browser not supported
    var req = indexedDB.open("baggage-backup-db", 1);
    req.onerror = function() {};
    req.onupgradeneeded = function(e) {
      e.target.result.createObjectStore("handles");
    };
    req.onsuccess = function(e) {
      var tx = e.target.result.transaction("handles", "readonly");
      var getReq = tx.objectStore("handles").get("backupFile");
      getReq.onsuccess = function() {
        if (getReq.result) {
          backupFileHandle = getReq.result;
          // Verify permission still valid
          backupFileHandle.queryPermission({ mode: "readwrite" }).then(function(state) {
            if (state === "denied") {
              backupFileHandle = null;
              console.warn("Backup file permission denied, please re-select backup file.");
            }
          }).catch(function() {
            // queryPermission may fail on some browsers, keep handle and try anyway
          });
        }
      };
    };
  })();

  function setBackupFile() {
    if (!window.showSaveFilePicker) {
      setStatus("当前浏览器不支持自动备份文件句柄。");
      return;
    }
    window.showSaveFilePicker({
      suggestedName: "data-backup.json",
      types: [{ description: "JSON", accept: { "application/json": [".json"] } }]
    }).then(function(handle) {
      backupFileHandle = handle;
      // Store in IndexedDB
      var req = indexedDB.open("baggage-backup-db", 1);
      req.onsuccess = function(e) {
        var tx = e.target.result.transaction("handles", "readwrite");
        tx.objectStore("handles").put(handle, "backupFile");
        setStatus("自动备份文件已设置。");
      };
    }).catch(function(e) {
      if (e.name !== "AbortError") {
        console.error("File picker error:", e);
        setStatus("设置自动备份失败。");
      }
    });
  }

  function writeBackupFile(json) {
    if (!backupFileHandle) return;
    backupFileHandle.queryPermission({ mode: "readwrite" }).then(function(state) {
      if (state === "denied") {
        backupFileHandle = null;
        console.warn("Backup file permission denied. Please click '设置自动备份' to re-enable.");
        return;
      }
      if (state === "prompt") {
        return backupFileHandle.requestPermission({ mode: "readwrite" });
      }
    }).then(function(state) {
      if (state === "denied") return;
      return backupFileHandle.createWritable();
    }).then(function(writable) {
      if (!writable) return;
      return writable.write(json).then(function() {
        writable.close();
      });
    }).catch(function(err) {
      console.warn("Auto-backup write failed:", err);
      backupFileHandle = null;
    });
  }

  function saveData() {
    savePointsLocal();
    scheduleSyncPush();
  }

  function setStatus(message) {
    if (!el.statusText) return;
    el.statusText.textContent = message;
    if (message) {
      window.clearTimeout(setStatus.timer);
      setStatus.timer = window.setTimeout(() => {
        el.statusText.textContent = "";
      }, 3500);
    }
  }

  function clonePlain(value) {
    return typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value));
  }

  function createUndoSnapshot(label, options) {
    var scopeAll = Boolean(options && options.scope === "all");
    var drawingId = state.currentDrawingId;
    var scopedAnnotations = scopeAll
      ? clonePlain(state.annotations)
      : clonePlain(state.annotations.filter(function(item) { return item.drawingId === drawingId; }));
    return {
      label: label || "操作",
      scope: scopeAll ? "all" : "drawing",
      currentDrawingId: drawingId,
      groups: clonePlain(state.groups),
      collapsedGroups: clonePlain(state.collapsedGroups),
      groupSortOrders: clonePlain(state.groupSortOrders),
      annotations: scopedAnnotations,
      activeGroupId: state.activeGroupId,
      renderPrefix: state.renderPrefix,
      renderPrefixes: selectedRenderPrefixes(),
      selectedId: state.selectedId,
      highlightedId: state.highlightedId,
      selectedForGroupMove: Array.from(state.selectedForGroupMove),
      groupMoveSelectionAnchorId: state.groupMoveSelectionAnchorId,
      batchCodes: clonePlain(state.batchCodes),
      batchCodeIndex: state.batchCodeIndex,
      batchCodeActive: state.batchCodeActive
    };
  }

  function recordUndoSnapshot(label, options) {
    undoStack.push(createUndoSnapshot(label, options));
    if (undoStack.length > MAX_UNDO_STEPS) undoStack.shift();
  }

  function restoreUndoSnapshot(snapshot) {
    const previousDrawingId = state.currentDrawingId;
    const previousTransform = { ...state.transform };
    state.currentDrawingId = snapshot.currentDrawingId;
    state.groups = clonePlain(snapshot.groups || []);
    state.collapsedGroups = clonePlain(snapshot.collapsedGroups || {});
    state.groupSortOrders = clonePlain(snapshot.groupSortOrders || {});
    if (snapshot.scope === "drawing") {
      state.annotations = state.annotations
        .filter(function(item) { return item.drawingId !== snapshot.currentDrawingId; })
        .concat(clonePlain(snapshot.annotations || []));
    } else {
      state.annotations = clonePlain(snapshot.annotations || []);
    }
    state.activeGroupId = snapshot.activeGroupId || "";
    setRenderPrefixes(snapshot.renderPrefixes || snapshot.renderPrefix || [], { render: false });
    state.selectedId = snapshot.selectedId || null;
    state.highlightedId = snapshot.highlightedId || null;
    state.selectedForGroupMove = new Set(snapshot.selectedForGroupMove || []);
    state.groupMoveSelectionAnchorId = snapshot.groupMoveSelectionAnchorId || null;
    state.batchCodes = clonePlain(snapshot.batchCodes || []);
    state.batchCodeIndex = snapshot.batchCodeIndex || 0;
    state.batchCodeActive = Boolean(snapshot.batchCodeActive);
    if (el.batchCodeInput) el.batchCodeInput.value = state.batchCodes.join("\n");
    saveData();
    renderDrawingList();
    renderMinimapList();
    updateBatchCodePanel();
    updateEditor();
    const drawing = currentDrawing();
    if (drawing) {
      if (el.image.getAttribute("src") !== drawing.image) el.image.src = drawing.image;
      if (el.minimapImage.getAttribute("src") !== drawing.image) el.minimapImage.src = drawing.image;
      el.currentDrawingTitle.textContent = drawing.title || "";
    }
    if (previousDrawingId === state.currentDrawingId) {
      state.transform = previousTransform;
      applyTransform();
    }
    renderOverlay();
  }

  function undoLastAction() {
    const snapshot = undoStack.pop();
    if (!snapshot) {
      setStatus("没有可撤回的操作。");
      return false;
    }
    restoreUndoSnapshot(snapshot);
    setStatus("已撤回：" + snapshot.label + "。");
    return true;
  }

  function pointsChanged(before, after) {
    if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length) return true;
    for (let i = 0; i < before.length; i++) {
      if (Math.abs((before[i].x || 0) - (after[i].x || 0)) > 0.000001) return true;
      if (Math.abs((before[i].y || 0) - (after[i].y || 0)) > 0.000001) return true;
    }
    return false;
  }

  function isTypingTarget(target) {
    if (!target) return false;
    const tag = target.tagName;
    return target.isContentEditable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  }

  function uid() {
    return `ann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function groupUid() {
    return `grp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function firstFourDigits(value) {
    var match = String(value || "").match(/\d{4}/);
    return match ? match[0] : "";
  }

  function codePrefix(value) {
    var str = String(value || "").trim();
    if (!str) return "";
    var digits = str.match(/\d{4}/);
    if (digits) return digits[0];
    var alpha = str.match(/^[A-Za-z]+/);
    if (alpha) return alpha[0].toUpperCase();
    return "";
  }

  function compareDeviceCodes(a, b) {
    var codeA = String(a || "");
    var codeB = String(b || "");
    var segsA = codeA.split(".");
    var segsB = codeB.split(".");
    var maxLen = Math.max(segsA.length, segsB.length);
    for (var i = 0; i < maxLen; i++) {
      var rawA = i < segsA.length ? segsA[i] : "";
      var rawB = i < segsB.length ? segsB[i] : "";
      var numA = rawA === "" ? -1 : Number(rawA);
      var numB = rawB === "" ? -1 : Number(rawB);
      var numericA = rawA !== "" && Number.isFinite(numA);
      var numericB = rawB !== "" && Number.isFinite(numB);
      if (numericA && numericB && numA !== numB) return numA - numB;
      if (numericA !== numericB) return numericA ? -1 : 1;
      var textCompare = rawA.localeCompare(rawB, "zh-CN", { numeric: true });
      if (textCompare !== 0) return textCompare;
    }
    return codeA.localeCompare(codeB, "zh-CN", { numeric: true });
  }

  function autoGroupUid(drawingId, prefix) {
    return "auto-" + String(drawingId || "").replace(/[^a-z0-9_-]/gi, "-") + "-" + prefix;
  }

  function groupDisplayName(group) {
    if (!group) return "未分组";
    return (hasGroupAlias(group) ? group.alias : (group.autoKey || group.name || "")).trim() || "未分组";
  }

  function hasGroupAlias(group) {
    if (!group || !group.alias) return false;
    var alias = String(group.alias).trim();
    var key = String(group.autoKey || group.name || "").trim();
    return alias !== key && alias !== firstFourDigits(alias);
  }

  function groupSubtitle(group, count) {
    if (group && group.isAuto && group.autoKey) return group.autoKey + " 路 " + count + " 个点位";
    return count + " 个点位";
  }

  function normalizeAutoGroup(group, prefix, drawingId) {
    if (!group || !prefix) return null;
    var oldName = String(group.name || "").trim();
    group.autoKey = prefix;
    group.isAuto = true;
    group.drawingId = group.drawingId || drawingId || state.currentDrawingId;
    if (!group.alias && oldName && oldName !== prefix) group.alias = oldName;
    group.name = prefix;
    return group;
  }

  function ensureAutoGroup(prefix, drawingId) {
    if (!prefix) return null;
    drawingId = drawingId || state.currentDrawingId;
    var group = state.groups.find(function(item) {
      return item.isAuto && item.autoKey === prefix && item.drawingId === drawingId;
    });
    if (group) return group;

    var id = autoGroupUid(drawingId, prefix);
    if (state.groups.some(function(item) { return item.id === id; })) id = groupUid();
    group = {
      id: id,
      name: prefix,
      alias: "",
      autoKey: prefix,
      isAuto: true,
      drawingId: drawingId,
      createdAt: new Date().toISOString()
    };
    state.groups.push(group);
    return group;
  }

  function syncAutoGroupsForDrawing(drawingId) {
    drawingId = drawingId || state.currentDrawingId;
    var changed = false;
    var byGroup = new Map();
    state.annotations.forEach(function(annotation) {
      if (annotation.drawingId !== drawingId || !annotation.groupId) return;
      if (!byGroup.has(annotation.groupId)) byGroup.set(annotation.groupId, []);
      byGroup.get(annotation.groupId).push(annotation);
    });

    state.groups.forEach(function(group) {
      if ((group.drawingId || drawingId) !== drawingId || group.isAuto) return;
      var items = byGroup.get(group.id) || [];
      if (!items.length) return;
      var prefixes = new Set(items.map(function(annotation) {
        return codePrefix(annotation.code);
      }).filter(Boolean));
      if (prefixes.size === 1) {
        normalizeAutoGroup(group, Array.from(prefixes)[0], drawingId);
        changed = true;
      }
    });

    state.annotations.forEach(function(annotation) {
      if (annotation.drawingId !== drawingId) return;
      if (annotation.special) return; // Cabinets and modules keep their manual group
      var prefix = codePrefix(annotation.code);
      if (!prefix) return;
      var autoGroup = ensureAutoGroup(prefix, drawingId);
      if (autoGroup && annotation.groupId !== autoGroup.id) {
        annotation.groupId = autoGroup.id;
        changed = true;
      }
    });
    return changed;
  }

  function syncAutoGroupsForAllDrawings() {
    var changed = false;
    var drawingIds = new Set(drawings.map(function(drawing) { return drawing.id; }));
    state.annotations.forEach(function(annotation) {
      if (annotation.drawingId) drawingIds.add(annotation.drawingId);
    });
    drawingIds.forEach(function(drawingId) {
      changed = syncAutoGroupsForDrawing(drawingId) || changed;
    });
    return changed;
  }

  function renameGroup(groupId, newName) {
    var name = String(newName || "").trim();
    var group = state.groups.find(function(g) { return g.id === groupId; });
    if (!group) return false;
    if (!name && !group.isAuto) return false;
    if (!group.isAuto && state.groups.some(function(g) {
      return g.id !== groupId && g.name === name && groupVisibleInDrawing(g.id, state.currentDrawingId);
    })) {
      setStatus("分组名已存在。");
      return false;
    }
    if (group.isAuto) {
      recordUndoSnapshot("编辑默认分组别名");
      group.alias = name === group.autoKey ? "" : name;
    } else {
      recordUndoSnapshot("重命名分组");
      group.name = name;
    }
    saveData();
    renderDrawingList();
    updateEditor();
    setStatus(group.isAuto ? "默认分组别名已保存。" : "分组已重命名。");
    return true;
  }

  function currentDrawing() {
    return drawings.find((drawing) => drawing.id === state.currentDrawingId) || drawings[0];
  }

  function currentDrawingAnnotations() {
    return state.annotations.filter((annotation) => annotation.drawingId === state.currentDrawingId);
  }

  function annotationMatchesPrefix(annotation, prefix) {
    return Boolean(prefix) && codePrefix(annotation && annotation.code) === prefix;
  }

  function drawingAnnotationCount(drawingId) {
    if (lazyPoints.enabled && lazyPoints.manifest && lazyPoints.manifest.counts && !lazyPoints.loadedDrawingIds.has(drawingId)) {
      return lazyPoints.manifest.counts[drawingId] || 0;
    }
    return state.annotations.filter((annotation) => annotation.drawingId === drawingId).length;
  }

  function drawingPrefixAnnotationCount(drawingId, prefix) {
    if (!prefix) return 0;
    if (lazyPoints.searchItems && !lazyPoints.loadedDrawingIds.has(drawingId)) {
      return lazyPoints.searchItems.filter(function(annotation) {
        return annotation.drawingId === drawingId && annotationMatchesPrefix(annotation, prefix);
      }).length;
    }
    return state.annotations.filter(function(annotation) {
      return annotation.drawingId === drawingId && annotationMatchesPrefix(annotation, prefix);
    }).length;
  }

  function selectedRenderPrefixes() {
    if (state.renderPrefixes instanceof Set && state.renderPrefixes.size) {
      return Array.from(state.renderPrefixes);
    }
    var legacyPrefix = codePrefix(state.renderPrefix);
    return legacyPrefix ? [legacyPrefix] : [];
  }

  function hasRenderPrefixes() {
    return selectedRenderPrefixes().length > 0;
  }

  function renderPrefixLabel() {
    var prefixes = selectedRenderPrefixes();
    if (prefixes.length <= 3) return prefixes.join(", ");
    return prefixes.slice(0, 3).join(", ") + " +" + (prefixes.length - 3);
  }

  function annotationMatchesAnyRenderPrefix(annotation) {
    var prefixes = selectedRenderPrefixes();
    if (!prefixes.length) return false;
    return prefixes.some(function(prefix) {
      return annotationMatchesPrefix(annotation, prefix);
    });
  }

  function drawingRenderPrefixAnnotationCount(drawingId) {
    var prefixes = selectedRenderPrefixes();
    if (!prefixes.length) return 0;
    return prefixes.reduce(function(total, prefix) {
      return total + drawingPrefixAnnotationCount(drawingId, prefix);
    }, 0);
  }

  function setRenderPrefixes(prefixes, options) {
    var list = Array.isArray(prefixes) ? prefixes : [prefixes];
    var normalized = [];
    list.forEach(function(prefix) {
      var value = codePrefix(prefix);
      if (value && normalized.indexOf(value) === -1) normalized.push(value);
    });
    state.renderPrefixes = new Set(normalized);
    state.renderPrefix = normalized[0] || "";
    if (options && options.render === false) return;
    renderDrawingList();
    renderOverlay();
    renderMinimapList();
  }

  function setRenderPrefix(prefix, options) {
    setRenderPrefixes(prefix ? [prefix] : [], options);
  }

  function toggleRenderPrefix(prefix, additive, options) {
    var value = codePrefix(prefix);
    if (!value) {
      setRenderPrefixes([], options);
      return;
    }
    if (!additive) {
      setRenderPrefixes([value], options);
      return;
    }
    var prefixes = selectedRenderPrefixes();
    var index = prefixes.indexOf(value);
    if (index === -1) prefixes.push(value);
    else prefixes.splice(index, 1);
    setRenderPrefixes(prefixes, options);
  }

  function clearPlcFilter() {
    state.renderPrefixes = new Set();
    state.renderPrefix = "";
    state.mobilePlcBucket = "";
    state.mobilePlcSubBucket = "";
    state.activeGroupId = "";
    state.selectedId = null;
    state.highlightedId = null;
    state.bulkHighlightIds.clear();
    renderDrawingList();
    renderOverlay();
    renderMinimapList();
    updateEditor();
  }

  function currentAnnotations() {
    var annotations = currentDrawingAnnotations();
    if (hasRenderPrefixes()) {
      return annotations.filter(function(annotation) {
        return annotationMatchesAnyRenderPrefix(annotation) ||
          annotation.id === state.selectedId ||
          annotation.id === state.highlightedId ||
          state.bulkHighlightIds.has(annotation.id) ||
          annotationIsDuplicate(annotation);
      });
    }
    if (isCompactViewport()) {
      return annotations.filter(function(annotation) {
        return annotation.id === state.selectedId ||
          annotation.id === state.highlightedId ||
          state.bulkHighlightIds.has(annotation.id);
      });
    }
    if (annotations.length > RENDER_LIMIT) {
      return annotations.filter(function(annotation) {
        return annotation.id === state.selectedId ||
          annotation.id === state.highlightedId ||
          state.bulkHighlightIds.has(annotation.id) ||
          annotationIsDuplicate(annotation);
      });
    }
    return annotations;
  }

  function viewAutoGroupAcrossDrawings(groupId) {
    var group = state.groups.find(function(item) { return item.id === groupId; });
    if (!group || !group.isAuto || !group.autoKey) return;
    state.activeGroupId = group.id;
    setRenderPrefix(group.autoKey, { render: false });
    renderDrawingList();
    renderOverlay();
    renderMinimapList();
    setStatus("正在查看 " + groupTitle(group.id) + " 在所有图层的点位数量。");
  }

  function plcBucketKey(prefix) {
    var text = String(prefix || "").trim();
    if (/^\d{3,}$/.test(text)) return text.slice(0, 2);
    return text.slice(0, 2).toUpperCase() || "其他";
  }

  function plcSubBucketKey(prefix) {
    var text = String(prefix || "").trim();
    if (/^\d{4,}$/.test(text)) return text.slice(0, 3);
    return text.slice(0, 3).toUpperCase() || "其他";
  }

  function renderMobilePlcList() {
    if (!el.mobilePlcList) return;
    el.mobilePlcList.innerHTML = "";
    var annotations = currentDrawingAnnotations();
    var byPrefix = new Map();
    annotations.forEach(function(annotation) {
      var prefix = codePrefix(annotation.code);
      if (!prefix) return;
      byPrefix.set(prefix, (byPrefix.get(prefix) || 0) + 1);
    });

    if (byPrefix.size === 0) {
      var empty = document.createElement("span");
      empty.className = "mobile-plc-empty";
      empty.textContent = "暂无 PLC";
      el.mobilePlcList.appendChild(empty);
      return;
    }

    var sortedEntries = Array.from(byPrefix.entries()).sort(function(a, b) {
      return a[0].localeCompare(b[0], "zh-CN", { numeric: true });
    });
    var selectedPrefixes = selectedRenderPrefixes();

    var buckets = new Map();
    sortedEntries.forEach(function(entry) {
      var key = plcBucketKey(entry[0]);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(entry);
    });

    var useTwoLevel = sortedEntries.length > 6 && buckets.size > 1;
    if (useTwoLevel) {
      if (state.mobilePlcBucket && !buckets.has(state.mobilePlcBucket)) {
        state.mobilePlcBucket = "";
        state.mobilePlcSubBucket = "";
      }
      if (!state.mobilePlcBucket && selectedPrefixes.length) {
        var selectedBucket = plcBucketKey(selectedPrefixes[0]);
        if (buckets.has(selectedBucket)) state.mobilePlcBucket = selectedBucket;
      }

      var bucketRow = document.createElement("div");
      bucketRow.className = "mobile-plc-bucket-row";

      var clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "mobile-plc-chip mobile-plc-bucket";
      clearBtn.dataset.action = "clear-plc-filter";
      clearBtn.classList.toggle("active", !hasRenderPrefixes() && !state.mobilePlcBucket);
      clearBtn.textContent = "全部";
      bucketRow.appendChild(clearBtn);

      Array.from(buckets.entries()).sort(function(a, b) {
        return a[0].localeCompare(b[0], "zh-CN", { numeric: true });
      }).forEach(function(bucketEntry) {
        var bucketKey = bucketEntry[0];
        var items = bucketEntry[1];
        var isOpen = state.mobilePlcBucket === bucketKey;
        var hasSelectedInBucket = items.some(function(entry) {
          return selectedPrefixes.indexOf(entry[0]) !== -1;
        });
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mobile-plc-chip mobile-plc-bucket";
        btn.classList.toggle("active", isOpen);
        btn.classList.toggle("has-selected", !isOpen && hasSelectedInBucket);
        btn.innerHTML = "<strong>" + escapeHtml(bucketKey) + "</strong><small>" + items.length + "</small>";
        btn.addEventListener("click", function() {
          state.mobilePlcBucket = isOpen ? "" : bucketKey;
          state.mobilePlcSubBucket = "";
          renderMobilePlcList();
        });
        bucketRow.appendChild(btn);
      });
      el.mobilePlcList.appendChild(bucketRow);
    }

    var bucketEntries = useTwoLevel
      ? (state.mobilePlcBucket ? (buckets.get(state.mobilePlcBucket) || []) : [])
      : sortedEntries;

    var visibleEntries = bucketEntries;
    if (bucketEntries.length > 6) {
      var subBuckets = new Map();
      bucketEntries.forEach(function(entry) {
        var subKey = plcSubBucketKey(entry[0]);
        if (!subBuckets.has(subKey)) subBuckets.set(subKey, []);
        subBuckets.get(subKey).push(entry);
      });
      if (subBuckets.size > 1) {
        if (state.mobilePlcSubBucket && !subBuckets.has(state.mobilePlcSubBucket)) {
          state.mobilePlcSubBucket = "";
        }
        if (!state.mobilePlcSubBucket && selectedPrefixes.length) {
          var selectedSub = plcSubBucketKey(selectedPrefixes[0]);
          if (subBuckets.has(selectedSub)) state.mobilePlcSubBucket = selectedSub;
        }
        var subRow = document.createElement("div");
        subRow.className = "mobile-plc-bucket-row";
        Array.from(subBuckets.entries()).sort(function(a, b) {
          return a[0].localeCompare(b[0], "zh-CN", { numeric: true });
        }).forEach(function(subEntry) {
          var subKey = subEntry[0];
          var subItems = subEntry[1];
          var isSubOpen = state.mobilePlcSubBucket === subKey;
          var hasSelectedInSub = subItems.some(function(entry) {
            return selectedPrefixes.indexOf(entry[0]) !== -1;
          });
          var subBtn = document.createElement("button");
          subBtn.type = "button";
          subBtn.className = "mobile-plc-chip mobile-plc-bucket mobile-plc-subbucket";
          subBtn.classList.toggle("active", isSubOpen);
          subBtn.classList.toggle("has-selected", !isSubOpen && hasSelectedInSub);
          subBtn.innerHTML = "<strong>" + escapeHtml(subKey) + "</strong><small>" + subItems.length + "</small>";
          subBtn.addEventListener("click", function() {
            state.mobilePlcSubBucket = isSubOpen ? "" : subKey;
            renderMobilePlcList();
          });
          subRow.appendChild(subBtn);
        });
        el.mobilePlcList.appendChild(subRow);
        visibleEntries = state.mobilePlcSubBucket ? (subBuckets.get(state.mobilePlcSubBucket) || []) : [];
      }
    } else {
      state.mobilePlcSubBucket = "";
    }

    if (visibleEntries.length > 0) {
      var chipRow = document.createElement("div");
      chipRow.className = "mobile-plc-chip-row";

      if (!useTwoLevel) {
        var allButton = document.createElement("button");
        allButton.type = "button";
        allButton.className = "mobile-plc-chip";
        allButton.dataset.action = "clear-plc-filter";
        allButton.classList.toggle("active", !hasRenderPrefixes());
        allButton.textContent = "清除筛选";
        chipRow.appendChild(allButton);
      }

      visibleEntries.forEach(function(entry) {
        var prefix = entry[0];
        var count = entry[1];
        var group = state.groups.find(function(item) {
          return item.isAuto && item.autoKey === prefix && groupVisibleInDrawing(item.id, state.currentDrawingId);
        });
        var responsibility = responsibilityForPrefix(prefix);
        var isSelected = selectedPrefixes.indexOf(prefix) !== -1;
        var button = document.createElement("button");
        button.type = "button";
        button.className = "mobile-plc-chip";
        var teamClass = responsibilityClassName(responsibility);
        if (teamClass) button.classList.add(teamClass);
        button.classList.toggle("active", isSelected);
        button.title = responsibility ? responsibility.team + (responsibility.location ? " / " + responsibility.location : "") : "";
        button.innerHTML = "<strong>" + escapeHtml(groupDisplayName(group) || prefix) + "</strong><small>" +
          count + (responsibility ? " " + escapeHtml(responsibility.team.replace("分队", "")) : "") + "</small>";
        button.addEventListener("click", function(event) {
          if (isSelected && !(event.ctrlKey || event.metaKey)) {
            setRenderPrefixes([], { render: false });
            state.activeGroupId = "";
          } else {
            toggleRenderPrefix(prefix, event.ctrlKey || event.metaKey, { render: false });
            state.activeGroupId = group ? group.id : "";
          }
          renderDrawingList();
          renderOverlay();
          renderMinimapList();
        });
        chipRow.appendChild(button);
      });
      el.mobilePlcList.appendChild(chipRow);
    }

    if (selectedPrefixes.length) {
      var selectedAnnotations = annotations.filter(function(annotation) {
        return selectedPrefixes.indexOf(codePrefix(annotation.code)) !== -1;
      }).sort(function(a, b) {
        return compareDeviceCodes(annotationTitle(a), annotationTitle(b));
      });
      var pointRow = document.createElement("div");
      pointRow.className = "mobile-plc-point-chip-row";
      selectedAnnotations.forEach(function(annotation) {
        var responsibility = responsibilityForAnnotation(annotation);
        var codeButton = document.createElement("button");
        codeButton.type = "button";
        codeButton.className = "mobile-plc-point-chip";
        var teamClass = responsibilityClassName(responsibility);
        if (teamClass) codeButton.classList.add(teamClass);
        codeButton.classList.toggle("active", annotation.id === state.selectedId);
        codeButton.textContent = annotationTitle(annotation);
        codeButton.addEventListener("click", function(event) {
          event.stopPropagation();
          focusAnnotationFromOverview(annotation.id);
        });
        pointRow.appendChild(codeButton);
      });
      el.mobilePlcList.appendChild(pointRow);
    }
  }

  function renderPrefixForAnnotation(annotation) {
    return codePrefix(annotation && annotation.code);
  }

  function selectRenderPrefixForAnnotation(annotation) {
    var prefix = renderPrefixForAnnotation(annotation);
    setRenderPrefix(prefix, { render: false });
    if (prefix) {
      state.mobilePlcBucket = plcBucketKey(prefix);
      state.mobilePlcSubBucket = plcSubBucketKey(prefix);
    }
    var group = state.groups.find(function(item) {
      return item.isAuto && item.autoKey === prefix && groupVisibleInDrawing(item.id, state.currentDrawingId);
    });
    state.activeGroupId = group ? group.id : "";
    if (isCompactViewport()) renderMobilePlcList();
  }

  function selectFirstAnnotatedDrawingIfNeeded() {
    if (state.annotations.some((annotation) => annotation.drawingId === state.currentDrawingId)) return;
    const drawing = drawings.find((item) => {
      return state.annotations.some((annotation) => annotation.drawingId === item.id);
    });
    if (drawing) state.currentDrawingId = drawing.id;
  }

  function groupTitle(groupId) {
    if (!groupId) return "未分组";
    return groupDisplayName(state.groups.find((group) => group.id === groupId));
  }

  function naturalTextCompare(a, b) {
    return String(a || "").localeCompare(String(b || ""), "zh-CN", {
      numeric: true,
      sensitivity: "base"
    });
  }

  function groupSortLabel(groupId, annotations) {
    var group = state.groups.find(function(item) { return item.id === groupId; });
    if (group && group.isAuto && group.autoKey) return group.autoKey;
    if (group) return groupDisplayName(group) || group.name || group.id;
    if (annotations && annotations.length) return codePrefix(annotations[0].code) || annotationTitle(annotations[0]);
    return groupId || "zzzz-ungrouped";
  }

  function orderedGroupEntriesForDrawing(drawingId, entries) {
    var order = Array.isArray(state.groupSortOrders[drawingId]) ? state.groupSortOrders[drawingId] : [];
    var orderIndex = new Map(order.map(function(groupId, index) { return [groupId, index]; }));
    var hasCustomOrder = order.length > 0;
    return entries.slice().sort(function(a, b) {
      var aId = a[0] || "";
      var bId = b[0] || "";
      if (hasCustomOrder) {
        var aRank = orderIndex.has(aId) ? orderIndex.get(aId) : Number.MAX_SAFE_INTEGER;
        var bRank = orderIndex.has(bId) ? orderIndex.get(bId) : Number.MAX_SAFE_INTEGER;
        if (aRank !== bRank) return aRank - bRank;
      }
      if (!aId && bId) return 1;
      if (aId && !bId) return -1;
      return naturalTextCompare(groupSortLabel(aId, a[1]), groupSortLabel(bId, b[1]));
    });
  }

  function saveCurrentGroupOrderFromEntries(entries) {
    state.groupSortOrders[state.currentDrawingId] = entries.map(function(entry) {
      return entry[0] || "";
    });
  }

  function currentGroupBucketsForOrdering() {
    var annotations = currentDrawingAnnotations();
    var usedGroupIds = new Set();
    var currentDrawingId = state.currentDrawingId;
    var visibleGroups = state.groups.filter(function(group) {
      return group.drawingId === currentDrawingId;
    });
    var groupBuckets = new Map();
    groupBuckets.set("", []);
    annotations.forEach(function(annotation) {
      var gid = annotation.groupId || "";
      if (gid && !state.groups.some(function(group) { return group.id === gid; })) gid = "";
      if (gid) usedGroupIds.add(gid);
      if (groupBuckets.has(gid)) groupBuckets.get(gid).push(annotation);
      else groupBuckets.set(gid, [annotation]);
    });
    state.groups.forEach(function(group) {
      if (!visibleGroups.some(function(item) { return item.id === group.id; }) && usedGroupIds.has(group.id)) {
        visibleGroups.push(group);
      }
    });
    visibleGroups.forEach(function(group) {
      if (!groupBuckets.has(group.id)) groupBuckets.set(group.id, []);
    });
    return groupBuckets;
  }

  function reorderGroupInCurrentDrawing(sourceGroupId, targetGroupId, insertAfter) {
    sourceGroupId = sourceGroupId || "";
    targetGroupId = targetGroupId || "";
    if (sourceGroupId === targetGroupId) return false;
    var entries = orderedGroupEntriesForDrawing(state.currentDrawingId, Array.from(currentGroupBucketsForOrdering().entries()));
    var ids = entries.map(function(entry) { return entry[0] || ""; });
    var sourceIndex = ids.indexOf(sourceGroupId);
    var targetIndex = ids.indexOf(targetGroupId);
    if (sourceIndex === -1 || targetIndex === -1) return false;
    ids.splice(sourceIndex, 1);
    targetIndex = ids.indexOf(targetGroupId);
    ids.splice(targetIndex + (insertAfter ? 1 : 0), 0, sourceGroupId);
    state.groupSortOrders[state.currentDrawingId] = ids;
    saveData();
    renderMinimapList();
    setStatus("右侧分组排序已保存。");
    return true;
  }

  function encodeGroupDragId(groupId) {
    return groupId || "__ungrouped__";
  }

  function decodeGroupDragId(value) {
    return value === "__ungrouped__" ? "" : value;
  }

  function groupDropInsertAfter(event, heading) {
    var rect = heading.getBoundingClientRect();
    return event.clientY > rect.top + rect.height / 2;
  }

  function updateGroupDropClass(event, heading) {
    heading.classList.add("drop-target");
    heading.classList.toggle("drop-after", groupDropInsertAfter(event, heading));
  }

  function clearGroupDropClasses() {
    if (!el.minimapList) return;
    el.minimapList.querySelectorAll(".minimap-group-title.drop-target, .minimap-group-title.drop-after").forEach(function(item) {
      item.classList.remove("drop-target", "drop-after");
    });
  }

  function eventHasGroupDrag(event) {
    return event.dataTransfer && Array.from(event.dataTransfer.types || []).indexOf("application/x-minimap-group-id") !== -1;
  }

  function attachGroupSortDrag(heading, groupId) {
    heading.draggable = true;
    heading.title = "拖动可自定义右侧分组排序";
    heading.addEventListener("dragstart", function(event) {
      if (event.target instanceof Element && event.target.closest("button,input")) {
        event.preventDefault();
        return;
      }
      event.stopPropagation();
      event.dataTransfer.setData("application/x-minimap-group-id", encodeGroupDragId(groupId));
      event.dataTransfer.effectAllowed = "move";
      heading.classList.add("dragging");
    });
    heading.addEventListener("dragend", function(event) {
      event.stopPropagation();
      heading.classList.remove("dragging");
      clearGroupDropClasses();
    });
  }

  function resetCurrentGroupSortOrder() {
    if (!state.groupSortOrders[state.currentDrawingId]) return;
    delete state.groupSortOrders[state.currentDrawingId];
    saveData();
    renderMinimapList();
    setStatus("右侧分组已恢复数字排序。");
  }

  function enableGroupRename(input) {
    input.readOnly = false;
    input.classList.add("editing");
    input.focus();
    input.select();
  }

  function finishGroupRename(groupId, input) {
    if (!input.classList.contains("editing")) {
      input.value = groupTitle(groupId);
      return;
    }
    if (renameGroup(groupId, input.value)) {
      input.value = groupTitle(groupId);
    }
    input.readOnly = true;
    input.classList.remove("editing");
  }

  function groupVisibleInDrawing(groupId, drawingId) {
    if (!groupId) return true;
    const group = state.groups.find((item) => item.id === groupId);
    if (!group) return false;
    if (group.drawingId === drawingId) return true;
    return state.annotations.some((annotation) => annotation.drawingId === drawingId && annotation.groupId === groupId);
  }

  function collapseGroupsInDrawing(drawingId) {
    var groupIds = new Set();
    state.annotations.forEach(function(annotation) {
      if (annotation.drawingId === drawingId) groupIds.add(annotation.groupId || "");
    });
    state.groups.forEach(function(group) {
      if (groupVisibleInDrawing(group.id, drawingId)) groupIds.add(group.id);
    });
    groupIds.forEach(function(groupId) {
      state.collapsedGroups[groupId] = true;
    });
  }

  function matchingAutoGroupInDrawing(group, drawingId) {
    if (!group || !group.isAuto || !group.autoKey) return null;
    return state.groups.find(function(item) {
      return item.isAuto && item.autoKey === group.autoKey && groupVisibleInDrawing(item.id, drawingId);
    }) || null;
  }

  function getSelected() {
    return state.annotations.find((annotation) => annotation.id === state.selectedId) || null;
  }

  function denormalize(point) {
    return {
      x: point.x * state.imageSize.width,
      y: point.y * state.imageSize.height
    };
  }

  function normalize(point) {
    return {
      x: clamp(point.x / state.imageSize.width, 0, 1),
      y: clamp(point.y / state.imageSize.height, 0, 1)
    };
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function parseBatchCodes(text) {
    return String(text || "")
      .split(/[\n\r\t,，；;]+/)
      .map(function(item) { return item.trim(); })
      .filter(Boolean);
  }

  function normalizeDeviceCode(value) {
    return String(value == null ? "" : value).trim();
  }

  function responsibilityForPrefix(prefix) {
    var key = firstFourDigits(prefix);
    return key ? responsibilityInfo.items[key] || null : null;
  }

  function responsibilityForAnnotation(annotation) {
    return responsibilityForPrefix(annotation && annotation.code);
  }

  function responsibilityClassName(responsibility) {
    return responsibility && responsibility.className ? "responsibility-" + responsibility.className : "";
  }

  function responsibilityFieldHtml(responsibility) {
    if (!responsibility) return "";
    var fields = [
      { label: "责任分队", value: responsibility.team },
      { label: "责任区域", value: responsibility.location || "" }
    ].filter(function(field) { return field.value; });
    return fields.map(function(field) {
      return "<div class=\"responsibility-field\"><dt>" + escapeHtml(field.label) + "</dt><dd>" + escapeHtml(field.value) + "</dd></div>";
    }).join("");
  }

  async function loadResponsibilityZones() {
    try {
      var response = await fetch(RESPONSIBILITY_URL);
      if (!response.ok) return false;
      var payload = await response.json();
      responsibilityInfo.items = payload && payload.items && typeof payload.items === "object" ? payload.items : {};
      responsibilityInfo.teams = payload && payload.teams && typeof payload.teams === "object" ? payload.teams : {};
      responsibilityInfo.loaded = true;
      renderDrawingList();
      renderMobilePlcList();
      renderOverlay();
      renderDeviceInfo(getSelected());
      return true;
    } catch (error) {
      console.warn("Responsibility zones load failed:", error.message);
      return false;
    }
  }

  function deviceInfoForAnnotation(annotation) {
    if (!annotation || !deviceInfo.loaded) return null;
    var code = normalizeDeviceCode(annotation.code);
    var entry = deviceInfo.items[code];
    if (!entry) return null;
    if (Array.isArray(entry)) {
      var fields = [];
      for (var i = 0; i < entry.length && i < deviceInfo.columns.length; i++) {
        if (entry[i]) fields.push({ label: deviceInfo.columns[i], value: entry[i] });
      }
      return { code: code, fields: fields };
    }
    return entry;
  }

  async function loadDeviceInfo() {
    if (deviceInfo.loaded) return true;
    if (deviceInfo.loading && deviceInfo.promise) return deviceInfo.promise;
    deviceInfo.loading = true;
    deviceInfo.promise = (async function() {
    try {
      var response = await fetch(DEVICE_INFO_URL);
      if (!response.ok) return false;
      var payload = await response.json();
      deviceInfo.columns = Array.isArray(payload && payload.columns) ? payload.columns : [];
      deviceInfo.items = payload && payload.items && typeof payload.items === "object" ? payload.items : {};
      deviceInfo.count = Number(payload && payload.count) || Object.keys(deviceInfo.items).length;
      deviceInfo.loaded = true;
      renderDeviceInfo(getSelected());
      setStatus("设备清单资料已加载：" + deviceInfo.count + " 条。");
      return true;
    } catch (error) {
      console.warn("Device info load failed:", error.message);
      return false;
    } finally {
      deviceInfo.loading = false;
    }
    })();
    return deviceInfo.promise;
  }

  function renderDeviceInfo(annotation) {
    if (state.deviceInfoVisible && annotation && !deviceInfo.loaded) {
      loadDeviceInfo();
    }
    renderDeviceInfoInto(el.deviceInfoPanel, annotation, false);
    renderDeviceInfoInto(el.mobileDeviceInfoPanel, annotation, true);
  }

  function renderDeviceInfoInto(panel, annotation, compact) {
    if (!panel) return;
    if (!state.deviceInfoVisible || !annotation) {
      panel.hidden = true;
      panel.innerHTML = "";
      return;
    }
    var responsibility = responsibilityForAnnotation(annotation);

    if (!deviceInfo.loaded) {
      panel.hidden = false;
      panel.classList.toggle("missing", false);
      panel.innerHTML =
        "<div class=\"device-info-head\"><strong>" + escapeHtml(annotationTitle(annotation)) + "</strong><span>" +
        escapeHtml(responsibility ? responsibility.team : "设备清单") + "</span></div>" +
        (responsibility ? "<dl class=\"device-info-fields responsibility-fields\">" + responsibilityFieldHtml(responsibility) + "</dl>" : "") +
        "<p class=\"device-info-empty\">设备清单加载中...</p>";
      return;
    }

    var info = deviceInfoForAnnotation(annotation);
    var code = annotationTitle(annotation);
    if (!info) {
      panel.hidden = false;
      panel.classList.toggle("missing", true);
      panel.innerHTML =
        "<div class=\"device-info-head\"><strong>" + escapeHtml(code) + "</strong><span>" +
        escapeHtml(responsibility ? responsibility.team : "无清单匹配") + "</span></div>" +
        (responsibility ? "<dl class=\"device-info-fields responsibility-fields\">" + responsibilityFieldHtml(responsibility) + "</dl>" : "") +
        "<p class=\"device-info-empty\">设备总清单中没有完全匹配的点位编号。</p>";
      return;
    }

    var fields = Array.isArray(info.fields) ? info.fields.slice() : [];
    if (responsibility && !fields.some(function(field) { return field.label === "责任分队"; })) {
      fields.unshift({ label: "责任区域", value: responsibility.location || "" });
      fields.unshift({ label: "责任分队", value: responsibility.team });
    }
    var primary = fields.filter(function(field) {
      return ["责任分队", "责任区域", "设备名称", "规格/型号", "长度（mm）", "宽度（mm)", "速度v(m/sec)", "电机功率P(W)", "标称电流In(A)", "制动", "变频/软启", "皮带类型"].indexOf(field.label) >= 0;
    });
    if (!primary.length) primary = fields;
    if (compact) primary = primary.slice(0, 6);

    panel.hidden = false;
    panel.classList.toggle("missing", false);
    panel.innerHTML =
      "<div class=\"device-info-head\"><strong>" + escapeHtml(info.code || code) + "</strong><span>设备清单</span></div>" +
      "<dl class=\"device-info-fields\">" +
      primary.map(function(field) {
        return "<div><dt>" + escapeHtml(field.label) + "</dt><dd>" + escapeHtml(field.value) + "</dd></div>";
      }).join("") +
      "</dl>" +
      (compact && fields.length > primary.length ? "<p class=\"device-info-empty\">更多字段请在电脑端查看。</p>" : "");
  }

  function allKnownAnnotations() {
    var items = state.annotations.slice();
    if (Array.isArray(lazyPoints.searchItems)) {
      var seenIds = new Set(items.map(function(annotation) { return annotation.id; }));
      lazyPoints.searchItems.forEach(function(annotation) {
        if (!seenIds.has(annotation.id)) items.push(annotation);
      });
    }
    return items;
  }

  function duplicateCodeKey(value) {
    return normalizeDeviceCode(value).toLowerCase();
  }

  function buildDuplicateGroups(items) {
    var byCode = new Map();
    var seenIds = new Set();
    items.forEach(function(annotation) {
      if (!annotation || !annotation.id || seenIds.has(annotation.id)) return;
      seenIds.add(annotation.id);
      var key = duplicateCodeKey(annotation.code);
      if (!key || !annotation.drawingId) return;
      if (!byCode.has(key)) {
        byCode.set(key, {
          key: key,
          code: normalizeDeviceCode(annotation.code),
          items: [],
          drawingIds: new Set()
        });
      }
      var group = byCode.get(key);
      group.items.push(annotation);
      group.drawingIds.add(annotation.drawingId);
      if (!group.code && annotation.code) group.code = normalizeDeviceCode(annotation.code);
    });
    return Array.from(byCode.values()).filter(function(group) {
      return group.items.length > 1 && group.drawingIds.size > 1;
    }).sort(function(a, b) {
      return a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: "base" });
    });
  }

  function setDuplicateReview(groups) {
    duplicateReview.groups = groups || [];
    duplicateReview.ids = new Set();
    duplicateReview.codes = new Set();
    duplicateReview.groups.forEach(function(group) {
      duplicateReview.codes.add(group.key);
      group.items.forEach(function(item) {
        duplicateReview.ids.add(item.id);
      });
    });
    state.duplicateReviewActive = duplicateReview.groups.length > 0;
    renderDuplicatePanel();
  }

  function annotationIsDuplicate(annotation) {
    if (!state.duplicateReviewActive || !annotation) return false;
    return duplicateReview.ids.has(annotation.id) || duplicateReview.codes.has(duplicateCodeKey(annotation.code));
  }

  async function findDuplicatePoints() {
    if (el.findDuplicatesButton) el.findDuplicatesButton.disabled = true;
    if (el.duplicateSummary) el.duplicateSummary.textContent = "检查中...";
    try {
      if (lazyPoints.enabled) await loadSearchIndex();
      var groups = buildDuplicateGroups(allKnownAnnotations());
      setDuplicateReview(groups);
      if (groups.length) {
        setStatus("发现 " + groups.length + " 组跨图层重复点位。");
      } else {
        setStatus("未发现跨图层重复点位。");
      }
      renderOverlay();
      renderMinimapList();
    } finally {
      if (el.findDuplicatesButton) el.findDuplicatesButton.disabled = false;
    }
  }

  async function focusDuplicateItem(item) {
    if (!item) return;
    if (lazyPoints.enabled && item.drawingId) await loadLazyDrawing(item.drawingId);
    focusAnnotation(item.id);
  }

  async function keepOnlyDuplicateItem(keepItem) {
    if (!keepItem) return;
    var key = duplicateCodeKey(keepItem.code);
    if (!key) return;
    var knownMatches = allKnownAnnotations().filter(function(annotation) {
      return duplicateCodeKey(annotation.code) === key;
    });
    var drawingIds = Array.from(new Set(knownMatches.map(function(annotation) { return annotation.drawingId; }).filter(Boolean)));
    if (lazyPoints.enabled) {
      for (var i = 0; i < drawingIds.length; i++) {
        await loadLazyDrawing(drawingIds[i]);
      }
    }
    var loadedMatches = state.annotations.filter(function(annotation) {
      return duplicateCodeKey(annotation.code) === key;
    });
    var removeIds = new Set(loadedMatches.filter(function(annotation) {
      return annotation.id !== keepItem.id;
    }).map(function(annotation) {
      return annotation.id;
    }));
    if (!removeIds.size) return;
    recordUndoSnapshot("保留一个重复点位", { scope: "all" });
    state.annotations = state.annotations.filter(function(annotation) {
      return !removeIds.has(annotation.id);
    });
    if (Array.isArray(lazyPoints.searchItems)) {
      lazyPoints.searchItems = lazyPoints.searchItems.filter(function(annotation) {
        return !removeIds.has(annotation.id);
      });
    }
    removeIds.forEach(function(id) {
      state.selectedForGroupMove.delete(id);
      if (state.groupMoveSelectionAnchorId === id) state.groupMoveSelectionAnchorId = null;
    });
    if (removeIds.has(state.selectedId)) state.selectedId = keepItem.id;
    if (removeIds.has(state.highlightedId)) state.highlightedId = keepItem.id;
    saveData();
    var groups = buildDuplicateGroups(allKnownAnnotations());
    setDuplicateReview(groups);
    renderDrawingList();
    renderOverlay();
    renderMinimapList();
    updateEditor();
    setStatus("已保留 " + normalizeDeviceCode(keepItem.code) + " 的 1 个点位，删除其它 " + removeIds.size + " 个重复项。");
  }

  function renderDuplicatePanel() {
    if (!el.duplicateSummary || !el.duplicateList) return;
    var groups = duplicateReview.groups || [];
    var duplicateCount = groups.reduce(function(total, group) {
      return total + group.items.length;
    }, 0);
    el.duplicateSummary.textContent = state.duplicateReviewActive
      ? groups.length + "组 / " + duplicateCount + "个"
      : "未发现";
    el.duplicateList.innerHTML = "";
    if (!groups.length) return;

    groups.slice(0, 30).forEach(function(group) {
      var section = document.createElement("section");
      section.className = "duplicate-group";
      var title = document.createElement("div");
      title.className = "duplicate-group-title";
      title.textContent = group.code + " (" + group.drawingIds.size + "个图层)";
      section.appendChild(title);

      group.items.forEach(function(item) {
        var drawing = drawings.find(function(d) { return d.id === item.drawingId; });
        var row = document.createElement("div");
        row.className = "duplicate-item";
        row.dataset.id = item.id;
        var label = document.createElement("button");
        label.type = "button";
        label.className = "duplicate-item-label";
        label.textContent = drawing ? drawing.title : item.drawingId;
        label.addEventListener("click", function() {
          focusDuplicateItem(item);
        });
        var keepButton = document.createElement("button");
        keepButton.type = "button";
        keepButton.className = "duplicate-keep";
        keepButton.textContent = "保留";
        keepButton.addEventListener("click", function(event) {
          event.stopPropagation();
          keepOnlyDuplicateItem(item);
        });
        row.appendChild(label);
        row.appendChild(keepButton);
        section.appendChild(row);
      });
      el.duplicateList.appendChild(section);
    });

    if (groups.length > 30) {
      var more = document.createElement("div");
      more.className = "duplicate-more";
      more.textContent = "还有 " + (groups.length - 30) + " 组，请先处理上方重复项。";
      el.duplicateList.appendChild(more);
    }
  }

  function batchCodeRemaining() {
    var remaining = 0;
    for (var i = Math.max(0, state.batchCodeIndex || 0); i < state.batchCodes.length; i++) {
      if (!batchCodeExists(state.batchCodes[i])) remaining += 1;
    }
    return remaining;
  }

  function previewBatchCode() {
    return state.batchCodes[state.batchCodeIndex] || "";
  }

  function batchCodeExists(code) {
    return Boolean(findBatchCodeAnnotation(code));
  }

  function findBatchCodeAnnotation(code) {
    var normalized = normalizeDeviceCode(code);
    if (!normalized) return null;
    return allKnownAnnotations().find(function(annotation) {
      return normalizeDeviceCode(annotation.code) === normalized;
    }) || null;
  }

  function annotationInBatchList(annotation) {
    var normalized = normalizeDeviceCode(annotation && annotation.code);
    if (!normalized || !state.batchCodes.length) return false;
    return state.batchCodes.some(function(code) {
      return normalizeDeviceCode(code) === normalized;
    });
  }

  function batchCodeSet() {
    return new Set(state.batchCodes.map(normalizeDeviceCode).filter(Boolean));
  }

  function batchPrefixSet() {
    return new Set(state.batchCodes.map(codePrefix).filter(Boolean));
  }

  function annotationIsBatchExtra(annotation) {
    var normalized = normalizeDeviceCode(annotation && annotation.code);
    if (!normalized || !state.batchCodes.length) return false;
    var prefix = codePrefix(normalized);
    return Boolean(prefix) && batchPrefixSet().has(prefix) && !batchCodeSet().has(normalized);
  }

  function batchExtraAnnotations() {
    var codes = batchCodeSet();
    var prefixes = batchPrefixSet();
    if (!codes.size || !prefixes.size) return [];
    return allKnownAnnotations().filter(function(annotation) {
      var normalized = normalizeDeviceCode(annotation.code);
      var prefix = codePrefix(normalized);
      return normalized && prefix && prefixes.has(prefix) && !codes.has(normalized);
    });
  }

  function firstMissingBatchIndex(startIndex) {
    for (var i = Math.max(0, startIndex || 0); i < state.batchCodes.length; i++) {
      if (!batchCodeExists(state.batchCodes[i])) return i;
    }
    return -1;
  }

  function setBatchStartIndex(index, activate) {
    if (!state.batchCodes.length) {
      state.batchCodes = parseBatchCodes(el.batchCodeInput.value);
    }
    if (!state.batchCodes.length) {
      updateBatchCodePanel();
      return;
    }
    var targetIndex = clamp(index, 0, state.batchCodes.length - 1);
    var nextMissing = firstMissingBatchIndex(targetIndex);
    state.batchCodeIndex = nextMissing >= 0 ? nextMissing : targetIndex;
    if (activate) {
      state.batchCodeActive = nextMissing >= 0;
      if (state.batchCodeActive) setTool("point");
    }
    saveData();
    updateBatchCodePanel();
    updateModeHint();
    setStatus(nextMissing >= 0
      ? "批量点位从 " + state.batchCodes[state.batchCodeIndex] + " 开始。"
      : "全部图层已包含粘贴列表中的点位。");
  }

  function syncBatchCodesFromInput(options = {}) {
    state.batchCodes = parseBatchCodes(el.batchCodeInput.value);
    if (options.pickFirstMissing) {
      var firstMissing = firstMissingBatchIndex();
      state.batchCodeIndex = firstMissing >= 0 ? firstMissing : 0;
    } else {
      state.batchCodeIndex = clamp(state.batchCodeIndex, 0, Math.max(0, state.batchCodes.length - 1));
    }
    if (!state.batchCodes.length) {
      state.batchCodeIndex = 0;
      state.batchCodeActive = false;
    }
    if (lazyPoints.enabled && !lazyPoints.searchItems) {
      loadSearchIndex().then(function() {
        updateBatchCodePanel();
        renderOverlay();
      });
    }
    saveData();
  }

  function updateBatchCodePanel() {
    if (!el.batchCodeInput) return;
    var parsedCount = parseBatchCodes(el.batchCodeInput.value).length;
    if (state.batchCodes.length) {
      var searchStart = state.batchCodeIndex >= state.batchCodes.length ? 0 : state.batchCodeIndex;
      var nextMissing = firstMissingBatchIndex(searchStart);
      state.batchCodeIndex = nextMissing >= 0 ? nextMissing : state.batchCodes.length;
      if (state.batchCodeActive && nextMissing < 0) {
        state.batchCodeActive = false;
        if (state.tool === "point") setTool("pan");
      }
    }
    var remaining = batchCodeRemaining();
    var stats = batchCodeStats();
    var extraCount = batchExtraAnnotations().length;
    var extraText = extraCount > 0 ? " 清单外 " + extraCount + " 个。" : "";
    var coverageText = stats.total > 0 ? "全部图层已标注 " + stats.covered + "/" + stats.total + "，未标注 " + stats.missing + "。" + extraText : "";
    el.startBatchCodeButton.textContent = state.batchCodeActive ? "暂停批量" : "开始批量";
    el.startBatchCodeButton.classList.toggle("primary", state.batchCodeActive);
    el.startBatchCodeButton.disabled = !state.batchCodeActive && parsedCount === 0 && remaining === 0;
    if (state.batchCodeActive) {
      el.batchCodePreview.innerHTML = remaining > 0
        ? coverageText + " 批量中：下一个 <code>" + escapeHtml(previewBatchCode()) + "</code>，剩余 " + remaining + " 个"
        : coverageText + " 批量编号已用完";
      renderBatchCodeQueue();
      return;
    }
    if (remaining > 0) {
      el.batchCodePreview.innerHTML = coverageText + " 已暂停：下一个 <code>" + escapeHtml(previewBatchCode()) + "</code>，剩余 " + remaining + " 个";
      renderBatchCodeQueue();
      return;
    }
    el.batchCodePreview.textContent = coverageText || (parsedCount > 0 ? "待开始：" + parsedCount + " 个编号" : "未导入编号");
    renderBatchCodeQueue();
  }

  function batchCodeStats() {
    var total = state.batchCodes.length;
    var covered = 0;
    for (var i = 0; i < state.batchCodes.length; i++) {
      if (batchCodeExists(state.batchCodes[i])) covered += 1;
    }
    return { total: total, covered: covered, missing: Math.max(0, total - covered) };
  }

  function renderBatchCodeQueue() {
    if (!el.batchCodeQueue) return;
    el.batchCodeQueue.innerHTML = "";
    if (!state.batchCodes.length) return;
    var currentItem = null;
    for (var i = 0; i < state.batchCodes.length; i++) {
      var code = state.batchCodes[i];
      var existing = findBatchCodeAnnotation(code);
      var drawing = existing ? drawings.find(function(item) { return item.id === existing.drawingId; }) : null;
      var item = document.createElement("button");
      item.type = "button";
      item.className = "batch-code-item";
      item.classList.toggle("covered", Boolean(existing));
      item.classList.toggle("pending", !existing);
      item.classList.toggle("missing", !existing);
      item.classList.toggle("current", i === state.batchCodeIndex);
      item.dataset.index = String(i);
      item.innerHTML = "<strong>" + escapeHtml(code) + "</strong><small>" +
        (existing ? "已标注：" + escapeHtml(drawing ? drawing.title : "未知图层") : "未标注，点这里补") + "</small>";
      if (i === state.batchCodeIndex) currentItem = item;
      item.addEventListener("click", function(event) {
        var index = Number(event.currentTarget.dataset.index);
        var annotation = findBatchCodeAnnotation(state.batchCodes[index]);
        if (annotation) {
          focusAnnotation(annotation.id);
          return;
        }
        setBatchStartIndex(index, true);
      });
      el.batchCodeQueue.appendChild(item);
    }
    batchExtraAnnotations().forEach(function(annotation) {
      var drawing = drawings.find(function(item) { return item.id === annotation.drawingId; });
      var item = document.createElement("button");
      item.type = "button";
      item.className = "batch-code-item extra";
      item.innerHTML = "<strong>" + escapeHtml(annotationTitle(annotation)) + "</strong><small>清单外：" +
        escapeHtml(drawing ? drawing.title : "未知图层") + "</small>";
      item.addEventListener("click", function() {
        focusSearchMatch(annotation);
      });
      el.batchCodeQueue.appendChild(item);
    });
    if (currentItem) centerBatchQueueItem(currentItem);
  }

  function centerBatchQueueItem(item) {
    if (!item || !el.batchCodeQueue) return;
    requestAnimationFrame(function() {
      requestAnimationFrame(function() {
        var queue = el.batchCodeQueue;
        var queueRect = queue.getBoundingClientRect();
        var itemRect = item.getBoundingClientRect();
        var itemTopInQueue = itemRect.top - queueRect.top + queue.scrollTop;
        var targetTop = itemTopInQueue - (queue.clientHeight - itemRect.height) / 2;
        queue.scrollTop = clamp(targetTop, 0, queue.scrollHeight - queue.clientHeight);
      });
    });
  }

  function startOrPauseBatchCodes() {
    if (state.batchCodeActive) {
      state.batchCodeActive = false;
      setStatus("已暂停批量点位。");
      updateBatchCodePanel();
      updateModeHint();
      return;
    }

    if (batchCodeRemaining() === 0 || state.batchCodes.length === 0) {
      syncBatchCodesFromInput({ pickFirstMissing: true });
    }

    if (state.batchCodes.length === 0) {
      setStatus("请先粘贴点位编号。");
      updateBatchCodePanel();
      return;
    }

    var firstMissing = firstMissingBatchIndex(state.batchCodeIndex);
    if (firstMissing < 0) {
      state.batchCodeActive = false;
      setStatus("全部图层已包含粘贴列表中的点位。");
      updateBatchCodePanel();
      updateModeHint();
      return;
    }
    state.batchCodeIndex = firstMissing;
    state.batchCodeActive = true;
    setTool("point");
    setStatus("已进入批量点位模式，请按顺序点击图纸。");
    updateBatchCodePanel();
  }

  function clearBatchCodes() {
    state.batchCodes = [];
    state.batchCodeIndex = 0;
    state.batchCodeActive = false;
    el.batchCodeInput.value = "";
    if (state.tool === "point") setTool("pan");
    saveData();
    setStatus("批量点位编号已清空。");
    updateBatchCodePanel();
    updateModeHint();
  }

  function consumeBatchCode() {
    if (!state.batchCodeActive) return "";
    var missingIndex = firstMissingBatchIndex(state.batchCodeIndex);
    if (missingIndex >= 0) state.batchCodeIndex = missingIndex;
    var code = previewBatchCode();
    if (!code) {
      state.batchCodeActive = false;
      if (state.tool === "point") setTool("pan");
      updateBatchCodePanel();
      updateModeHint();
      setStatus("批量编号已用完。");
      return "";
    }
    state.batchCodeIndex += 1;
    var nextMissing = firstMissingBatchIndex(state.batchCodeIndex);
    if (nextMissing >= 0) {
      state.batchCodeIndex = nextMissing;
    } else {
      state.batchCodeIndex = state.batchCodes.length;
    }
    if (state.batchCodeIndex >= state.batchCodes.length) {
      state.batchCodeActive = false;
      if (state.tool === "point") setTool("pan");
    }
    saveData();
    updateBatchCodePanel();
    updateModeHint();
    return code;
  }

  function nextPointCode() {
    state.lastPointCodeSource = "";
    if (state.batchCodeActive) {
      state.lastPointCodeSource = "batch";
      return consumeBatchCode() || null;
    }
    return "";
  }

  function requestPointCode() {
    var code = window.prompt("请输入点位编号");
    if (code === null) return null;
    code = code.trim();
    if (!code) {
      setStatus("点位编号不能为空。");
      return null;
    }
    return code;
  }

  function toPointAnnotation(annotation) {
    if (!annotation || !annotation.id || !annotation.drawingId || !Array.isArray(annotation.points)) {
      return null;
    }
    if (!String(annotation.code || "").trim()) return null;

    const validPoints = annotation.points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
    if (validPoints.length === 0) return null;

    const bounds = pointsBounds(validPoints);
    return {
      ...annotation,
      type: "point",
      special: Boolean(annotation.special),
      groupId: state.groups.some((group) => group.id === annotation.groupId) ? annotation.groupId : "",
      points: [{
        x: clamp((bounds.minX + bounds.maxX) / 2, 0, 1),
        y: clamp((bounds.minY + bounds.maxY) / 2, 0, 1)
      }]
    };
  }

  function toGroup(group) {
    if (!group || !group.id || !String(group.name || "").trim()) return null;
    return {
      id: String(group.id),
      name: String(group.name).trim(),
      createdAt: group.createdAt || new Date().toISOString()
    };
  }

  function pointsBounds(points) {
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    return {
      minX: Math.min(...xs),
      minY: Math.min(...ys),
      maxX: Math.max(...xs),
      maxY: Math.max(...ys)
    };
  }

  function expandBounds(bounds, padding) {
    return {
      minX: clamp(bounds.minX - padding, 0, state.imageSize.width),
      minY: clamp(bounds.minY - padding, 0, state.imageSize.height),
      maxX: clamp(bounds.maxX + padding, 0, state.imageSize.width),
      maxY: clamp(bounds.maxY + padding, 0, state.imageSize.height)
    };
  }

  function currentAnnotationsBounds() {
    const allPoints = currentAnnotations().map(annotationCenter);
    if (allPoints.length === 0) return null;

    const bounds = pointsBounds(allPoints);
    const width = Math.max(1, bounds.maxX - bounds.minX);
    const height = Math.max(1, bounds.maxY - bounds.minY);
    return expandBounds(bounds, Math.max(width, height, 120) * 0.12);
  }

  function minimapLayout(bodyRect) {
    const bounds = currentAnnotationsBounds();
    if (!bounds) return null;

    const boundsWidth = Math.max(1, bounds.maxX - bounds.minX);
    const boundsHeight = Math.max(1, bounds.maxY - bounds.minY);
    const margin = 12;
    const scale = Math.min(
      (bodyRect.width - margin * 2) / boundsWidth,
      (bodyRect.height - margin * 2) / boundsHeight
    );
    const mapWidth = boundsWidth * scale;
    const mapHeight = boundsHeight * scale;

    return {
      bounds,
      scale,
      offsetX: (bodyRect.width - mapWidth) / 2,
      offsetY: (bodyRect.height - mapHeight) / 2
    };
  }

  function mapPointToMinimap(point, layout) {
    return {
      x: layout.offsetX + (point.x - layout.bounds.minX) * layout.scale,
      y: layout.offsetY + (point.y - layout.bounds.minY) * layout.scale
    };
  }

  function annotationCenter(annotation) {
    const points = annotation.points.map(denormalize);
    const bounds = pointsBounds(points);
    return {
      x: (bounds.minX + bounds.maxX) / 2,
      y: (bounds.minY + bounds.maxY) / 2
    };
  }

  function annotationBounds(annotation) {
    return pointsBounds(annotation.points.map(denormalize));
  }

  function annotationTitle(annotation) {
    return annotation.code || annotation.note || "未命名";
  }

  function isCompactViewport() {
    return window.matchMedia("(max-width: 900px)").matches;
  }

  function applyTransform() {
    const { x, y, scale } = state.transform;
    el.stage.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  }

  function updateOverlayScale() {
    const scale = state.transform.scale || 1;
    const invSqrt = 1 / Math.sqrt(scale);
    const invScale = 1 / scale;
    const shapes = el.overlay.querySelectorAll(".annotation-shape");
    for (let i = 0; i < shapes.length; i++) {
      const shape = shapes[i];
      shape.setAttribute("r", (shape.classList.contains("compact-focus") ? 7 : 3.5) * invSqrt);
    }
    const rings = el.overlay.querySelectorAll(".annotation-focus-ring");
    for (let i = 0; i < rings.length; i++) {
      rings[i].setAttribute("r", 18 * invSqrt);
    }
    const labels = el.overlay.querySelectorAll(".annotation-label.compact-focus");
    for (let i = 0; i < labels.length; i++) {
      const label = labels[i];
      const cx = Number(label.dataset.cx);
      const cy = Number(label.dataset.cy);
      if (Number.isFinite(cx) && Number.isFinite(cy)) {
        label.setAttribute("x", cx + 14 * invScale);
        label.setAttribute("y", cy - 14 * invScale);
      }
      label.style.fontSize = `${18 * invScale}px`;
      label.style.strokeWidth = `${5 * invScale}px`;
    }
  }

  function fitToViewport() {
    stopPanMomentum();
    const rect = el.viewport.getBoundingClientRect();
    const scale = Math.min(
      rect.width / state.imageSize.width,
      rect.height / state.imageSize.height
    ) * 0.94;
    state.transform.scale = clamp(scale, 0.08, 8);
    state.transform.x = (rect.width - state.imageSize.width * state.transform.scale) / 2;
    state.transform.y = (rect.height - state.imageSize.height * state.transform.scale) / 2;
    applyTransform();
  }

  function screenToImage(clientX, clientY) {
    const rect = el.viewport.getBoundingClientRect();
    return {
      x: (clientX - rect.left - state.transform.x) / state.transform.scale,
      y: (clientY - rect.top - state.transform.y) / state.transform.scale
    };
  }

  function imageToScreen(point) {
    const rect = el.viewport.getBoundingClientRect();
    return {
      x: rect.left + state.transform.x + point.x * state.transform.scale,
      y: rect.top + state.transform.y + point.y * state.transform.scale
    };
  }

  function setTool(tool) {
    if (VIEW_ONLY && tool !== "pan") tool = "pan";
    state.tool = tool;
    state.draft = null;
    el.viewport.classList.toggle("drawing", tool !== "pan");
    document.querySelectorAll(".tool-button").forEach((button) => {
      button.classList.toggle("active", button.dataset.tool === tool);
    });
    updateModeHint();
    renderOverlay();
  }

  function updateModeHint() {
    if (state.batchCodeActive && state.tool === "point") {
      var nextCode = previewBatchCode();
      el.modeHint.textContent = nextCode
        ? "设备轮询中：下一点 " + nextCode + "，剩余 " + batchCodeRemaining() + " 个。"
        : "设备清单已轮询完成。";
      return;
    }
    var undoKey = IS_MAC ? "Cmd+Z" : "Ctrl+Z";
    el.modeHint.textContent = {
      pan: IS_MAC
        ? "拖动画布浏览，双指平移/捏合缩放。点击点位可定位，F适配。"
        : "拖动画布或中键平移，滚轮缩放。点击点位可定位，F适配。",
      point: "点击画布添加点标注；按住Space/中键拖动画布，右键切回浏览，" + undoKey + "撤回。"
    }[state.tool];
  }

  function ensureDrawingTotalCount() {
    if (el.drawingTotalCount) return el.drawingTotalCount;
    var title = el.drawingList && el.drawingList.previousElementSibling;
    if (!title) return null;
    title.classList.add("drawing-section-title");
    var total = document.createElement("small");
    total.id = "drawingTotalCount";
    title.appendChild(total);
    el.drawingTotalCount = total;
    return total;
  }

  function reorderDrawing(sourceId, targetId, insertAfter) {
    if (!sourceId || !targetId || sourceId === targetId) return;
    var sourceIndex = drawings.findIndex(function(drawing) { return drawing.id === sourceId; });
    if (sourceIndex === -1) return;
    var moved = drawings.splice(sourceIndex, 1)[0];
    var targetIndex = drawings.findIndex(function(drawing) { return drawing.id === targetId; });
    if (targetIndex === -1) {
      drawings.splice(sourceIndex, 0, moved);
      return;
    }
    drawings.splice(targetIndex + (insertAfter ? 1 : 0), 0, moved);
    customDrawingOrder = drawings.map(function(drawing) { return drawing.id; });
    saveData();
    renderDrawingList();
    setStatus("图纸顺序已调整。");
  }

  function clearDrawingDropHints() {
    if (!el.drawingList) return;
    el.drawingList.querySelectorAll(".dragging, .drop-before, .drop-after").forEach((item) => {
      item.classList.remove("dragging", "drop-before", "drop-after");
    });
  }

  function updateDrawingDropTarget(clientX, clientY) {
    clearDrawingDropHints();
    if (!drawingPointerDrag) return;
    drawingPointerDrag.sourceButton.classList.add("dragging");
    var target = document.elementFromPoint(clientX, clientY);
    var item = target && target.closest ? target.closest(".drawing-item") : null;
    if (!item || !el.drawingList.contains(item) || item.dataset.id === drawingPointerDrag.id) {
      drawingPointerDrag.targetId = "";
      return;
    }
    var rect = item.getBoundingClientRect();
    drawingPointerDrag.targetId = item.dataset.id;
    drawingPointerDrag.insertAfter = clientY > rect.top + rect.height / 2;
    item.classList.toggle("drop-before", !drawingPointerDrag.insertAfter);
    item.classList.toggle("drop-after", drawingPointerDrag.insertAfter);
  }

  function beginDrawingPointerDrag(event, drawingId, button) {
    if (event.button !== 0) return;
    if (drawingPointerDrag) return;
    var moveEventName = event.type === "mousedown" ? "mousemove" : "pointermove";
    var upEventName = event.type === "mousedown" ? "mouseup" : "pointerup";
    drawingPointerDrag = {
      id: drawingId,
      sourceButton: button,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      targetId: "",
      insertAfter: false
    };

    function onMove(moveEvent) {
      if (!drawingPointerDrag) return;
      var dx = moveEvent.clientX - drawingPointerDrag.startX;
      var dy = moveEvent.clientY - drawingPointerDrag.startY;
      if (!drawingPointerDrag.active && Math.hypot(dx, dy) < 6) return;
      drawingPointerDrag.active = true;
      moveEvent.preventDefault();
      updateDrawingDropTarget(moveEvent.clientX, moveEvent.clientY);
    }

    function onUp(upEvent) {
      window.removeEventListener(moveEventName, onMove);
      window.removeEventListener(upEventName, onUp);
      var drag = drawingPointerDrag;
      drawingPointerDrag = null;
      clearDrawingDropHints();
      if (!drag || !drag.active) return;
      upEvent.preventDefault();
      suppressDrawingClick = true;
      window.setTimeout(function() { suppressDrawingClick = false; }, 0);
      reorderDrawing(drag.id, drag.targetId, drag.insertAfter);
    }

    window.addEventListener(moveEventName, onMove);
    window.addEventListener(upEventName, onUp);
  }

  function renderDrawingList() {
    el.drawingList.innerHTML = "";
    let totalVisibleCount = 0;
    for (const drawing of drawings) {
      const count = drawingAnnotationCount(drawing.id);
      const prefixCount = hasRenderPrefixes() ? drawingRenderPrefixAnnotationCount(drawing.id) : 0;
      totalVisibleCount += hasRenderPrefixes() ? prefixCount : count;
      const countLabel = hasRenderPrefixes()
        ? `${prefixCount} 个标注`
        : `${count} 个标注`;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "drawing-item";
      button.dataset.id = drawing.id;
      button.innerHTML = `${escapeHtml(drawing.title)}<small>${countLabel}</small>`;
      button.classList.toggle("active", drawing.id === state.currentDrawingId);
      button.addEventListener("click", (event) => {
        if (suppressDrawingClick) {
          event.preventDefault();
          return;
        }
        switchDrawing(drawing.id);
      });
      el.drawingList.appendChild(button);
    }
    const total = ensureDrawingTotalCount();
    if (total) total.textContent = `总计 ${totalVisibleCount} 个`;
  }

  function switchDrawing(drawingId, options = {}) {
    if (!drawings.some((drawing) => drawing.id === drawingId)) drawingId = drawings[0]?.id || "";
    var changedDrawing = state.currentDrawingId !== drawingId;
    var previousActiveGroup = state.groups.find(function(group) {
      return group.id === state.activeGroupId;
    }) || null;
    state.currentDrawingId = drawingId;
    state.selectedId = options.selectedId || null;
    state.highlightedId = options.highlightedId || null;
    if (changedDrawing) {
      syncAutoGroupsForDrawing(drawingId);
      collapseGroupsInDrawing(drawingId);
      var matchingGroup = !options.selectedId && !options.highlightedId && !hasRenderPrefixes()
        ? matchingAutoGroupInDrawing(previousActiveGroup, drawingId)
        : null;
      if (matchingGroup) {
        state.activeGroupId = matchingGroup.id;
        setRenderPrefix(matchingGroup.autoKey || "", { render: false });
      } else {
        state.activeGroupId = "";
      }
    } else if (!groupVisibleInDrawing(state.activeGroupId, drawingId)) {
      state.activeGroupId = "";
    }
    const drawing = currentDrawing();
    if (!drawing) return;
    var imageSrc = drawing.image + (drawing.image.indexOf("?") === -1 ? "?v=4800" : "");
    var prevSrc = el.image.getAttribute("src") || "";
    var srcChanged = prevSrc !== imageSrc;
    if (srcChanged) {
      el.currentDrawingTitle.textContent = drawing.title + " 加载中...";
      el.viewport.classList.add("loading");
      var overlay = document.getElementById("loadingOverlay");
      var loadingText = document.getElementById("loadingText");
      if (overlay) overlay.hidden = false;
      if (loadingText) loadingText.textContent = "加载中...";
      clearTimeout(el.image._loadTimeout);
      el.image._loadTimeout = setTimeout(function() {
        if (el.viewport.classList.contains("loading")) {
          el.currentDrawingTitle.textContent = drawing.title + " 加载较慢，请稍候...";
          if (loadingText) loadingText.textContent = "图片较大，请稍候...";
        }
      }, 8000);
    } else {
      el.currentDrawingTitle.textContent = drawing.title;
    }
    el.image.dataset.fallbackSrc = drawing.image || "";
    el.image.dataset.retryCount = "0";
    el.image.src = imageSrc;
    if (!isCompactViewport() && el.minimapImage && el.minimapBody && !el.minimapBody.hidden) {
      el.minimapImage.dataset.fallbackSrc = drawing.image || "";
      el.minimapImage.src = imageSrc;
    }
    // Fallback: poll image.complete in case load event doesn't fire (mobile Safari)
    clearInterval(el.image._pollTimer);
    if (srcChanged) {
      var pollCount = 0;
      el.image._pollTimer = setInterval(function() {
        pollCount++;
        if (el.image.complete && el.image.naturalWidth > 0) {
          clearInterval(el.image._pollTimer);
          if (el.viewport.classList.contains("loading")) {
            el.image.dispatchEvent(new Event("load"));
          }
        } else if (pollCount > 60) {
          clearInterval(el.image._pollTimer);
        }
      }, 500);
    }
    renderDrawingList();
    renderMinimapList();
    updateBatchCodePanel();
    updateEditor();
    if (lazyPoints.enabled && !lazyPoints.loadedDrawingIds.has(drawingId)) {
      loadLazyDrawing(drawingId).then(function(loaded) {
        if (!loaded || state.currentDrawingId !== drawingId) return;
        syncAutoGroupsForDrawing(drawingId);
        renderDrawingList();
        renderOverlay();
        renderMinimapList();
        updateEditor();
      });
    }
    if (changedDrawing && options.save !== false) saveData();
    saveCurrentDrawingLocal();
  }

  function renderOverlay(options = {}) {
    el.overlay.innerHTML = "";
    el.overlay.setAttribute("width", state.imageSize.width);
    el.overlay.setAttribute("height", state.imageSize.height);
    el.overlay.setAttribute("viewBox", `0 0 ${state.imageSize.width} ${state.imageSize.height}`);

    const visibleIds = new Set();
    const compactFocusId = isCompactViewport() && state.highlightedId ? state.highlightedId : null;
    if (state.annotationsVisible && !compactFocusId) {
      for (const annotation of currentAnnotations()) visibleIds.add(annotation.id);
    }
    if (state.highlightedId) visibleIds.add(state.highlightedId);
    if (state.selectedId) visibleIds.add(state.selectedId);
    state.bulkHighlightIds.forEach(function(id) { visibleIds.add(id); });

    for (const annotation of currentAnnotations()) {
      if (!visibleIds.has(annotation.id)) continue;
      drawAnnotation(annotation);
    }

    const visibleCount = currentAnnotations().length;
    const totalCount = currentDrawingAnnotations().length;
    el.annotationCount.textContent = hasRenderPrefixes()
      ? `${renderPrefixLabel()} ${visibleCount}/${totalCount} 个标注`
      : `${visibleCount}/${totalCount} 个标注`;
    if (options.renderMinimap !== false) renderMinimap();
  }

  function renderOverlayOnly() {
    renderOverlay({ renderMinimap: false });
  }

  function renderMinimap(options = {}) {
    if (!state.imageSize.width || !el.minimapBody) return;
    const annotations = currentAnnotations();
    const totalAnnotations = currentDrawingAnnotations();
    if (el.minimapCount) {
      el.minimapCount.textContent = hasRenderPrefixes()
        ? `${renderPrefixLabel()} ${annotations.length}/${totalAnnotations.length} 个点位`
        : `${annotations.length}/${totalAnnotations.length} 个点位`;
    }

    el.minimap.classList.toggle("empty", annotations.length === 0);
    if (options.renderList !== false) renderMinimapList();
  }

  function renderMinimapList() {
    if (!el.minimapList) return;
    if (isCompactViewport()) {
      renderMobilePlcList();
      return;
    }
    if (syncAutoGroupsForAllDrawings()) saveData();
    renderMobilePlcList();
    const annotations = currentDrawingAnnotations();
    el.minimapList.innerHTML = "";
    var groupBuckets = currentGroupBucketsForOrdering();

    if (annotations.length === 0 && state.groups.length === 0) {
      const empty = document.createElement("div");
      empty.className = "minimap-empty";
      empty.textContent = "暂无标注";
      el.minimapList.appendChild(empty);
      return;
    }

    // Sort annotations by dot-separated numeric segments (e.g. 3102.23.10)
    function naturalCompare(a, b) {
      var codeA = (a.code || "").toString();
      var codeB = (b.code || "").toString();
      var segsA = codeA.split(".");
      var segsB = codeB.split(".");
      var maxLen = Math.max(segsA.length, segsB.length);
      for (var i = 0; i < maxLen; i++) {
        var segA = i < segsA.length ? parseInt(segsA[i], 10) : -1;
        var segB = i < segsB.length ? parseInt(segsB[i], 10) : -1;
        if (isNaN(segA) && isNaN(segB)) {
          var cmp = segsA[i].localeCompare(segsB[i]);
          if (cmp !== 0) return cmp;
          continue;
        }
        if (isNaN(segA)) return 1;
        if (isNaN(segB)) return -1;
        if (segA !== segB) return segA - segB;
      }
      return 0;
    }
    for (var _buckets of groupBuckets) {
      _buckets[1].sort(naturalCompare);
    }

    let runningIndex = 0;
    const visibleAnnotationIds = [];
    function applyGroupMoveSelection(annotationId, checked, isRangeSelection) {
      const anchorIndex = visibleAnnotationIds.indexOf(state.groupMoveSelectionAnchorId);
      const targetIndex = visibleAnnotationIds.indexOf(annotationId);
      if (isRangeSelection && anchorIndex !== -1 && targetIndex !== -1) {
        const start = Math.min(anchorIndex, targetIndex);
        const end = Math.max(anchorIndex, targetIndex);
        for (let i = start; i <= end; i++) {
          if (checked) {
            state.selectedForGroupMove.add(visibleAnnotationIds[i]);
          } else {
            state.selectedForGroupMove.delete(visibleAnnotationIds[i]);
          }
        }
      } else if (checked) {
        state.selectedForGroupMove.add(annotationId);
      } else {
        state.selectedForGroupMove.delete(annotationId);
      }
      state.groupMoveSelectionAnchorId = annotationId;
      renderMinimapList();
    }

    var orderedGroupEntries = orderedGroupEntriesForDrawing(state.currentDrawingId, Array.from(groupBuckets.entries()));
    for (const [groupId, groupedAnnotations] of orderedGroupEntries) {
      const groupMeta = state.groups.find((group) => group.id === groupId);
      const isAutoGroup = Boolean(groupMeta && groupMeta.isAuto);
      if (groupedAnnotations.length === 0 && groupId !== "") {
        const section = document.createElement("section");
        section.className = "minimap-group";
        const heading = document.createElement("div");
        heading.className = "minimap-group-title";
        heading.classList.toggle("auto-group", isAutoGroup);
        heading.dataset.groupId = groupId;
        attachGroupSortDrag(heading, groupId);
        const groupInput = document.createElement("input");
        groupInput.type = "text";
        groupInput.className = "minimap-group-name";
        groupInput.value = groupTitle(groupId);
        groupInput.readOnly = true;
        groupInput.placeholder = isAutoGroup ? groupMeta.autoKey : "";
        groupInput.setAttribute("aria-label", isAutoGroup ? "默认分组别名" : "分组名称");
        groupInput.addEventListener("pointerdown", function(ev) {
          if (groupInput.readOnly) return;
          ev.stopPropagation();
        });
        groupInput.addEventListener("click", function(ev) {
          if (!groupInput.readOnly) ev.stopPropagation();
        });
        groupInput.addEventListener("dblclick", function(ev) { ev.stopPropagation(); enableGroupRename(groupInput); });
        groupInput.addEventListener("change", function() {
          finishGroupRename(groupId, groupInput);
        });
        groupInput.addEventListener("blur", function() {
          finishGroupRename(groupId, groupInput);
        });
        groupInput.addEventListener("keydown", function(ev) {
          if (ev.key === "Enter") { ev.preventDefault(); groupInput.blur(); }
          if (ev.key === "Escape") {
            ev.preventDefault();
            groupInput.value = groupTitle(groupId);
            groupInput.readOnly = true;
            groupInput.classList.remove("editing");
            groupInput.blur();
          }
        });
        const spacer = document.createElement("span");
        spacer.className = "minimap-group-spacer";
        spacer.setAttribute("aria-hidden", "true");
        heading.appendChild(spacer);
        heading.appendChild(groupInput);
        if (isAutoGroup && groupMeta && groupMeta.autoKey) {
          const badge = document.createElement("span");
          badge.className = "minimap-group-badge";
          badge.textContent = groupMeta.autoKey;
          heading.appendChild(badge);
        }

        heading.addEventListener("pointerdown", (event) => event.stopPropagation());
        heading.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          event.stopPropagation();
          showGroupContextMenu(event, groupId, groupInput);
        });
        heading.addEventListener("click", (event) => {
          event.stopPropagation();
          if (state.selectedForGroupMove.size > 0) {
            moveSelectedAnnotationsToGroup(groupId);
            return;
          }
          // Toggle: if currently active → deactivate; otherwise → activate
          var isActive = state.activeGroupId === groupId ||
            (groupMeta && groupMeta.autoKey && selectedRenderPrefixes().indexOf(groupMeta.autoKey) !== -1);
          if (isActive && !state.collapsedGroups[groupId]) {
            state.activeGroupId = "";
            setRenderPrefixes([], { render: false });
          } else {
            state.activeGroupId = groupId;
            if (groupMeta && groupMeta.autoKey) {
              setRenderPrefixes([groupMeta.autoKey], { render: false });
            } else {
              setRenderPrefixes([], { render: false });
            }
          }
          renderDrawingList();
          renderOverlay();
          renderMinimapList();
          setStatus("当前分组：" + groupTitle(groupId));
        });
        heading.addEventListener("dragover", (event) => {
          event.preventDefault();
          updateGroupDropClass(event, heading);
        });
        heading.addEventListener("dragleave", () => heading.classList.remove("drop-target", "drop-after"));
        heading.addEventListener("drop", (event) => {
          event.preventDefault();
          event.stopPropagation();
          heading.classList.remove("drop-target", "drop-after");
          if (eventHasGroupDrag(event)) {
            reorderGroupInCurrentDrawing(
              decodeGroupDragId(event.dataTransfer.getData("application/x-minimap-group-id")),
              groupId,
              groupDropInsertAfter(event, heading)
            );
            return;
          }
          const annotationId = event.dataTransfer.getData("text/plain");
          moveDraggedAnnotationsToGroup(annotationId, groupId);
        });
        section.appendChild(heading);
        el.minimapList.appendChild(section);
        continue;
      }
      if (groupedAnnotations.length === 0) continue;

      const section = document.createElement("section");
      section.className = "minimap-group";
      section.classList.toggle("auto-group", isAutoGroup);
      section.classList.toggle("collapsed", Boolean(state.collapsedGroups[groupId]));

      const heading = document.createElement("div");
      heading.className = "minimap-group-title";
      heading.classList.toggle("auto-group", isAutoGroup);
      heading.classList.toggle("active", state.activeGroupId === groupId ||
        (groupMeta && groupMeta.autoKey && selectedRenderPrefixes().indexOf(groupMeta.autoKey) !== -1));
      heading.dataset.groupId = groupId;
      attachGroupSortDrag(heading, groupId);
      const toggleButton = document.createElement("button");
      toggleButton.type = "button";
      toggleButton.className = "minimap-group-toggle";
      toggleButton.textContent = state.collapsedGroups[groupId] ? "+" : "-";
      toggleButton.setAttribute("aria-label", state.collapsedGroups[groupId] ? "展开分组" : "折叠分组");
      toggleButton.addEventListener("pointerdown", (event) => event.stopPropagation());
      toggleButton.addEventListener("click", (event) => {
        event.stopPropagation();
        state.collapsedGroups[groupId] = !state.collapsedGroups[groupId];
        saveData();
        renderMinimapList();
      });

      const groupInput = document.createElement("input");
      groupInput.type = "text";
      groupInput.className = "minimap-group-name";
      groupInput.value = groupTitle(groupId);
      groupInput.readOnly = true;
      groupInput.placeholder = isAutoGroup && groupMeta ? groupMeta.autoKey : "";
      groupInput.setAttribute("aria-label", isAutoGroup ? "默认分组别名" : "分组名称");
      groupInput.addEventListener("pointerdown", function(ev) {
        if (groupInput.readOnly) return;
        ev.stopPropagation();
      });
      groupInput.addEventListener("click", function(ev) {
        if (!groupInput.readOnly) ev.stopPropagation();
      });
      groupInput.addEventListener("dblclick", function(ev) { ev.stopPropagation(); enableGroupRename(groupInput); });
      groupInput.addEventListener("change", function() {
        finishGroupRename(groupId, groupInput);
      });
      groupInput.addEventListener("blur", function() {
        finishGroupRename(groupId, groupInput);
      });
      groupInput.addEventListener("keydown", function(ev) {
        if (ev.key === "Enter") { ev.preventDefault(); groupInput.blur(); }
        if (ev.key === "Escape") {
          ev.preventDefault();
          groupInput.value = groupTitle(groupId);
          groupInput.readOnly = true;
          groupInput.classList.remove("editing");
          groupInput.blur();
        }
      });

      heading.appendChild(toggleButton);
      heading.appendChild(groupInput);
      if (isAutoGroup && groupMeta && groupMeta.autoKey) {
        const badge = document.createElement("span");
        badge.className = "minimap-group-badge";
        badge.textContent = groupMeta.autoKey;
        heading.appendChild(badge);
      }

      heading.addEventListener("pointerdown", (event) => event.stopPropagation());
      heading.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        showGroupContextMenu(event, groupId, groupInput);
      });
      heading.addEventListener("click", (event) => {
        event.stopPropagation();
        if (state.selectedForGroupMove.size > 0) {
          moveSelectedAnnotationsToGroup(groupId);
          return;
        }
        // Toggle: if currently active + expanded → collapse & clear filter;
        //         otherwise → expand & activate
        var isActive = state.activeGroupId === groupId ||
          (groupMeta && groupMeta.autoKey && selectedRenderPrefixes().indexOf(groupMeta.autoKey) !== -1);
        if (isActive && !state.collapsedGroups[groupId]) {
          // Clicking active & expanded group → collapse it, clear filter
          state.collapsedGroups[groupId] = true;
          state.activeGroupId = "";
          setRenderPrefixes([], { render: false });
        } else {
          // Expand and set as active
          delete state.collapsedGroups[groupId];
          state.activeGroupId = groupId;
          if (groupMeta && groupMeta.autoKey) {
            setRenderPrefixes([groupMeta.autoKey], { render: false });
          } else {
            setRenderPrefixes([], { render: false });
          }
        }
        renderDrawingList();
        renderOverlay();
        renderMinimapList();
        setStatus(groupId ? `当前分组：${groupTitle(groupId)}` : "当前分组：全部");
      });
      heading.addEventListener("dragover", (event) => {
        event.preventDefault();
        updateGroupDropClass(event, heading);
      });
      heading.addEventListener("dragleave", () => heading.classList.remove("drop-target", "drop-after"));
      heading.addEventListener("drop", (event) => {
        event.preventDefault();
        event.stopPropagation();
        heading.classList.remove("drop-target", "drop-after");
        if (eventHasGroupDrag(event)) {
          reorderGroupInCurrentDrawing(
            decodeGroupDragId(event.dataTransfer.getData("application/x-minimap-group-id")),
            groupId,
            groupDropInsertAfter(event, heading)
          );
          return;
        }
        const annotationId = event.dataTransfer.getData("text/plain");
        moveDraggedAnnotationsToGroup(annotationId, groupId);
      });
      section.appendChild(heading);

      if (state.collapsedGroups[groupId]) {
        el.minimapList.appendChild(section);
        continue;
      }

      if (hasRenderPrefixes() && (!groupMeta || selectedRenderPrefixes().indexOf(groupMeta.autoKey) === -1)) {
        el.minimapList.appendChild(section);
        continue;
      }

      for (const annotation of groupedAnnotations) {
        runningIndex += 1;
        visibleAnnotationIds.push(annotation.id);
      const row = document.createElement("div");
      row.className = "minimap-item";
      var rowTeamClass = responsibilityClassName(responsibilityForAnnotation(annotation));
      if (rowTeamClass) row.classList.add(rowTeamClass);
      row.classList.toggle("view-only", VIEW_ONLY);
      row.dataset.id = annotation.id;
      row.draggable = !VIEW_ONLY;
      row.classList.toggle("active", annotation.id === state.selectedId);
      row.classList.toggle("checked", state.selectedForGroupMove.has(annotation.id));
      row.classList.toggle("duplicate-point", annotationIsDuplicate(annotation));
      row.addEventListener("dragstart", (event) => {
        event.stopPropagation();
        if (state.selectedForGroupMove.has(annotation.id)) {
          row.classList.add("dragging-batch");
        }
        event.dataTransfer.setData("text/plain", annotation.id);
        event.dataTransfer.effectAllowed = "move";
      });
      row.addEventListener("dragend", (event) => {
        event.stopPropagation();
        row.classList.remove("dragging-batch");
        el.minimapList.querySelectorAll(".drop-target").forEach((target) => target.classList.remove("drop-target"));
      });

      const batchCheck = document.createElement("input");
      batchCheck.type = "checkbox";
      batchCheck.className = "minimap-item-check";
      batchCheck.checked = state.selectedForGroupMove.has(annotation.id);
      batchCheck.setAttribute("aria-label", "批量选择点位");
      batchCheck.addEventListener("pointerdown", (event) => event.stopPropagation());
      batchCheck.addEventListener("click", (event) => {
        event.stopPropagation();
        applyGroupMoveSelection(annotation.id, batchCheck.checked, event.shiftKey);
      });

      const indexBadge = document.createElement("button");
      indexBadge.type = "button";
      indexBadge.className = "minimap-item-index";
      indexBadge.textContent = String(runningIndex);
      indexBadge.addEventListener("pointerdown", (event) => event.stopPropagation());
      indexBadge.addEventListener("click", (event) => {
        event.stopPropagation();
        focusAnnotationFromOverview(annotation.id);
      });

      const title = document.createElement("input");
      title.className = "minimap-item-title";
      title.value = annotationTitle(annotation);
      title.readOnly = VIEW_ONLY;
      title.setAttribute("aria-label", "点位名称");
      title.addEventListener("pointerdown", (event) => event.stopPropagation());
      title.addEventListener("dblclick", (event) => {
        event.stopPropagation();
        title.dataset.originalCode = annotation.code || "";
        title.select();
      });
      title.addEventListener("click", (event) => {
        event.stopPropagation();
        if (event.shiftKey) {
          applyGroupMoveSelection(annotation.id, !state.selectedForGroupMove.has(annotation.id), true);
          return;
        }
        selectAnnotationFromList(annotation.id);
      });
      title.addEventListener("input", () => {
        if (VIEW_ONLY) return;
        var nextCode = title.value.trim();
        title.classList.toggle("invalid", !nextCode);
        if (!nextCode) return;
        annotation.code = nextCode;
        annotation.updatedAt = new Date().toISOString();
        if (state.selectedId === annotation.id) {
          el.pointCode.value = annotation.code;
        }
      });
      title.addEventListener("change", () => {
        if (VIEW_ONLY) return;
        if (!title.value.trim()) {
          title.value = annotation.code || title.dataset.originalCode || "";
          title.classList.remove("invalid");
          setStatus("点位编号不能为空。");
          return;
        }
        syncAutoGroupsForAllDrawings();
        saveData();
        renderDrawingList();
        updateEditor();
        renderOverlay();
      });
      title.addEventListener("blur", () => {
        if (VIEW_ONLY) return;
        if (!title.value.trim()) {
          title.value = annotation.code || title.dataset.originalCode || "";
          title.classList.remove("invalid");
          setStatus("点位编号不能为空。");
          return;
        }
        syncAutoGroupsForAllDrawings();
        saveData();
        renderDrawingList();
        updateEditor();
        renderOverlay();
      });

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "minimap-item-delete";
      deleteButton.textContent = "";
      deleteButton.addEventListener("pointerdown", (event) => event.stopPropagation());
      deleteButton.addEventListener("click", (event) => {
        event.stopPropagation();
        deleteAnnotationById(annotation.id);
      });

      if (!VIEW_ONLY) row.appendChild(batchCheck);
      row.appendChild(indexBadge);
      row.appendChild(title);
      if (!VIEW_ONLY) row.appendChild(deleteButton);
        section.appendChild(row);
      }

      el.minimapList.appendChild(section);
    }
  }

  function hideGroupContextMenu() {
    var old = document.querySelector(".group-context-menu");
    if (old) old.remove();
  }

  function showGroupContextMenu(event, groupId, groupInput) {
    hideGroupContextMenu();
    if (!groupId) return;
    var group = state.groups.find(function(item) { return item.id === groupId; });
    if (!group) return;

    var menu = document.createElement("div");
    menu.className = "group-context-menu";
    menu.style.left = event.clientX + "px";
    menu.style.top = event.clientY + "px";

    function addItem(label, handler, danger, disabled) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      if (danger) button.className = "danger";
      button.disabled = Boolean(disabled);
      button.addEventListener("click", function(ev) {
        ev.stopPropagation();
        if (button.disabled) return;
        hideGroupContextMenu();
        handler();
      });
      menu.appendChild(button);
    }

    addItem("恢复数字排序", function() {
      resetCurrentGroupSortOrder();
    }, false, !state.groupSortOrders[state.currentDrawingId]);

    if (VIEW_ONLY) {
      document.body.appendChild(menu);
      var viewRect = menu.getBoundingClientRect();
      if (viewRect.right > window.innerWidth) menu.style.left = Math.max(8, window.innerWidth - viewRect.width - 8) + "px";
      if (viewRect.bottom > window.innerHeight) menu.style.top = Math.max(8, window.innerHeight - viewRect.height - 8) + "px";
      return;
    }

    addItem(group.isAuto ? "编辑别名" : "重命名分组", function() {
      enableGroupRename(groupInput);
    });

    if (group.isAuto) {
      addItem("查看当前所有点位", function() {
        viewAutoGroupAcrossDrawings(groupId);
      }, false, !group.autoKey);
      addItem("清空别名", function() {
        if (!group.alias) return;
        group.alias = "";
        saveData();
        renderMinimapList();
        setStatus("默认分组别名已清空。");
      }, false, !hasGroupAlias(group));
      addItem("删除本组点位", function() {
        deleteGroupWithAnnotations(groupId);
      }, true);
    } else {
      addItem("删除分组，保留点位", function() {
        deleteGroup(groupId);
      });
      addItem("删除分组和点位", function() {
        deleteGroupWithAnnotations(groupId);
      }, true);
    }

    document.body.appendChild(menu);
    var rect = menu.getBoundingClientRect();
    if (rect.right > window.innerWidth) menu.style.left = Math.max(8, window.innerWidth - rect.width - 8) + "px";
    if (rect.bottom > window.innerHeight) menu.style.top = Math.max(8, window.innerHeight - rect.height - 8) + "px";
  }

  function markActiveMinimapItem(id) {
    if (!el.minimapList) return;
    el.minimapList.querySelectorAll(".minimap-item").forEach((row) => {
      row.classList.toggle("active", row.dataset.id === id);
    });
  }

  function drawAnnotation(annotation) {
    const center = annotationCenter(annotation);
    const isBulkHighlighted = state.bulkHighlightIds.has(annotation.id);
    const isHighlighted = annotation.id === state.highlightedId || isBulkHighlighted;
    const isSelected = annotation.id === state.selectedId;
    const isCompactFocus = isCompactViewport() && isHighlighted;
    const responsibility = responsibilityForAnnotation(annotation);

    if (isCompactFocus) {
      const halo = document.createElementNS(SVG_NS, "circle");
      halo.classList.add("annotation-focus-ring");
      halo.setAttribute("cx", center.x);
      halo.setAttribute("cy", center.y);
      halo.setAttribute("r", 18 / Math.sqrt(state.transform.scale));
      el.overlay.appendChild(halo);
    }

    const shape = document.createElementNS(SVG_NS, "circle");
    shape.classList.add("annotation-shape", "point-shape");
    var teamClass = responsibilityClassName(responsibility);
    if (teamClass) shape.classList.add(teamClass);
    shape.classList.toggle("selected", isSelected);
    shape.classList.toggle("highlight", isHighlighted);
    shape.classList.toggle("duplicate-point", annotationIsDuplicate(annotation));
    shape.classList.toggle("batch-match", annotationInBatchList(annotation));
    shape.classList.toggle("batch-extra", annotationIsBatchExtra(annotation));
    shape.classList.toggle("compact-focus", isCompactFocus);
    shape.classList.toggle("inactive", state.tool !== "pan");
    shape.dataset.id = annotation.id;
    shape.setAttribute("cx", center.x);
    shape.setAttribute("cy", center.y);
    shape.setAttribute("r", (isCompactFocus ? 7 : 3.5) / Math.sqrt(state.transform.scale));

    shape.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
      event.preventDefault();
      selectAnnotation(annotation.id);
      if (isCompactViewport()) return;
      if (VIEW_ONLY) return;
      if (state.tool !== "pan") return;
      beginMoveAnnotation(event, annotation.id);
    });
    el.overlay.appendChild(shape);

    const shouldShowLabel = annotation.code && (
      state.labelsVisible ||
      (!isBulkHighlighted && (isSelected || annotation.id === state.highlightedId)) ||
      (isBulkHighlighted && state.bulkHighlightLabelsVisible)
    );
    if (shouldShowLabel) {
      const label = document.createElementNS(SVG_NS, "text");
      label.classList.add("annotation-label");
      label.classList.toggle("compact-focus", isCompactFocus);
      label.dataset.cx = String(center.x);
      label.dataset.cy = String(center.y);
      label.setAttribute("x", center.x + (isCompactFocus ? 14 / state.transform.scale : 6));
      label.setAttribute("y", center.y - (isCompactFocus ? 14 / state.transform.scale : 6));
      if (isCompactFocus) {
        label.style.fontSize = `${18 / state.transform.scale}px`;
        label.style.strokeWidth = `${5 / state.transform.scale}px`;
      }
      label.textContent = annotationTitle(annotation);
      el.overlay.appendChild(label);
    }
  }

  function selectAnnotation(id) {
    const selected = state.annotations.find((item) => item.id === id);
    if (!selected) return;
    window.clearTimeout(focusAnnotation.timer);
    state.selectedId = id;
    state.highlightedId = null;
    if (!(state.tool === "point" && hasRenderPrefixes())) selectRenderPrefixForAnnotation(selected);
    renderDrawingList();
    if (el.pointCode) el.pointCode.value = selected.code || "";
    if (el.pointNote) el.pointNote.value = selected.note || "";
    updateEditor();
    renderOverlay();
  }

  function clearSelection() {
    state.selectedId = null;
    state.highlightedId = null;
    updateEditor();
    renderOverlay();
  }

  function cancelDraft() {
    if (!state.draft) return false;
    state.draft = null;
    renderOverlay();
    setStatus("已取消当前绘制。");
    return true;
  }

  function deleteSelectedAnnotation() {
    if (!state.selectedId) return false;
    if (!state.annotations.some((annotation) => annotation.id === state.selectedId)) {
      var indexMatch = lazyPoints.searchItems && lazyPoints.searchItems.find(function(item) { return item.id === state.selectedId; });
      if (indexMatch && indexMatch.drawingId) {
        loadLazyDrawing(indexMatch.drawingId).then(deleteSelectedAnnotation);
      }
      return false;
    }
    recordUndoSnapshot("删除点位");
    state.selectedForGroupMove.delete(state.selectedId);
    if (state.groupMoveSelectionAnchorId === state.selectedId) state.groupMoveSelectionAnchorId = null;
    state.annotations = state.annotations.filter((annotation) => annotation.id !== state.selectedId);
    if (Array.isArray(lazyPoints.searchItems)) {
      lazyPoints.searchItems = lazyPoints.searchItems.filter((annotation) => annotation.id !== state.selectedId);
    }
    state.selectedId = null;
    state.highlightedId = null;
    saveData();
    if (state.duplicateReviewActive) setDuplicateReview(buildDuplicateGroups(allKnownAnnotations()));
    renderDrawingList();
    renderOverlay();
    updateBatchCodePanel();
    updateEditor();
    setStatus("标注已删除。");
    return true;
  }

  function deleteAnnotationById(id) {
    const annotation = state.annotations.find((item) => item.id === id);
    if (!annotation) return false;

    recordUndoSnapshot("删除点位");
    state.selectedForGroupMove.delete(id);
    if (state.groupMoveSelectionAnchorId === id) state.groupMoveSelectionAnchorId = null;
    state.annotations = state.annotations.filter((item) => item.id !== id);
    if (Array.isArray(lazyPoints.searchItems)) {
      lazyPoints.searchItems = lazyPoints.searchItems.filter((item) => item.id !== id);
    }
    if (state.selectedId === id) state.selectedId = null;
    if (state.highlightedId === id) state.highlightedId = null;
    saveData();
    if (state.duplicateReviewActive) setDuplicateReview(buildDuplicateGroups(allKnownAnnotations()));
    renderDrawingList();
    renderOverlay();
    updateBatchCodePanel();
    updateEditor();
    setStatus("标注已删除。");
    return true;
  }

  function addGroup() {
    const name = el.groupNameInput.value.trim();
    if (!name) {
      setStatus("请输入分组名称。");
      el.groupNameInput.focus();
      return;
    }

    const existing = state.groups.find((group) => group.name === name && groupVisibleInDrawing(group.id, state.currentDrawingId));
    if (existing) {
      el.groupNameInput.value = "";
      setStatus("分组名已存在。");
      return;
    }

    recordUndoSnapshot("新增分组");
    state.groups.push({
      id: groupUid(),
      name,
      drawingId: state.currentDrawingId,
      createdAt: new Date().toISOString()
    });
    el.groupNameInput.value = "";
    saveData();
    renderMinimapList();
    setStatus("分组已新增。");
  }

  function deleteGroup(groupId) {
    if (!groupId) return;
    var group = state.groups.find(function(g) { return g.id === groupId; });
    if (!group) return;
    if (group.isAuto) {
      recordUndoSnapshot("Clear default group alias");
      group.alias = "";
      saveData();
      renderMinimapList();
      setStatus("Default group alias cleared.");
      return;
    }

    var count = state.annotations.filter(function(a) { return a.groupId === groupId; }).length;
    var msg = count > 0
      ? "Delete group " + group.name + "? " + count + " annotations will move to ungrouped."
      : "Delete empty group " + group.name + "?";
    if (!window.confirm(msg)) return;

    recordUndoSnapshot("Delete group");
    for (var i = 0; i < state.annotations.length; i++) {
      if (state.annotations[i].groupId === groupId) {
        state.annotations[i].groupId = "";
        state.annotations[i].updatedAt = new Date().toISOString();
      }
    }
    state.groups = state.groups.filter(function(g) { return g.id !== groupId; });
    if (state.activeGroupId === groupId) state.activeGroupId = "";
    saveData();
    renderDrawingList();
    renderMinimapList();
    setStatus("Group deleted." + (count > 0 ? " Annotations moved to ungrouped." : ""));
  }

  function deleteGroupWithAnnotations(groupId) {
    if (!groupId) return;
    var group = state.groups.find(function(g) { return g.id === groupId; });
    if (!group) return;
    if (group.isAuto) {
      setStatus("Default groups are generated from point codes.");
      return;
    }
    var count = state.annotations.filter(function(a) { return a.groupId === groupId; }).length;
    var msg = "Delete group " + group.name + " and " + count + " annotations? This cannot be undone.";
    if (!window.confirm(msg)) return;

    recordUndoSnapshot("Delete group and annotations");
    state.annotations = state.annotations.filter(function(a) { return a.groupId !== groupId; });
    state.groups = state.groups.filter(function(g) { return g.id !== groupId; });
    if (state.activeGroupId === groupId) state.activeGroupId = "";
    saveData();
    renderDrawingList();
    renderMinimapList();
    updateEditor();
    setStatus("Group and " + count + " annotations deleted.");
  }

  function moveAnnotationToGroup(annotationId, groupId) {
    const annotation = state.annotations.find((item) => item.id === annotationId);
    if (!annotation) return;
    if ((annotation.groupId || "") === (groupId || "")) return;

    recordUndoSnapshot("移动点位分组");
    annotation.groupId = groupId;
    annotation.updatedAt = new Date().toISOString();
    saveData();
    renderMinimapList();
    setStatus("点位已移动到分组。");
  }

  function moveDraggedAnnotationsToGroup(annotationId, groupId) {
    if (state.selectedForGroupMove.has(annotationId)) {
      moveSelectedAnnotationsToGroup(groupId);
      return;
    }
    moveAnnotationToGroup(annotationId, groupId);
  }

  function moveSelectedAnnotationsToGroup(groupId) {
    const ids = new Set(state.selectedForGroupMove);
    if (ids.size === 0) return;
    recordUndoSnapshot("批量移动点位分组");
    let moved = 0;
    for (const annotation of state.annotations) {
      if (!ids.has(annotation.id)) continue;
      annotation.groupId = groupId;
      annotation.updatedAt = new Date().toISOString();
      moved += 1;
    }
    state.selectedForGroupMove.clear();
    state.groupMoveSelectionAnchorId = null;
    saveData();
    renderMinimapList();
    setStatus(groupId ? `Moved ${moved} points to ${groupTitle(groupId)}.` : `Moved ${moved} points to ungrouped.`);
  }

  function updateEditor() {
    const selected = getSelected();
    renderDeviceInfo(selected);
    if (!el.annotationForm || !el.emptyEditor) return;
    el.annotationForm.hidden = !selected;
    el.emptyEditor.hidden = Boolean(selected);
    if (selected) {
      el.pointCode.value = selected.code || "";
      el.pointNote.value = selected.note || "";
    }
  }

  function createAnnotation(type, imagePoints) {
    if (VIEW_ONLY) return;
    var now = new Date().toISOString();
    var code = nextPointCode();
    if (!code && state.lastPointCodeSource !== "batch") {
      code = requestPointCode();
    }
    if (!code) {
      setStatus("点位必须命名后才能添加。");
      updateBatchCodePanel();
      return;
    }
    var autoGroup = ensureAutoGroup(codePrefix(code), state.currentDrawingId);
    recordUndoSnapshot("新增点位");
    var annotation = {
      id: uid(),
      drawingId: state.currentDrawingId,
      type: type,
      groupId: autoGroup ? autoGroup.id : state.activeGroupId,
      code: code,
      note: "",
      special: false,
      points: imagePoints.map(normalize),
      createdAt: now,
      updatedAt: now
    };
    state.annotations.push(annotation);
    saveData();
    renderDrawingList();
    renderOverlay();
    selectAnnotation(annotation.id);
    updateBatchCodePanel();
    if (code && state.lastPointCodeSource === "batch" && state.batchCodeIndex >= state.batchCodes.length) {
      setStatus("已新增 " + code + "。批量编号已全部添加。");
    } else {
      setStatus(code ? "已新增 " + code : "已新增点位。");
    }
  }

  function beginMoveAnnotation(event, id) {
    const start = screenToImage(event.clientX, event.clientY);
    const annotation = state.annotations.find((item) => item.id === id);
    state.drag = {
      type: "move-annotation",
      id,
      start,
      originalPoints: annotation.points.map((point) => ({ ...point })),
      undoSnapshot: createUndoSnapshot("移动点位")
    };
    el.overlay.setPointerCapture(event.pointerId);
  }

  function handlePointerDown(event) {
    if (event.button !== 0 && event.button !== 1) return;
    event.preventDefault();
    stopPanMomentum();

    if (event.pointerType === "touch") {
      state.activePointers.set(event.pointerId, {
        clientX: event.clientX,
        clientY: event.clientY
      });
      el.viewport.setPointerCapture(event.pointerId);

      if (state.activePointers.size >= 2) {
        const points = Array.from(state.activePointers.values()).slice(0, 2);
        const center = pointerCenter(points);
        state.drag = {
          type: "pinch",
          startDistance: pointerDistance(points),
          startScale: state.transform.scale,
          centerImage: screenToImage(center.x, center.y)
        };
        el.viewport.classList.add("grabbing");
        return;
      }
    }

    if (event.button === 1 || (event.button === 0 && (state.tool === "pan" || spacePanning))) {
      state.drag = {
        type: "pan",
        startX: event.clientX,
        startY: event.clientY,
        originX: state.transform.x,
        originY: state.transform.y,
        downX: event.clientX,
        downY: event.clientY,
        downTime: Date.now(),
        lastX: event.clientX,
        lastY: event.clientY,
        lastMoveTime: performance.now(),
        vx: 0,
        vy: 0,
        isTouch: event.pointerType === "touch"
      };
      el.viewport.classList.add("grabbing");
      el.viewport.setPointerCapture(event.pointerId);
      return;
    }

    const point = screenToImage(event.clientX, event.clientY);
    if (state.tool === "point") {
      if (VIEW_ONLY) return;
      createAnnotation("point", [point]);
      renderOverlay();
    }
  }

  function handlePointerMove(event) {
    if (event.pointerType === "touch" && state.activePointers.has(event.pointerId)) {
      state.activePointers.set(event.pointerId, {
        clientX: event.clientX,
        clientY: event.clientY
      });
    }
    if (!state.drag) return;

    if (state.drag.type === "pinch") {
      const points = Array.from(state.activePointers.values()).slice(0, 2);
      if (points.length < 2) return;
      const center = pointerCenter(points);
      const nextScale = state.drag.startScale * (pointerDistance(points) / state.drag.startDistance);
      state.transform.scale = clamp(nextScale, 0.08, 8);
      state.transform.x = center.x - el.viewport.getBoundingClientRect().left - state.drag.centerImage.x * state.transform.scale;
      state.transform.y = center.y - el.viewport.getBoundingClientRect().top - state.drag.centerImage.y * state.transform.scale;
      applyTransform();
      updateOverlayScale();
      return;
    }

    if (state.drag.type === "pan") {
      const now = performance.now();
      const dt = Math.max(1, now - (state.drag.lastMoveTime || now));
      const dx = event.clientX - state.drag.lastX;
      const dy = event.clientY - state.drag.lastY;
      state.drag.vx = state.drag.vx * 0.4 + (dx / dt) * 0.6;
      state.drag.vy = state.drag.vy * 0.4 + (dy / dt) * 0.6;
      state.drag.lastX = event.clientX;
      state.drag.lastY = event.clientY;
      state.drag.lastMoveTime = now;
      state.transform.x = state.drag.originX + event.clientX - state.drag.startX;
      state.transform.y = state.drag.originY + event.clientY - state.drag.startY;
      applyTransform();
      return;
    }

    const point = screenToImage(event.clientX, event.clientY);

    if (state.drag.type === "move-annotation") {
      const annotation = state.annotations.find((item) => item.id === state.drag.id);
      const dx = (point.x - state.drag.start.x) / state.imageSize.width;
      const dy = (point.y - state.drag.start.y) / state.imageSize.height;
      annotation.points = state.drag.originalPoints.map((original) => ({
        x: clamp(original.x + dx, 0, 1),
        y: clamp(original.y + dy, 0, 1)
      }));
      annotation.updatedAt = new Date().toISOString();
      renderOverlayOnly();
      return;
    }
  }

  function handlePointerUp(event) {
    if (event.pointerType === "touch") {
      state.activePointers.delete(event.pointerId);
    }
    if (!state.drag) return;

    if (state.drag.type === "move-annotation") {
      const annotation = state.annotations.find((item) => item.id === state.drag.id);
      if (annotation && pointsChanged(state.drag.originalPoints, annotation.points)) {
        undoStack.push(state.drag.undoSnapshot);
        if (undoStack.length > MAX_UNDO_STEPS) undoStack.shift();
      }
      saveData();
      renderDrawingList();
    }

    if (state.drag.type === "pinch" && state.activePointers.size > 0) {
      el.viewport.classList.remove("grabbing");
      state.drag = null;
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch (error) {
        // Pointer capture may already be released by the browser.
      }
      return;
    }

    const finishedDrag = state.drag;
    const finishedDragType = finishedDrag.type;
    el.viewport.classList.remove("grabbing");
    state.drag = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch (error) {
      // Pointer capture may already be released by the browser.
    }
    if (finishedDragType === "move-annotation") {
      renderOverlay();
    } else if (finishedDragType === "pinch") {
      updateOverlayScale();
    } else if (finishedDragType === "pan" && finishedDrag.isTouch && event.pointerType === "touch") {
      const moved = Math.hypot(event.clientX - finishedDrag.downX, event.clientY - finishedDrag.downY);
      const elapsed = Date.now() - finishedDrag.downTime;
      if (moved < 10 && elapsed < 260) {
        const now = Date.now();
        const tapDist = Math.hypot(event.clientX - lastTouchTap.x, event.clientY - lastTouchTap.y);
        if (now - lastTouchTap.time < 300 && tapDist < 32) {
          lastTouchTap.time = 0;
          const rect = el.viewport.getBoundingClientRect();
          const fitScale = Math.min(rect.width / state.imageSize.width, rect.height / state.imageSize.height) * 0.94;
          if (state.transform.scale > fitScale * 1.35) {
            fitToViewport();
            updateOverlayScale();
          } else {
            const targetScale = clamp(Math.max(2.5, fitScale * 2.5), 0.08, 8);
            zoomAt(event.clientX, event.clientY, 0, targetScale / state.transform.scale);
          }
        } else {
          lastTouchTap = { time: now, x: event.clientX, y: event.clientY };
        }
      } else if (Math.hypot(finishedDrag.vx, finishedDrag.vy) > 0.15 && (performance.now() - finishedDrag.lastMoveTime) < 80) {
        let vx = finishedDrag.vx;
        let vy = finishedDrag.vy;
        let prevTime = performance.now();
        function stepMomentum(now) {
          const dt = Math.min(32, now - prevTime);
          prevTime = now;
          state.transform.x += vx * dt;
          state.transform.y += vy * dt;
          applyTransform();
          const decay = Math.pow(0.92, dt / 16);
          vx *= decay;
          vy *= decay;
          if (Math.hypot(vx, vy) > 0.02) {
            panMomentumRaf = window.requestAnimationFrame(stepMomentum);
          } else {
            panMomentumRaf = 0;
          }
        }
        panMomentumRaf = window.requestAnimationFrame(stepMomentum);
      }
    }
  }

  function handleGlobalKeydown(event) {
    if (isTypingTarget(event.target)) return;

    if (event.code === "Space") {
      event.preventDefault();
      if (!spacePanning) {
        spacePanning = true;
        el.viewport.classList.add("space-pan");
      }
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      if (VIEW_ONLY) return;
      event.preventDefault();
      undoLastAction();
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      hideSearchResults();
      if (!cancelDraft()) clearSelection();
      return;
    }

    if (event.key === "Delete" || event.key === "Backspace") {
      if (VIEW_ONLY) return;
      if (state.selectedId) {
        event.preventDefault();
        deleteSelectedAnnotation();
      }
      return;
    }

    if (event.key === "1") {
      event.preventDefault();
      setTool("pan");
      return;
    }

    if (event.key === "2") {
      event.preventDefault();
      setTool("point");
      return;
    }

    if (event.key.toLowerCase() === "f") {
      event.preventDefault();
      fitToViewport();
    }
  }

  function centerFromMinimap(event) {
    const bodyRect = el.minimapBody.getBoundingClientRect();
    const layout = minimapLayout(bodyRect);
    if (!layout) return;

    const x = clamp(
      (event.clientX - bodyRect.left - layout.offsetX) / layout.scale + layout.bounds.minX,
      layout.bounds.minX,
      layout.bounds.maxX
    );
    const y = clamp(
      (event.clientY - bodyRect.top - layout.offsetY) / layout.scale + layout.bounds.minY,
      layout.bounds.minY,
      layout.bounds.maxY
    );
    const viewportRect = el.viewport.getBoundingClientRect();
    state.transform.x = viewportRect.width / 2 - x * state.transform.scale;
    state.transform.y = viewportRect.height / 2 - y * state.transform.scale;
    applyTransform();
  }

  function zoomAt(clientX, clientY, deltaY, scaleFactor) {
    stopPanMomentum();
    const before = screenToImage(clientX, clientY);
    const factor = typeof scaleFactor === "number" && scaleFactor > 0
      ? scaleFactor
      : Math.exp(-clamp(deltaY, -120, 120) * 0.0022);
    state.transform.scale = clamp(state.transform.scale * factor, 0.08, 8);
    const screen = imageToScreen(before);
    state.transform.x += clientX - screen.x;
    state.transform.y += clientY - screen.y;
    applyTransform();
    updateOverlayScale();
  }

  function pointerCenter(points) {
    return {
      x: (points[0].clientX + points[1].clientX) / 2,
      y: (points[0].clientY + points[1].clientY) / 2
    };
  }

  function pointerDistance(points) {
    const dx = points[0].clientX - points[1].clientX;
    const dy = points[0].clientY - points[1].clientY;
    return Math.max(1, Math.hypot(dx, dy));
  }

  async function search() {
    const query = el.searchInput.value.trim().toLowerCase();
    el.searchResults.innerHTML = "";
    if (!query) {
      setRenderPrefix("", { render: false });
      renderDrawingList();
      renderOverlay();
      renderMinimapList();
      return;
    }
    // Only apply prefix filter for short queries without dots (prefix-style search)
    // Full codes like "3808.00.99" search notes, not prefix filter
    if (query.indexOf(".") === -1) {
      const queryPrefix = codePrefix(query);
      if (queryPrefix && selectedRenderPrefixes().join(",") !== queryPrefix) {
        setRenderPrefix(queryPrefix, { render: false });
        renderDrawingList();
        renderOverlay();
        renderMinimapList();
      }
    }

    const startsWithMatches = [];
    const includesMatches = [];
    var searchableAnnotations = state.annotations.slice();
    if (lazyPoints.enabled) {
      var indexItems = await loadSearchIndex();
      var seenIds = new Set(searchableAnnotations.map(function(annotation) { return annotation.id; }));
      indexItems.forEach(function(item) {
        if (!seenIds.has(item.id)) searchableAnnotations.push(item);
      });
    }
    var referenceItems = await loadReferencePoints();
    var referenceMapping = referenceItems[normalizeReferenceCode(query)];
    if (referenceMapping && Array.isArray(referenceMapping.references)) {
      var referenceMatches = [];
      referenceMapping.references.forEach(function(referenceCode) {
        var normalizedReference = normalizeReferenceCode(referenceCode);
        searchableAnnotations.forEach(function(annotation) {
          if (normalizeReferenceCode(annotation.code) !== normalizedReference) return;
          referenceMatches.push({
            ...annotation,
            displayCode: referenceCode,
            sourceCode: referenceMapping.cabinetCode || el.searchInput.value.trim(),
            referenceResolved: true
          });
        });
      });
      if (referenceMatches.length) {
        renderSearchMatches(referenceMatches);
        if (referenceMatches.length === 1) focusSearchMatch(referenceMatches[0]);
        return;
      }
    }
    for (const annotation of searchableAnnotations) {
      const code = (annotation.code || "").toLowerCase();
      const note = (annotation.note || "").toLowerCase();
      const haystack = `${code} ${note}`;
      if (normalizeReferenceCode(code) === normalizeReferenceCode(query) || code.startsWith(query)) {
        startsWithMatches.push(annotation);
      } else if (haystack.includes(query)) {
        includesMatches.push(annotation);
      }
    }
    const matches = [...startsWithMatches, ...includesMatches];

    if (matches.length === 0) {
      el.searchResults.textContent = "未找到匹配点位";
      return;
    }

    renderSearchMatches(matches);

    if (matches.length === 1) focusSearchMatch(matches[0]);
  }

  function renderSearchMatches(matches) {
    el.searchResults.innerHTML = "";
    for (const match of matches.slice(0, 50)) {
      const drawing = drawings.find((item) => item.id === match.drawingId);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "result-item";
      var resultCode = match.displayCode || match.code || "未命名";
      var resultNote = match.referenceResolved
        ? "电柜 " + match.sourceCode + " 对应输送机"
        : match.note || "";
      button.innerHTML = `${escapeHtml(resultCode)}<small>${escapeHtml(drawing ? drawing.title : "")} ${escapeHtml(resultNote)}</small>`;
      button.addEventListener("click", () => focusSearchMatch(match));
      el.searchResults.appendChild(button);
    }
  }

  async function focusSearchMatch(match) {
    if (!match) return;
    if (lazyPoints.enabled && match.drawingId) {
      await loadLazyDrawing(match.drawingId);
    }
    focusAnnotation(match.id);
  }

  function parseBulkHighlightCodes(value) {
    // Split by 、or , only — keep & as part of the code (e.g. "3001.00.78 & 3004.00.79")
    var parts = String(value || "").split(/[、,]+/);
    return parts
      .map(function(s) { return s.trim(); })
      .filter(Boolean)
      .filter(function(code, index, list) { return list.indexOf(code) === index; });
  }

  function drawingTitleById(drawingId) {
    var drawing = drawings.find(function(item) { return item.id === drawingId; });
    return drawing ? drawing.title : drawingId || "";
  }

  function bulkHighlightDrawingRank(drawingId) {
    if (drawingId === state.currentDrawingId) return -1;
    var fixedIndex = FIXED_DRAWING_ORDER.indexOf(drawingId);
    if (fixedIndex !== -1) return fixedIndex;
    var drawingIndex = drawings.findIndex(function(item) { return item.id === drawingId; });
    return drawingIndex === -1 ? Number.MAX_SAFE_INTEGER : drawingIndex;
  }

  function bulkHighlightSpatialSort(items) {
    var groups = new Map();
    items.forEach(function(item) {
      var drawingId = item.annotation && item.annotation.drawingId || "";
      if (!groups.has(drawingId)) groups.set(drawingId, []);
      groups.get(drawingId).push(item);
    });

    var ordered = [];
    Array.from(groups.entries()).sort(function(a, b) {
      var rankA = bulkHighlightDrawingRank(a[0]);
      var rankB = bulkHighlightDrawingRank(b[0]);
      if (rankA !== rankB) return rankA - rankB;
      return String(drawingTitleById(a[0])).localeCompare(String(drawingTitleById(b[0])), "zh-CN", { numeric: true });
    }).forEach(function(entry) {
      var remaining = entry[1].slice().map(function(item) {
        return {
          item: item,
          center: annotationCenter(item.annotation)
        };
      });
      remaining.sort(function(a, b) {
        if (Math.abs(a.center.y - b.center.y) > 80) return a.center.y - b.center.y;
        return a.center.x - b.center.x;
      });
      var current = remaining.shift();
      while (current) {
        ordered.push(current.item);
        if (!remaining.length) break;
        var nextIndex = 0;
        var nextDistance = Infinity;
        for (var i = 0; i < remaining.length; i++) {
          var dx = remaining[i].center.x - current.center.x;
          var dy = remaining[i].center.y - current.center.y;
          var distance = dx * dx + dy * dy;
          if (distance < nextDistance) {
            nextDistance = distance;
            nextIndex = i;
          }
        }
        current = remaining.splice(nextIndex, 1)[0];
      }
    });
    return ordered;
  }

  async function bulkHighlightPoints() {
    if (!el.bulkHighlightInput || !el.bulkHighlightResults) return;
    var codes = parseBulkHighlightCodes(el.bulkHighlightInput.value);
    el.bulkHighlightResults.innerHTML = "";
    state.bulkHighlightIds.clear();
    if (!codes.length) {
      el.bulkHighlightResults.textContent = "请输入点位编号";
      renderOverlay();
      return;
    }

    var searchableAnnotations = state.annotations.slice();
    if (lazyPoints.enabled) {
      var indexItems = await loadSearchIndex();
      var seenIds = new Set(searchableAnnotations.map(function(annotation) { return annotation.id; }));
      indexItems.forEach(function(item) {
        if (!seenIds.has(item.id)) searchableAnnotations.push(item);
      });
    }

    var matches = [];
    var missing = [];
    codes.forEach(function(code) {
      var found = searchableAnnotations.filter(function(annotation) {
        return normalizeDeviceCode(annotation.code) === code;
      });
      if (found.length) {
        found.forEach(function(annotation) { matches.push({ code: code, annotation: annotation }); });
      } else {
        missing.push(code);
      }
    });

    var drawingIds = Array.from(new Set(matches.map(function(item) {
      return item.annotation.drawingId;
    }).filter(Boolean)));
    if (lazyPoints.enabled) {
      for (var i = 0; i < drawingIds.length; i++) {
        await loadLazyDrawing(drawingIds[i]);
      }
    }

    var hydratedMatches = matches.map(function(item) {
      var full = state.annotations.find(function(annotation) { return annotation.id === item.annotation.id; });
      return { code: item.code, annotation: full || item.annotation };
    });
    hydratedMatches = bulkHighlightSpatialSort(hydratedMatches);
    hydratedMatches.forEach(function(item) {
      if (item.annotation && item.annotation.id) state.bulkHighlightIds.add(item.annotation.id);
    });

    var summary = document.createElement("div");
    summary.className = "bulk-highlight-summary";
    summary.textContent = "已匹配 " + hydratedMatches.length + " 个，未找到 " + missing.length + " 个；已按楼层和相邻位置排序";
    el.bulkHighlightResults.appendChild(summary);

    hydratedMatches.forEach(function(item) {
      var annotation = item.annotation;
      var button = document.createElement("button");
      button.type = "button";
      button.className = "bulk-highlight-result";
      var prefix = codePrefix(annotation.code);
      button.innerHTML =
        "<strong>" + escapeHtml(annotationTitle(annotation)) + "</strong>" +
        "<small>" + escapeHtml(drawingTitleById(annotation.drawingId)) +
        (prefix ? " / PLC " + escapeHtml(prefix) : "") +
        (annotation.note ? " / " + escapeHtml(annotation.note) : "") +
        "</small>";
      button.addEventListener("click", function() {
        focusSearchMatch(annotation);
      });
      el.bulkHighlightResults.appendChild(button);
    });

    if (missing.length) {
      var missingEl = document.createElement("div");
      missingEl.className = "bulk-highlight-missing";
      missingEl.textContent = "未找到：" + missing.join("、");
      el.bulkHighlightResults.appendChild(missingEl);
    }

    var currentMatches = hydratedMatches.filter(function(item) {
      return item.annotation.drawingId === state.currentDrawingId;
    });
    var first = currentMatches[0] || hydratedMatches[0];
    if (first && first.annotation) {
      if (first.annotation.drawingId !== state.currentDrawingId) {
        switchDrawing(first.annotation.drawingId, { selectedId: first.annotation.id, highlightedId: first.annotation.id });
      } else {
        state.selectedId = first.annotation.id;
        state.highlightedId = first.annotation.id;
        zoomToAnnotation(first.annotation);
      }
    }
    renderDrawingList();
    renderOverlay();
    renderMinimapList();
    updateEditor();
  }

  function hideSearchResults() {
    el.searchResults.innerHTML = "";
  }

  function focusAnnotation(id) {
    const annotation = state.annotations.find((item) => item.id === id);
    if (!annotation) {
      var indexMatch = lazyPoints.searchItems && lazyPoints.searchItems.find(function(item) { return item.id === id; });
      if (indexMatch && indexMatch.drawingId) {
        loadLazyDrawing(indexMatch.drawingId).then(function() { focusAnnotation(id); });
      }
      return;
    }
    state.selectedId = id;
    state.highlightedId = id;
    selectRenderPrefixForAnnotation(annotation);
    renderDrawingList();
    if (annotation.drawingId !== state.currentDrawingId) {
      switchDrawing(annotation.drawingId, { selectedId: id, highlightedId: id });
      return;
    }
    zoomToAnnotation(annotation);
    if (isCompactViewport()) {
      el.searchInput.blur();
      el.searchResults.innerHTML = "";
    }
    updateEditor();
    renderOverlay();
    window.clearTimeout(focusAnnotation.timer);
    focusAnnotation.timer = window.setTimeout(() => {
      state.highlightedId = null;
      renderOverlay();
    }, 3000);
  }

  function centerOnAnnotation(annotation) {
    const center = annotationCenter(annotation);
    const rect = el.viewport.getBoundingClientRect();
    state.transform.x = rect.width / 2 - center.x * state.transform.scale;
    state.transform.y = rect.height / 2 - center.y * state.transform.scale;
    applyTransform();
  }

  function zoomToAnnotation(annotation) {
    const bounds = annotationBounds(annotation);
    const center = annotationCenter(annotation);
    const rect = el.viewport.getBoundingClientRect();
    const boundsWidth = Math.max(40, bounds.maxX - bounds.minX);
    const boundsHeight = Math.max(40, bounds.maxY - bounds.minY);
    const focusPadding = isCompactViewport() ? 2.2 : 3;
    const scale = Math.min(rect.width / (boundsWidth * focusPadding), rect.height / (boundsHeight * focusPadding));

    state.transform.scale = clamp(scale, isCompactViewport() ? 0.55 : 0.25, isCompactViewport() ? 5 : 5);
    state.transform.x = rect.width / 2 - center.x * state.transform.scale;
    state.transform.y = rect.height / 2 - center.y * state.transform.scale;
    applyTransform();
  }

  function focusAnnotationFromOverview(id) {
    const annotation = state.annotations.find((item) => item.id === id);
    if (!annotation) return;

    state.selectedId = id;
    state.highlightedId = id;
    selectRenderPrefixForAnnotation(annotation);
    renderDrawingList();
    zoomToAnnotation(annotation);
    updateEditor();
    renderOverlay();
    window.clearTimeout(focusAnnotation.timer);
    focusAnnotation.timer = window.setTimeout(() => {
      state.highlightedId = null;
      renderOverlay();
    }, 3000);
  }

  function selectAnnotationFromList(id) {
    const annotation = state.annotations.find((item) => item.id === id);
    if (!annotation) return;

    window.clearTimeout(focusAnnotation.timer);
    state.selectedId = id;
    state.highlightedId = null;
    selectRenderPrefixForAnnotation(annotation);
    renderDrawingList();

    const bounds = annotationBounds(annotation);
    const center = annotationCenter(annotation);
    const rect = el.viewport.getBoundingClientRect();
    const boundsWidth = Math.max(40, bounds.maxX - bounds.minX);
    const boundsHeight = Math.max(40, bounds.maxY - bounds.minY);
    const scale = Math.min(rect.width / (boundsWidth * 3), rect.height / (boundsHeight * 3));

    state.transform.scale = clamp(scale, 0.25, 5);
    state.transform.x = rect.width / 2 - center.x * state.transform.scale;
    state.transform.y = rect.height / 2 - center.y * state.transform.scale;
    applyTransform({ renderMinimap: false });
    updateEditor();
    renderOverlayOnly();
    renderMinimap({ renderList: false });
    markActiveMinimapItem(id);
  }

  function exportData() {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      drawings: drawings.map(({ id, title, image }) => ({ id, title, image })),
      groups: state.groups,
      collapsedGroups: state.collapsedGroups,
      annotations: state.annotations
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "data-backup.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  function importData(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed.annotations)) {
          throw new Error("Invalid annotations");
        }
        recordUndoSnapshot("导入数据", { scope: "all" });
        state.groups = Array.isArray(parsed.groups) ? parsed.groups.map(toGroup).filter(Boolean) : [];
        state.collapsedGroups = parsed.collapsedGroups && typeof parsed.collapsedGroups === "object" ? parsed.collapsedGroups : {};
        state.groupSortOrders = parsed.groupSortOrders && typeof parsed.groupSortOrders === "object" ? parsed.groupSortOrders : {};
        state.annotations = parsed.annotations.map(toPointAnnotation).filter(Boolean);
        saveData();
        state.selectedId = null;
        state.highlightedId = null;
        selectFirstAnnotatedDrawingIfNeeded();
        renderDrawingList();
        renderOverlay();
        updateEditor();
        setStatus("数据已导入。");
      } catch (error) {
        setStatus("导入失败，请检查 JSON 文件。");
      }
    };
    reader.readAsText(file, "utf8");
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      }[char];
    });
  }

  function setMobileUiHidden(hidden, persist) {
    hidden = Boolean(hidden);
    document.body.classList.toggle("mobile-ui-hidden", hidden);
    if (el.mobileUiToggle) {
      el.mobileUiToggle.textContent = hidden ? "显示界面" : "隐藏界面";
      el.mobileUiToggle.setAttribute("aria-pressed", hidden ? "true" : "false");
      el.mobileUiToggle.setAttribute("aria-label", hidden ? "显示手机界面" : "隐藏手机界面");
    }
    if (persist !== false) {
      try {
        localStorage.setItem(MOBILE_UI_HIDDEN_KEY, hidden ? "1" : "0");
      } catch (error) {}
    }
    window.requestAnimationFrame(function() {
      fitToViewport();
      renderOverlay();
    });
  }

  function restoreMobileUiState() {
    var hidden = false;
    try {
      hidden = localStorage.getItem(MOBILE_UI_HIDDEN_KEY) === "1";
    } catch (error) {}
    setMobileUiHidden(hidden, false);
  }

  function bindEvents() {
    const preventPageZoom = (event) => {
      event.preventDefault();
    };
    const preventNativeDrag = (event) => {
      if (
        event.target instanceof Element &&
        !isTypingTarget(event.target) &&
        (event.target.closest("#viewport") || event.target.closest(".minimap"))
      ) {
        event.preventDefault();
      }
    };

    ["gesturestart", "gesturechange", "gestureend"].forEach((eventName) => {
      document.addEventListener(eventName, preventPageZoom, { passive: false });
    });
    el.viewport.addEventListener("gesturestart", (event) => {
      event.preventDefault();
      if (state.activePointers.size > 0) return;
      stopPanMomentum();
      safariGesture = {
        startScale: state.transform.scale,
        lastScale: event.scale || 1
      };
    }, { passive: false });
    el.viewport.addEventListener("gesturechange", (event) => {
      event.preventDefault();
      if (state.activePointers.size > 0 || !safariGesture) return;
      const nextScale = event.scale || 1;
      const ratio = nextScale / (safariGesture.lastScale || 1);
      safariGesture.lastScale = nextScale;
      if (Number.isFinite(ratio) && ratio > 0 && ratio !== 1) {
        const rect = el.viewport.getBoundingClientRect();
        const cx = Number.isFinite(event.clientX) && event.clientX !== 0 ? event.clientX : rect.left + rect.width / 2;
        const cy = Number.isFinite(event.clientY) && event.clientY !== 0 ? event.clientY : rect.top + rect.height / 2;
        zoomAt(cx, cy, 0, ratio);
      }
    }, { passive: false });
    el.viewport.addEventListener("gestureend", (event) => {
      event.preventDefault();
      safariGesture = null;
    }, { passive: false });
    el.viewport.addEventListener("touchmove", (event) => {
      if (event.touches && event.touches.length > 1) event.preventDefault();
    }, { passive: false });

    document.querySelectorAll(".tool-button").forEach((button) => {
      button.addEventListener("click", () => setTool(button.dataset.tool));
    });

    if (el.fitButton) el.fitButton.addEventListener("click", fitToViewport);
    if (el.mobileUiToggle) {
      el.mobileUiToggle.addEventListener("click", function() {
        setMobileUiHidden(!document.body.classList.contains("mobile-ui-hidden"));
      });
    }
    if (el.clearPlcFilterButton) {
      el.clearPlcFilterButton.addEventListener("click", clearPlcFilter);
    }
    if (el.mobilePlcList) {
      el.mobilePlcList.addEventListener("click", function(event) {
        var target = event.target instanceof Element ? event.target.closest("[data-action='clear-plc-filter']") : null;
        if (!target || !el.mobilePlcList.contains(target)) return;
        event.preventDefault();
        event.stopPropagation();
        clearPlcFilter();
      });
    }
    if (el.addGroupButton && !VIEW_ONLY) el.addGroupButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      addGroup();
    });
    document.addEventListener("pointerdown", (event) => {
      if (event.target instanceof Element && event.target.closest(".group-context-menu")) {
        return;
      }
      hideGroupContextMenu();
      if (
        event.target instanceof Element &&
        (event.target === el.searchInput ||
          event.target === el.searchButton ||
          event.target.closest("#searchResults"))
      ) {
        return;
      }
      hideSearchResults();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") hideGroupContextMenu();
    });
    if (el.setBackupButton) {
      if (!window.showSaveFilePicker) {
        el.setBackupButton.hidden = true;
      } else if (!VIEW_ONLY) {
        el.setBackupButton.addEventListener("click", setBackupFile);
      }
    }
    if (el.groupNameInput && !VIEW_ONLY) el.groupNameInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        addGroup();
      }
    });

    if (el.batchCodeInput && !VIEW_ONLY) el.batchCodeInput.addEventListener("input", function() {
      syncBatchCodesFromInput({ pickFirstMissing: true });
      updateBatchCodePanel();
    });
    if (el.startBatchCodeButton && !VIEW_ONLY) el.startBatchCodeButton.addEventListener("click", startOrPauseBatchCodes);
    if (el.clearBatchCodeButton && !VIEW_ONLY) el.clearBatchCodeButton.addEventListener("click", clearBatchCodes);
    if (el.findDuplicatesButton && !VIEW_ONLY) {
      el.findDuplicatesButton.addEventListener("click", findDuplicatePoints);
    }
    [el.viewport, el.stage, el.image, el.minimapImage].forEach((target) => {
      target.addEventListener("dragstart", (event) => event.preventDefault());
      target.addEventListener("dragover", (event) => event.preventDefault());
      target.addEventListener("drop", (event) => event.preventDefault());
      target.addEventListener("selectstart", (event) => {
        if (!isTypingTarget(event.target)) event.preventDefault();
      });
    });
    document.addEventListener("dragstart", preventNativeDrag);
    document.addEventListener("dragover", preventNativeDrag);
    document.addEventListener("drop", preventNativeDrag);
    el.minimap.addEventListener("pointerdown", (event) => event.stopPropagation());
    el.minimap.addEventListener("click", (event) => event.stopPropagation());
    el.minimap.addEventListener("wheel", (event) => {
      event.preventDefault();
      event.stopPropagation();
      el.minimapList.scrollTop += event.deltaY;
    }, { passive: false });
    el.minimapBody.addEventListener("pointerdown", (event) => event.stopPropagation());
    el.minimapBody.addEventListener("click", (event) => {
      event.stopPropagation();
      centerFromMinimap(event);
    });
    el.showAnnotations.addEventListener("change", () => {
      state.annotationsVisible = el.showAnnotations.checked;
      renderOverlay();
    });
    if (el.showLabels) {
      el.showLabels.checked = state.deviceInfoVisible;
      el.showLabels.addEventListener("change", () => {
        state.deviceInfoVisible = el.showLabels.checked;
        renderDeviceInfo(getSelected());
      });
    }
    el.viewport.addEventListener("pointerdown", handlePointerDown);
    el.viewport.addEventListener("pointermove", handlePointerMove);
    el.viewport.addEventListener("pointerup", handlePointerUp);
    el.viewport.addEventListener("pointercancel", handlePointerUp);
    el.viewport.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      if (state.tool === "point") {
        setTool("pan");
        setStatus("已切换为浏览模式。");
      } else if (state.selectedId) {
        clearSelection();
      }
    });
    el.viewport.addEventListener("wheel", (event) => {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        trackpadPanUntil = 0;
        const pinchFactor = Math.exp(-clamp(event.deltaY, -60, 60) * (event.ctrlKey ? 0.01 : 0.0025));
        zoomAt(event.clientX, event.clientY, event.deltaY, pinchFactor);
        return;
      }
      if (IS_MAC) {
        const now = performance.now();
        const hasWheelDelta = typeof event.wheelDeltaY === "number" && event.wheelDeltaY !== 0;
        const isClassicMouseWheel = event.deltaMode !== 0 ||
          (Math.abs(event.deltaX) === 0 && hasWheelDelta && event.wheelDeltaY % 120 === 0 && Math.abs(event.deltaY) >= 40);
        if (Math.abs(event.deltaX) > 0 || !isClassicMouseWheel || now < trackpadPanUntil) {
          if (Math.abs(event.deltaX) > 0 || !isClassicMouseWheel) {
            trackpadPanUntil = now + 260;
          }
          stopPanMomentum();
          state.transform.x -= event.deltaX;
          state.transform.y -= event.deltaY;
          applyTransform();
          return;
        }
      }
      zoomAt(event.clientX, event.clientY, event.deltaY);
    }, { passive: false });
    el.searchButton.addEventListener("click", search);
    el.searchInput.addEventListener("input", function() {
      window.clearTimeout(search.inputTimer);
      search.inputTimer = window.setTimeout(search, 140);
    });
    el.searchInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") search();
    });
    el.searchInput.addEventListener("focus", () => {
      if (isCompactViewport() && el.mobileDeviceInfoPanel) {
        el.mobileDeviceInfoPanel.hidden = true;
      }
    });
    el.searchInput.addEventListener("blur", () => {
      if (isCompactViewport() && el.mobileDeviceInfoPanel && state.deviceInfoVisible && getSelected()) {
        window.setTimeout(() => {
          if (document.activeElement !== el.searchInput) {
            el.mobileDeviceInfoPanel.hidden = false;
          }
        }, 120);
      }
    });
    window.addEventListener("keyup", (event) => {
      if (event.code === "Space" && spacePanning) {
        spacePanning = false;
        el.viewport.classList.remove("space-pan");
      }
    });
    window.addEventListener("blur", () => {
      if (spacePanning) {
        spacePanning = false;
        el.viewport.classList.remove("space-pan");
      }
    });
    if (IS_NATIVE_APP && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
      window.Capacitor.Plugins.App.addListener("backButton", () => {
        if (el.searchResults && el.searchResults.children.length > 0) {
          hideSearchResults();
          el.searchInput.blur();
          return;
        }
        if (state.selectedId || state.bulkHighlightIds.size > 0) {
          state.bulkHighlightIds.clear();
          clearSelection();
          return;
        }
        if (hasRenderPrefixes()) {
          clearPlcFilter();
          return;
        }
        window.Capacitor.Plugins.App.exitApp();
      });
    }
    if (el.bulkHighlightButton) {
      el.bulkHighlightButton.addEventListener("click", bulkHighlightPoints);
    }
    if (el.bulkHighlightLabels) {
      el.bulkHighlightLabels.checked = state.bulkHighlightLabelsVisible;
      el.bulkHighlightLabels.addEventListener("change", function() {
        state.bulkHighlightLabelsVisible = el.bulkHighlightLabels.checked;
        renderOverlay();
      });
    }
    if (el.bulkHighlightInput) {
      el.bulkHighlightInput.addEventListener("keydown", function(event) {
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
          event.preventDefault();
          bulkHighlightPoints();
        }
      });
    }
    window.addEventListener("keydown", handleGlobalKeydown);
    if (el.annotationForm && !VIEW_ONLY) el.annotationForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const selected = getSelected();
      if (!selected) return;
      const nextCode = el.pointCode.value.trim();
      const nextNote = el.pointNote.value.trim();
      if (!nextCode) {
        el.pointCode.focus();
        setStatus("点位编号不能为空。");
        return;
      }
      if (selected.code === nextCode && selected.note === nextNote) return;
      recordUndoSnapshot("编辑点位");
      selected.code = nextCode;
      selected.note = nextNote;
      selected.updatedAt = new Date().toISOString();
      saveData();
      renderDrawingList();
      renderOverlay();
      setStatus("标注已保存。");
    });
    if (el.deleteAnnotation && !VIEW_ONLY) el.deleteAnnotation.addEventListener("click", deleteSelectedAnnotation);
    if (el.exportButton && !VIEW_ONLY) el.exportButton.addEventListener("click", exportData);
    if (el.importInput && !VIEW_ONLY) el.importInput.addEventListener("change", () => importData(el.importInput.files[0]));
    window.addEventListener("resize", renderOverlay);
    el.image.addEventListener("load", () => {
      clearTimeout(el.image._loadTimeout);
      clearTimeout(el.image._retryTimer);
      el.image.dataset.retryCount = "0";
      el.viewport.classList.remove("loading");
      var overlay = document.getElementById("loadingOverlay");
      if (overlay) overlay.hidden = true;
      el.currentDrawingTitle.textContent = currentDrawing()?.title || "";
      console.log("Image loaded: " + el.image.src.split("/").pop() + " " + el.image.naturalWidth + "x" + el.image.naturalHeight);
      state.imageSize.width = el.image.naturalWidth;
      state.imageSize.height = el.image.naturalHeight;
      el.stage.style.width = `${state.imageSize.width}px`;
      el.stage.style.height = `${state.imageSize.height}px`;
      fitToViewport();
      if (state.highlightedId) {
        const annotation = state.annotations.find((item) => item.id === state.highlightedId);
        if (annotation) {
          zoomToAnnotation(annotation);
        }
        window.clearTimeout(focusAnnotation.timer);
        focusAnnotation.timer = window.setTimeout(() => {
          state.highlightedId = null;
          renderOverlay();
        }, 3000);
      }
      renderOverlay();
      renderMinimap();
      if (!window.__baggageFloorWarmupSent && "serviceWorker" in navigator) {
        window.__baggageFloorWarmupSent = true;
        window.setTimeout(function() {
          navigator.serviceWorker.ready.then(function(reg) {
            if (reg.active) reg.active.postMessage({ type: "WARMUP_FLOORS" });
          }).catch(function() {});
        }, 1500);
      }
    });
    el.image.addEventListener("error", () => {
      var fallbackSrc = el.image.dataset.fallbackSrc || "";
      var retryCount = Number(el.image.dataset.retryCount || "0");
      if (fallbackSrc && retryCount < 2) {
        el.image.dataset.retryCount = String(retryCount + 1);
        clearTimeout(el.image._retryTimer);
        el.image._retryTimer = setTimeout(function() {
          var sep = fallbackSrc.indexOf("?") === -1 ? "?" : "&";
          el.image.src = retryCount === 0 ? fallbackSrc : (fallbackSrc + sep + "r=" + Date.now());
        }, retryCount === 0 ? 700 : 1800);
        return;
      }
      clearTimeout(el.image._loadTimeout);
      el.viewport.classList.remove("loading");
      var overlay = document.getElementById("loadingOverlay");
      if (overlay) overlay.hidden = true;
      el.currentDrawingTitle.textContent = (currentDrawing()?.title || "") + " 加载失败";
      setTimeout(function() {
        if (el.currentDrawingTitle.textContent.indexOf("加载失败") >= 0) {
          el.currentDrawingTitle.textContent = currentDrawing()?.title || "";
        }
      }, 5000);
    });
  }

  function startManifestSync() {
    if (IS_NATIVE_APP || IS_STATIC_HOST) return;
    const intervalMs = isCompactViewport() ? 30000 : 10000;
    window.setInterval(async () => {
      const drawingsChanged = await loadDrawingManifest();
      if (drawingsChanged) {
        renderDrawingList();
        switchDrawing(state.currentDrawingId);
      }
    }, intervalMs);
  }

  // Show version
  var versionEl = document.getElementById("appVersion");
  if (versionEl) versionEl.textContent = "v" + APP_VERSION;

  // Phase 1: Critical path — show the drawing as fast as possible
  await loadDrawingManifest();
  await loadData();
  restoreCurrentDrawingLocal();
  restoreMobileUiState();
  bindEvents();
  startManifestSync();
  renderDrawingList();
  renderDuplicatePanel();
  switchDrawing(state.currentDrawingId);
  setTool("pan");
  updateBatchCodePanel();

  // Phase 2: Non-critical — load in background without blocking first paint
  loadResponsibilityZones();

  // Phase 3: Data sync — async, re-render when data arrives
  initSync().then(function() {
    syncAutoGroupsForAllDrawings();
    restoreCurrentDrawingLocal();
    renderDrawingList();
    renderDuplicatePanel();
    switchDrawing(state.currentDrawingId, { save: false });
    updateBatchCodePanel();
  });
})();
