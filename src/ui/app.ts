import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";

type StudioTab = "image" | "cutout" | "video";

interface OptimizeStructured {
  inputPath: string;
  outputPath: string;
  format: "webp" | "avif" | "jpeg" | "png";
  width: number;
  height: number;
  beforeBytes: number;
  afterBytes: number;
  savedBytes: number;
  savedPercent: number;
  durationMs: number;
}

interface CutoutStructured {
  inputPath: string;
  outputPath: string;
  engine: "general" | "studio" | "portrait";
  modelId: string;
  fromCache: boolean;
  format: "png" | "webp";
  width: number;
  height: number;
  beforeBytes: number;
  afterBytes: number;
  durationMs: number;
}

interface VideoStructured {
  inputPath: string;
  outputPath: string;
  format: "mp4" | "webm";
  mode: "quality" | "target-size" | "bitrate";
  width: number;
  height: number;
  durationSec: number;
  stripAudio: boolean;
  beforeBytes: number;
  afterBytes: number;
  savedBytes: number;
  savedPercent: number;
  durationMs: number;
}

interface StudioLaunchStructured {
  kind: "studio";
  inputPath?: string;
  tab?: StudioTab;
}

type AnyStructured =
  | OptimizeStructured
  | CutoutStructured
  | VideoStructured
  | StudioLaunchStructured;

const app = new App({ name: "forthweb-studio", version: "0.1.2" }, {});

let activeTab: StudioTab = "image";
let isStudioLaunch = false;
let currentInputPath = "";
let currentOutputPath = "";
let lastToolArgs: Record<string, unknown> = {};
let selectedBackdrop = "transparent";
let isBusy = false;

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

