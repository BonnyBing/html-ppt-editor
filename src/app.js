const EDITOR_STYLE_ID = "html-ppt-editor-runtime-style";
const ANIMATION_STYLE_ID = "html-ppt-export-animation-style";
const RESIZE_OVERLAY_ID = "html-ppt-resize-overlay";
const HANDLE_SIZE = 10;
const RESIZE_CURSORS = {
  nw: "nw-resize", n: "n-resize", ne: "ne-resize",
  w: "w-resize",                  e: "e-resize",
  sw: "sw-resize", s: "s-resize", se: "se-resize",
};
const SELECTED_ATTR = "data-editor-selected";
const CURRENT_SLIDE_ATTR = "data-editor-current";
const ANIMATION_CLASSES = [
  "ppt-anim-fade",
  "ppt-anim-rise",
  "ppt-anim-zoom",
  "ppt-anim-wipe",
  "ppt-anim-pulse",
];

const state = {
  doc: null,
  selected: null,
  slides: [],
  currentSlide: 0,
  filename: "html-ppt.html",
  zoom: 1,
  mode: "select",
  dragging: null,
  resizeDrag: null,
  lastClick: null,
  scripts: [],  // original <script> tags stripped before editing, restored on export
};

const els = {
  deckFile: document.querySelector("#deckFile"),
  deckFolder: document.querySelector("#deckFolder"),
  loadSample: document.querySelector("#loadSample"),
  exportDeck: document.querySelector("#exportDeck"),
  refreshSlides: document.querySelector("#refreshSlides"),
  slideList: document.querySelector("#slideList"),
  selectMode: document.querySelector("#selectMode"),
  moveMode: document.querySelector("#moveMode"),
  zoomOut: document.querySelector("#zoomOut"),
  zoomIn: document.querySelector("#zoomIn"),
  zoomLabel: document.querySelector("#zoomLabel"),
  statusText: document.querySelector("#statusText"),
  emptyState: document.querySelector("#emptyState"),
  canvasHost: document.querySelector("#canvasHost"),
  deckFrame: document.querySelector("#deckFrame"),
  clearSelection: document.querySelector("#clearSelection"),
  selectedName: document.querySelector("#selectedName"),
  selectedMeta: document.querySelector("#selectedMeta"),
  textContent: document.querySelector("#textContent"),
  fontSize: document.querySelector("#fontSize"),
  textColor: document.querySelector("#textColor"),
  bgColor: document.querySelector("#bgColor"),
  fontFamily: document.querySelector("#fontFamily"),
  boldBtn: document.querySelector("#boldBtn"),
  italicBtn: document.querySelector("#italicBtn"),
  underlineBtn: document.querySelector("#underlineBtn"),
  alignBtns: [...document.querySelectorAll(".align-btn")],
  posX: document.querySelector("#posX"),
  posY: document.querySelector("#posY"),
  posW: document.querySelector("#posW"),
  posH: document.querySelector("#posH"),
  addText: document.querySelector("#addText"),
  animationPreset: document.querySelector("#animationPreset"),
  animDuration: document.querySelector("#animDuration"),
  animDelay: document.querySelector("#animDelay"),
  animEase: document.querySelector("#animEase"),
  applyAnimation: document.querySelector("#applyAnimation"),
  insertMedia: document.querySelector("#insertMedia"),
  replaceMedia: document.querySelector("#replaceMedia"),
  mediaAlt: document.querySelector("#mediaAlt"),
  duplicateEl: document.querySelector("#duplicateEl"),
  deleteEl: document.querySelector("#deleteEl"),
};

els.deckFile.addEventListener("change", handleFileUpload);
els.deckFolder.addEventListener("change", handleFolderUpload);
els.loadSample.addEventListener("click", () => loadDeck(sampleDeck(), "sample-html-ppt.html"));
els.exportDeck.addEventListener("click", exportDeck);
els.refreshSlides.addEventListener("click", refreshSlides);
els.selectMode.addEventListener("click", () => setMode("select"));
els.moveMode.addEventListener("click", () => setMode("move"));
els.zoomOut.addEventListener("click", () => setZoom(state.zoom - 0.1));
els.zoomIn.addEventListener("click", () => setZoom(state.zoom + 0.1));
els.clearSelection.addEventListener("click", clearSelection);
els.textContent.addEventListener("input", applyTextContent);
els.fontSize.addEventListener("change", () => setStyle("fontSize", pxValue(els.fontSize.value)));
els.textColor.addEventListener("input", () => setStyle("color", els.textColor.value));
els.bgColor.addEventListener("input", () => setStyle("backgroundColor", els.bgColor.value));
els.fontFamily.addEventListener("change", () => setStyle("fontFamily", els.fontFamily.value));
els.boldBtn.addEventListener("click", () => toggleStyle("fontWeight", "700", "400"));
els.italicBtn.addEventListener("click", () => toggleStyle("fontStyle", "italic", "normal"));
els.underlineBtn.addEventListener("click", toggleUnderline);
els.alignBtns.forEach((button) => {
  button.addEventListener("click", () => setStyle("textAlign", button.dataset.align));
});
els.addText.addEventListener("click", addTextBox);
els.applyAnimation.addEventListener("click", applyAnimation);
els.insertMedia.addEventListener("change", (event) => insertMedia(event.target.files[0]));
els.replaceMedia.addEventListener("change", (event) => replaceMedia(event.target.files[0]));
els.mediaAlt.addEventListener("change", updateMediaLabel);
els.duplicateEl.addEventListener("click", duplicateSelected);
els.deleteEl.addEventListener("click", deleteSelected);

