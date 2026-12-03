(function () {
  'use strict';

  /* ============================================================
   * 常量与 DOM
   * ============================================================ */
  var DOC_KEY = 'imgAnnotator.doc.v1';
  var BACKUPS_KEY = 'imgAnnotator.backups.v1';
  var PREFS_KEY = 'imgAnnotator.prefs.v1';
  var MAX_BACKUPS = 10;
  var MAX_HISTORY = 80;
  var MIN_SCALE = 0.02;
  var MAX_SCALE = 40;
  var MAX_TILE = 4096;          // 导出分片上限（像素）
  var SNAP_TOL_PX = 8;          // 图片吸附容差（屏幕像素）
  var FONT_FAMILY = '-apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif';
  // 可选字体：label 用于界面显示，value 为 CSS font-family（空串表示系统默认）
  var FONT_OPTIONS = [
    { label: '系统默认', value: '' },
    { label: '宋体 / Serif', value: 'Georgia, "Songti SC", "SimSun", serif' },
    { label: '黑体 / Sans', value: '"Microsoft YaHei", "PingFang SC", "Heiti SC", sans-serif' },
    { label: '楷体', value: '"Kaiti SC", "KaiTi", "STKaiti", serif' },
    { label: '仿宋', value: '"FangSong", "STFangsong", "Fangsong", serif' },
    { label: '等宽 Mono', value: '"SFMono-Regular", Consolas, "Liberation Mono", monospace' },
    { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
    { label: 'Times New Roman', value: '"Times New Roman", Times, serif' }
  ];
  // 需要按工具记忆的设置项
  var TOOL_SETTING_KEYS = ['color', 'width', 'fontSize', 'fontFamily', 'alpha', 'lineStyle', 'cornerRadius', 'pressureEnabled', 'pressureStrength'];

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    projectName: $('projectName'),
    btnNew: $('btnNew'), btnImport: $('btnImport'), btnSnapshot: $('btnSnapshot'),
    app: $('app'), contextMenu: $('contextMenu'),
    btnHistory: $('btnHistory'), btnGrid: $('btnGrid'), btnMinimap: $('btnMinimap'),
    btnFileMenu: $('btnFileMenu'), fileMenu: $('fileMenu'),
    btnViewMenu: $('btnViewMenu'), viewMenu: $('viewMenu'),
    minimapPanel: $('minimapPanel'), minimapCanvas: $('minimapCanvas'), mmHead: $('mmHead'),
    mmZoomIn: $('mmZoomIn'), mmZoomOut: $('mmZoomOut'), mmClose: $('mmClose'), mmFoot: $('mmFoot'),
    btnBg: $('btnBg'), bgPopover: $('bgPopover'), bgChip: $('bgChip'),
    bgSwatches: $('bgSwatches'), bgPicker: $('bgPicker'),
    btnTheme: $('btnTheme'), themeIcon: $('themeIcon'), themeLabel: $('themeLabel'),
    exportBgPicker: $('exportBgPicker'), exportBgRow: document.querySelector('.export-bg-row'),
    gridToggle: $('gridToggle'), gridSize: $('gridSize'),
    btnFullscreen: $('btnFullscreen'), btnExitFull: $('btnExitFull'),
    btnExport: $('btnExport'), exportMenu: $('exportMenu'),
    btnUndo: $('btnUndo'), btnRedo: $('btnRedo'),
    toolGroup: $('toolGroup'), colorSwatches: $('colorSwatches'), colorPicker: $('colorPicker'),
    widthBlock: $('widthBlock'), widthRange: $('widthRange'), widthVal: $('widthVal'),
    fontBlock: $('fontBlock'), fontRange: $('fontRange'), fontVal: $('fontVal'), fontSelect: $('fontSelect'),
    btnSettings: $('btnSettings'), settingsPopover: $('settingsPopover'), btnCloseSettings: $('btnCloseSettings'),
    lineStyleGroup: $('lineStyleGroup'), alphaRange: $('alphaRange'), alphaVal: $('alphaVal'),
    cornerRange: $('cornerRange'), cornerVal: $('cornerVal'), snapToggle: $('snapToggle'),
    pressureToggle: $('pressureToggle'), pressureRange: $('pressureRange'), pressureVal: $('pressureVal'),
    settingsUndo: $('settingsUndo'), settingsRedo: $('settingsRedo'),
    stage: $('stage'), canvas: $('canvas'), emptyState: $('emptyState'),
    textEditor: $('textEditor'),
    zoomOut: $('zoomOut'), zoomIn: $('zoomIn'), zoomFit: $('zoomFit'), zoomLabel: $('zoomLabel'),
    historyPanel: $('historyPanel'), historyList: $('historyList'), historyCount: $('historyCount'),
    btnCloseHistory: $('btnCloseHistory'), btnBackupNow: $('btnBackupNow'),
    statusTool: $('statusTool'), statusZoom: $('statusZoom'), statusImage: $('statusImage'),
    statusShapes: $('statusShapes'), statusInput: $('statusInput'), statusPressure: $('statusPressure'),
    statusCursor: $('statusCursor'), saveStatus: $('saveStatus'),
    fileInput: $('fileInput'), toastHost: $('toastHost'), toolHint: $('toolHint')
  };
  var ctx = el.canvas.getContext('2d');
  var measureCtx = document.createElement('canvas').getContext('2d');

  /* ============================================================
   * 工具函数
   * ============================================================ */
  function uid() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function fmtTime(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }
  function fmtClock(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function fontCss(family) { return family || FONT_FAMILY; }
  function bboxIntersects(a, b) {
    return !(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y);
  }
  function toast(msg, isError) {
    var t = document.createElement('div');
    t.className = 'toast' + (isError ? ' error' : '');
    t.textContent = msg;
    el.toastHost.appendChild(t);
    setTimeout(function () { t.style.opacity = '0'; t.style.transition = 'opacity .25s'; setTimeout(function () { t.remove(); }, 260); }, 2400);
  }
  function freshDoc() {
    return {
      id: uid(), name: '未命名项目',
      page: { w: 1280, h: 800 },   // 仅用于兼容旧数据，不再作为裁剪边界
      bg: '#ffffff',
      images: [], shapes: [],
      view: { scale: 1, x: 0, y: 0 },
      updatedAt: Date.now()
    };
  }
  function hasContent() { return !!(state.doc.images.length || state.doc.shapes.length); }

  /* ============================================================
   * 状态
   * ============================================================ */
  var state = {
    doc: freshDoc(),
    tool: 'pen',
    color: '#e63946',
    width: 5,
    fontSize: 26,
    fontFamily: '',           // CSS font-family，空串表示系统默认
    alpha: 1,
    lineStyle: 'solid',
    cornerRadius: 12,
    pressureEnabled: true,
    pressureStrength: 0.7,
    selection: null,          // {kind:'shape'|'image', id}
    imageEls: {},             // id -> HTMLImageElement
    undoStack: [], redoStack: [], editSnapshot: null,
    backups: [],
    activePointers: new Map(),
    gesture: null,
    suppressUntilRelease: false,
    interaction: null,
    pendingShape: null,
    hover: null,
    lastInput: '鼠标',
    lastPressure: 0,
    textEditorOpen: false,
    textAnchor: null,
    textTarget: null,
    textOpenAt: 0,
    textRegion: null,         // 拖动生成的文本区域（世界坐标）：{x1,y1,x2,y2,fontSize}
    textFontOverride: null,   // 由文本区域高度推算出的字号（优先于 state.fontSize）
    curveDraft: null,         // 曲线工具的临时节点集合 {shape}
    composing: false,
    toolSettings: {},         // 每个工具最后一次使用的设置快照
    lastTool: null,           // 上次使用的工具，刷新后恢复
    spaceDown: false,
    grid: { enabled: false, size: 20 },
    theme: 'auto',            // auto | light | dark
    themeDark: false,
    exportBgMode: 'canvas',   // canvas | transparent | custom
    exportBgColor: '#ffffff',
    snapEnabled: true,
    snapGuides: [],
    minimap: { open: false, size: 1, map: null, viewportRect: null, dragging: null, navigating: false, dragOffset: null },
    contextImageId: null,
    editCount: 0,
    saveTimer: null,
    dirty: false,
    lastSavedAt: 0,
    renderQueued: false,
    dpr: 1
  };

  var TOOL_NAMES = { hand: '平移', select: '选择', pen: '画笔', highlighter: '荧光笔', rect: '矩形', roundRect: '圆角矩形', ellipse: '圆形', line: '直线', arrow: '箭头', curve: '曲线', text: '文字' };
  var TOOL_HINTS = {
    hand: '拖动画面平移，滚轮缩放；按住空格可临时切换平移。',
    select: '点击选中标注或图片；拖动移动，顶部圆点旋转，右下角手柄缩放，文字底部手柄调字号，Delete 删除。',
    pen: '在画布上拖动绘制；手写笔 / 触摸会随压力改变粗细。',
    highlighter: '半透明宽笔迹荧光笔，拖动绘制；颜色与透明度在工具栏 / 设置中调整。',
    rect: '拖动绘制矩形，按住 Shift 绘制正方形；选中后可拖拽控制点改大小。',
    roundRect: '拖动绘制圆角矩形，圆角大小在「设置」中调整；选中后可拖拽控制点改大小。',
    ellipse: '拖动绘制圆形 / 椭圆，按住 Shift 绘制正圆；选中后可拖拽控制点改大小。',
    line: '拖动绘制直线，按住 Shift 吸附 45°；选中后可拖拽两端点调整。',
    arrow: '拖动绘制箭头，按住 Shift 吸附 45°；选中后可拖拽两端点调整位置、长度和方向，圆点旋转箭头朝向。',
    curve: '依次点击添加节点绘制平滑曲线，双击 / 右键 / Enter 结束；选中后可拖拽节点和手柄编辑。',
    text: '在画布上拖动出文本区域，区域高度决定字号，松开后输入文字，Enter 确认；用选择工具双击文字可再次编辑。'
  };

  /* ============================================================
   * 本地存储（兼容旧版数据）
   * ============================================================ */
  function loadStorage() {
    try {
      var raw = localStorage.getItem(DOC_KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && typeof d === 'object') {
          var images = Array.isArray(d.images) ? d.images : [];
          if (!images.length && d.image && d.image.dataUrl) {
            images = [{
              id: uid(), dataUrl: d.image.dataUrl, name: d.image.name || '图片',
              w: d.image.w || 0, h: d.image.h || 0, x: 0, y: 0, scale: 1, rot: 0, baseScale: 1
            }];
          }
          var page = d.page && Number(d.page.w) > 0 && Number(d.page.h) > 0
            ? { w: Number(d.page.w), h: Number(d.page.h) }
            : (d.image && d.image.w ? { w: d.image.w, h: d.image.h } : { w: 1280, h: 800 });
          state.doc = {
            id: d.id || uid(),
            name: typeof d.name === 'string' ? d.name : '未命名项目',
            page: page,
            bg: typeof d.bg === 'string' || d.bg === null ? d.bg : '#ffffff',
            images: images,
            shapes: Array.isArray(d.shapes) ? d.shapes : [],
            view: { scale: clamp(Number(d.view && d.view.scale) || 1, MIN_SCALE, MAX_SCALE), x: Number(d.view && d.view.x) || 0, y: Number(d.view && d.view.y) || 0 },
            updatedAt: d.updatedAt || Date.now()
          };
          normalizeDoc();
          state.lastSavedAt = d.updatedAt || 0;
        }
      }
    } catch (e) { /* 忽略损坏的数据 */ }
    try {
      var b = JSON.parse(localStorage.getItem(BACKUPS_KEY) || '[]');
      state.backups = Array.isArray(b) ? b.slice(0, MAX_BACKUPS) : [];
    } catch (e) { state.backups = []; }
  }

  /* ============================================================
   * 主题与导出偏好（独立于项目文档，新建/恢复项目不受影响）
   * ============================================================ */
  var themeMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var THEME_LABELS = { auto: ['◐', '跟随系统'], light: ['☀', '日间'], dark: ['☾', '夜间'] };

  function loadPrefs() {
    try {
      var p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
      if (p.theme === 'auto' || p.theme === 'light' || p.theme === 'dark') state.theme = p.theme;
      if (p.exportBgMode === 'canvas' || p.exportBgMode === 'transparent' || p.exportBgMode === 'custom') state.exportBgMode = p.exportBgMode;
      if (typeof p.exportBgColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.exportBgColor)) state.exportBgColor = p.exportBgColor;
      if (p.toolSettings && typeof p.toolSettings === 'object') {
        Object.keys(p.toolSettings).forEach(function (tool) {
          if (!TOOL_NAMES[tool] || !p.toolSettings[tool] || typeof p.toolSettings[tool] !== 'object') return;
          state.toolSettings[tool] = p.toolSettings[tool];
        });
      }
      if (typeof p.lastTool === 'string' && TOOL_NAMES[p.lastTool]) state.lastTool = p.lastTool;
      if (typeof p.snapEnabled === 'boolean') state.snapEnabled = p.snapEnabled;
      if (p.grid && typeof p.grid === 'object') {
        if (typeof p.grid.enabled === 'boolean') state.grid.enabled = p.grid.enabled;
        var gs = Number(p.grid.size);
        if (isFinite(gs) && gs >= 5 && gs <= 200) state.grid.size = Math.round(gs);
      }
    } catch (e) { /* 忽略损坏的偏好数据 */ }
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        theme: state.theme,
        exportBgMode: state.exportBgMode,
        exportBgColor: state.exportBgColor,
        toolSettings: state.toolSettings,
        lastTool: state.lastTool,
        snapEnabled: state.snapEnabled,
        grid: { enabled: state.grid.enabled, size: state.grid.size }
      }));
    } catch (e) { /* 无痕模式等场景下静默失败 */ }
  }

  /* ---------- 工具设置的记忆与切换 ---------- */
  function captureToolSettings(tool) {
    if (!tool) return;
    var snap = {};
    TOOL_SETTING_KEYS.forEach(function (k) { snap[k] = state[k]; });
    state.toolSettings[tool] = snap;
  }

  function applyToolSettings(tool) {
    var snap = state.toolSettings[tool];
    if (!snap) return;
    TOOL_SETTING_KEYS.forEach(function (k) {
      if (snap[k] === undefined || snap[k] === null) return;
      if (typeof state[k] === 'number') state[k] = Number(snap[k]);
      else if (typeof state[k] === 'boolean') state[k] = !!snap[k];
      else state[k] = snap[k];
    });
  }

  // 用户调整任一工具设置时调用：写入当前工具快照并持久化
  function rememberToolSettings() {
    captureToolSettings(state.tool);
    savePrefs();
  }

  function resolveThemeDark() {
    return state.theme === 'dark' || (state.theme === 'auto' && !!(themeMedia && themeMedia.matches));
  }

  function applyTheme(announce) {
    state.themeDark = resolveThemeDark();
    document.documentElement.setAttribute('data-theme', state.themeDark ? 'dark' : 'light');
    var label = THEME_LABELS[state.theme] || THEME_LABELS.auto;
    el.themeIcon.textContent = label[0];
    el.themeLabel.textContent = label[1];
    el.btnTheme.title = '主题：' + label[1] + '（点击切换 跟随系统 / 日间 / 夜间）';
    if (announce) toast('主题已切换为' + label[1]);
    requestRender();
    if (state.minimap.open) drawMinimap(false);
  }

  function cycleTheme() {
    var order = ['auto', 'light', 'dark'];
    state.theme = order[(order.indexOf(state.theme) + 1) % order.length];
    savePrefs();
    applyTheme(true);
  }

  function exportBackground() {
    if (state.exportBgMode === 'transparent') return null;
    if (state.exportBgMode === 'custom') return state.exportBgColor;
    return state.doc.bg;
  }

  function updateExportBgUI() {
    if (!el.exportBgRow) return;
    Array.prototype.forEach.call(el.exportBgRow.querySelectorAll('.exp-bg-chip'), function (b) {
      b.classList.toggle('active', b.dataset.exportBg === state.exportBgMode);
    });
    el.exportBgPicker.value = state.exportBgColor;
  }

  function normalizeDoc() {
    state.doc.images.forEach(function (o) {
      if (typeof o.rot !== 'number') o.rot = 0;
      if (typeof o.baseScale !== 'number') o.baseScale = o.scale || 1;
    });
    state.doc.shapes.forEach(function (s) {
      if (typeof s.rot !== 'number') s.rot = 0;
      if (typeof s.alpha !== 'number') s.alpha = 1;
      if (!s.lineStyle) s.lineStyle = 'solid';
      if (typeof s.radius !== 'number') s.radius = 12;
      if (typeof s.width !== 'number') s.width = 4;
      if (s.type === 'text' && typeof s.fontFamily !== 'string') s.fontFamily = '';
      // 直线与箭头：统一两端点字段
      if (s.type === 'line' || s.type === 'arrow') {
        if (typeof s.x1 !== 'number') s.x1 = 0;
        if (typeof s.y1 !== 'number') s.y1 = 0;
        if (typeof s.x2 !== 'number') s.x2 = (typeof s.x === 'number' ? s.x : 0) + (typeof s.w === 'number' ? s.w : 0);
        if (typeof s.y2 !== 'number') s.y2 = (typeof s.y === 'number' ? s.y : 0) + (typeof s.h === 'number' ? s.h : 0);
      }
      // 曲线 / 画笔 / 荧光笔：确保节点数组
      if (s.type === 'curve' || s.type === 'pen' || s.type === 'highlighter') {
        if (!Array.isArray(s.points)) s.points = [];
        s.points.forEach(function (p) { if (typeof p.p !== 'number') p.p = 0.5; });
      }
      // 荧光笔：固定半透明宽笔迹，默认不随压感变宽
      if (s.type === 'highlighter') {
        if (typeof s.hlAlpha !== 'number') s.hlAlpha = 0.32;
        if (typeof s.hlWidth !== 'number') s.hlWidth = 16;
      }
    });
  }

  function persistDoc() {
    try {
      state.doc.updatedAt = Date.now();
      localStorage.setItem(DOC_KEY, JSON.stringify(state.doc));
      return true;
    } catch (e) {
      toast('本地存储空间不足，当前项目未能保存', true);
      return false;
    }
  }

  function persistBackups() {
    while (state.backups.length) {
      try {
        localStorage.setItem(BACKUPS_KEY, JSON.stringify(state.backups));
        return true;
      } catch (e) {
        state.backups.pop();
      }
    }
    try { localStorage.removeItem(BACKUPS_KEY); } catch (e) { /* noop */ }
    toast('存储空间不足，已清理旧备份', true);
    return false;
  }

  function scheduleSave() {
    state.dirty = true;
    updateSaveStatus();
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(function () { saveNow(); }, 700);
  }

  function saveNow() {
    clearTimeout(state.saveTimer);
    if (persistDoc()) {
      state.dirty = false;
      state.lastSavedAt = Date.now();
      updateSaveStatus();
    }
  }

  function updateSaveStatus() {
    el.saveStatus.textContent = state.dirty ? '有更改待保存…' : (state.lastSavedAt ? '已自动保存 · ' + fmtClock(state.lastSavedAt) : '尚未保存');
  }

  function createBackup(label) {
    if (!hasContent()) return;
    state.backups.unshift({ id: uid(), savedAt: Date.now(), label: label || '手动快照', name: state.doc.name, doc: clone(state.doc) });
    if (state.backups.length > MAX_BACKUPS) state.backups.length = MAX_BACKUPS;
    persistBackups();
    renderHistory();
  }

  /* ============================================================
   * 图片对象
   * ============================================================ */
  function loadImages() {
    state.imageEls = {};
    state.doc.images.forEach(function (obj) {
      var img = new Image();
      img.onload = function () {
        if (!obj.w) { obj.w = img.naturalWidth; obj.h = img.naturalHeight; }
        state.imageEls[obj.id] = img;
        requestRender();
        updateUI();
        scheduleSave();
      };
      img.onerror = function () { toast('有一张图片加载失败', true); };
      img.src = obj.dataUrl;
    });
  }

  function worldCenterOfView() {
    var s = stageSize();
    return toImg(s.w / 2, s.h / 2);
  }

  function makeImageObject(dataUrl, name, img) {
    var base = contentBounds(0);
    var w = img.naturalWidth, h = img.naturalHeight;
    var s = clamp(Math.min((base.w * 0.78) / w, (base.h * 0.78) / h, 1), 0.02, 8);
    var center = worldCenterOfView();
    var n = state.doc.images.length;
    var off = (n % 5) * 26;
    return {
      id: uid(), dataUrl: dataUrl, name: name || '图片',
      w: w, h: h, scale: s, baseScale: s, rot: 0,
      x: center.x - w * s / 2 + off,
      y: center.y - h * s / 2 + off
    };
  }

  function addImageFiles(files) {
    if (!files || !files.length) return;
    var list = files.filter(function (f) { return /^image\//i.test(f.type); });
    if (!list.length) { toast('请选择图片文件', true); return; }
    var added = 0;
    list.forEach(function (file) {
      var reader = new FileReader();
      reader.onload = function () {
        var dataUrl = String(reader.result);
        var pre = new Image();
        pre.onload = function () {
          beginEdit();
          var obj = makeImageObject(dataUrl, file.name, pre);
          state.doc.images.push(obj);
          state.imageEls[obj.id] = pre;
          commitEdit();
          createBackup('添加图片');
          updateUI();
          requestRender();
          added++;
          if (added === list.length) toast('已添加 ' + added + ' 张图片');
        };
        pre.onerror = function () { toast('图片解码失败：' + (file.name || '图片'), true); };
        pre.src = dataUrl;
      };
      reader.onerror = function () { toast('读取文件失败', true); };
      reader.readAsDataURL(file);
    });
  }

  /* ============================================================
   * 无限工作区：世界坐标 / 视口映射 / 内容范围
   * ============================================================ */
  function stageSize() { return { w: el.canvas.clientWidth, h: el.canvas.clientHeight }; }

  function toImg(sx, sy) {
    var v = state.doc.view;
    return { x: (sx - v.x) / v.scale, y: (sy - v.y) / v.scale };
  }
  function toScreen(x, y) {
    var v = state.doc.view;
    return { x: x * v.scale + v.x, y: y * v.scale + v.y };
  }
  function zoomAt(sx, sy, factor) {
    var v = state.doc.view;
    var next = clamp(v.scale * factor, MIN_SCALE, MAX_SCALE);
    if (next === v.scale) return;
    var k = next / v.scale;
    v.x = sx - k * (sx - v.x);
    v.y = sy - k * (sy - v.y);
    v.scale = next;
    scheduleSave();
    updateUI();
    requestRender();
  }
  function visibleBounds(pad) {
    var s = stageSize(), v = state.doc.view;
    pad = pad || 0;
    var x0 = -v.x / v.scale, y0 = -v.y / v.scale;
    var x1 = (s.w - v.x) / v.scale, y1 = (s.h - v.y) / v.scale;
    return { x: x0 - pad, y: y0 - pad, w: (x1 - x0) + pad * 2, h: (y1 - y0) + pad * 2 };
  }
  function objectWorldBounds(obj, kind) {
    var cs = objectCorners(obj, kind);
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (var i = 0; i < cs.length; i++) {
      x0 = Math.min(x0, cs[i].x); y0 = Math.min(y0, cs[i].y);
      x1 = Math.max(x1, cs[i].x); y1 = Math.max(y1, cs[i].y);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function contentBounds(pad) {
    pad = pad || 0;
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, found = false;
    function add(b) {
      found = true;
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    }
    state.doc.images.forEach(function (o) { add(objectWorldBounds(o, 'image')); });
    state.doc.shapes.forEach(function (s) { add(objectWorldBounds(s, 'shape')); });
    if (!found) return { x: -220, y: -150, w: 440, h: 300 };
    return { x: x0 - pad, y: y0 - pad, w: (x1 - x0) + pad * 2, h: (y1 - y0) + pad * 2 };
  }
  function fitView() {
    var size = stageSize();
    if (!size.w || !size.h) return;
    var b = contentBounds(60);
    var s = clamp(Math.min((size.w - 60) / b.w, (size.h - 60) / b.h), MIN_SCALE, 2);
    state.doc.view.scale = s;
    state.doc.view.x = size.w / 2 - (b.x + b.w / 2) * s;
    state.doc.view.y = size.h / 2 - (b.y + b.h / 2) * s;
    scheduleSave();
    updateUI();
    requestRender();
  }

  /* ============================================================
   * 渲染
   * ============================================================ */
  function requestRender() {
    if (state.renderQueued) return;
    state.renderQueued = true;
    requestAnimationFrame(function () {
      state.renderQueued = false;
      render();
      if (state.minimap.open) drawMinimap(state.minimap.navigating);
    });
  }

  function resizeCanvas() {
    var size = stageSize();
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(1, Math.round(size.w * state.dpr));
    var h = Math.max(1, Math.round(size.h * state.dpr));
    if (el.canvas.width !== w || el.canvas.height !== h) {
      el.canvas.width = w;
      el.canvas.height = h;
    }
    if (state.minimap.open && el.minimapPanel.style.left) {
      var pw = el.minimapPanel.offsetWidth, ph = el.minimapPanel.offsetHeight;
      el.minimapPanel.style.left = clamp(parseFloat(el.minimapPanel.style.left) || 0, 4, Math.max(4, size.w - pw - 4)) + 'px';
      el.minimapPanel.style.top = clamp(parseFloat(el.minimapPanel.style.top) || 0, 4, Math.max(4, size.h - ph - 4)) + 'px';
    }
    requestRender();
  }

  function strokeWidthFor(p, base, strength) {
    var t = Math.pow(clamp(p, 0.05, 1), 0.8);
    var min = 1 - clamp(strength, 0, 1);
    return base * (min + (1 - min) * t);
  }

  function traceSmooth(c, pts, continuePath) {
    if (!continuePath) c.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length - 1; i++) {
      var mx = (pts[i].x + pts[i + 1].x) / 2;
      var my = (pts[i].y + pts[i + 1].y) / 2;
      c.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    var last = pts[pts.length - 1];
    c.lineTo(last.x, last.y);
  }

  function applyShapeStyle(c, s) {
    c.strokeStyle = s.color;
    c.fillStyle = s.color;
    c.globalAlpha = typeof s.alpha === 'number' ? s.alpha : 1;
    c.lineWidth = Math.max(0.5, s.width || 1);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    var ls = s.lineStyle || 'solid';
    if (ls === 'dash') c.setLineDash([c.lineWidth * 3, c.lineWidth * 2]);
    else if (ls === 'dot') c.setLineDash([c.lineWidth * 0.1, c.lineWidth * 2.2]);
    else c.setLineDash([]);
  }

  function drawPen(c, s) {
    var pts = s.points;
    if (!pts || !pts.length) return;
    var wOf = function (p) { return s.vw ? strokeWidthFor(p.p, s.width, s.pressureStrength) : s.width; };
    if (pts.length === 1) {
      c.beginPath();
      c.arc(pts[0].x, pts[0].y, Math.max(wOf(pts[0]) / 2, 0.6), 0, Math.PI * 2);
      c.fill();
      return;
    }
    if (!s.vw) {
      c.beginPath();
      c.moveTo(pts[0].x, pts[0].y);
      for (var j = 1; j < pts.length; j++) c.lineTo(pts[j].x, pts[j].y);
      c.stroke();
      return;
    }
    var left = [], right = [];
    for (var i = 0; i < pts.length; i++) {
      var prev = pts[Math.max(0, i - 1)];
      var next = pts[Math.min(pts.length - 1, i + 1)];
      var dx = next.x - prev.x, dy = next.y - prev.y;
      var len = Math.hypot(dx, dy);
      if (len < 1e-6) { dx = 1; dy = 0; len = 1; }
      var nx = -dy / len, ny = dx / len;
      var r = Math.max(wOf(pts[i]) / 2, 0.4);
      left.push({ x: pts[i].x + nx * r, y: pts[i].y + ny * r });
      right.push({ x: pts[i].x - nx * r, y: pts[i].y - ny * r });
    }
    c.beginPath();
    traceSmooth(c, left);
    c.lineTo(right[right.length - 1].x, right[right.length - 1].y);
    traceSmooth(c, right.slice().reverse(), true);
    c.closePath();
    c.fill();
    var first = pts[0], lastP = pts[pts.length - 1];
    c.beginPath(); c.arc(first.x, first.y, wOf(first) / 2, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(lastP.x, lastP.y, wOf(lastP) / 2, 0, Math.PI * 2); c.fill();
  }

  function drawArrow(c, s) {
    var dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    var len = Math.hypot(dx, dy);
    if (len < 1) return;
    var angle = Math.atan2(dy, dx);
    var head = Math.max(s.width * 3.4, 10);
    var spread = Math.PI / 7;
    // 杆在三角头底面处结束，而不是画到尖端：
    // 用 butt 线帽，避免 round 线帽的半圆凸出三角尖角（尖端“漏出一点”）。
    // 略微深入三角头内部，让后绘制的三角形盖住抗锯齿接缝
    var overlap = Math.max(1.5, s.width * 0.2);
    var baseDist = Math.max(0, Math.min(head * Math.cos(spread), len * 0.85) - overlap);
    var bx = s.x2 - Math.cos(angle) * baseDist;
    var by = s.y2 - Math.sin(angle) * baseDist;
    c.save();
    c.lineCap = 'butt';
    c.beginPath();
    c.moveTo(s.x1, s.y1);
    c.lineTo(bx, by);
    c.stroke();
    c.restore();
    c.beginPath();
    c.moveTo(s.x2, s.y2);
    c.lineTo(s.x2 - head * Math.cos(angle - spread), s.y2 - head * Math.sin(angle - spread));
    c.lineTo(s.x2 - head * Math.cos(angle + spread), s.y2 - head * Math.sin(angle + spread));
    c.closePath();
    c.fill();
  }

  // 用平滑曲线连接一串节点（用于曲线工具与荧光笔）
  function drawSmoothStroke(c, pts) {
    if (!pts || !pts.length) return;
    c.beginPath();
    if (pts.length === 1) {
      c.arc(pts[0].x, pts[0].y, 0.6, 0, Math.PI * 2);
      c.fill();
      return;
    }
    c.moveTo(pts[0].x, pts[0].y);
    if (pts.length === 2) {
      c.lineTo(pts[1].x, pts[1].y);
    } else {
      for (var i = 1; i < pts.length - 1; i++) {
        var mx = (pts[i].x + pts[i + 1].x) / 2;
        var my = (pts[i].y + pts[i + 1].y) / 2;
        c.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      var last = pts[pts.length - 1];
      c.lineTo(last.x, last.y);
    }
    c.stroke();
  }

  function roundRectPath(c, x, y, w, h, r) {
    var x0 = Math.min(x, x + w), y0 = Math.min(y, y + h);
    var W = Math.abs(w), H = Math.abs(h);
    r = clamp(r || 0, 0, Math.min(W, H) / 2);
    c.beginPath();
    c.moveTo(x0 + r, y0);
    c.lineTo(x0 + W - r, y0);
    c.quadraticCurveTo(x0 + W, y0, x0 + W, y0 + r);
    c.lineTo(x0 + W, y0 + H - r);
    c.quadraticCurveTo(x0 + W, y0 + H, x0 + W - r, y0 + H);
    c.lineTo(x0 + r, y0 + H);
    c.quadraticCurveTo(x0, y0 + H, x0, y0 + H - r);
    c.lineTo(x0, y0 + r);
    c.quadraticCurveTo(x0, y0, x0 + r, y0);
    c.closePath();
  }

  function textFont(s) { return s.fontSize + 'px ' + fontCss(s.fontFamily); }

  function textMetrics(s) {
    measureCtx.font = textFont(s);
    var lines = String(s.text == null ? '' : s.text).split('\n');
    var w = 0;
    for (var i = 0; i < lines.length; i++) w = Math.max(w, measureCtx.measureText(lines[i]).width);
    return { w: w, h: lines.length * s.fontSize * 1.3 };
  }

  function drawText(c, s) {
    c.font = textFont(s);
    c.textBaseline = 'top';
    var lines = String(s.text == null ? '' : s.text).split('\n');
    for (var i = 0; i < lines.length; i++) c.fillText(lines[i], s.x, s.y + i * s.fontSize * 1.3);
  }

  /* ---------- 旋转与网格辅助 ---------- */
  function snapVal(v) {
    if (!state.grid.enabled) return v;
    var g = Math.max(5, state.grid.size);
    return Math.round(v / g) * g;
  }

  /* ---------- 图片之间的吸附对齐 ---------- */
  function snapTolerance() { return SNAP_TOL_PX / Math.max(state.doc.view.scale, 0.01); }
  function imageBox(o) { return objectWorldBounds(o, 'image'); }

  function overlapOn(a, b, axis) {
    return axis === 'x'
      ? Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
      : Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  }
  function gapAlong(a, b, axis) { return axis === 'x' ? b.x - (a.x + a.w) : b.y - (a.y + a.h); }

  // 其它图片之间已有的间距，作为“等间距”吸附的参考值
  function referenceGaps(axis, excludeId) {
    var imgs = state.doc.images.filter(function (o) { return o.id !== excludeId && o.w && o.h; });
    var gaps = [];
    for (var i = 0; i < imgs.length; i++) {
      for (var j = 0; j < imgs.length; j++) {
        if (i === j) continue;
        var a = imageBox(imgs[i]), b = imageBox(imgs[j]);
        var size = axis === 'x' ? Math.min(a.h, b.h) : Math.min(a.w, b.w);
        if (overlapOn(a, b, axis) <= size * 0.15) continue;
        var g = gapAlong(a, b, axis);
        if (g > 2 && g < 100000) gaps.push(g);
      }
    }
    return gaps;
  }

  function gapToOther(moving, other, axis) {
    if (overlapOn(moving, other, axis) <= 0) return null;
    var forward = gapAlong(moving, other, axis);
    if (forward >= 0) return { gap: forward, dir: 1, box: other };
    var backward = gapAlong(other, moving, axis);
    if (backward >= 0) return { gap: backward, dir: -1, box: other };
    return null;
  }

  function bestAlign(anchors, lines, tol) {
    var best = null;
    for (var i = 0; i < anchors.length; i++) {
      for (var j = 0; j < lines.length; j++) {
        var d = lines[j].v - anchors[i];
        if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d: d, v: lines[j].v };
      }
    }
    return best;
  }

  // 拖动图片：优先边缘 / 中心线对齐，未对齐的轴再尝试等间距吸附
  function snapMoveImage(im, x, y) {
    var result = { x: x, y: y, guides: [] };
    if (!state.snapEnabled) { result.x = snapVal(x); result.y = snapVal(y); return result; }
    var others = state.doc.images.filter(function (o) { return o.id !== im.id && o.w && o.h; });
    if (!others.length) { result.x = snapVal(x); result.y = snapVal(y); return result; }

    var tol = snapTolerance();
    var b = imageBox(im);
    var linesX = [], linesY = [];
    others.forEach(function (o) {
      var ob = imageBox(o);
      linesX.push({ v: ob.x }, { v: ob.x + ob.w / 2 }, { v: ob.x + ob.w });
      linesY.push({ v: ob.y }, { v: ob.y + ob.h / 2 }, { v: ob.y + ob.h });
    });
    var ax = [b.x, b.x + b.w / 2, b.x + b.w];
    var ay = [b.y, b.y + b.h / 2, b.y + b.h];
    var hitX = bestAlign(ax, linesX, tol);
    var hitY = bestAlign(ay, linesY, tol);
    if (hitX) { result.x += hitX.d; result.guides.push({ type: 'align', axis: 'x', pos: hitX.v }); }
    if (hitY) { result.y += hitY.d; result.guides.push({ type: 'align', axis: 'y', pos: hitY.v }); }

    function applyGap(axis) {
      var gaps = referenceGaps(axis, im.id);
      if (!gaps.length) return false;
      var moving = {
        x: result.x, y: result.y, w: b.w, h: b.h
      };
      var best = null;
      others.forEach(function (o) {
        var rel = gapToOther(moving, imageBox(o), axis);
        if (!rel) return;
        gaps.forEach(function (g) {
          var d = rel.gap - g;
          if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d: d, gap: g, rel: rel };
        });
      });
      if (!best) return false;
      var ob = best.rel.box;
      if (axis === 'x') {
        result.x = best.rel.dir === 1 ? ob.x - best.gap - b.w : ob.x + ob.w + best.gap;
        result.guides.push({
          type: 'gap', axis: 'x', value: best.gap, cross: Math.max(moving.y, ob.y) + (Math.min(moving.y + moving.h, ob.y + ob.h) - Math.max(moving.y, ob.y)) / 2,
          from: best.rel.dir === 1 ? result.x + b.w : result.x,
          to: best.rel.dir === 1 ? ob.x : ob.x + ob.w
        });
      } else {
        result.y = best.rel.dir === 1 ? ob.y - best.gap - b.h : ob.y + ob.h + best.gap;
        result.guides.push({
          type: 'gap', axis: 'y', value: best.gap, cross: Math.max(moving.x, ob.x) + (Math.min(moving.x + moving.w, ob.x + ob.w) - Math.max(moving.x, ob.x)) / 2,
          from: best.rel.dir === 1 ? result.y + b.h : result.y,
          to: best.rel.dir === 1 ? ob.y : ob.y + ob.h
        });
      }
      return true;
    }
    if (!hitX && applyGap('x')) { /* 水平方向已按间距吸附 */ }
    if (!hitY && applyGap('y')) { /* 垂直方向已按间距吸附 */ }
    if (!hitX && !result.guides.some(function (g) { return g.type === 'gap' && g.axis === 'x'; })) result.x = snapVal(result.x);
    if (!hitY && !result.guides.some(function (g) { return g.type === 'gap' && g.axis === 'y'; })) result.y = snapVal(result.y);
    return result;
  }

  // 缩放图片：吸附到其它图片的宽高，或未旋转时吸附右下角到边缘 / 中心线
  function snapScaleImage(im, scale) {
    var result = { scale: scale, guides: [] };
    if (!state.snapEnabled || !im.w || !im.h) return result;
    // 旋转后的包围盒与原始宽高不是线性关系，跳过吸附以免误判
    if (im.rot && Math.abs(im.rot) > 0.01) return result;
    var others = state.doc.images.filter(function (o) { return o.id !== im.id && o.w && o.h; });
    if (!others.length) return result;
    var tol = snapTolerance();
    var candidates = [];
    others.forEach(function (o) {
      var ob = imageBox(o);
      if (Math.abs(im.w * scale - ob.w) <= tol) {
        candidates.push({ s: ob.w / im.w, guide: { type: 'align', axis: 'x', pos: ob.x + ob.w } });
      }
      if (Math.abs(im.h * scale - ob.h) <= tol) {
        candidates.push({ s: ob.h / im.h, guide: { type: 'align', axis: 'y', pos: ob.y + ob.h } });
      }
      if (!im.rot || Math.abs(im.rot) < 0.01) {
        var cx = im.x + im.w * scale, cy = im.y + im.h * scale;
        [ob.x, ob.x + ob.w / 2, ob.x + ob.w].forEach(function (v) {
          if (Math.abs(v - cx) <= tol) candidates.push({ s: (v - im.x) / im.w, guide: { type: 'align', axis: 'x', pos: v } });
        });
        [ob.y, ob.y + ob.h / 2, ob.y + ob.h].forEach(function (v) {
          if (Math.abs(v - cy) <= tol) candidates.push({ s: (v - im.y) / im.h, guide: { type: 'align', axis: 'y', pos: v } });
        });
      }
    });
    var best = null;
    candidates.forEach(function (c) {
      if (c.s < 0.04 || c.s > 40) return;
      if (!best || Math.abs(c.s - scale) < Math.abs(best.s - scale)) best = c;
    });
    if (best) { result.scale = best.s; result.guides.push(best.guide); }
    return result;
  }

  function drawSnapGuides(c) {
    var gs = state.snapGuides;
    if (!gs || !gs.length) return;
    var vb = visibleBounds(0);
    c.save();
    c.strokeStyle = '#e0359a';
    c.fillStyle = '#e0359a';
    c.lineWidth = 1;
    gs.forEach(function (g) {
      if (g.type === 'align') {
        var p1 = g.axis === 'x' ? toScreen(g.pos, vb.y) : toScreen(vb.x, g.pos);
        var p2 = g.axis === 'x' ? toScreen(g.pos, vb.y + vb.h) : toScreen(vb.x + vb.w, g.pos);
        c.setLineDash([5, 4]);
        c.beginPath(); c.moveTo(p1.x, p1.y); c.lineTo(p2.x, p2.y); c.stroke();
        c.setLineDash([]);
      } else if (g.type === 'gap') {
        var a = g.axis === 'x' ? toScreen(g.from, g.cross) : toScreen(g.cross, g.from);
        var b2 = g.axis === 'x' ? toScreen(g.to, g.cross) : toScreen(g.cross, g.to);
        c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b2.x, b2.y); c.stroke();
        var cap = 5;
        c.beginPath();
        if (g.axis === 'x') {
          c.moveTo(a.x, a.y - cap); c.lineTo(a.x, a.y + cap);
          c.moveTo(b2.x, b2.y - cap); c.lineTo(b2.x, b2.y + cap);
        } else {
          c.moveTo(a.x - cap, a.y); c.lineTo(a.x + cap, a.y);
          c.moveTo(b2.x - cap, b2.y); c.lineTo(b2.x + cap, b2.y);
        }
        c.stroke();
        var label = Math.round(g.value) + ' px';
        c.font = '11px ' + FONT_FAMILY;
        c.textAlign = 'center'; c.textBaseline = 'bottom';
        c.fillText(label, (a.x + b2.x) / 2, (a.y + b2.y) / 2 - 5);
        c.textAlign = 'start';
      }
    });
    c.restore();
  }

  function clearSnapGuides() {
    if (!state.snapGuides.length) return;
    state.snapGuides = [];
    requestRender();
  }
  function localBounds(obj, kind) {
    if (kind === 'image') return { x: obj.x, y: obj.y, w: obj.w * obj.scale, h: obj.h * obj.scale };
    return shapeBounds(obj);
  }
  function objectCenter(obj, kind) {
    var b = localBounds(obj, kind);
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  }
  function applyRotation(c, obj, kind) {
    var rot = obj.rot || 0;
    if (!rot) return;
    var ctr = objectCenter(obj, kind);
    c.translate(ctr.x, ctr.y);
    c.rotate(rot);
    c.translate(-ctr.x, -ctr.y);
  }
  function rotatePoint(p, ctr, rot) {
    var cos = Math.cos(rot), sin = Math.sin(rot);
    var dx = p.x - ctr.x, dy = p.y - ctr.y;
    return { x: ctr.x + dx * cos - dy * sin, y: ctr.y + dx * sin + dy * cos };
  }
  function toLocal(world, obj, kind) {
    return rotatePoint(world, objectCenter(obj, kind), -(obj.rot || 0));
  }
  function objectCorners(obj, kind) {
    var b = localBounds(obj, kind);
    var ctr = objectCenter(obj, kind);
    var rot = obj.rot || 0;
    return [
      { x: b.x, y: b.y }, { x: b.x + b.w, y: b.y },
      { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }
    ].map(function (p) { return rotatePoint(p, ctr, rot); });
  }
  function shapeAnchor(s) {
    if (s.type === 'pen' || s.type === 'curve' || s.type === 'highlighter') return { x: s.points[0].x, y: s.points[0].y };
    if (s.type === 'arrow' || s.type === 'line') return { x: s.x1, y: s.y1 };
    return { x: s.x, y: s.y };
  }
  function setShapeAnchor(s, x, y) {
    var cur = shapeAnchor(s);
    translateShape(s, x - cur.x, y - cur.y);
  }

  function shapeBounds(s) {
    if (s.type === 'pen' || s.type === 'curve' || s.type === 'highlighter') {
      var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (var i = 0; i < s.points.length; i++) {
        minX = Math.min(minX, s.points[i].x); maxX = Math.max(maxX, s.points[i].x);
        minY = Math.min(minY, s.points[i].y); maxY = Math.max(maxY, s.points[i].y);
      }
      var pad = s.type === 'highlighter' ? (s.hlWidth || 16) / 2 : (s.width || 4);
      if (!isFinite(minX)) return { x: 0, y: 0, w: 1, h: 1 };
      return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
    }
    if (s.type === 'arrow' || s.type === 'line') {
      return { x: Math.min(s.x1, s.x2) - s.width, y: Math.min(s.y1, s.y2) - s.width, w: Math.abs(s.x2 - s.x1) + s.width * 2, h: Math.abs(s.y2 - s.y1) + s.width * 2 };
    }
    if (s.type === 'text') {
      var m = textMetrics(s);
      return { x: s.x, y: s.y, w: Math.max(m.w, 10), h: Math.max(m.h, s.fontSize) };
    }
    // rect / roundRect / ellipse
    return { x: Math.min(s.x, s.x + s.w), y: Math.min(s.y, s.y + s.h), w: Math.abs(s.w), h: Math.abs(s.h) };
  }

  function drawShapes(c, shapes, cull) {
    for (var i = 0; i < shapes.length; i++) {
      var s = shapes[i];
      if (cull && !bboxIntersects(objectWorldBounds(s, 'shape'), cull)) continue;
      c.save();
      applyRotation(c, s, 'shape');
      applyShapeStyle(c, s);
      if (s.type === 'pen') drawPen(c, s);
      else if (s.type === 'rect') { c.beginPath(); c.rect(s.x, s.y, s.w, s.h); c.stroke(); }
      else if (s.type === 'roundRect') { roundRectPath(c, s.x, s.y, s.w, s.h, s.radius); c.stroke(); }
      else if (s.type === 'ellipse') {
        c.beginPath();
        c.ellipse(s.x + s.w / 2, s.y + s.h / 2, Math.abs(s.w) / 2, Math.abs(s.h) / 2, 0, 0, Math.PI * 2);
        c.stroke();
      }
      else if (s.type === 'arrow') drawArrow(c, s);
      else if (s.type === 'line') {
        c.beginPath(); c.moveTo(s.x1, s.y1); c.lineTo(s.x2, s.y2); c.stroke();
      }
      else if (s.type === 'curve') drawSmoothStroke(c, s.points);
      else if (s.type === 'highlighter') {
        c.save();
        c.globalAlpha = (typeof s.hlAlpha === 'number' ? s.hlAlpha : 0.32) * (typeof s.alpha === 'number' ? s.alpha : 1);
        c.lineWidth = Math.max(1, s.hlWidth || 16);
        c.lineCap = 'round'; c.lineJoin = 'round';
        c.setLineDash([]);
        drawSmoothStroke(c, s.points);
        c.restore();
      }
      else if (s.type === 'text') drawText(c, s);
      c.restore();
    }
  }

  // 绘制文字工具拖动时的文本区域预览（世界坐标）
  function drawTextRegion(c) {
    var t = state.textRegion;
    if (!t) return;
    var x = Math.min(t.x1, t.x2), y = Math.min(t.y1, t.y2);
    var w = Math.abs(t.x2 - t.x1), h = Math.abs(t.y2 - t.y1);
    c.save();
    c.strokeStyle = state.color;
    c.lineWidth = 1.5 / state.doc.view.scale;
    c.setLineDash([5 / state.doc.view.scale, 4 / state.doc.view.scale]);
    c.strokeRect(x, y, w, h);
    c.setLineDash([]);
    if (h > 4 / state.doc.view.scale) {
      var fs = t.fontSize;
      var fopt = FONT_OPTIONS.filter(function (o) { return o.value === state.fontFamily; })[0];
      var label = fs + ' px' + (fopt && fopt.value ? ' · ' + fopt.label : '');
      c.font = Math.max(10, Math.min(fs, 16)) / state.doc.view.scale + 'px ' + FONT_FAMILY;
      var tw = c.measureText(label).width;
      var pad = 3 / state.doc.view.scale;
      c.fillStyle = state.doc.bg || '#fff';
      c.globalAlpha = 0.85;
      c.fillRect(x, y - 18 / state.doc.view.scale, tw + pad * 2, 16 / state.doc.view.scale);
      c.globalAlpha = 1;
      c.fillStyle = state.color;
      c.textBaseline = 'bottom';
      c.fillText(label, x + pad, y - 3 / state.doc.view.scale);
    }
    c.restore();
  }

  function drawImages(c, cull) {
    state.doc.images.forEach(function (obj) {
      if (!obj.w || !obj.h) return;
      if (cull && !bboxIntersects(objectWorldBounds(obj, 'image'), cull)) return;
      var img = state.imageEls[obj.id];
      if (!img) return;
      c.save();
      applyRotation(c, obj, 'image');
      c.translate(obj.x, obj.y);
      c.scale(obj.scale, obj.scale);
      c.drawImage(img, 0, 0, obj.w, obj.h);
      c.restore();
    });
  }

  function selectedObject() {
    if (!state.selection) return null;
    var list = state.selection.kind === 'image' ? state.doc.images : state.doc.shapes;
    return list.filter(function (x) { return x.id === state.selection.id; })[0] || null;
  }

  function selectionHandlePos() {
    var obj = selectedObject();
    if (!state.selection || state.selection.kind !== 'image' || !obj) return null;
    var corner = objectCorners(obj, 'image')[2];
    return toScreen(corner.x, corner.y);
  }

  function rotationHandlePos() {
    var sel = state.selection;
    var obj = selectedObject();
    if (!sel || !obj) return null;
    var b = localBounds(obj, sel.kind);
    var ctr = objectCenter(obj, sel.kind);
    var rot = obj.rot || 0;
    var topMid = rotatePoint({ x: b.x + b.w / 2, y: b.y }, ctr, rot);
    var offset = 30 / state.doc.view.scale;
    var dir = { x: Math.sin(rot), y: -Math.cos(rot) };
    return {
      base: toScreen(topMid.x, topMid.y),
      handle: toScreen(topMid.x + dir.x * offset, topMid.y + dir.y * offset)
    };
  }

  function fontHandlePos() {
    var sel = state.selection;
    var obj = selectedObject();
    if (!sel || sel.kind !== 'shape' || !obj || obj.type !== 'text') return null;
    var b = localBounds(obj, 'shape');
    var ctr = objectCenter(obj, 'shape');
    var rot = obj.rot || 0;
    var bottomMid = rotatePoint({ x: b.x + b.w / 2, y: b.y + b.h }, ctr, rot);
    var off = 22 / state.doc.view.scale;
    var dir = { x: Math.sin(rot), y: Math.cos(rot) };
    return toScreen(bottomMid.x + dir.x * off, bottomMid.y + dir.y * off);
  }

  // 返回当前选中对象可编辑的关键控制点（世界坐标，已应用旋转）
  // 箭头/直线 -> 两端点；曲线 -> 各节点；矩形/圆角矩形/椭圆 -> 四角缩放点
  function shapeControlPoints(obj) {
    if (!obj) return [];
    var pts = [];
    var ctr = objectCenter(obj, 'shape');
    var rot = obj.rot || 0;
    function world(p) { return rotatePoint(p, ctr, rot); }
    if (obj.type === 'arrow' || obj.type === 'line') {
      pts.push({ key: 'p1', x: obj.x1, y: obj.y1 });
      pts.push({ key: 'p2', x: obj.x2, y: obj.y2 });
    } else if (obj.type === 'curve') {
      obj.points.forEach(function (p, i) { pts.push({ key: 'n' + i, x: p.x, y: p.y, index: i }); });
    } else if (obj.type === 'rect' || obj.type === 'roundRect' || obj.type === 'ellipse') {
      var b = shapeBounds(obj);
      [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].forEach(function (c, i) {
        pts.push({ key: 'c' + i, x: c[0], y: c[1], index: i });
      });
    }
    if (rot) pts.forEach(function (p) { var w = world(p); p.x = w.x; p.y = w.y; });
    return pts;
  }

  function drawSelection(c) {
    var sel = state.selection;
    if (!sel) return;
    var obj = selectedObject();
    if (!obj) return;
    var corners = objectCorners(obj, sel.kind).map(function (p) { return toScreen(p.x, p.y); });
    c.save();
    c.strokeStyle = '#2f6df6';
    c.lineWidth = 1.5;
    c.setLineDash([5, 4]);
    c.beginPath();
    corners.forEach(function (p, i) { if (i === 0) c.moveTo(p.x, p.y); else c.lineTo(p.x, p.y); });
    c.closePath();
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = '#fff';
    corners.forEach(function (p) {
      c.beginPath(); c.rect(p.x - 3, p.y - 3, 6, 6); c.fill(); c.stroke();
    });
    var rp = rotationHandlePos();
    if (rp) {
      c.beginPath(); c.moveTo(rp.base.x, rp.base.y); c.lineTo(rp.handle.x, rp.handle.y);
      c.strokeStyle = '#2f6df6'; c.setLineDash([3, 3]); c.stroke(); c.setLineDash([]);
      c.beginPath(); c.arc(rp.handle.x, rp.handle.y, 7, 0, Math.PI * 2);
      c.fillStyle = '#2f6df6'; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
      c.beginPath(); c.arc(rp.handle.x, rp.handle.y, 2, 0, Math.PI * 2);
      c.fillStyle = '#fff'; c.fill();
    }
    if (sel.kind === 'image') {
      var sp = selectionHandlePos();
      if (sp) {
        c.beginPath(); c.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
        c.fillStyle = '#2f6df6'; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
      }
    } else if (obj.type === 'text') {
      var fp = fontHandlePos();
      if (fp) {
        c.beginPath(); c.arc(fp.x, fp.y, 8, 0, Math.PI * 2);
        c.fillStyle = '#2f6df6'; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
        c.fillStyle = '#fff'; c.font = 'bold 9px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('A', fp.x, fp.y + 0.5);
        c.textAlign = 'start';
      }
    }
    if (sel.kind === 'shape') {
      var cps = shapeControlPoints(obj);
      cps.forEach(function (cp) {
        var sp = toScreen(cp.x, cp.y);
        c.beginPath(); c.arc(sp.x, sp.y, 5, 0, Math.PI * 2);
        c.fillStyle = '#fff'; c.fill(); c.strokeStyle = '#2f6df6'; c.lineWidth = 2; c.stroke();
      });
    }
    c.restore();
  }

  function drawHover(c) {
    var h = state.hover;
    if (!h) return;
    var r = Math.max(strokeWidthFor(Math.max(h.p, 0.2), state.width, state.pressureEnabled ? state.pressureStrength : 0) / 2 * state.doc.view.scale, 2);
    c.save();
    c.beginPath(); c.arc(h.x, h.y, r, 0, Math.PI * 2);
    c.strokeStyle = state.color; c.lineWidth = 1; c.globalAlpha = 0.9; c.stroke();
    c.beginPath(); c.arc(h.x, h.y, 1.2, 0, Math.PI * 2); c.fillStyle = state.color; c.fill();
    c.restore();
  }

  function drawInfiniteGrid(c) {
    var vb = visibleBounds(0);
    var g = Math.max(5, state.grid.size);
    while (g * state.doc.view.scale < 7) g *= 2;
    var x0 = Math.floor(vb.x / g) * g;
    var y0 = Math.floor(vb.y / g) * g;
    c.save();
    c.strokeStyle = state.themeDark ? 'rgba(107,157,255,.20)' : 'rgba(47,109,246,.15)';
    c.lineWidth = 1 / state.doc.view.scale;
    c.beginPath();
    for (var x = x0; x <= vb.x + vb.w; x += g) { c.moveTo(x, vb.y); c.lineTo(x, vb.y + vb.h); }
    for (var y = y0; y <= vb.y + vb.h; y += g) { c.moveTo(vb.x, y); c.lineTo(vb.x + vb.w, y); }
    c.stroke();
    // 世界原点标记，帮助识别无限工作区位置
    var k = 16 / state.doc.view.scale;
    c.strokeStyle = state.themeDark ? 'rgba(107,157,255,.65)' : 'rgba(47,109,246,.5)';
    c.beginPath(); c.moveTo(-k, 0); c.lineTo(k, 0); c.moveTo(0, -k); c.lineTo(0, k); c.stroke();
    c.restore();
  }

  function renderScene(c, w, h, opts) {
    opts = opts || {};
    c.save();
    c.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    var bg = opts.bg !== undefined ? opts.bg : state.doc.bg;
    if (bg) { c.fillStyle = bg; c.fillRect(0, 0, w, h); }
    var v = state.doc.view;
    c.save();
    c.translate(v.x, v.y);
    c.scale(v.scale, v.scale);
    if (state.grid.enabled && opts.grid !== false) drawInfiniteGrid(c);
    var cull = opts.cull === false ? null : (opts.cull || visibleBounds(80));
    drawImages(c, cull);
    var shapes = state.pendingShape ? state.doc.shapes.concat([state.pendingShape]) : state.doc.shapes;
    drawShapes(c, shapes, cull);
    if (state.textRegion) drawTextRegion(c);
    c.restore();
    if (opts.selection && state.selection) drawSelection(c);
    if (opts.guides !== false) drawSnapGuides(c);
    if (opts.hover && state.hover) drawHover(c);
    c.restore();
  }

  function render() {
    var size = stageSize();
    renderScene(ctx, size.w, size.h, { selection: state.tool === 'select', hover: state.tool === 'pen' });
  }

  /* ============================================================
   * 全画布缩略图（mini map）
   * ============================================================ */
  var MINI_SIZES = [{ w: 220, h: 176 }, { w: 320, h: 236 }, { w: 460, h: 326 }];

  function unionBounds(a, b) {
    var x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y);
    var x1 = Math.max(a.x + a.w, b.x + b.w), y1 = Math.max(a.y + a.h, b.y + b.h);
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
  }

  function setMinimapSize(index) {
    state.minimap.size = clamp(index, 0, MINI_SIZES.length - 1);
    var s = MINI_SIZES[state.minimap.size];
    var maxW = Math.max(160, (el.stage.clientWidth || 320) - 16);
    var maxH = Math.max(120, (el.stage.clientHeight || 240) - 60);
    el.minimapPanel.style.width = Math.min(s.w, maxW) + 'px';
    el.minimapPanel.style.height = Math.min(s.h, maxH) + 'px';
    state.minimap.map = null;
    if (state.minimap.open) drawMinimap();
  }

  function toggleMinimap(force) {
    var open = typeof force === 'boolean' ? force : !state.minimap.open;
    state.minimap.open = open;
    el.minimapPanel.classList.toggle('open', open);
    el.btnMinimap.classList.toggle('active', open);
    if (open) { setMinimapSize(state.minimap.size); drawMinimap(); }
    else { state.minimap.navigating = false; state.minimap.dragging = null; }
  }

  function computeMinimapMap(W, H) {
    var view = visibleBounds(0);
    var content = contentBounds(40);
    var b = unionBounds(view, content);
    var pad = 12;
    var s = Math.min((W - pad * 2) / b.w, (H - pad * 2) / b.h);
    if (!isFinite(s) || s <= 0) s = 1;
    return {
      view: {
        scale: s,
        x: pad + (W - pad * 2 - b.w * s) / 2 - b.x * s,
        y: pad + (H - pad * 2 - b.h * s) / 2 - b.y * s
      },
      bounds: b, w: W, h: H
    };
  }

  // 内容或视口变化时会随主画布一起重绘；拖动视窗框时冻结地图比例，避免定位过程跳动
  function drawMinimap(freezeMap) {
    if (!state.minimap.open) return;
    var cv = el.minimapCanvas;
    var r = cv.getBoundingClientRect();
    var W = Math.max(1, Math.round(r.width)), H = Math.max(1, Math.round(r.height));
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    var m = (freezeMap && state.minimap.map && state.minimap.map.w === W && state.minimap.map.h === H)
      ? state.minimap.map : computeMinimapMap(W, H);
    state.minimap.map = m;
    var c = cv.getContext('2d');

    var savedView = state.doc.view, savedDpr = state.dpr, savedGrid = state.grid.enabled;
    state.doc.view = m.view;
    state.dpr = dpr;
    state.grid.enabled = false;
    try {
      renderScene(c, W, H, { bg: state.themeDark ? '#141a27' : '#f8fafc', cull: false, guides: false });
    } finally {
      state.doc.view = savedView;
      state.dpr = savedDpr;
      state.grid.enabled = savedGrid;
    }

    var vb = visibleBounds(0);
    var vx = vb.x * m.view.scale + m.view.x;
    var vy = vb.y * m.view.scale + m.view.y;
    var vw = vb.w * m.view.scale, vh = vb.h * m.view.scale;
    c.save();
    c.fillStyle = 'rgba(47,109,246,.12)';
    c.fillRect(vx, vy, vw, vh);
    c.strokeStyle = '#2f6df6';
    c.lineWidth = 2;
    c.strokeRect(vx + 1, vy + 1, Math.max(1, vw - 2), Math.max(1, vh - 2));
    c.restore();
    state.minimap.viewportRect = { x: vx, y: vy, w: vw, h: vh };
    el.mmFoot.textContent = '视窗 ' + Math.round(state.doc.view.scale * 100) + '% · 点击 / 拖动蓝框定位';
  }

  function navigateMinimap(e, begin) {
    var m = state.minimap.map;
    if (!m) return;
    var r = el.minimapCanvas.getBoundingClientRect();
    var px = e.clientX - r.left, py = e.clientY - r.top;
    var wx = (px - m.view.x) / m.view.scale;
    var wy = (py - m.view.y) / m.view.scale;
    var size = stageSize();
    if (begin) {
      var vp = state.minimap.viewportRect;
      var inside = vp && px >= vp.x && px <= vp.x + vp.w && py >= vp.y && py <= vp.y + vp.h;
      var centerWorld = {
        x: (size.w / 2 - state.doc.view.x) / state.doc.view.scale,
        y: (size.h / 2 - state.doc.view.y) / state.doc.view.scale
      };
      state.minimap.dragOffset = inside
        ? { x: centerWorld.x - wx, y: centerWorld.y - wy }
        : { x: 0, y: 0 };
    }
    var off = state.minimap.dragOffset || { x: 0, y: 0 };
    state.doc.view.x = size.w / 2 - (wx + off.x) * state.doc.view.scale;
    state.doc.view.y = size.h / 2 - (wy + off.y) * state.doc.view.scale;
    scheduleSave();
    updateStatus();
    requestRender();
  }

  /* ============================================================
   * 历史记录
   * ============================================================ */
  function capture() {
    return {
      shapes: clone(state.doc.shapes),
      images: clone(state.doc.images),
      page: clone(state.doc.page),
      bg: state.doc.bg
    };
  }

  function applySnapshot(snap) {
    state.doc.shapes = clone(snap.shapes);
    state.doc.images = clone(snap.images);
    if (snap.page) state.doc.page = clone(snap.page);
    state.doc.bg = snap.bg;
    normalizeDoc();
    state.selection = null;
    state.snapGuides = [];
    loadImages();
    scheduleSave();
    updateUI();
    requestRender();
  }

  function beginEdit() { state.editSnapshot = capture(); }
  function discardEdit() { state.editSnapshot = null; }
  function commitEdit() {
    if (!state.editSnapshot) return;
    state.undoStack.push(state.editSnapshot);
    if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
    state.redoStack.length = 0;
    state.editSnapshot = null;
    state.editCount++;
    if (state.editCount % 5 === 0) createBackup('自动备份');
    scheduleSave();
    updateUI();
  }

  function undo() {
    if (!state.undoStack.length) { toast('没有可撤销的操作'); return; }
    state.redoStack.push(capture());
    applySnapshot(state.undoStack.pop());
    toast('已撤销');
  }
  function redo() {
    if (!state.redoStack.length) { toast('没有可重做的操作'); return; }
    state.undoStack.push(capture());
    applySnapshot(state.redoStack.pop());
    toast('已重做');
  }

  /* ============================================================
   * 命中检测
   * ============================================================ */
  function distToSeg(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    var len2 = dx * dx + dy * dy;
    if (len2 < 1e-9) return Math.hypot(px - x1, py - y1);
    var t = clamp(((px - x1) * dx + (py - y1) * dy) / len2, 0, 1);
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function hitTest(sx, sy) {
    var world = toImg(sx, sy);
    var tol = 8 / state.doc.view.scale;
    var shapes = state.doc.shapes;
    for (var i = shapes.length - 1; i >= 0; i--) {
      var s = shapes[i];
      var p = toLocal(world, s, 'shape');
      var px = p.x, py = p.y;
      if (s.type === 'pen' || s.type === 'curve' || s.type === 'highlighter') {
        var hitTol = tol + (s.type === 'highlighter' ? (s.hlWidth || 16) / 2 : 0);
        for (var j = 1; j < s.points.length; j++) {
          if (distToSeg(px, py, s.points[j - 1].x, s.points[j - 1].y, s.points[j].x, s.points[j].y) <= hitTol) return { kind: 'shape', id: s.id };
        }
        if (s.points.length === 1 && dist(px, py, s.points[0].x, s.points[0].y) <= hitTol) return { kind: 'shape', id: s.id };
      } else if (s.type === 'rect' || s.type === 'roundRect') {
        var b = shapeBounds(s);
        if (px >= b.x - tol && px <= b.x + b.w + tol && py >= b.y - tol && py <= b.y + b.h + tol) return { kind: 'shape', id: s.id };
      } else if (s.type === 'ellipse') {
        var eb = shapeBounds(s);
        var rx = Math.max(eb.w / 2, 1), ry = Math.max(eb.h / 2, 1);
        var ex = (px - (eb.x + rx)) / (rx + tol);
        var ey = (py - (eb.y + ry)) / (ry + tol);
        if (ex * ex + ey * ey <= 1) return { kind: 'shape', id: s.id };
      } else if (s.type === 'arrow' || s.type === 'line') {
        if (distToSeg(px, py, s.x1, s.y1, s.x2, s.y2) <= tol) return { kind: 'shape', id: s.id };
      } else if (s.type === 'text') {
        var m = textMetrics(s);
        if (px >= s.x - 4 && px <= s.x + m.w + 4 && py >= s.y - 4 && py <= s.y + m.h + 4) return { kind: 'shape', id: s.id };
      }
    }
    var images = state.doc.images;
    for (var k = images.length - 1; k >= 0; k--) {
      var im = images[k];
      var lip = toLocal(world, im, 'image');
      if (lip.x >= im.x && lip.x <= im.x + im.w * im.scale && lip.y >= im.y && lip.y <= im.y + im.h * im.scale) return { kind: 'image', id: im.id };
    }
    return null;
  }

  function translateShape(s, dx, dy) {
    if (s.type === 'pen' || s.type === 'curve' || s.type === 'highlighter') s.points.forEach(function (p) { p.x += dx; p.y += dy; });
    else if (s.type === 'arrow' || s.type === 'line') { s.x1 += dx; s.x2 += dx; s.y1 += dy; s.y2 += dy; }
    else { s.x += dx; s.y += dy; }
  }

  function deleteSelected() {
    if (!state.selection) return;
    beginEdit();
    var id = state.selection.id;
    if (state.selection.kind === 'image') {
      state.doc.images = state.doc.images.filter(function (x) { return x.id !== id; });
      delete state.imageEls[id];
    } else {
      state.doc.shapes = state.doc.shapes.filter(function (x) { return x.id !== id; });
    }
    state.selection = null;
    commitEdit();
    requestRender();
    updateUI();
  }

  /* ============================================================
   * 指针交互（鼠标 / 手写笔 / 触摸）
   * ============================================================ */
  function stagePos(e) {
    var r = el.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function pointerPressure(e) {
    var type = e.pointerType || 'mouse';
    if (type === 'mouse') return e.buttons ? 1 : 0;
    var p = e.pressure;
    if ((!p || p <= 0) && typeof e.force === 'number' && e.force > 0) p = e.force;
    if (!p || p <= 0) p = 0.5;
    return clamp(p, 0.05, 1);
  }
  function inputLabel(type) { return type === 'pen' ? '手写笔' : (type === 'touch' ? '触摸' : '鼠标'); }
  function currentStyle() {
    return {
      color: state.color, width: state.width, alpha: state.alpha,
      lineStyle: state.lineStyle, radius: state.cornerRadius,
      vw: state.pressureEnabled, pressureStrength: state.pressureStrength
    };
  }

  function cancelInteraction(commitMove) {
    var it = state.interaction;
    if (!it) return;
    if ((it.kind === 'move' || it.kind === 'move-image' || it.kind === 'scale-image' || it.kind === 'rotate' || it.kind === 'font-size') && commitMove) commitEdit();
    else if (state.editSnapshot) discardEdit();
    state.pendingShape = null;
    state.textRegion = null;
    state.interaction = null;
    el.stage.classList.remove('panning');
    requestRender();
  }

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (state.textEditorOpen) finishText(true);
    var sp = stagePos(e);
    try { el.canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    state.activePointers.set(e.pointerId, { x: sp.x, y: sp.y });
    clearSnapGuides();
    state.lastInput = inputLabel(e.pointerType);
    state.lastPressure = pointerPressure(e);
    updateStatus();

    if (state.activePointers.size === 2) {
      cancelInteraction(true);
      var pts = Array.from(state.activePointers.values());
      state.gesture = {
        dist: Math.max(dist(pts[0], pts[1]), 1),
        mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
        view: clone(state.doc.view)
      };
      state.suppressUntilRelease = true;
      toast('双指缩放 / 平移');
      return;
    }
    if (state.activePointers.size > 2 || state.suppressUntilRelease) return;

    var img = toImg(sp.x, sp.y);
    var tool = state.tool;

    if (state.spaceDown || tool === 'hand') {
      state.interaction = { kind: 'pan', last: sp };
      el.stage.classList.add('panning');
      updateUI();
      return;
    }

    if (tool === 'select') {
      var rp = rotationHandlePos();
      var nearRot = rp && Math.hypot(sp.x - rp.handle.x, sp.y - rp.handle.y) < 15;
      var fp = fontHandlePos();
      var nearFont = fp && Math.hypot(sp.x - fp.x, sp.y - fp.y) < 14;
      var hp = selectionHandlePos();
      var nearHandle = state.selection && state.selection.kind === 'image' && hp && Math.hypot(sp.x - hp.x, sp.y - hp.y) < 16;
      // 形状关键控制点（端点 / 节点 / 缩放角点）
      var hitCp = null;
      if (state.selection && state.selection.kind === 'shape') {
        var cps = shapeControlPoints(selectedObject());
        for (var ci = 0; ci < cps.length; ci++) {
          var cs = toScreen(cps[ci].x, cps[ci].y);
          if (Math.hypot(sp.x - cs.x, sp.y - cs.y) < 11) { hitCp = cps[ci]; break; }
        }
      }
      if (nearRot) {
        var cur = selectedObject();
        var ctr = objectCenter(cur, state.selection.kind);
        beginEdit();
        state.interaction = {
          kind: 'rotate', id: cur.id, objKind: state.selection.kind, ctr: ctr,
          startAngle: Math.atan2(img.y - ctr.y, img.x - ctr.x),
          startRot: cur.rot || 0, moved: false
        };
      } else if (nearFont) {
        var ts = selectedObject();
        beginEdit();
        state.interaction = { kind: 'font-size', id: ts.id, startFont: ts.fontSize, startScreen: sp, moved: false };
      } else if (hitCp) {
        var cpObj = selectedObject();
        beginEdit();
        state.interaction = {
          kind: 'control-point', id: cpObj.id, key: hitCp.key, index: hitCp.index,
          base: clone(cpObj), ctr: objectCenter(cpObj, 'shape'), rot: cpObj.rot || 0, moved: false
        };
      } else if (nearHandle) {
        var cur2 = selectedObject();
        beginEdit();
        state.interaction = { kind: 'scale-image', id: cur2.id, x: cur2.x, w: cur2.w };
      } else {
        var hit = hitTest(sp.x, sp.y);
        state.selection = hit;
        if (hit) {
          beginEdit();
          if (hit.kind === 'image') {
            var obj = selectedObject();
            state.interaction = { kind: 'move-image', id: hit.id, startX: obj.x, startY: obj.y, startScreen: sp, moved: false };
          } else {
            var shape = selectedObject();
            state.interaction = { kind: 'move', id: hit.id, anchor: shapeAnchor(shape), startScreen: sp, moved: false };
          }
        }
      }
      requestRender();
    } else if (tool === 'highlighter') {
      beginEdit();
      var sh = currentStyle();
      state.pendingShape = {
        id: uid(), type: 'highlighter', color: sh.color, width: sh.width, alpha: sh.alpha,
        lineStyle: 'solid', vw: false, hlAlpha: 0.32, hlWidth: Math.max(10, sh.width * 3),
        points: [{ x: img.x, y: img.y, p: 0.5 }]
      };
      state.interaction = { kind: 'draw-pen' };
      requestRender();
    } else if (tool === 'pen') {
      beginEdit();
      var st = currentStyle();
      state.pendingShape = {
        id: uid(), type: 'pen', color: st.color, width: st.width, alpha: st.alpha,
        lineStyle: st.lineStyle, vw: st.vw, pressureStrength: st.pressureStrength,
        points: [{ x: img.x, y: img.y, p: state.lastPressure }]
      };
      state.interaction = { kind: 'draw-pen' };
      requestRender();
    } else if (tool === 'rect' || tool === 'roundRect' || tool === 'ellipse') {
      beginEdit();
      var sb = currentStyle();
      state.pendingShape = {
        id: uid(), type: tool, color: sb.color, width: sb.width, alpha: sb.alpha,
        lineStyle: sb.lineStyle, radius: sb.radius, x: img.x, y: img.y, w: 0, h: 0, rot: 0
      };
      state.interaction = { kind: 'draw-box', startImg: img };
      requestRender();
    } else if (tool === 'arrow' || tool === 'line') {
      beginEdit();
      var sa = currentStyle();
      state.pendingShape = {
        id: uid(), type: tool, color: sa.color, width: sa.width, alpha: sa.alpha,
        lineStyle: sa.lineStyle, rot: 0, x1: img.x, y1: img.y, x2: img.x, y2: img.y
      };
      state.interaction = { kind: 'draw-arrow', startImg: img };
      requestRender();
    } else if (tool === 'curve') {
      // 曲线：点击逐个添加节点，双击 / 右键 / Enter 结束
      if (!state.curveDraft || state.curveDraft.type !== 'curve') {
        beginEdit();
        var sc2 = currentStyle();
        state.curveDraft = {
          shape: {
            id: uid(), type: 'curve', color: sc2.color, width: sc2.width, alpha: sc2.alpha,
            lineStyle: sc2.lineStyle, rot: 0, points: []
          }
        };
      }
      // 若上一节点与当前点极近（双击会触发两次 down），不重复添加
      var lastN = state.curveDraft.shape.points[state.curveDraft.shape.points.length - 1];
      if (!lastN || Math.hypot(lastN.x - img.x, lastN.y - img.y) * state.doc.view.scale > 4) {
        state.curveDraft.shape.points.push({ x: img.x, y: img.y, p: 0.5 });
      }
      state.pendingShape = state.curveDraft.shape;
      requestRender();
    } else if (tool === 'text') {
      // 拖动生成文本区域，松开后按区域高度决定字号并打开输入框
      if (e.cancelable) e.preventDefault();
      state.textRegion = { x1: img.x, y1: img.y, x2: img.x, y2: img.y, fontSize: state.fontSize };
      state.interaction = { kind: 'draw-text', startImg: img };
      requestRender();
    }
    updateUI();
  }

  function onPointerMove(e) {
    var sp = stagePos(e);
    if (state.activePointers.has(e.pointerId)) state.activePointers.set(e.pointerId, { x: sp.x, y: sp.y });
    state.lastInput = inputLabel(e.pointerType);
    state.lastPressure = pointerPressure(e);

    if (state.gesture && state.activePointers.size >= 2) {
      var pts = Array.from(state.activePointers.values());
      var d = Math.max(dist(pts[0], pts[1]), 1);
      var mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      var g = state.gesture;
      var scale = clamp(g.view.scale * (d / g.dist), MIN_SCALE, MAX_SCALE);
      var imgX = (g.mid.x - g.view.x) / g.view.scale;
      var imgY = (g.mid.y - g.view.y) / g.view.scale;
      state.doc.view.scale = scale;
      state.doc.view.x = mid.x - imgX * scale;
      state.doc.view.y = mid.y - imgY * scale;
      scheduleSave();
      updateStatus();
      requestRender();
      return;
    }

    if (e.pointerType === 'pen' && e.buttons === 0 && !state.interaction && state.tool === 'pen') {
      state.hover = { x: sp.x, y: sp.y, p: state.lastPressure };
      requestRender();
      updateStatus();
      return;
    }

    var it = state.interaction;
    if (!it) { updateStatus(); return; }

    if (it.kind === 'pan') {
      state.doc.view.x += sp.x - it.last.x;
      state.doc.view.y += sp.y - it.last.y;
      it.last = sp;
      scheduleSave();
      updateStatus();
      requestRender();
    } else if (it.kind === 'draw-pen') {
      var p = state.pendingShape;
      var ip = toImg(sp.x, sp.y);
      var last = p.points[p.points.length - 1];
      if (Math.hypot(ip.x - last.x, ip.y - last.y) * state.doc.view.scale > 0.7) {
        p.points.push({ x: ip.x, y: ip.y, p: state.lastPressure });
        requestRender();
      }
    } else if (it.kind === 'draw-box') {
      var ip2 = toImg(sp.x, sp.y);
      var w = ip2.x - it.startImg.x, h = ip2.y - it.startImg.y;
      if (e.shiftKey && state.pendingShape.type === 'rect') {
        var m = Math.max(Math.abs(w), Math.abs(h));
        w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m;
      } else if (e.shiftKey && state.pendingShape.type === 'ellipse') {
        var r = Math.max(Math.abs(w), Math.abs(h));
        w = Math.sign(w || 1) * r; h = Math.sign(h || 1) * r;
      }
      state.pendingShape.x = it.startImg.x; state.pendingShape.y = it.startImg.y;
      state.pendingShape.w = w; state.pendingShape.h = h;
      requestRender();
    } else if (it.kind === 'draw-text') {
      var tip = toImg(sp.x, sp.y);
      var tr = state.textRegion;
      tr.x2 = tip.x; tr.y2 = tip.y;
      // 区域高度换算为字号：按单行行高 1.3 估算，clamp 到 8~200
      var worldH = Math.abs(tip.y - it.startImg.y);
      tr.fontSize = clamp(Math.round(worldH / 1.3), 8, 200);
      requestRender();
    } else if (it.kind === 'draw-arrow') {
      var ip3 = toImg(sp.x, sp.y);
      var ax = ip3.x - it.startImg.x, ay = ip3.y - it.startImg.y;
      if (e.shiftKey) {
        var ang = Math.round(Math.atan2(ay, ax) / (Math.PI / 4)) * (Math.PI / 4);
        var len = Math.hypot(ax, ay);
        ip3.x = it.startImg.x + Math.cos(ang) * len;
        ip3.y = it.startImg.y + Math.sin(ang) * len;
      }
      state.pendingShape.x2 = ip3.x; state.pendingShape.y2 = ip3.y;
      requestRender();
    } else if (it.kind === 'move') {
      var shape = state.doc.shapes.filter(function (s) { return s.id === it.id; })[0];
      if (shape) {
        var tx = snapVal(it.anchor.x + (sp.x - it.startScreen.x) / state.doc.view.scale);
        var ty = snapVal(it.anchor.y + (sp.y - it.startScreen.y) / state.doc.view.scale);
        setShapeAnchor(shape, tx, ty);
        it.moved = it.moved || Math.hypot(sp.x - it.startScreen.x, sp.y - it.startScreen.y) > 1;
      }
      scheduleSave();
      requestRender();
    } else if (it.kind === 'move-image') {
      var im = state.doc.images.filter(function (s) { return s.id === it.id; })[0];
      if (im) {
        var rawX = it.startX + (sp.x - it.startScreen.x) / state.doc.view.scale;
        var rawY = it.startY + (sp.y - it.startScreen.y) / state.doc.view.scale;
        im.x = rawX; im.y = rawY;
        var snapped = snapMoveImage(im, rawX, rawY);
        im.x = snapped.x; im.y = snapped.y;
        state.snapGuides = snapped.guides;
        it.moved = it.moved || Math.hypot(sp.x - it.startScreen.x, sp.y - it.startScreen.y) > 1;
      }
      scheduleSave();
      requestRender();
    } else if (it.kind === 'scale-image') {
      var im2 = state.doc.images.filter(function (s) { return s.id === it.id; })[0];
      if (im2) {
        var wp = toImg(sp.x, sp.y);
        var lip = toLocal(wp, im2, 'image');
        var rawScale = clamp((lip.x - im2.x) / Math.max(it.w, 1), 0.04, 40);
        var snapped2 = snapScaleImage(im2, rawScale);
        im2.scale = snapped2.scale;
        state.snapGuides = snapped2.guides;
        scheduleSave();
        requestRender();
      }
    } else if (it.kind === 'font-size') {
      var ts = state.doc.shapes.filter(function (s) { return s.id === it.id; })[0];
      if (ts) {
        var dy = (sp.y - it.startScreen.y) / state.doc.view.scale;
        ts.fontSize = clamp(Math.round(it.startFont + dy * 0.7), 8, 200);
        it.moved = it.moved || Math.abs(dy) > 0.5;
        scheduleSave();
        requestRender();
        updateStatus();
      }
    } else if (it.kind === 'rotate') {
      var ro = it.objKind === 'image'
        ? state.doc.images.filter(function (s) { return s.id === it.id; })[0]
        : state.doc.shapes.filter(function (s) { return s.id === it.id; })[0];
      if (ro) {
        var rp2 = toImg(sp.x, sp.y);
        var ang2 = Math.atan2(rp2.y - it.ctr.y, rp2.x - it.ctr.x);
        var delta = ang2 - it.startAngle;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        var nextRot = it.startRot + delta;
        if (e.shiftKey) nextRot = Math.round(nextRot / (Math.PI / 12)) * (Math.PI / 12);
        ro.rot = nextRot;
        it.moved = it.moved || Math.abs(delta) > 0.002;
        scheduleSave();
        requestRender();
      }
    }
    updateStatus();
  }

  function finishInteraction(commit) {
    clearSnapGuides();
    var it = state.interaction;
    state.interaction = null;
    el.stage.classList.remove('panning');
    if (!it) return;

    if (it.kind === 'move' || it.kind === 'move-image' || it.kind === 'scale-image' || it.kind === 'rotate' || it.kind === 'font-size') {
      if (it.moved || it.kind === 'scale-image' || it.kind === 'rotate') {
        if (commit) commitEdit(); else discardEdit();
      } else discardEdit();
      updateUI();
      scheduleSave();
      return;
    }
    if (it.kind === 'pan') { scheduleSave(); return; }

    if (it.kind === 'draw-text') {
      var tr = state.textRegion;
      state.textRegion = null;
      var anchor = tr ? { x: Math.min(tr.x1, tr.x2), y: Math.min(tr.y1, tr.y2) } : it.startImg;
      var regionH = tr ? Math.abs(tr.y2 - tr.y1) * state.doc.view.scale : 0;
      // 点击（几乎无拖动）时沿用当前字号；拖动足够高度时采用区域推算的字号
      var fs = regionH >= 10 ? tr.fontSize : state.fontSize;
      state.textFontOverride = fs;
      openTextEditor(toScreen(anchor.x, anchor.y), anchor, null);
      requestRender();
      return;
    }

    var s = state.pendingShape;
    state.pendingShape = null;
    if (!commit || !s) { discardEdit(); requestRender(); return; }

    var valid = false;
    if (s.type === 'pen') {
      if (s.points.length === 1) {
        var p0 = s.points[0];
        s.points.push({ x: p0.x + 0.5 / state.doc.view.scale, y: p0.y, p: p0.p });
      }
      valid = true;
    } else if (s.type === 'rect' || s.type === 'roundRect' || s.type === 'ellipse') {
      s.x = Math.min(s.x, s.x + s.w); s.y = Math.min(s.y, s.y + s.h);
      s.w = Math.abs(s.w); s.h = Math.abs(s.h);
      valid = Math.max(s.w, s.h) * state.doc.view.scale > 3;
    } else if (s.type === 'arrow') {
      valid = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) * state.doc.view.scale > 3;
    }
    if (valid) { state.doc.shapes.push(s); commitEdit(); } else discardEdit();
    requestRender();
    updateUI();
  }

  function onPointerUp(e) {
    if (state.activePointers.has(e.pointerId)) state.activePointers.delete(e.pointerId);
    try { el.canvas.releasePointerCapture(e.pointerId); } catch (err) { /* noop */ }
    if (state.gesture && state.activePointers.size < 2) {
      state.gesture = null;
      state.interaction = null;
    }
    if (state.activePointers.size === 0) state.suppressUntilRelease = false;
    finishInteraction(true);
    updateStatus();
  }

  function onPointerCancel(e) {
    state.activePointers.delete(e.pointerId);
    if (state.gesture && state.activePointers.size < 2) state.gesture = null;
    if (state.activePointers.size === 0) state.suppressUntilRelease = false;
    finishInteraction(false);
  }

  /* ============================================================
   * 文字输入（含输入法组合处理与双击编辑）
   * ============================================================ */
  function openTextEditor(screen, img, existing) {
    state.textAnchor = { x: img.x, y: img.y };
    state.textTarget = existing || null;
    state.textEditorOpen = true;
    var ed = el.textEditor;
    ed.value = existing ? String(existing.text || '') : '';
    ed.style.left = clamp(screen.x, 2, Math.max(2, el.stage.clientWidth - 120)) + 'px';
    ed.style.top = clamp(screen.y, 2, Math.max(2, el.stage.clientHeight - 60)) + 'px';
    ed.style.color = existing ? existing.color : state.color;
    var fs = existing ? existing.fontSize : (state.textFontOverride || state.fontSize);
    var fam = existing ? existing.fontFamily : state.fontFamily;
    ed.style.fontSize = clamp(fs * state.doc.view.scale, 12, 72) + 'px';
    ed.style.fontFamily = fontCss(fam);
    ed.style.display = 'block';
    state.textOpenAt = Date.now();
    // 延迟聚焦，避开 pointerdown / click 的默认焦点转移
    requestAnimationFrame(function () {
      if (!state.textEditorOpen) return;
      ed.focus();
      if (!existing) ed.select();
      else ed.setSelectionRange(ed.value.length, ed.value.length);
    });
  }

  function finishText(commit) {
    if (!state.textEditorOpen) return;
    if (state.composing && commit) return;   // 输入法组合中绝不提交
    state.textEditorOpen = false;
    var text = el.textEditor.value.replace(/\r/g, '');
    el.textEditor.style.display = 'none';
    var target = state.textTarget;
    state.textTarget = null;
    if (commit && text.trim()) {
      beginEdit();
      if (target) {
        target.text = text;
      } else {
        state.doc.shapes.push({
          id: uid(), type: 'text', color: state.color, width: state.width,
          alpha: state.alpha, lineStyle: state.lineStyle,
          fontSize: state.textFontOverride || state.fontSize,
          fontFamily: state.fontFamily, rot: 0,
          x: state.textAnchor.x, y: state.textAnchor.y, text: text
        });
      }
      commitEdit();
    }
    state.textAnchor = null;
    state.textFontOverride = null;
    requestRender();
    updateUI();
  }

  /* ============================================================
   * 背景 / 网格 / 全屏 / 右键菜单
   * ============================================================ */
  function setBackground(value) {
    beginEdit();
    state.doc.bg = value;
    commitEdit();
    updateUI();
    requestRender();
    toast(value ? '已更新画布背景颜色' : '已设为透明背景');
  }
  function updateBgUI() {
    var bg = state.doc.bg;
    el.bgChip.style.background = bg ? bg : 'transparent';
    el.bgChip.classList.toggle('transparent', !bg);
    Array.prototype.forEach.call(el.bgSwatches.querySelectorAll('.swatch'), function (x) {
      x.classList.toggle('active', bg ? x.dataset.bg.toLowerCase() === String(bg).toLowerCase() : x.dataset.bg === 'transparent');
    });
    if (bg) el.bgPicker.value = /^#[0-9a-fA-F]{6}$/.test(bg) ? bg : '#ffffff';
    if (document.activeElement !== el.gridSize) el.gridSize.value = state.grid.size;
    el.gridToggle.checked = state.grid.enabled;
    el.btnGrid.classList.toggle('active', state.grid.enabled);
  }
  function setGridEnabled(on) {
    state.grid.enabled = !!on;
    savePrefs();
    updateUI();
    requestRender();
    toast(on ? '网格吸附已开启' : '网格吸附已关闭');
  }
  function setGridSize(v) {
    state.grid.size = clamp(Math.round(Number(v) || 20), 5, 200);
    el.gridSize.value = state.grid.size;
    savePrefs();
    requestRender();
  }
  function toggleGrid() { setGridEnabled(!state.grid.enabled); }

  function hideContextMenu() {
    el.contextMenu.classList.remove('open');
    state.contextImageId = null;
  }
  function showContextMenu(clientX, clientY, id) {
    state.contextImageId = id;
    el.contextMenu.style.left = clamp(clientX, 4, window.innerWidth - 180) + 'px';
    el.contextMenu.style.top = clamp(clientY, 4, window.innerHeight - 180) + 'px';
    el.contextMenu.classList.add('open');
  }
  function contextAction(act) {
    var id = state.contextImageId;
    hideContextMenu();
    if (!id) return;
    var idx = state.doc.images.map(function (x) { return x.id; }).indexOf(id);
    if (idx < 0) return;
    var obj = state.doc.images[idx];
    beginEdit();
    if (act === 'restore') {
      obj.rot = 0;
      obj.scale = typeof obj.baseScale === 'number' ? obj.baseScale : 1;
      toast('已恢复旋转和大小');
    } else if (act === 'front') {
      state.doc.images.splice(idx, 1);
      state.doc.images.push(obj);
      toast('已置顶');
    } else if (act === 'back') {
      state.doc.images.splice(idx, 1);
      state.doc.images.unshift(obj);
      toast('已置底');
    } else if (act === 'delete') {
      state.doc.images.splice(idx, 1);
      delete state.imageEls[id];
      if (state.selection && state.selection.id === id) state.selection = null;
      toast('已删除图片');
    }
    commitEdit();
    scheduleSave();
    updateUI();
    requestRender();
  }

  function syncFullscreenUI() {
    var on = !!document.fullscreenElement;
    el.app.classList.toggle('is-fullscreen', on);
    el.btnFullscreen.textContent = on ? '退出全屏' : '全屏';
    el.btnFullscreen.classList.toggle('active', on);
    setTimeout(resizeCanvas, 60);
  }
  function toggleFullscreen() {
    if (document.fullscreenElement) {
      if (document.exitFullscreen) document.exitFullscreen();
    } else if (el.app.requestFullscreen) {
      var p = el.app.requestFullscreen();
      if (p && p.catch) p.catch(function () { toast('浏览器拒绝进入全屏', true); });
    } else {
      toast('当前浏览器不支持全屏', true);
    }
  }

  /* ============================================================
   * 导出（自动扩展的内容范围 + 超大分片）
   * ============================================================ */
  function downloadCanvas(canvas, filename) {
    function saveUrl(url) {
      var a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
    }
    if (canvas.toBlob) {
      canvas.toBlob(function (blob) {
        if (!blob) { toast('导出失败', true); return; }
        var url = URL.createObjectURL(blob);
        saveUrl(url);
        setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
      }, 'image/png');
    } else {
      saveUrl(canvas.toDataURL('image/png'));
    }
  }
  function safeName() { return (state.doc.name || '标注').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40); }

  function renderTile(bounds, ox, oy, w, h, filename) {
    var out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(w));
    out.height = Math.max(1, Math.round(h));
    var c = out.getContext('2d');
    var ebg = exportBackground();
    if (ebg) { c.fillStyle = ebg; c.fillRect(0, 0, w, h); }
    c.save();
    // 用相对偏移绘制，避免远处大坐标带来的浮点精度问题
    c.translate(-(bounds.x + ox), -(bounds.y + oy));
    var rect = { x: bounds.x + ox, y: bounds.y + oy, w: w, h: h };
    drawImages(c, rect);
    drawShapes(c, state.doc.shapes, rect);
    c.restore();
    downloadCanvas(out, filename);
  }

  function exportFull() {
    if (!hasContent()) { toast('画布为空，请先创建标注或导入图片', true); return; }
    var b = contentBounds(40);
    var W = Math.max(1, Math.ceil(b.w)), H = Math.max(1, Math.ceil(b.h));
    var nx = Math.ceil(W / MAX_TILE), ny = Math.ceil(H / MAX_TILE);
    if (nx * ny <= 1) {
      renderTile(b, 0, 0, W, H, safeName() + '_标注_' + W + 'x' + H + '.png');
      toast('已导出完整标注图（' + W + ' × ' + H + '）');
    } else {
      for (var ty = 0; ty < ny; ty++) {
        for (var tx = 0; tx < nx; tx++) {
          (function (tx, ty) {
            setTimeout(function () {
              var w = Math.min(MAX_TILE, W - tx * MAX_TILE);
              var h = Math.min(MAX_TILE, H - ty * MAX_TILE);
              renderTile(b, tx * MAX_TILE, ty * MAX_TILE, w, h,
                safeName() + '_分片_' + (ty + 1) + '-' + (tx + 1) + '.png');
            }, (ty * nx + tx) * 320);
          })(tx, ty);
        }
      }
      toast('内容超出单张上限，已自动分片导出 ' + (nx * ny) + ' 张；靠近查看时视口会自动合并渲染', false);
    }
  }

  function exportView() {
    if (!hasContent()) { toast('画布为空，请先创建标注或导入图片', true); return; }
    var size = stageSize();
    var out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(size.w * state.dpr));
    out.height = Math.max(1, Math.round(size.h * state.dpr));
    renderScene(out.getContext('2d'), size.w, size.h, { bg: exportBackground(), cull: false, guides: false });
    downloadCanvas(out, safeName() + '_当前视图.png');
    toast('已导出当前视图');
  }

  /* ============================================================
   * UI 更新
   * ============================================================ */
  function updateStatus() {
    el.statusTool.textContent = TOOL_NAMES[state.tool] || state.tool;
    el.statusZoom.textContent = Math.round(state.doc.view.scale * 100) + '%';
    el.zoomLabel.textContent = Math.round(state.doc.view.scale * 100) + '%';
    el.statusImage.textContent = state.doc.images.length ? state.doc.images.length + ' 张图' : '—';
    el.statusShapes.textContent = String(state.doc.shapes.length);
    el.statusInput.textContent = state.lastInput;
    el.statusPressure.textContent = state.lastInput === '鼠标' ? '固定粗细' : '压感 ' + Math.round(state.lastPressure * 100) + '%';
  }

  function updateUI() {
    Array.prototype.forEach.call(el.toolGroup.querySelectorAll('.tool'), function (b) {
      b.classList.toggle('active', b.dataset.tool === state.tool);
    });
    el.stage.className = 'stage tool-' + state.tool +
      (state.interaction && state.interaction.kind === 'pan' ? ' panning' : '') +
      (state.spaceDown ? ' space-down' : '');

    var widthTools = { pen: 1, rect: 1, roundRect: 1, ellipse: 1, arrow: 1 };
    el.widthBlock.style.display = widthTools[state.tool] ? '' : 'none';
    el.fontBlock.style.display = state.tool === 'text' ? '' : 'none';
    el.widthVal.textContent = state.width + ' px';
    el.fontVal.textContent = state.fontSize + ' px';
    el.pressureVal.textContent = Math.round(state.pressureStrength * 100) + '%';
    el.alphaVal.textContent = Math.round(state.alpha * 100) + '%';
    el.cornerVal.textContent = state.cornerRadius + ' px';
    Array.prototype.forEach.call(el.lineStyleGroup.querySelectorAll('button'), function (b) {
      b.classList.toggle('active', b.dataset.line === state.lineStyle);
    });
    el.toolHint.textContent = TOOL_HINTS[state.tool] || '';

    el.btnUndo.disabled = el.settingsUndo.disabled = !state.undoStack.length;
    el.btnRedo.disabled = el.settingsRedo.disabled = !state.redoStack.length;
    el.btnMinimap.classList.toggle('active', state.minimap.open);
    el.btnExport.disabled = !hasContent();
    el.emptyState.classList.toggle('hidden', hasContent());
    if (document.activeElement !== el.projectName) el.projectName.value = state.doc.name;
    updateBgUI();
    updateStatus();
    updateSaveStatus();
  }

  function renderHistory() {
    el.historyCount.textContent = state.backups.length + ' 份备份';
    if (!state.backups.length) {
      el.historyList.innerHTML = '<div class="empty-backups">还没有备份。<br>点击上方按钮保存当前画面，或每 5 次编辑自动生成一份。</div>';
      return;
    }
    el.historyList.innerHTML = state.backups.map(function (b) {
      var d = b.doc || {};
      var info = ((d.images || []).length) + ' 张图 · ' + ((d.shapes || []).length) + ' 个标注';
      return '<div class="backup-card" data-id="' + esc(b.id) + '">' +
        '<div class="bc-top"><div class="bc-label">' + esc(b.label || '备份') + '</div></div>' +
        '<div class="bc-meta">' + esc(b.name || '未命名项目') + ' · ' + esc(info) + '</div>' +
        '<div class="bc-time">' + fmtTime(b.savedAt || Date.now()) + '</div>' +
        '<div class="bc-actions"><button data-act="restore">恢复</button><button class="danger" data-act="delete">删除</button></div>' +
        '</div>';
    }).join('');
  }

  /* ============================================================
   * 事件绑定
   * ============================================================ */
  function newProject() {
    if (!confirm('新建项目会清空当前画面，确定继续吗？\n（当前内容会自动保存为一份备份）')) return;
    createBackup('新建项目前');
    beginEdit();
    state.doc = freshDoc();
    state.selection = null;
    state.imageEls = {};
    loadImages();
    fitView();
    commitEdit();
    scheduleSave();
    updateUI();
    requestRender();
    toast('已新建项目');
  }

  function wire() {
    function closeTopDropdowns(except) {
      var boxes = document.querySelectorAll('.topbar .dropdown');
      for (var i = 0; i < boxes.length; i++) {
        if (boxes[i] !== except) boxes[i].classList.remove('open');
      }
    }
    function bindTopDropdown(trigger, menu) {
      if (!trigger || !menu) return;
      trigger.addEventListener('click', function (e) {
        e.stopPropagation();
        var box = trigger.parentElement;
        var wasOpen = box.classList.contains('open');
        closeTopDropdowns(box);
        box.classList.toggle('open', !wasOpen);
      });
      // 用捕获阶段关闭菜单：菜单项自身可能 stopPropagation，仍需收起菜单但保留原点击行为
      menu.addEventListener('click', function (e) {
        if (!e.target.closest('button')) return;
        trigger.parentElement.classList.remove('open');
      }, true);
    }
    bindTopDropdown(el.btnFileMenu, el.fileMenu);
    bindTopDropdown(el.btnViewMenu, el.viewMenu);

    el.btnImport.addEventListener('click', function () { el.fileInput.click(); });
    el.fileInput.addEventListener('change', function () {
      if (el.fileInput.files && el.fileInput.files.length) addImageFiles(Array.from(el.fileInput.files));
      el.fileInput.value = '';
    });

    window.addEventListener('paste', function (e) {
      var items = e.clipboardData && e.clipboardData.items ? Array.from(e.clipboardData.items) : [];
      var files = [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image/') === 0) {
          var f = items[i].getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length) { e.preventDefault(); addImageFiles(files); }
    });

    ['dragenter', 'dragover'].forEach(function (type) {
      el.stage.addEventListener(type, function (e) { e.preventDefault(); el.stage.style.outline = '2px dashed #2f6df6'; el.stage.style.outlineOffset = '-6px'; });
    });
    ['dragleave', 'drop'].forEach(function (type) {
      el.stage.addEventListener(type, function (e) { e.preventDefault(); el.stage.style.outline = ''; });
    });
    el.stage.addEventListener('drop', function (e) {
      var files = e.dataTransfer && e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
      if (files.length) addImageFiles(files); else toast('请拖入图片文件', true);
    });

    el.canvas.addEventListener('pointerdown', onPointerDown);
    el.canvas.addEventListener('pointermove', onPointerMove);
    el.canvas.addEventListener('pointerup', onPointerUp);
    el.canvas.addEventListener('pointercancel', onPointerCancel);
    el.canvas.addEventListener('pointerleave', function () { state.hover = null; requestRender(); });
    el.canvas.addEventListener('dblclick', function (e) {
      var sp = stagePos(e);
      var hit = hitTest(sp.x, sp.y);
      if (hit && hit.kind === 'shape') {
        var s = state.doc.shapes.filter(function (x) { return x.id === hit.id; })[0];
        if (s && s.type === 'text') {
          state.selection = hit;
          openTextEditor(sp, toImg(sp.x, sp.y), s);
          updateUI();
          requestRender();
        }
      }
    });
    el.canvas.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      var sp = stagePos(e);
      var hit = hitTest(sp.x, sp.y);
      if (hit && hit.kind === 'image') {
        state.selection = hit;
        showContextMenu(e.clientX, e.clientY, hit.id);
        updateUI();
        requestRender();
      } else hideContextMenu();
    });
    document.addEventListener('pointerdown', function (e) {
      if (!e.target.closest || !e.target.closest('#contextMenu')) hideContextMenu();
    });
    el.contextMenu.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-act]');
      if (b) contextAction(b.dataset.act);
    });
    el.canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      var sp = stagePos(e);
      var factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.0018));
      if (e.shiftKey && !e.ctrlKey) {
        state.doc.view.x -= e.deltaY;
        scheduleSave(); updateStatus(); requestRender();
      } else zoomAt(sp.x, sp.y, factor);
    }, { passive: false });

    el.toolGroup.addEventListener('click', function (e) {
      var b = e.target.closest('.tool');
      if (!b) return;
      setTool(b.dataset.tool);
    });

    el.colorSwatches.addEventListener('click', function (e) {
      var b = e.target.closest('.swatch');
      if (!b) return;
      state.color = b.dataset.color;
      Array.prototype.forEach.call(el.colorSwatches.querySelectorAll('.swatch'), function (x) { x.classList.toggle('active', x === b); });
      el.colorPicker.value = state.color;
      rememberToolSettings();
    });
    el.colorPicker.addEventListener('input', function () {
      state.color = el.colorPicker.value;
      Array.prototype.forEach.call(el.colorSwatches.querySelectorAll('.swatch'), function (x) { x.classList.toggle('active', x.dataset.color.toLowerCase() === state.color.toLowerCase()); });
      rememberToolSettings();
    });
    el.widthRange.addEventListener('input', function () { state.width = Number(el.widthRange.value); rememberToolSettings(); updateUI(); });
    el.fontRange.addEventListener('input', function () { state.fontSize = Number(el.fontRange.value); rememberToolSettings(); updateUI(); });
    el.fontSelect.addEventListener('change', function () { state.fontFamily = el.fontSelect.value; rememberToolSettings(); });

    el.btnSettings.addEventListener('click', function (e) {
      e.stopPropagation();
      el.settingsPopover.classList.toggle('open');
      el.bgPopover.classList.remove('open');
    });
    el.btnCloseSettings.addEventListener('click', function () { el.settingsPopover.classList.remove('open'); });
    el.settingsPopover.addEventListener('click', function (e) { e.stopPropagation(); });
    el.lineStyleGroup.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-line]');
      if (!b) return;
      state.lineStyle = b.dataset.line;
      rememberToolSettings();
      updateUI();
    });
    el.alphaRange.addEventListener('input', function () { state.alpha = Number(el.alphaRange.value) / 100; rememberToolSettings(); updateUI(); });
    el.cornerRange.addEventListener('input', function () { state.cornerRadius = Number(el.cornerRange.value); rememberToolSettings(); updateUI(); });
    el.snapToggle.addEventListener('change', function () { state.snapEnabled = el.snapToggle.checked; clearSnapGuides(); savePrefs(); });
    el.pressureToggle.addEventListener('change', function () { state.pressureEnabled = el.pressureToggle.checked; rememberToolSettings(); });
    el.pressureRange.addEventListener('input', function () { state.pressureStrength = Number(el.pressureRange.value) / 100; rememberToolSettings(); updateUI(); });
    el.settingsUndo.addEventListener('click', undo);
    el.settingsRedo.addEventListener('click', redo);

    el.projectName.addEventListener('input', function () { state.doc.name = el.projectName.value; scheduleSave(); });

    el.zoomIn.addEventListener('click', function () { var s = stageSize(); zoomAt(s.w / 2, s.h / 2, 1.25); });
    el.zoomOut.addEventListener('click', function () { var s = stageSize(); zoomAt(s.w / 2, s.h / 2, 0.8); });
    el.zoomFit.addEventListener('click', fitView);

    el.btnUndo.addEventListener('click', undo);
    el.btnRedo.addEventListener('click', redo);
    el.btnNew.addEventListener('click', newProject);
    el.btnSnapshot.addEventListener('click', function () { createBackup('手动快照'); toast('已保存快照'); });
    el.btnHistory.addEventListener('click', function () {
      el.historyPanel.classList.toggle('open');
      el.btnHistory.classList.toggle('active', el.historyPanel.classList.contains('open'));
      renderHistory();
    });
    el.btnCloseHistory.addEventListener('click', function () {
      el.historyPanel.classList.remove('open');
      el.btnHistory.classList.remove('active');
    });
    el.btnBackupNow.addEventListener('click', function () { createBackup('手动快照'); toast('已保存快照'); });

    el.btnTheme.addEventListener('click', cycleTheme);
    if (themeMedia) {
      var onSystemThemeChange = function () { if (state.theme === 'auto') applyTheme(false); };
      if (themeMedia.addEventListener) themeMedia.addEventListener('change', onSystemThemeChange);
      else if (themeMedia.addListener) themeMedia.addListener(onSystemThemeChange);
    }

    el.btnBg.addEventListener('click', function (e) {
      e.stopPropagation();
      el.bgPopover.classList.toggle('open');
      el.btnBg.classList.toggle('active', el.bgPopover.classList.contains('open'));
      el.settingsPopover.classList.remove('open');
    });
    el.bgPopover.addEventListener('click', function (e) { e.stopPropagation(); });
    el.bgSwatches.addEventListener('click', function (e) {
      var b = e.target.closest('.swatch');
      if (!b) return;
      setBackground(b.dataset.bg === 'transparent' ? null : b.dataset.bg);
    });
    el.bgPicker.addEventListener('change', function () { setBackground(el.bgPicker.value); });
    el.gridToggle.addEventListener('change', function () { setGridEnabled(el.gridToggle.checked); });
    el.gridSize.addEventListener('change', function () { setGridSize(el.gridSize.value); });
    el.btnGrid.addEventListener('click', toggleGrid);
    el.btnMinimap.addEventListener('click', function (e) { e.stopPropagation(); toggleMinimap(); });
    el.mmClose.addEventListener('click', function (e) { e.stopPropagation(); toggleMinimap(false); });
    el.mmZoomIn.addEventListener('click', function (e) { e.stopPropagation(); setMinimapSize(state.minimap.size + 1); });
    el.mmZoomOut.addEventListener('click', function (e) { e.stopPropagation(); setMinimapSize(state.minimap.size - 1); });
    el.minimapPanel.addEventListener('click', function (e) { e.stopPropagation(); });

    el.mmHead.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button')) return;
      e.preventDefault();
      var pr = el.minimapPanel.getBoundingClientRect();
      var sr = el.stage.getBoundingClientRect();
      el.minimapPanel.style.left = (pr.left - sr.left) + 'px';
      el.minimapPanel.style.top = (pr.top - sr.top) + 'px';
      el.minimapPanel.style.right = 'auto';
      el.minimapPanel.style.bottom = 'auto';
      state.minimap.dragging = { dx: e.clientX - pr.left, dy: e.clientY - pr.top };
      try { el.mmHead.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
    });
    el.mmHead.addEventListener('pointermove', function (e) {
      var d = state.minimap.dragging;
      if (!d) return;
      var sr = el.stage.getBoundingClientRect();
      var pw = el.minimapPanel.offsetWidth, ph = el.minimapPanel.offsetHeight;
      el.minimapPanel.style.left = clamp(e.clientX - sr.left - d.dx, 4, Math.max(4, sr.width - pw - 4)) + 'px';
      el.minimapPanel.style.top = clamp(e.clientY - sr.top - d.dy, 4, Math.max(4, sr.height - ph - 4)) + 'px';
    });
    function endMinimapDrag() { state.minimap.dragging = null; }
    el.mmHead.addEventListener('pointerup', endMinimapDrag);
    el.mmHead.addEventListener('pointercancel', endMinimapDrag);

    el.minimapCanvas.addEventListener('pointerdown', function (e) {
      e.stopPropagation();
      e.preventDefault();
      state.minimap.navigating = true;
      try { el.minimapCanvas.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
      navigateMinimap(e, true);
    });
    el.minimapCanvas.addEventListener('pointermove', function (e) {
      if (state.minimap.navigating) navigateMinimap(e, false);
    });
    function endMinimapNavigate() {
      if (!state.minimap.navigating) return;
      state.minimap.navigating = false;
      state.minimap.dragOffset = null;
      requestRender();
    }
    el.minimapCanvas.addEventListener('pointerup', endMinimapNavigate);
    el.minimapCanvas.addEventListener('pointercancel', endMinimapNavigate);

    el.btnFullscreen.addEventListener('click', toggleFullscreen);
    el.btnExitFull.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', syncFullscreenUI);
    document.addEventListener('click', function () {
      el.bgPopover.classList.remove('open');
      el.btnBg.classList.remove('active');
      el.settingsPopover.classList.remove('open');
    });

    el.historyList.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-act]');
      if (!btn) return;
      var id = btn.closest('.backup-card').dataset.id;
      var backup = state.backups.filter(function (b) { return b.id === id; })[0];
      if (!backup) return;
      if (btn.dataset.act === 'delete') {
        state.backups = state.backups.filter(function (b) { return b.id !== id; });
        persistBackups(); renderHistory(); toast('已删除备份');
      } else {
        if (!confirm('恢复该备份会覆盖当前画面，确定继续吗？')) return;
        beginEdit();
        var d = clone(backup.doc);
        state.doc = d;
        state.doc.page = d.page || { w: 1280, h: 800 };
        state.doc.bg = typeof d.bg === 'undefined' ? '#ffffff' : d.bg;
        state.doc.images = Array.isArray(d.images) ? d.images : [];
        state.doc.shapes = Array.isArray(d.shapes) ? d.shapes : [];
        state.doc.view = d.view || { scale: 1, x: 0, y: 0 };
        normalizeDoc();
        state.selection = null;
        loadImages();
        fitView();
        commitEdit();
        scheduleSave(); updateUI(); requestRender();
        toast('已恢复备份：' + (backup.label || '备份'));
      }
    });

    el.btnExport.addEventListener('click', function (e) {
      e.stopPropagation();
      closeTopDropdowns();
      el.exportMenu.parentElement.classList.toggle('open');
    });
    el.exportMenu.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-export]');
      if (!b) return;
      el.exportMenu.parentElement.classList.remove('open');
      if (b.dataset.export === 'full') exportFull(); else exportView();
    });
    if (el.exportBgRow) {
      el.exportBgRow.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-export-bg]');
        if (!b) return;
        state.exportBgMode = b.dataset.exportBg;
        savePrefs(); updateExportBgUI();
      });
      el.exportBgPicker.addEventListener('input', function () {
        state.exportBgColor = el.exportBgPicker.value;
        state.exportBgMode = 'custom';
        savePrefs(); updateExportBgUI();
      });
    }
    document.addEventListener('click', function (e) {
      if (e.target.closest('.dropdown')) return;
      closeTopDropdowns();
    });

    el.textEditor.addEventListener('compositionstart', function () { state.composing = true; });
    el.textEditor.addEventListener('compositionend', function () { state.composing = false; });
    el.textEditor.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !state.composing) { e.preventDefault(); finishText(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finishText(false); }
    });
    el.textEditor.addEventListener('blur', function () {
      // 刚打开的瞬间可能因 pointerup 产生一次伪 blur，忽略它并把焦点还回来
      if (Date.now() - state.textOpenAt < 120) { setTimeout(function () { if (state.textEditorOpen) el.textEditor.focus(); }, 0); return; }
      finishText(true);
    });

    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      var typing = tag === 'input' || tag === 'textarea' || e.target.isContentEditable;
      if (typing) return;
      var mod = e.ctrlKey || e.metaKey;
      if (mod) {
        var k = e.key.toLowerCase();
        if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
        if (k === 'y') { e.preventDefault(); redo(); return; }
        if (k === 'o') { e.preventDefault(); el.fileInput.click(); return; }
        if (k === 's') { e.preventDefault(); createBackup('手动快照'); toast('已保存快照'); return; }
        if (k === 'n') { e.preventDefault(); newProject(); return; }
        return;
      }
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        if (!state.spaceDown) { state.spaceDown = true; el.stage.classList.add('space-down'); }
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); return; }
      if (e.key === 'Escape') {
        state.selection = null; el.bgPopover.classList.remove('open');
        el.settingsPopover.classList.remove('open'); hideContextMenu();
        if (state.minimap.open) toggleMinimap(false);
        requestRender(); updateUI(); return;
      }
      var key = e.key.toLowerCase();
      if (key === 'g') { toggleGrid(); return; }
      if (key === 'm') { toggleMinimap(); return; }
      if (key === 'h') setTool('hand');
      else if (key === 'v') setTool('select');
      else if (key === 'p' || key === 'b') setTool('pen');
      else if (key === 'r') setTool('rect');
      else if (key === 'd') setTool('roundRect');
      else if (key === 'o') setTool('ellipse');
      else if (key === 'a') setTool('arrow');
      else if (key === 't') setTool('text');
      else if (key === '0') fitView();
      else if (key === '+' || key === '=') { var s = stageSize(); zoomAt(s.w / 2, s.h / 2, 1.25); }
      else if (key === '-') { var s2 = stageSize(); zoomAt(s2.w / 2, s2.h / 2, 0.8); }
      else if (key === '[') { state.width = clamp(state.width - 1, 1, 30); el.widthRange.value = state.width; updateUI(); }
      else if (key === ']') { state.width = clamp(state.width + 1, 1, 30); el.widthRange.value = state.width; updateUI(); }
    });
    document.addEventListener('keyup', function (e) {
      if (e.code === 'Space' || e.key === ' ') {
        state.spaceDown = false;
        el.stage.classList.remove('space-down');
      }
    });
    window.addEventListener('blur', function () {
      state.spaceDown = false;
      el.stage.classList.remove('space-down');
    });

    window.addEventListener('resize', resizeCanvas);
    if (window.ResizeObserver) new ResizeObserver(resizeCanvas).observe(el.stage);
    window.addEventListener('beforeunload', function () { clearTimeout(state.saveTimer); saveNow(); });
    document.addEventListener('visibilitychange', function () { if (document.hidden) saveNow(); });
  }

  function setTool(tool) {
    if (!TOOL_NAMES[tool]) return;
    if (state.tool !== tool) {
      captureToolSettings(state.tool);          // 保存当前工具的设置
      state.tool = tool;
      state.lastTool = tool;
      applyToolSettings(tool);                  // 恢复目标工具上次的设置
      savePrefs();
      syncSettingInputs();                      // 让各控件显示恢复后的值
    }
    state.hover = null;
    clearSnapGuides();
    el.settingsPopover.classList.remove('open');
    updateUI();
    requestRender();
  }

  // 填充字体下拉框
  function fillFontOptions() {
    el.fontSelect.innerHTML = FONT_OPTIONS.map(function (o) {
      return '<option value="' + esc(o.value) + '">' + esc(o.label) + '</option>';
    }).join('');
  }

  // 把 state 中的工具设置同步到各输入控件
  function syncSettingInputs() {
    el.widthRange.value = state.width;
    el.fontRange.value = state.fontSize;
    el.fontSelect.value = state.fontFamily;
    el.colorPicker.value = state.color;
    Array.prototype.forEach.call(el.colorSwatches.querySelectorAll('.swatch'), function (x) {
      x.classList.toggle('active', x.dataset.color.toLowerCase() === String(state.color).toLowerCase());
    });
    Array.prototype.forEach.call(el.lineStyleGroup.querySelectorAll('button'), function (b) {
      b.classList.toggle('active', b.dataset.line === state.lineStyle);
    });
    el.alphaRange.value = Math.round(state.alpha * 100);
    el.cornerRange.value = state.cornerRadius;
    el.pressureToggle.checked = state.pressureEnabled;
    el.pressureRange.value = Math.round(state.pressureStrength * 100);
    el.snapToggle.checked = state.snapEnabled;
    updateUI();
  }

  /* ============================================================
   * 启动
   * ============================================================ */
  function init() {
    loadStorage();
    loadPrefs();
    wire();
    fillFontOptions();
    // 恢复上次使用的工具及其设置快照
    if (state.lastTool && TOOL_NAMES[state.lastTool]) {
      state.tool = state.lastTool;
      applyToolSettings(state.tool);
    }
    // 首次使用时，把当前默认设置记录为初始快照
    captureToolSettings(state.tool);
    applyTheme(false);
    updateExportBgUI();
    syncSettingInputs();
    loadImages();
    resizeCanvas();
    fitView();
    updateUI();
    syncFullscreenUI();
    renderHistory();
    if (hasContent()) toast('已恢复上次的项目（' + state.doc.images.length + ' 张图片 · ' + state.doc.shapes.length + ' 个标注）');
  }

  init();
})();