const els = {
  modeBadge: byId<HTMLSpanElement>("mode-badge"),
  statsBar: byId<HTMLDivElement>("stats-bar"),
  statDims: byId<HTMLSpanElement>("stat-dims"),
  statBytes: byId<HTMLSpanElement>("stat-bytes"),
  statSaved: byId<HTMLSpanElement>("stat-saved"),
  studioTabs: byId<HTMLDivElement>("studio-tabs"),
  emptyStage: byId<HTMLDivElement>("empty-stage"),
  emptyTitle: byId<HTMLElement>("empty-title"),
  emptySubtitle: byId<HTMLElement>("empty-subtitle"),
  compareStage: byId<HTMLDivElement>("compare-stage"),
  beforeImg: byId<HTMLImageElement>("before-img"),
  afterImg: byId<HTMLImageElement>("after-img"),
  labelBefore: byId<HTMLSpanElement>("label-before"),
  labelAfter: byId<HTMLSpanElement>("label-after"),
  videoStage: byId<HTMLDivElement>("video-stage"),
  vidBarBefore: byId<HTMLDivElement>("vid-bar-before"),
  vidBarAfter: byId<HTMLDivElement>("vid-bar-after"),
  vidBytesBefore: byId<HTMLSpanElement>("vid-bytes-before"),
  vidBytesAfter: byId<HTMLSpanElement>("vid-bytes-after"),
  vidChips: byId<HTMLDivElement>("vid-chips"),
  pathRow: byId<HTMLDivElement>("path-row"),
  studioInputPath: byId<HTMLInputElement>("studio-input-path"),
  imageControls: byId<HTMLDivElement>("image-controls"),
  imgFormat: byId<HTMLSelectElement>("img-format"),
  imgQuality: byId<HTMLInputElement>("img-quality"),
  imgQualityVal: byId<HTMLSpanElement>("img-quality-val"),
  imgMaxWidth: byId<HTMLInputElement>("img-max-width"),
  imgRunBtn: byId<HTMLButtonElement>("img-run-btn"),
  cutoutControls: byId<HTMLDivElement>("cutout-controls"),
  cutoutEngine: byId<HTMLSelectElement>("cutout-engine"),
  cutoutTrim: byId<HTMLInputElement>("cutout-trim"),
  cutoutFeather: byId<HTMLInputElement>("cutout-feather"),
  cutoutRunBtn: byId<HTMLButtonElement>("cutout-run-btn"),
  videoControls: byId<HTMLDivElement>("video-controls"),
  vidFormat: byId<HTMLSelectElement>("vid-format"),
  vidMode: byId<HTMLSelectElement>("vid-mode"),
  vidQualityWrap: byId<HTMLLabelElement>("vid-quality-wrap"),
  vidQuality: byId<HTMLInputElement>("vid-quality"),
  vidTargetWrap: byId<HTMLLabelElement>("vid-target-wrap"),
  vidTargetMb: byId<HTMLInputElement>("vid-target-mb"),
  vidMaxDim: byId<HTMLInputElement>("vid-max-dim"),
  vidStripAudio: byId<HTMLInputElement>("vid-strip-audio"),
  vidRunBtn: byId<HTMLButtonElement>("vid-run-btn"),
  statusMsg: byId<HTMLSpanElement>("status-msg"),
  statusTime: byId<HTMLSpanElement>("status-time"),
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function setStatus(message: string, isError = false, durationText = ""): void {
  els.statusMsg.textContent = message;
  els.statusMsg.classList.toggle("status-error", isError);
  els.statusTime.textContent = durationText;
}

function setBusy(busy: boolean): void {
  isBusy = busy;
  els.imgRunBtn.disabled = busy;
  els.cutoutRunBtn.disabled = busy;
  els.vidRunBtn.disabled = busy;
}

function showActiveTabControls(tab: StudioTab): void {
  activeTab = tab;
  els.imageControls.classList.toggle("hidden", tab !== "image");
  els.cutoutControls.classList.toggle("hidden", tab !== "cutout");
  els.videoControls.classList.toggle("hidden", tab !== "video");

  const buttons = els.studioTabs.querySelectorAll<HTMLButtonElement>(".tab-btn");
  buttons.forEach((btn) => {
    btn.setAttribute("aria-selected", btn.dataset.tab === tab ? "true" : "false");
  });

  const actionLabel = isStudioLaunch ? "Run" : undefined;
  els.imgRunBtn.textContent = actionLabel ?? "Re-optimize";
  els.cutoutRunBtn.textContent = actionLabel ?? "Re-run Cutout";
  els.vidRunBtn.textContent = actionLabel ?? "Re-encode";
}

function applyCompareBackdrop(bg: string): void {
  selectedBackdrop = bg;
  const swatches = els.cutoutControls.querySelectorAll<HTMLButtonElement>(".swatch");
  swatches.forEach((sw) => {
    sw.setAttribute("aria-pressed", sw.dataset.bg === bg ? "true" : "false");
  });

  if (bg === "transparent") {
    els.compareStage.classList.add("bg-checker");
    els.compareStage.style.backgroundColor = "";
  } else {
    els.compareStage.classList.remove("bg-checker");
    els.compareStage.style.backgroundColor = bg;
  }
}

async function fetchPreviewDataUrl(filePath: string): Promise<string | null> {
  try {
    const res = await app.callServerTool({
      name: "_forthweb_preview",
      arguments: { path: filePath, maxWidth: 720 },
    });
    if (res.isError) return null;
    const sc = res.structuredContent as { dataUrl?: unknown } | undefined;
    return typeof sc?.dataUrl === "string" ? sc.dataUrl : null;
  } catch {
    return null;
  }
}

async function loadBeforeAfterPreviews(
  beforePath: string,
  afterPath: string,
): Promise<void> {
  const [beforeUrl, afterUrl] = await Promise.all([
    fetchPreviewDataUrl(beforePath),
    fetchPreviewDataUrl(afterPath),
  ]);

  if (beforeUrl) {
    els.beforeImg.src = beforeUrl;
  }
  if (afterUrl) {
    els.afterImg.src = afterUrl;
  }
}

function renderOptimizeResult(data: OptimizeStructured): void {
  isStudioLaunch = false;
  currentInputPath = data.inputPath;
  currentOutputPath = data.outputPath;

  els.studioTabs.classList.add("hidden");
  els.pathRow.classList.add("hidden");
  els.emptyStage.classList.add("hidden");
  els.videoStage.classList.add("hidden");
  els.compareStage.classList.remove("hidden");
  els.statsBar.classList.remove("hidden");

  showActiveTabControls("image");
  applyCompareBackdrop("#ffffff");

  els.modeBadge.textContent = `Image · ${data.format.toUpperCase()}`;
  els.statDims.textContent = `${data.width}×${data.height}`;
  els.statBytes.textContent = `${formatBytes(data.beforeBytes)} -> ${formatBytes(data.afterBytes)}`;
  els.statSaved.classList.remove("hidden");
  els.statSaved.textContent =
    data.savedPercent >= 0 ? `-${data.savedPercent}%` : `+${Math.abs(data.savedPercent)}%`;

  els.labelBefore.textContent = `BEFORE · ${formatBytes(data.beforeBytes)}`;
  els.labelAfter.textContent = `AFTER · ${formatBytes(data.afterBytes)}`;

  els.imgFormat.value = data.format;
  if (typeof lastToolArgs.quality === "number") {
    els.imgQuality.value = String(lastToolArgs.quality);
    els.imgQualityVal.textContent = String(lastToolArgs.quality);
  }
  if (typeof lastToolArgs.maxWidth === "number") {
    els.imgMaxWidth.value = String(lastToolArgs.maxWidth);
  }

  setStatus(data.outputPath, false, `${data.durationMs}ms`);
  void loadBeforeAfterPreviews(data.inputPath, data.outputPath);
}

function renderCutoutResult(data: CutoutStructured): void {
  isStudioLaunch = false;
  currentInputPath = data.inputPath;
  currentOutputPath = data.outputPath;

  els.studioTabs.classList.add("hidden");
  els.pathRow.classList.add("hidden");
  els.emptyStage.classList.add("hidden");
  els.videoStage.classList.add("hidden");
  els.compareStage.classList.remove("hidden");
  els.statsBar.classList.remove("hidden");

  showActiveTabControls("cutout");
  applyCompareBackdrop(
    typeof lastToolArgs.background === "string"
      ? lastToolArgs.background
      : selectedBackdrop,
  );

  els.modeBadge.textContent = `Cutout · ${data.engine}`;
  els.statDims.textContent = `${data.width}×${data.height}`;
  els.statBytes.textContent = formatBytes(data.afterBytes);
  els.statSaved.classList.add("hidden");

  els.labelBefore.textContent = `ORIGINAL · ${formatBytes(data.beforeBytes)}`;
  els.labelAfter.textContent = `CUTOUT · ${formatBytes(data.afterBytes)}`;

  els.cutoutEngine.value = data.engine;
  if (typeof lastToolArgs.edgeTrim === "number") {
    els.cutoutTrim.value = String(lastToolArgs.edgeTrim);
  }
  if (typeof lastToolArgs.feather === "number") {
    els.cutoutFeather.value = String(lastToolArgs.feather);
  }

  setStatus(data.outputPath, false, `${data.durationMs}ms`);
  void loadBeforeAfterPreviews(data.inputPath, data.outputPath);
}

function renderVideoResult(data: VideoStructured): void {
  isStudioLaunch = false;
  currentInputPath = data.inputPath;
  currentOutputPath = data.outputPath;

  els.studioTabs.classList.add("hidden");
  els.pathRow.classList.add("hidden");
  els.emptyStage.classList.add("hidden");
  els.compareStage.classList.add("hidden");
  els.videoStage.classList.remove("hidden");
  els.statsBar.classList.remove("hidden");

  showActiveTabControls("video");

  els.modeBadge.textContent = `Video · ${data.format.toUpperCase()}`;
  els.statDims.textContent = `${data.width}×${data.height} · ${data.durationSec}s`;
  els.statBytes.textContent = `${formatBytes(data.beforeBytes)} -> ${formatBytes(data.afterBytes)}`;
  els.statSaved.classList.remove("hidden");
  els.statSaved.textContent =
    data.savedPercent >= 0 ? `-${data.savedPercent}%` : `+${Math.abs(data.savedPercent)}%`;

  els.vidBytesBefore.textContent = formatBytes(data.beforeBytes);
  els.vidBytesAfter.textContent = formatBytes(data.afterBytes);
  const ratio =
    data.beforeBytes > 0
      ? Math.max(4, Math.min(100, Math.round((data.afterBytes / data.beforeBytes) * 100)))
      : 50;
  els.vidBarAfter.style.width = `${ratio}%`;

  els.vidChips.replaceChildren();
  const chipLabels = [
    data.format.toUpperCase(),
    `mode: ${data.mode}`,
    `${data.width}×${data.height}`,
    `${data.durationSec}s`,
    data.stripAudio ? "muted" : "audio kept",
  ];
  for (const label of chipLabels) {
    const span = document.createElement("span");
    span.className = "chip";
    span.textContent = label;
    els.vidChips.appendChild(span);
  }

  els.vidFormat.value = data.format;
  els.vidMode.value = data.mode === "target-size" ? "target-size" : "quality";
  syncVideoModeFields();
  els.vidStripAudio.checked = data.stripAudio;

  setStatus(data.outputPath, false, `${data.durationMs}ms`);
}

function renderStudioLauncher(data: StudioLaunchStructured): void {
  isStudioLaunch = true;
  currentInputPath = data.inputPath ?? "";
  currentOutputPath = "";

  els.modeBadge.textContent = "Studio";
  els.emptyTitle.textContent = "ForthWeb Local Media Studio";
  els.emptySubtitle.textContent =
    "Enter a local file path below and click Run to process offline with zero uploads.";
  els.statsBar.classList.add("hidden");
  els.compareStage.classList.add("hidden");
  els.videoStage.classList.add("hidden");
  els.emptyStage.classList.remove("hidden");
  els.studioTabs.classList.remove("hidden");
  els.pathRow.classList.remove("hidden");

  els.studioInputPath.value = currentInputPath;
  showActiveTabControls(data.tab ?? "image");
  setStatus("Choose a local file path and run any tool offline.");
}

function handleStructuredResult(raw: unknown): void {
  if (!raw || typeof raw !== "object") return;
  const sc = raw as AnyStructured;

  if ("kind" in sc && sc.kind === "studio") {
    renderStudioLauncher(sc);
    return;
  }
  if ("modelId" in sc) {
    renderCutoutResult(sc);
    return;
  }
  if ("durationSec" in sc) {
    renderVideoResult(sc);
    return;
  }
  if ("savedPercent" in sc) {
    renderOptimizeResult(sc);
  }
}

function syncVideoModeFields(): void {
  const isTarget = els.vidMode.value === "target-size";
  els.vidQualityWrap.classList.toggle("hidden", isTarget);
  els.vidTargetWrap.classList.toggle("hidden", !isTarget);
}

async function runToolFromUi(
  name: "optimize_image" | "remove_background" | "compress_video",
  args: Record<string, unknown>,
): Promise<void> {
  if (isBusy) return;
  setBusy(true);
  setStatus(`Running ${name}...`, false, "");
  lastToolArgs = args;

  try {
    const res = await app.callServerTool({ name, arguments: args });
    if (res.isError) {
      const firstText = res.content.find((c) => c.type === "text");
      const msg =
        firstText && "text" in firstText ? String(firstText.text) : `${name} failed.`;
      setStatus(msg, true, "");
      return;
    }
    if (res.structuredContent) {
      handleStructuredResult(res.structuredContent);
    }
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), true, "");
  } finally {
    setBusy(false);
  }
}