[els.posX, els.posY, els.posW, els.posH].forEach((input) => {
  input.addEventListener("change", applyPositionInputs);
});

document.querySelectorAll("[data-nudge]").forEach((button) => {
  button.addEventListener("click", () => {
    const [dx, dy] = button.dataset.nudge.split(",").map(Number);
    nudgeSelected(dx, dy);
  });
});

document.addEventListener("keydown", (event) => {
  if (!state.doc || isTypingInChrome(event.target)) return;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    exportDeck();
  }
  if (event.key === "Backspace" || event.key === "Delete") {
    event.preventDefault();
    deleteSelected();
  }
});

function handleFileUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.addEventListener("load", () => loadDeck(String(reader.result), file.name));
  reader.readAsText(file);
}

function loadDeck(html, filename) {
  state.filename = filename || "html-ppt.html";
  state.selected = null;
  state.doc = null;

  // Strip <script> tags so the original PPT's JS doesn't run inside the editor
  // and pollute the DOM (e.g. create duplicate navigation dots). They are
  // re-injected verbatim on export so the final file is fully functional.
  const { strippedHtml, scripts } = stripScripts(html);
  state.scripts = scripts;

  els.emptyState.classList.add("hidden");
  els.canvasHost.classList.remove("hidden");
  els.deckFrame.srcdoc = strippedHtml;
  setStatus(`已载入 ${state.filename}`);
}

/** Remove all <script> tags from html and return them separately. */
function stripScripts(html) {
  const scripts = [];
  // Match both inline (<script>...</script>) and external (<script src="..."></script>) tags
  const strippedHtml = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (match) => {
    scripts.push(match);
    return "";
  });
  return { strippedHtml, scripts };
}

els.deckFrame.addEventListener("load", () => {
  state.doc = els.deckFrame.contentDocument;
  if (!state.doc) return;
  installEditorRuntime();
  bindFrameEvents();
  refreshSlides();
  showSlide(0);
  setMode(state.mode);
  setZoom(state.zoom);
  // Delay check so images have time to attempt loading
  setTimeout(() => {
    const imgs = [...state.doc.querySelectorAll("img")];
    const broken = imgs.filter((img) => !img.complete || img.naturalWidth === 0);
    if (broken.length > 0) {
      setStatus(`⚠️ 载入完成（${broken.length} 张图片资源缺失，建议下方使用「上传文件夹」重新导入）`);
    } else {
      setStatus("点击画布元素开始编辑");
    }
  }, 600);
});

function installEditorRuntime() {
  const { doc } = state;
  doc.documentElement.classList.add("html-ppt-editor-open");
  doc.body.classList.add("html-ppt-editor-focus");
  removeElement(doc.querySelector(`#${EDITOR_STYLE_ID}`));

  const style = doc.createElement("style");
  style.id = EDITOR_STYLE_ID;
  style.textContent = `
    html.html-ppt-editor-open * { box-sizing: border-box; }
    body.html-ppt-editor-focus .slide:not([${CURRENT_SLIDE_ATTR}="true"]) {
      opacity: 0 !important;
      visibility: hidden !important;
      pointer-events: none !important;
    }
    body.html-ppt-editor-focus .slide[${CURRENT_SLIDE_ATTR}="true"] {
      opacity: 1 !important;
      visibility: visible !important;
      pointer-events: auto !important;
    }
    [${SELECTED_ATTR}="true"] {
      outline: 3px solid #70e0c8 !important;
      outline-offset: 4px !important;
      box-shadow: 0 0 0 1px rgba(0,0,0,.4), 0 0 0 7px rgba(112,224,200,.22) !important;
    }
    [contenteditable="true"] {
      cursor: text !important;
    }
    body.editor-move-mode [${SELECTED_ATTR}="true"],
    body.editor-move-mode [${SELECTED_ATTR}="true"] * {
      cursor: move !important;
    }
    #${RESIZE_OVERLAY_ID} {
      position: fixed; inset: 0;
      pointer-events: none;
      z-index: 99999;
    }
    #${RESIZE_OVERLAY_ID} [data-rh] {
      position: absolute;
      width: ${HANDLE_SIZE}px; height: ${HANDLE_SIZE}px;
      background: #fff;
      border: 2px solid #70e0c8;
      border-radius: 2px;
      pointer-events: auto;
      box-shadow: 0 1px 4px rgba(0,0,0,.45);
      transform: translate(-50%, -50%);
      transition: background 0.12s;
    }
    #${RESIZE_OVERLAY_ID} [data-rh]:hover {
      background: #70e0c8;
    }
  `;
  doc.head.appendChild(style);
  ensureAnimationStyle();
}

function bindFrameEvents() {
  const { doc } = state;
  doc.addEventListener("click", handleFrameClick, true);
  doc.addEventListener("input", () => syncInspector(), true);
  doc.addEventListener("mousedown", handleMouseDown, true);
  doc.addEventListener("mousemove", handleMouseMove, true);
  doc.addEventListener("mouseup", handleMouseUp, true);
  doc.addEventListener("keydown", (event) => {
    if (event.key === "Escape") clearSelection();
  });
}

function handleMouseDown(event) {
  // Track click position relative to the current slide for media insertion
  const slide = state.slides?.[state.currentSlide] || state.doc?.body;
  if (slide && !event.target.closest("[data-rh]")) {
    const slideRect = slide.getBoundingClientRect();
    state.lastClick = {
      x: event.clientX - slideRect.left,
      y: event.clientY - slideRect.top,
    };
  }
  const resizeHandle = event.target.closest("[data-rh]");
  if (resizeHandle && state.selected) {
    startResize(event, resizeHandle.dataset.rh);
    return;
  }
  startDrag(event);
}

function handleMouseMove(event) {
  if (state.resizeDrag) {
    resizeMove(event);
  } else {
    dragMove(event);
  }
}

function handleMouseUp() {
  if (state.resizeDrag) {
    endResize();
  } else {
    endDrag();
  }
}

function handleFrameClick(event) {
  if (!state.doc) return;
  const target = event.target.closest("img, video, h1, h2, h3, h4, h5, h6, p, li, span, button, a, div, section");
  if (!target || target === state.doc.body || target === state.doc.documentElement) return;
  event.preventDefault();
  event.stopPropagation();
  selectElement(target);
}

function refreshSlides() {
  if (!state.doc) return;
  state.slides = [...state.doc.querySelectorAll(".slide")];
  if (state.slides.length === 0) {
    state.slides = [state.doc.body];
  }
  state.currentSlide = clamp(state.currentSlide, 0, state.slides.length - 1);
  renderSlideList();
  showSlide(state.currentSlide);
}

function renderSlideList() {
  els.slideList.innerHTML = "";
  state.slides.forEach((slide, index) => {
    const button = document.createElement("button");
    button.className = `slide-item${index === state.currentSlide ? " active" : ""}`;
    button.type = "button";
    const label = slide.getAttribute("data-label") || slide.querySelector("h1,h2,h3")?.textContent?.trim() || `Slide ${index + 1}`;
    button.innerHTML = `<div class="slide-thumb">${String(index + 1).padStart(2, "0")}</div><span>${escapeHtml(label).slice(0, 64)}</span>`;
    button.addEventListener("click", () => showSlide(index));
    els.slideList.appendChild(button);
  });
}

function showSlide(index) {
  if (!state.doc || state.slides.length === 0) return;
  state.currentSlide = clamp(index, 0, state.slides.length - 1);
  state.slides.forEach((slide, idx) => {
    if (idx === state.currentSlide) {
      slide.setAttribute(CURRENT_SLIDE_ATTR, "true");
    } else {
      slide.removeAttribute(CURRENT_SLIDE_ATTR);
    }
    slide.classList.toggle("active", idx === state.currentSlide);
  });
  state.slides[state.currentSlide]?.scrollIntoView({ block: "center", inline: "center" });
  renderSlideList();
}

function selectElement(element) {
  if (state.selected === element) {
    syncInspector();
    return;
  }
  clearSelection(false);
  state.selected = element;
  element.setAttribute(SELECTED_ATTR, "true");
  if (isTextual(element) && state.mode === "select") {
    element.setAttribute("contenteditable", "true");
  }
  const slideIndex = state.slides.findIndex((slide) => slide.contains(element) || slide === element);
  if (slideIndex >= 0 && slideIndex !== state.currentSlide) showSlide(slideIndex);
  showResizeHandles(element);
  syncInspector();
}

function clearSelection(update = true) {
  hideResizeHandles();
  if (state.selected) {
    state.selected.removeAttribute(SELECTED_ATTR);
    state.selected.removeAttribute("contenteditable");
  }
  state.selected = null;
  if (update) syncInspector();
}