function resolveUiInputPath(): string | null {
  if (isStudioLaunch) {
    const typed = els.studioInputPath.value.trim();
    if (!typed) {
      setStatus("Enter a local file path first.", true);
      return null;
    }
    return typed;
  }
  if (!currentInputPath) {
    setStatus("No active input file.", true);
    return null;
  }
  return currentInputPath;
}

function bindEvents(): void {
  // Split-compare drag slider
  let draggingSplit = false;
  const updateSplit = (clientX: number) => {
    const rect = els.compareStage.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    els.compareStage.style.setProperty("--split", `${pct.toFixed(1)}%`);
  };

  els.compareStage.addEventListener("pointerdown", (e) => {
    draggingSplit = true;
    els.compareStage.setPointerCapture(e.pointerId);
    updateSplit(e.clientX);
  });
  els.compareStage.addEventListener("pointermove", (e) => {
    if (!draggingSplit) return;
    updateSplit(e.clientX);
  });
  els.compareStage.addEventListener("pointerup", () => {
    draggingSplit = false;
  });
  els.compareStage.addEventListener("pointercancel", () => {
    draggingSplit = false;
  });

  // Studio tabs
  els.studioTabs.addEventListener("click", (e) => {
    const target = (e.target as HTMLElement).closest<HTMLButtonElement>(".tab-btn");
    const tab = target?.dataset.tab as StudioTab | undefined;
    if (tab) {
      showActiveTabControls(tab);
    }
  });

  // Live quality readout
  els.imgQuality.addEventListener("input", () => {
    els.imgQualityVal.textContent = els.imgQuality.value;
  });

  // Cutout backdrop swatches
  els.cutoutControls.addEventListener("click", (e) => {
    const swatch = (e.target as HTMLElement).closest<HTMLButtonElement>(".swatch");
    const bg = swatch?.dataset.bg;
    if (bg) {
      applyCompareBackdrop(bg);
    }
  });

  els.vidMode.addEventListener("change", syncVideoModeFields);

  els.imgRunBtn.addEventListener("click", () => {
    const inputPath = resolveUiInputPath();
    if (!inputPath) return;
    const maxW = Number(els.imgMaxWidth.value);
    const args: Record<string, unknown> = {
      inputPath,
      format: els.imgFormat.value,
      quality: Number(els.imgQuality.value),
      ...(Number.isFinite(maxW) && maxW >= 16 ? { maxWidth: Math.round(maxW) } : {}),
      ...(!isStudioLaunch && currentOutputPath
        ? { outputPath: currentOutputPath, overwrite: true }
        : {}),
    };
    void runToolFromUi("optimize_image", args);
  });

  els.cutoutRunBtn.addEventListener("click", () => {
    const inputPath = resolveUiInputPath();
    if (!inputPath) return;
    const args: Record<string, unknown> = {
      inputPath,
      engine: els.cutoutEngine.value,
      edgeTrim: Number(els.cutoutTrim.value) || 0,
      feather: Number(els.cutoutFeather.value) || 0,
      background: selectedBackdrop,
      ...(!isStudioLaunch && currentOutputPath
        ? { outputPath: currentOutputPath, overwrite: true }
        : {}),
    };
    void runToolFromUi("remove_background", args);
  });

  els.vidRunBtn.addEventListener("click", () => {
    const inputPath = resolveUiInputPath();
    if (!inputPath) return;
    const mode = els.vidMode.value;
    const maxDim = Number(els.vidMaxDim.value);
    const args: Record<string, unknown> = {
      inputPath,
      format: els.vidFormat.value,
      mode,
      ...(mode === "target-size"
        ? { targetSizeMb: Number(els.vidTargetMb.value) || 5 }
        : { quality: Number(els.vidQuality.value) || 75 }),
      ...(Number.isFinite(maxDim) && maxDim >= 160
        ? { maxDimension: Math.round(maxDim) }
        : {}),
      stripAudio: els.vidStripAudio.checked,
      ...(!isStudioLaunch && currentOutputPath
        ? { outputPath: currentOutputPath, overwrite: true }
        : {}),
    };
    void runToolFromUi("compress_video", args);
  });
}

async function init(): Promise<void> {
  bindEvents();

  // Register lifecycle handlers BEFORE connect() so initial tool notifications are not missed.
  app.ontoolinput = ({ arguments: args }) => {
    if (args && typeof args === "object") {
      lastToolArgs = args as Record<string, unknown>;
    }
    els.emptyStage.classList.remove("hidden");
    els.emptyTitle.textContent = "Processing locally...";
    els.emptySubtitle.textContent = "Running inside ForthWeb with zero uploads.";
    setStatus("Processing...");
  };

  app.ontoolresult = (result) => {
    if (result.isError) {
      const firstText = result.content.find((c) => c.type === "text");
      setStatus(
        firstText && "text" in firstText ? String(firstText.text) : "Tool failed.",
        true,
      );
      return;
    }
    if (result.structuredContent) {
      handleStructuredResult(result.structuredContent);
    }
  };

  app.ontoolcancelled = () => {
    setBusy(false);
    setStatus("Cancelled.", true);
  };

  app.onhostcontextchanged = (ctx) => {
    if (ctx.theme) applyDocumentTheme(ctx.theme);
    if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  };

  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}

void init().catch((error) => {
  setStatus(error instanceof Error ? error.message : String(error), true);
});