function syncInspector() {
  const selected = state.selected;
  setInspectorDisabled(!selected);
  if (!selected) {
    els.selectedName.textContent = "未选择";
    els.selectedMeta.textContent = "在画布中点击文字、图片、视频或形状";
    els.textContent.value = "";
    return;
  }

  const computed = state.doc.defaultView.getComputedStyle(selected);
  const tag = selected.tagName.toLowerCase();
  els.selectedName.textContent = describeElement(selected);
  els.selectedMeta.textContent = `${tag}${selected.className ? ` · ${String(selected.className).slice(0, 48)}` : ""}`;
  els.textContent.value = isMedia(selected) ? "" : selected.innerText || selected.textContent || "";
  els.fontSize.value = parseFloat(computed.fontSize) || "";
  els.textColor.value = rgbToHex(computed.color) || "#f0f2e8";
  els.bgColor.value = rgbToHex(computed.backgroundColor) || "#000000";
  els.fontFamily.value = computed.fontFamily || "";
  els.boldBtn.classList.toggle("active", Number(computed.fontWeight) >= 600 || computed.fontWeight === "bold");
  els.italicBtn.classList.toggle("active", computed.fontStyle === "italic");
  els.underlineBtn.classList.toggle("active", computed.textDecorationLine.includes("underline"));
  els.mediaAlt.value = selected.getAttribute("alt") || selected.getAttribute("title") || "";
  updatePositionInputs();
  positionResizeHandles(selected);
}

function setInspectorDisabled(disabled) {
  [
    els.textContent,
    els.fontSize,
    els.textColor,
    els.bgColor,
    els.fontFamily,
    els.boldBtn,
    els.italicBtn,
    els.underlineBtn,
    els.posX,
    els.posY,
    els.posW,
    els.posH,
    els.animationPreset,
    els.animDuration,
    els.animDelay,
    els.animEase,
    els.applyAnimation,
    els.replaceMedia,
    els.mediaAlt,
    els.duplicateEl,
    els.deleteEl,
  ].forEach((control) => {
    control.disabled = disabled;
  });
  els.alignBtns.forEach((button) => {
    button.disabled = disabled;
  });
}

function applyTextContent() {
  if (!state.selected || isMedia(state.selected)) return;
  state.selected.innerText = els.textContent.value;
}

function setStyle(property, value) {
  if (!state.selected || value === undefined || value === null || value === "") return;
  state.selected.style[property] = value;
  syncInspector();
}

function toggleStyle(property, enabledValue, disabledValue) {
  if (!state.selected) return;
  const current = state.selected.style[property] || state.doc.defaultView.getComputedStyle(state.selected)[property];
  state.selected.style[property] = current === enabledValue || current === "bold" ? disabledValue : enabledValue;
  syncInspector();
}

function toggleUnderline() {
  if (!state.selected) return;
  const current = state.doc.defaultView.getComputedStyle(state.selected).textDecorationLine;
  state.selected.style.textDecoration = current.includes("underline") ? "none" : "underline";
  syncInspector();
}

function updatePositionInputs() {
  if (!state.selected) return;
  const rect = relativeRect(state.selected);
  els.posX.value = Math.round(rect.x);
  els.posY.value = Math.round(rect.y);
  els.posW.value = Math.round(rect.width);
  els.posH.value = Math.round(rect.height);
}

function applyPositionInputs() {
  if (!state.selected) return;
  makePositionable(state.selected);
  state.selected.style.left = pxValue(els.posX.value);
  state.selected.style.top = pxValue(els.posY.value);
  state.selected.style.width = pxValue(els.posW.value);
  state.selected.style.height = pxValue(els.posH.value);
  syncInspector();
}

function nudgeSelected(dx, dy) {
  if (!state.selected) return;
  makePositionable(state.selected);
  const rect = relativeRect(state.selected);
  state.selected.style.left = `${Math.round(rect.x + dx)}px`;
  state.selected.style.top = `${Math.round(rect.y + dy)}px`;
  syncInspector();
}

function makePositionable(element) {
  const computed = state.doc.defaultView.getComputedStyle(element);
  const parent = element.offsetParent || element.parentElement;
  const rect = relativeRect(element);
  if (parent) {
    const parentComputed = state.doc.defaultView.getComputedStyle(parent);
    if (parentComputed.position === "static") {
      parent.style.position = "relative";
    }
  }
  if (computed.position === "static") {
    element.style.position = "absolute";
    element.style.left = `${Math.round(rect.x)}px`;
    element.style.top = `${Math.round(rect.y)}px`;
    element.style.width = `${Math.round(rect.width)}px`;
    element.style.height = `${Math.round(rect.height)}px`;
    element.style.margin = "0";
    element.style.zIndex = element.style.zIndex || "10";
  }
}

/** Returns element's CSS position relative to its offsetParent in layout px (unaffected by zoom). */
function relativeRect(element) {
  return {
    x: element.offsetLeft,
    y: element.offsetTop,
    width: element.offsetWidth,
    height: element.offsetHeight,
  };
}

function startDrag(event) {
  if (state.mode !== "move" || !state.selected) return;
  if (!state.selected.contains(event.target)) return;
  event.preventDefault();
  event.stopPropagation();
  makePositionable(state.selected);
  state.dragging = {
    startX: event.clientX,
    startY: event.clientY,
    left: state.selected.offsetLeft,
    top:  state.selected.offsetTop,
  };
}

function dragMove(event) {
  if (!state.dragging || !state.selected) return;
  event.preventDefault();
  // event.clientX/Y is in iframe layout coordinates.
  // The iframe is scaled by state.zoom via CSS transform,
  // but mouse events inside the iframe are already in CSS layout space
  // (the iframe's own coordinate system), so NO zoom division is needed here.
  const dx = event.clientX - state.dragging.startX;
  const dy = event.clientY - state.dragging.startY;
  state.selected.style.left = `${Math.round(state.dragging.left + dx)}px`;
  state.selected.style.top  = `${Math.round(state.dragging.top  + dy)}px`;
  updatePositionInputs();
  positionResizeHandles(state.selected);
}

function endDrag() {
  state.dragging = null;
}

function addTextBox() {
  if (!state.doc) return;
  const slide = state.slides[state.currentSlide] || state.doc.body;
  const box = state.doc.createElement("div");
  box.className = "ppt-editable-text";
  box.textContent = "双击或在右侧输入文字";
  box.style.cssText = [
    "position:absolute",
    "left:120px",
    "top:120px",
    "width:520px",
    "min-height:72px",
    "padding:18px 22px",
    "font-size:44px",
    "line-height:1.12",
    "font-weight:700",
    "color:#111111",
    "background:rgba(255,255,255,.86)",
    "z-index:20",
  ].join(";");
  ensurePositionedContainer(slide);
  slide.appendChild(box);
  selectElement(box);
  setStatus("已添加文字框");
}

function duplicateSelected() {
  if (!state.selected) return;
  const clone = state.selected.cloneNode(true);
  clone.removeAttribute(SELECTED_ATTR);
  clone.removeAttribute("contenteditable");
  state.selected.after(clone);
  makePositionable(clone);
  const rect = relativeRect(state.selected);
  clone.style.left = `${Math.round(rect.x + 28)}px`;
  clone.style.top = `${Math.round(rect.y + 28)}px`;
  selectElement(clone);
}

function deleteSelected() {
  if (!state.selected) return;
  const deleted = state.selected;
  clearSelection();
  deleted.remove();
  refreshSlides();
}

function applyAnimation() {
  if (!state.selected) return;
  ensureAnimationStyle();
  ANIMATION_CLASSES.forEach((className) => state.selected.classList.remove(className));
  const preset = els.animationPreset.value;
  if (!preset) {
    state.selected.style.animation = "";
    state.selected.removeAttribute("data-ppt-animation");
    return;
  }
  state.selected.classList.add(preset);
  state.selected.setAttribute("data-ppt-animation", preset);
  state.selected.style.animationDuration = `${Number(els.animDuration.value) || 0.8}s`;
  state.selected.style.animationDelay = `${Number(els.animDelay.value) || 0}s`;
  state.selected.style.animationTimingFunction = els.animEase.value;
  state.selected.style.animationFillMode = "both";
  setStatus("已应用动画");
}

function ensureAnimationStyle() {
  if (!state.doc || state.doc.querySelector(`#${ANIMATION_STYLE_ID}`)) return;
  const style = state.doc.createElement("style");
  style.id = ANIMATION_STYLE_ID;
  style.textContent = `
    @keyframes pptEditorFade { from { opacity: 0; } to { opacity: 1; } }
    @keyframes pptEditorRise { from { opacity: 0; transform: translateY(38px); } to { opacity: 1; transform: translateY(0); } }
    @keyframes pptEditorZoom { from { opacity: 0; transform: scale(.88); } to { opacity: 1; transform: scale(1); } }
    @keyframes pptEditorWipe { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
    @keyframes pptEditorPulse { 0% { transform: scale(1); } 45% { transform: scale(1.045); } 100% { transform: scale(1); } }
    .ppt-anim-fade { animation-name: pptEditorFade; }
    .ppt-anim-rise { animation-name: pptEditorRise; }
    .ppt-anim-zoom { animation-name: pptEditorZoom; }
    .ppt-anim-wipe { animation-name: pptEditorWipe; }
    .ppt-anim-pulse { animation-name: pptEditorPulse; }
  `;
  state.doc.head.appendChild(style);
}

function insertMedia(file) {
  if (!file || !state.doc) return;
  readFileAsDataUrl(file).then((src) => {
    const slide = state.slides[state.currentSlide] || state.doc.body;
    ensurePositionedContainer(slide); // ensure position:relative BEFORE measuring rects

    const isVideo = file.type.startsWith("video/");
    const media = state.doc.createElement(isVideo ? "video" : "img");
    media.src = src;
    if (isVideo) { media.controls = true; media.muted = true; }
    else { media.alt = file.name; }

    const slideRect = slide.getBoundingClientRect();
    let left, top, w, h;

    if (state.selected && state.selected !== slide && state.selected !== state.doc.body) {
      // Place image exactly over the selected element
      const selRect = state.selected.getBoundingClientRect();
      left = Math.round(selRect.left - slideRect.left);
      top  = Math.round(selRect.top  - slideRect.top);
      w    = Math.round(Math.max(40, selRect.width));
      h    = Math.round(Math.max(40, selRect.height));
    } else {
      // No selection: center a reasonably-sized image in the slide
      w    = Math.min(640, Math.max(200, Math.round(slideRect.width  * 0.5)));
      h    = Math.min(360, Math.max(150, Math.round(slideRect.height * 0.45)));
      left = Math.max(0, Math.round((slideRect.width  - w) / 2));
      top  = Math.max(0, Math.round((slideRect.height - h) / 2));
    }

    media.style.cssText = [
      "position:absolute",
      `left:${left}px`, `top:${top}px`,
      `width:${w}px`,   `height:${h}px`,
      "object-fit:cover", "z-index:18",
    ].join(";");

    slide.appendChild(media);
    selectElement(media);
    els.insertMedia.value = "";
    setStatus(`已插入 ${isVideo ? "视频" : "图片"}（已覆盖到选中元素位置）`);
  });
}

function replaceMedia(file) {
  if (!file || !state.selected || !isMedia(state.selected)) return;
  readFileAsDataUrl(file).then((src) => {
    if ((file.type.startsWith("video/") && state.selected.tagName !== "VIDEO") || (file.type.startsWith("image/") && state.selected.tagName !== "IMG")) {
      const replacement = createMediaElement(file, src);
      replacement.style.cssText = state.selected.style.cssText;
      state.selected.replaceWith(replacement);
      selectElement(replacement);
    } else {
      state.selected.setAttribute("src", src);
    }
    els.replaceMedia.value = "";
    setStatus("已替换媒体");
  });
}

function createMediaElement(file, src) {
  // Creates a bare media element (no positioning) — used by replaceMedia
  const isVideo = file.type.startsWith("video/");
  const media = state.doc.createElement(isVideo ? "video" : "img");
  media.src = src;
  if (isVideo) { media.controls = true; media.muted = true; }
  else { media.alt = file.name; }
  return media;
}

function updateMediaLabel() {
  if (!state.selected || !isMedia(state.selected)) return;
  if (state.selected.tagName === "IMG") {
    state.selected.alt = els.mediaAlt.value;
  } else {
    state.selected.title = els.mediaAlt.value;
  }
}

function exportDeck() {
  if (!state.doc) return;
  const clone = state.doc.documentElement.cloneNode(true);
  cleanupForExport(clone);

  let outerHtml = clone.outerHTML;

  // Re-inject the original <script> tags that were stripped on load.
  // Place them just before </body> (safe default position).
  if (state.scripts.length) {
    const scriptBlock = state.scripts.join("\n");
    if (/\/body>/i.test(outerHtml)) {
      outerHtml = outerHtml.replace(/<\/body>/i, `${scriptBlock}\n</body>`);
    } else {
      outerHtml += scriptBlock;
    }
  }

  const html = `<!doctype html>\n${outerHtml}`;
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = exportName(state.filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  setStatus(`已导出 ${link.download}`);
}

function cleanupForExport(root) {
  removeElement(root.querySelector(`#${EDITOR_STYLE_ID}`));
  removeElement(root.querySelector(`#${RESIZE_OVERLAY_ID}`));
  root.classList.remove("html-ppt-editor-open");
  root.querySelectorAll(`.${"html-ppt-editor-focus"}, .editor-move-mode`).forEach((el) => {
    el.classList.remove("html-ppt-editor-focus", "editor-move-mode");
  });
  root.querySelectorAll(`[${SELECTED_ATTR}], [${CURRENT_SLIDE_ATTR}], [contenteditable]`).forEach((el) => {
    el.removeAttribute(SELECTED_ATTR);
    el.removeAttribute(CURRENT_SLIDE_ATTR);
    el.removeAttribute("contenteditable");
  });
}

function setMode(mode) {
  state.mode = mode;
  els.selectMode.classList.toggle("active", mode === "select");
  els.moveMode.classList.toggle("active", mode === "move");
  if (state.doc?.body) {
    state.doc.body.classList.toggle("editor-move-mode", mode === "move");
  }
  if (state.selected) {
    if (mode === "move") state.selected.removeAttribute("contenteditable");
    if (mode === "select" && isTextual(state.selected)) state.selected.setAttribute("contenteditable", "true");
  }
}

function setZoom(value) {
  state.zoom = clamp(Number(value) || 1, 0.4, 1.6);
  els.deckFrame.style.transform = `scale(${state.zoom})`;
  els.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
}

function ensurePositionedContainer(element) {
  const computed = state.doc.defaultView.getComputedStyle(element);
  if (computed.position === "static") {
    element.style.position = "relative";
  }
}

function describeElement(element) {
  if (element.tagName === "IMG") return "图片";
  if (element.tagName === "VIDEO") return "视频";
  const text = (element.innerText || element.textContent || "").trim();
  if (text) return text.slice(0, 36);
  return element.tagName.toLowerCase();
}

function isTextual(element) {
  if (!element || isMedia(element)) return false;
  return ["H1", "H2", "H3", "H4", "H5", "H6", "P", "LI", "SPAN", "DIV", "A", "BUTTON"].includes(element.tagName);
}

function isMedia(element) {
  return element && ["IMG", "VIDEO"].includes(element.tagName);
}

function isTypingInChrome(target) {
  return target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

function setStatus(message) {
  els.statusText.textContent = message;
}

function pxValue(value) {
  const number = Number(value);
  return Number.isFinite(number) ? `${number}px` : "";
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function rgbToHex(value) {
  if (!value || value === "transparent" || value === "rgba(0, 0, 0, 0)") return "";
  const match = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) return "";
  return `#${[match[1], match[2], match[3]]
    .map((part) => Number(part).toString(16).padStart(2, "0"))
    .join("")}`;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result)));
    reader.addEventListener("error", reject);
    reader.readAsDataURL(file);
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[char]);
}

function removeElement(element) {
  if (element?.parentNode) element.parentNode.removeChild(element);
}

function exportName(filename) {
  const base = filename.replace(/\.(html?|HTML?)$/, "");
  return `${base || "html-ppt"}-edited.html`;
}

// ─── Resize Handles ──────────────────────────────────────────────────────────

function showResizeHandles(element) {
  if (!state.doc || !element) return;
  hideResizeHandles();
  const overlay = state.doc.createElement("div");
  overlay.id = RESIZE_OVERLAY_ID;
  Object.keys(RESIZE_CURSORS).forEach((dir) => {
    const handle = state.doc.createElement("div");
    handle.dataset.rh = dir;
    handle.style.cursor = RESIZE_CURSORS[dir];
    overlay.appendChild(handle);
  });
  state.doc.body.appendChild(overlay);
  positionResizeHandles(element);
}

function positionResizeHandles(element) {
  if (!state.doc || !element) return;
  const overlay = state.doc.querySelector(`#${RESIZE_OVERLAY_ID}`);
  if (!overlay) return;
  const rect = element.getBoundingClientRect();
  const positions = {
    nw: [rect.left, rect.top],
    n: [rect.left + rect.width / 2, rect.top],
    ne: [rect.right, rect.top],
    w: [rect.left, rect.top + rect.height / 2],
    e: [rect.right, rect.top + rect.height / 2],
    sw: [rect.left, rect.bottom],
    s: [rect.left + rect.width / 2, rect.bottom],
    se: [rect.right, rect.bottom],
  };
  overlay.querySelectorAll("[data-rh]").forEach((handle) => {
    const [x, y] = positions[handle.dataset.rh];
    handle.style.left = `${x}px`;
    handle.style.top = `${y}px`;
  });
}

function hideResizeHandles() {
  if (!state.doc) return;
  const existing = state.doc.querySelector(`#${RESIZE_OVERLAY_ID}`);
  if (existing) existing.remove();
}

function startResize(event, direction) {
  if (!state.selected) return;
  event.preventDefault();
  event.stopPropagation();
  makePositionable(state.selected);
  state.resizeDrag = {
    direction,
    startX: event.clientX,
    startY: event.clientY,
    origX: state.selected.offsetLeft,
    origY: state.selected.offsetTop,
    origW: state.selected.offsetWidth,
    origH: state.selected.offsetHeight,
  };
}

function resizeMove(event) {
  if (!state.resizeDrag || !state.selected) return;
  event.preventDefault();
  const dx = event.clientX - state.resizeDrag.startX;
  const dy = event.clientY - state.resizeDrag.startY;
  const { direction, origX, origY, origW, origH } = state.resizeDrag;
  let newX = origX, newY = origY, newW = origW, newH = origH;
  if (direction.includes("e")) newW = Math.max(20, origW + dx);
  if (direction.includes("s")) newH = Math.max(20, origH + dy);
  if (direction.includes("w")) { newW = Math.max(20, origW - dx); newX = origX + origW - newW; }
  if (direction.includes("n")) { newH = Math.max(20, origH - dy); newY = origY + origH - newH; }
  state.selected.style.left   = `${Math.round(newX)}px`;
  state.selected.style.top    = `${Math.round(newY)}px`;
  state.selected.style.width  = `${Math.round(newW)}px`;
  state.selected.style.height = `${Math.round(newH)}px`;
  updatePositionInputs();
  positionResizeHandles(state.selected);
}

function endResize() {
  state.resizeDrag = null;
  syncInspector();
}

// ─── Folder Upload & Asset Inlining ────────────────────────────────────────────────────

async function handleFolderUpload(event) {
  const files = [...event.target.files];
  if (!files.length) return;

  // Find the main HTML file (prefer index.html, then any .html)
  const htmlFile =
    files.find((f) => f.name.toLowerCase() === "index.html") ||
    files.find((f) => /\.html?$/i.test(f.name));

  if (!htmlFile) {
    setStatus("文件夹中未找到 HTML 文件");
    return;
  }

  setStatus("正在处理资源文件...");

  // Build asset map: various path forms → dataURL
  const assetMap = new Map();
  const assetFiles = files.filter((f) =>
    /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico|mp4|webm|ogg|mov|avi|mkv|woff2?|ttf|otf|eot)$/i.test(f.name)
  );

  await Promise.all(
    assetFiles.map(async (file) => {
      try {
        const dataUrl = await readFileAsDataUrl(file);
        // Strip top-level folder name from webkitRelativePath
        const parts = file.webkitRelativePath.split("/");
        parts.shift();
        const relPath = parts.join("/");
        assetMap.set(relPath, dataUrl);          // images/bg.jpg
        assetMap.set("./" + relPath, dataUrl);   // ./images/bg.jpg
        assetMap.set("../" + relPath, dataUrl);  // ../images/bg.jpg (from css subdirs)
        assetMap.set(file.name, dataUrl);        // bg.jpg (filename only)
      } catch (e) {
        console.warn("[folder-upload] failed to read", file.name, e);
      }
    })
  );

  // Read HTML text
  const html = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result)));
    reader.addEventListener("error", reject);
    reader.readAsText(htmlFile);
  });

  const rewritten = inlineAssets(html, assetMap);
  loadDeck(rewritten, htmlFile.name);
  els.deckFolder.value = "";
}

/** Replace relative src/url() references with inline data URLs.
 *  Pure string regex — does NOT touch the HTML structure.
 */
function inlineAssets(html, assetMap) {
  if (!assetMap.size) return html;

  // 1. Replace src="..." in <img>, <video>, <source>, <audio> tags
  //    Use [^] to match across newlines (unlike . which doesn't)
  html = html.replace(
    /<(img|video|source|audio)(\s[^]*?)?\bsrc=(["'])([^"']+)\3/gi,
    (match, tag, attrs, q, src) => {
      const resolved = resolveAssetUrl(assetMap, src);
      if (!resolved) return match;
      return `<${tag}${attrs || ""} src=${q}${resolved}${q}`;
    }
  );

  // 2. Replace url("...") / url('...') / url(...) in style blocks and attributes
  html = html.replace(
    /url\(("([^"]*)"|'([^']*)'|([^)\s"']+))\)/g,
    (match, _, dq, sq, unq) => {
      const url = dq ?? sq ?? unq;
      const resolved = resolveAssetUrl(assetMap, url);
      return resolved ? `url('${resolved}')` : match;
    }
  );

  return html;
}

/** Try to resolve a relative URL against the asset map. Returns dataURL or null. */
function resolveAssetUrl(assetMap, src) {
  if (!src) return null;
  if (src.startsWith("data:") || src.startsWith("http://") || src.startsWith("https://") || src.startsWith("//")) return null;
  if (assetMap.has(src)) return assetMap.get(src);
  const normalized = src.replace(/^\.\//,"");
  if (assetMap.has(normalized)) return assetMap.get(normalized);
  const filename = src.split("/").pop();
  if (assetMap.has(filename)) return assetMap.get(filename);
  return null;
}

function sampleDeck() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Sample HTML PPT</title>
<style>
  html, body { margin: 0; height: 100%; background: #151515; font-family: Georgia, "Times New Roman", serif; }
  .deck { position: relative; width: 1280px; height: 720px; margin: 0 auto; overflow: hidden; background: #f4f0df; }
  .slide { position: absolute; inset: 0; padding: 72px; background: #f4f0df; color: #172019; }
  .slide + .slide { opacity: 0; visibility: hidden; }
  h1 { margin: 0; max-width: 760px; font-size: 82px; line-height: .95; }
  p { max-width: 560px; font-size: 24px; line-height: 1.45; }
  .tag { position: absolute; right: 72px; top: 72px; padding: 10px 14px; background: #d7ff4f; font: 700 15px Arial, sans-serif; }
  .shape { position: absolute; right: 120px; bottom: 120px; width: 220px; height: 220px; background: #70e0c8; border-radius: 50%; }
  .second { background: #172019; color: #f4f0df; }
  .second .tag { background: #70e0c8; color: #172019; }
</style>
</head>
<body>
<main class="deck">
  <section class="slide active">
    <span class="tag">HTML PPT</span>
    <h1>可编辑的网页演示稿</h1>
    <p>选择任意文字、形状或媒体，在右侧修改样式、位置和动画。</p>
    <div class="shape"></div>
  </section>
  <section class="slide second">
    <span class="tag">Slide 02</span>
    <h1>导出后仍是 HTML</h1>
    <p>适合继续用浏览器播放、发给别人、或交给 frontend-slides 再加工。</p>
  </section>
</main>
</body>
</html>`;
}
