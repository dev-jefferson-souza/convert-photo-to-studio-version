import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  inject,
  input,
  OnDestroy,
  OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { PhotoStudioStore } from '../../core/state/photo-studio.store';
import { ButtonComponent } from '../../shared/components/button/button.component';
import { ModalBackdropComponent } from '../../shared/components/modal/modal-backdrop.component';
import { SpinnerComponent } from '../../shared/components/spinner/spinner.component';
import { BrushMode, EditorTab, FramingTransform } from '../../shared/models/editor.model';
import { ImageItem } from '../../shared/models/image-item.model';
import { BrushPanelComponent } from './components/brush-panel.component';
import { FramingPanelComponent } from './components/framing-panel.component';
import {
  analyzeSubjectFraming,
  composeStudioImage,
  FINAL_CANVAS_HEIGHT,
  FINAL_CANVAS_WIDTH,
} from './services/studio-compositor.service';

@Component({
  selector: 'app-editor-modal',
  standalone: true,
  imports: [
    CommonModule,
    ModalBackdropComponent,
    ButtonComponent,
    SpinnerComponent,
    FramingPanelComponent,
    BrushPanelComponent,
  ],
  templateUrl: './editor-modal.component.html',
  host: {
    '(window:keydown)': 'handleKeyDown($event)',
    '(window:resize)': 'onWindowResize()',
  },
})
export class EditorModalComponent implements OnInit, OnDestroy {
  readonly store = inject(PhotoStudioStore);
  readonly item = input.required<ImageItem>();

  readonly close = output<void>();
  readonly saved = output<{
    item: ImageItem;
    transform: FramingTransform;
    studioImage: string;
    transparentUrl: string;
  }>();

  readonly modal = viewChild.required(ModalBackdropComponent);
  readonly framingCanvasElement = viewChild<ElementRef<HTMLCanvasElement>>('framingCanvasElement');
  readonly editorCanvasElement = viewChild<ElementRef<HTMLCanvasElement>>('editorCanvasElement');
  readonly editorBgCanvasElement = viewChild<ElementRef<HTMLCanvasElement>>('editorBgCanvasElement');

  readonly editorTab = signal<EditorTab>('framing');
  readonly isLoading = signal<boolean>(true);

  // Enquadramento
  readonly framingScale = signal<number>(1.0);
  readonly framingOffsetX = signal<number>(0);
  readonly framingOffsetY = signal<number>(0);
  readonly snapEnabled = signal<boolean>(true);
  readonly isSnapActiveX = signal<boolean>(false);
  readonly isSnapActiveY = signal<boolean>(false);
  readonly snapLabelX = signal<string>('Centro');
  readonly snapLabelY = signal<string>('Base');
  readonly snapGuideY = signal<number | null>(null);

  // Retoque
  readonly brushMode = signal<BrushMode>('erase');
  readonly brushSize = signal<number>(20);
  readonly zoom = signal<number>(1.0);
  readonly panX = signal<number>(0);
  readonly panY = signal<number>(0);
  readonly isDraggingPan = signal<boolean>(false);
  readonly cursorX = signal<number>(0);
  readonly cursorY = signal<number>(0);
  readonly showBrushCursor = signal<boolean>(false);
  readonly canUndo = signal<boolean>(false);
  readonly canRedo = signal<boolean>(false);
  readonly editorAspectRatio = signal<string>('4/5');
  readonly editorRatioNumber = signal<number>(4 / 5);

  private framingCanvas!: HTMLCanvasElement;
  private framingCtx!: CanvasRenderingContext2D;
  private currentAnalysis: any = null;
  private currentForegroundBitmap: ImageBitmap | null = null;

  private editorCanvas!: HTMLCanvasElement;
  private editorCtx!: CanvasRenderingContext2D;
  private editorBgCanvas!: HTMLCanvasElement;
  private editorBgCtx!: CanvasRenderingContext2D;

  private originalImageObj!: HTMLImageElement;
  private transImgObj!: HTMLImageElement;
  private originalPattern: CanvasPattern | null = null;
  private initialMaskCanvas: HTMLCanvasElement | null = null;
  private undoStack: HTMLCanvasElement[] = [];
  private redoStack: HTMLCanvasElement[] = [];

  private isDraggingSubject = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragInitialOffsetX = 0;
  private dragInitialOffsetY = 0;

  private isDrawing = false;
  private lastX = 0;
  private lastY = 0;
  private panStartX = 0;
  private panStartY = 0;

  // Estado de pinch-to-zoom e gestos multitoque no mobile
  private isPinching = false;
  private initialPinchDistance = 0;
  private initialZoom = 1.0;
  private initialPanX = 0;
  private initialPanY = 0;
  private initialPinchMidX = 0;
  private initialPinchMidY = 0;

  // Gesto de pinça no enquadramento
  private isFramingPinching = false;
  private initialFramingPinchDistance = 0;
  private initialFramingScale = 1.0;

  // Cache de medições do DOM e animação para eliminar layout thrashing e travamentos do pincel
  private cachedCanvasRect: DOMRect | null = null;
  private cachedContainerRect: DOMRect | null = null;
  private animFrameId: number | null = null;
  private pendingCursorX = 0;
  private pendingCursorY = 0;
  private pendingInside = false;

  async ngOnInit() {
    const currentItem = this.item();
    const initialTransform = currentItem.framingTransform || {
      scaleMultiplier: 1.0,
      offsetX: 0,
      offsetY: 0,
    };
    this.framingScale.set(initialTransform.scaleMultiplier);
    this.framingOffsetX.set(initialTransform.offsetX);
    this.framingOffsetY.set(initialTransform.offsetY);

    await this.preloadImages(currentItem);
    this.isLoading.set(false);

    // Após o carregamento dos bitmaps e a remoção do placeholder, inicializa os canvas
    setTimeout(() => {
      this.initCanvasContexts();
    }, 0);
  }

  private async preloadImages(item: ImageItem) {
    this.originalImageObj = new Image();
    this.originalImageObj.src = item.originalPreview;
    await new Promise((r) => (this.originalImageObj.onload = r));

    const nw = this.originalImageObj.naturalWidth || this.originalImageObj.width;
    const nh = this.originalImageObj.naturalHeight || this.originalImageObj.height;
    if (nw && nh) {
      this.editorAspectRatio.set(`${nw} / ${nh}`);
      this.editorRatioNumber.set(nw / nh);
    }

    this.transImgObj = new Image();
    this.transImgObj.src = item.transparentForeground!;
    await new Promise((r) => (this.transImgObj.onload = r));

    this.currentForegroundBitmap = await createImageBitmap(this.transImgObj);
    const { analysis } = await analyzeSubjectFraming(this.currentForegroundBitmap);
    this.currentAnalysis = analysis;
  }

  private initCanvasContexts() {
    // 1. Inicializa Framing Canvas
    const fCanvas = this.framingCanvasElement()?.nativeElement;
    if (fCanvas) {
      this.framingCanvas = fCanvas;
      this.framingCtx = fCanvas.getContext('2d')!;
      this.framingCanvas.width = FINAL_CANVAS_WIDTH;
      this.framingCanvas.height = FINAL_CANVAS_HEIGHT;
      this.renderFraming();
    }

    // 2. Inicializa Brush Canvas
    const bCanvas = this.editorCanvasElement()?.nativeElement;
    const bgCanvas = this.editorBgCanvasElement()?.nativeElement;
    if (bCanvas && bgCanvas) {
      this.editorCanvas = bCanvas;
      this.editorCtx = bCanvas.getContext('2d')!;
      this.editorBgCanvas = bgCanvas;
      this.editorBgCtx = bgCanvas.getContext('2d')!;

      const MAX_EDITOR_SIZE = 1600;
      const origW = this.originalImageObj.width;
      const origH = this.originalImageObj.height;
      const editorScale = Math.min(1, MAX_EDITOR_SIZE / Math.max(origW, origH));
      const w = Math.round(origW * editorScale);
      const h = Math.round(origH * editorScale);

      this.editorCanvas.width = w;
      this.editorCanvas.height = h;
      this.editorBgCanvas.width = w;
      this.editorBgCanvas.height = h;

      // Fundo estático
      this.editorBgCtx.clearRect(0, 0, w, h);
      this.editorBgCtx.fillStyle = '#ffffff';
      this.editorBgCtx.fillRect(0, 0, w, h);
      this.editorBgCtx.globalAlpha = 0.25;
      this.editorBgCtx.drawImage(this.originalImageObj, 0, 0, w, h);

      // Camada ativa
      this.editorCtx.clearRect(0, 0, w, h);
      this.editorCtx.drawImage(this.transImgObj, 0, 0, w, h);

      const origResized = document.createElement('canvas');
      origResized.width = w;
      origResized.height = h;
      const origResizedCtx = origResized.getContext('2d')!;
      origResizedCtx.drawImage(this.originalImageObj, 0, 0, w, h);
      this.originalPattern = this.editorCtx.createPattern(origResized, 'no-repeat');

      this.initialMaskCanvas = document.createElement('canvas');
      this.initialMaskCanvas.width = w;
      this.initialMaskCanvas.height = h;
      this.initialMaskCanvas.getContext('2d')!.drawImage(this.editorCanvas, 0, 0);

      this.undoStack = [];
      this.redoStack = [];
      this.canUndo.set(false);
      this.canRedo.set(false);
    }
  }

  async switchTab(tab: EditorTab) {
    this.editorTab.set(tab);

    if (tab === 'framing' && this.editorCanvas) {
      const blob = await new Promise<Blob>((resolve) =>
        this.editorCanvas.toBlob((b) => resolve(b!), 'image/png')
      );
      if (this.currentForegroundBitmap) {
        this.currentForegroundBitmap.close();
      }
      this.currentForegroundBitmap = await createImageBitmap(blob);
      const { analysis } = await analyzeSubjectFraming(this.currentForegroundBitmap);
      this.currentAnalysis = analysis;
    }

    setTimeout(() => {
      if (tab === 'framing') {
        const fCanvas = this.framingCanvasElement()?.nativeElement;
        if (fCanvas) {
          this.framingCanvas = fCanvas;
          this.framingCtx = fCanvas.getContext('2d')!;
          this.framingCanvas.width = FINAL_CANVAS_WIDTH;
          this.framingCanvas.height = FINAL_CANVAS_HEIGHT;
          this.renderFraming();
        }
      }
    }, 50);
  }

  // ─── Enquadramento ──────────────────────────────────────────
  renderFraming() {
    if (!this.framingCanvas || !this.framingCtx || !this.currentAnalysis || !this.currentForegroundBitmap)
      return;

    const ctx = this.framingCtx;
    const analysis = this.currentAnalysis;
    const scaleMult = this.framingScale();
    const offX = this.framingOffsetX();
    const offY = this.framingOffsetY();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, FINAL_CANVAS_WIDTH, FINAL_CANVAS_HEIGHT);

    const currentScale = analysis.baseScale * scaleMult;
    const drawW = analysis.subjectWidth * currentScale;
    const drawH = analysis.subjectHeight * currentScale;

    const drawX = analysis.baseDrawX + (analysis.baseDrawW - drawW) / 2 + offX;
    const drawY =
      analysis.baseDrawY +
      (analysis.isBottomCut ? analysis.baseDrawH - drawH : (analysis.baseDrawH - drawH) / 2) +
      offY;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      this.currentForegroundBitmap,
      analysis.minX,
      analysis.minY,
      analysis.subjectWidth,
      analysis.subjectHeight,
      drawX,
      drawY,
      drawW,
      drawH
    );

    this.renderGuidesAndSnap(ctx, drawX, drawY, drawW, drawH);
  }

  private renderGuidesAndSnap(
    ctx: CanvasRenderingContext2D,
    drawX: number,
    drawY: number,
    drawW: number,
    drawH: number
  ) {
    const targetCenterX = FINAL_CANVAS_WIDTH / 2;
    const targetCenterY = FINAL_CANVAS_HEIGHT / 2;

    ctx.save();

    if (this.isSnapActiveX()) {
      ctx.strokeStyle = '#ff3b8f';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(targetCenterX, 0);
      ctx.lineTo(targetCenterX, FINAL_CANVAS_HEIGHT);
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(targetCenterX, 0);
      ctx.lineTo(targetCenterX, FINAL_CANVAS_HEIGHT);
      ctx.stroke();
    }

    const activeGuideY = this.snapGuideY();
    if (this.isSnapActiveY() && activeGuideY !== null) {
      ctx.strokeStyle = '#ff3b8f';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(0, activeGuideY);
      ctx.lineTo(FINAL_CANVAS_WIDTH, activeGuideY);
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.06)';
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(0, targetCenterY);
      ctx.lineTo(FINAL_CANVAS_WIDTH, targetCenterY);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(255, 59, 143, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(drawX, drawY, drawW, drawH);

    ctx.restore();
  }

  onFramingMouseDown(event: MouseEvent | TouchEvent) {
    if (event instanceof MouseEvent && event.button !== 0) return;
    event.preventDefault();

    if (event instanceof TouchEvent && event.touches.length >= 2) {
      this.isDraggingSubject = false;
      this.isFramingPinching = true;
      const t1 = event.touches[0];
      const t2 = event.touches[1];
      this.initialFramingPinchDistance = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      this.initialFramingScale = this.framingScale();
      return;
    }

    this.isDraggingSubject = true;
    const clientX = event instanceof MouseEvent ? event.clientX : event.touches[0].clientX;
    const clientY = event instanceof MouseEvent ? event.clientY : event.touches[0].clientY;

    this.dragStartX = clientX;
    this.dragStartY = clientY;
    this.dragInitialOffsetX = this.framingOffsetX();
    this.dragInitialOffsetY = this.framingOffsetY();
  }

  onFramingMouseMove(event: MouseEvent | TouchEvent) {
    if (event instanceof TouchEvent && event.touches.length >= 2 && this.isFramingPinching) {
      event.preventDefault();
      const t1 = event.touches[0];
      const t2 = event.touches[1];
      const currentDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      if (this.initialFramingPinchDistance > 0) {
        const factor = currentDist / this.initialFramingPinchDistance;
        let newScale = Math.round(this.initialFramingScale * factor * 100) / 100;
        newScale = Math.min(Math.max(0.2, newScale), 3.0);
        this.framingScale.set(newScale);
        this.renderFraming();
      }
      return;
    }

    if (!this.isDraggingSubject || !this.currentAnalysis) return;
    event.preventDefault();

    const clientX = event instanceof MouseEvent ? event.clientX : event.touches[0].clientX;
    const clientY = event instanceof MouseEvent ? event.clientY : event.touches[0].clientY;

    const rect = this.framingCanvas.getBoundingClientRect();
    const scaleFactor = FINAL_CANVAS_WIDTH / rect.width;

    const deltaX = (clientX - this.dragStartX) * scaleFactor;
    const deltaY = (clientY - this.dragStartY) * scaleFactor;

    let targetOffsetX = this.dragInitialOffsetX + deltaX;
    let targetOffsetY = this.dragInitialOffsetY + deltaY;

    if (this.snapEnabled()) {
      const snapThreshold = 18;
      const analysis = this.currentAnalysis;
      const currentScale = analysis.baseScale * this.framingScale();
      const drawW = analysis.subjectWidth * currentScale;
      const drawH = analysis.subjectHeight * currentScale;

      const nominalDrawX = analysis.baseDrawX + (analysis.baseDrawW - drawW) / 2;
      const nominalDrawY =
        analysis.baseDrawY +
        (analysis.isBottomCut ? analysis.baseDrawH - drawH : (analysis.baseDrawH - drawH) / 2);

      const currentDrawX = nominalDrawX + targetOffsetX;
      const currentCenterX = currentDrawX + drawW / 2;
      const distCenterX = currentCenterX - FINAL_CANVAS_WIDTH / 2;

      if (Math.abs(distCenterX) < snapThreshold) {
        targetOffsetX = FINAL_CANVAS_WIDTH / 2 - nominalDrawX - drawW / 2;
        this.isSnapActiveX.set(true);
        this.snapLabelX.set('Centro Horizontal');
      } else {
        this.isSnapActiveX.set(false);
      }

      const currentDrawY = nominalDrawY + targetOffsetY;
      const distBottom = currentDrawY + drawH - FINAL_CANVAS_HEIGHT;
      const distTop = currentDrawY - 0;
      const currentCenterY = currentDrawY + drawH / 2;
      const distCenterY = currentCenterY - FINAL_CANVAS_HEIGHT / 2;

      if (Math.abs(distBottom) < snapThreshold) {
        targetOffsetY = FINAL_CANVAS_HEIGHT - nominalDrawY - drawH;
        this.isSnapActiveY.set(true);
        this.snapGuideY.set(FINAL_CANVAS_HEIGHT - 1);
        this.snapLabelY.set('Alinhado na Base');
      } else if (Math.abs(distTop) < snapThreshold) {
        targetOffsetY = 0 - nominalDrawY;
        this.isSnapActiveY.set(true);
        this.snapGuideY.set(1);
        this.snapLabelY.set('Alinhado no Topo');
      } else if (Math.abs(distCenterY) < snapThreshold) {
        targetOffsetY = FINAL_CANVAS_HEIGHT / 2 - nominalDrawY - drawH / 2;
        this.isSnapActiveY.set(true);
        this.snapGuideY.set(FINAL_CANVAS_HEIGHT / 2);
        this.snapLabelY.set('Centro Vertical');
      } else {
        this.isSnapActiveY.set(false);
        this.snapGuideY.set(null);
      }
    } else {
      this.isSnapActiveX.set(false);
      this.isSnapActiveY.set(false);
      this.snapGuideY.set(null);
    }

    this.framingOffsetX.set(Math.round(targetOffsetX));
    this.framingOffsetY.set(Math.round(targetOffsetY));
    this.renderFraming();
  }

  onFramingMouseUp() {
    this.isDraggingSubject = false;
    this.isFramingPinching = false;
    setTimeout(() => {
      this.isSnapActiveX.set(false);
      this.isSnapActiveY.set(false);
      this.snapGuideY.set(null);
      this.renderFraming();
    }, 400);
  }

  onFramingWheel(event: WheelEvent) {
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.05 : -0.05;
    this.adjustFramingScale(delta);
  }

  setFramingScale(scale: number) {
    this.framingScale.set(Number(scale.toFixed(2)));
    this.renderFraming();
  }

  adjustFramingScale(delta: number) {
    const newScale = Math.min(Math.max(0.4, this.framingScale() + delta), 2.2);
    this.setFramingScale(newScale);
  }

  alignHorizontalCenter() {
    if (!this.currentAnalysis) return;
    const analysis = this.currentAnalysis;
    const currentScale = analysis.baseScale * this.framingScale();
    const drawW = analysis.subjectWidth * currentScale;
    const nominalDrawX = analysis.baseDrawX + (analysis.baseDrawW - drawW) / 2;

    this.framingOffsetX.set(FINAL_CANVAS_WIDTH / 2 - nominalDrawX - drawW / 2);
    this.isSnapActiveX.set(true);
    this.snapLabelX.set('Centro Horizontal');
    this.renderFraming();
    setTimeout(() => {
      this.isSnapActiveX.set(false);
      this.renderFraming();
    }, 500);
  }

  alignBottom() {
    if (!this.currentAnalysis) return;
    const analysis = this.currentAnalysis;
    const currentScale = analysis.baseScale * this.framingScale();
    const drawH = analysis.subjectHeight * currentScale;
    const nominalDrawY =
      analysis.baseDrawY +
      (analysis.isBottomCut ? analysis.baseDrawH - drawH : (analysis.baseDrawH - drawH) / 2);

    this.framingOffsetY.set(FINAL_CANVAS_HEIGHT - nominalDrawY - drawH);
    this.isSnapActiveY.set(true);
    this.snapGuideY.set(FINAL_CANVAS_HEIGHT - 1);
    this.snapLabelY.set('Alinhado na Base');
    this.renderFraming();
    setTimeout(() => {
      this.isSnapActiveY.set(false);
      this.snapGuideY.set(null);
      this.renderFraming();
    }, 500);
  }

  alignTop() {
    if (!this.currentAnalysis) return;
    const analysis = this.currentAnalysis;
    const currentScale = analysis.baseScale * this.framingScale();
    const drawH = analysis.subjectHeight * currentScale;
    const nominalDrawY =
      analysis.baseDrawY +
      (analysis.isBottomCut ? analysis.baseDrawH - drawH : (analysis.baseDrawH - drawH) / 2);

    this.framingOffsetY.set(0 - nominalDrawY);
    this.isSnapActiveY.set(true);
    this.snapGuideY.set(1);
    this.snapLabelY.set('Alinhado no Topo');
    this.renderFraming();
    setTimeout(() => {
      this.isSnapActiveY.set(false);
      this.snapGuideY.set(null);
      this.renderFraming();
    }, 500);
  }

  resetFraming() {
    this.framingScale.set(1.0);
    this.framingOffsetX.set(0);
    this.framingOffsetY.set(0);
    this.renderFraming();
  }

  // ─── Retoque / Borracha ─────────────────────────────────────
  onWindowResize() {
    this.cachedCanvasRect = null;
    this.cachedContainerRect = null;
  }

  private getCanvasRect(): DOMRect {
    if (!this.cachedCanvasRect && this.editorCanvas) {
      this.cachedCanvasRect = this.editorCanvas.getBoundingClientRect();
    }
    return this.cachedCanvasRect || this.editorCanvas.getBoundingClientRect();
  }

  private getContainerRect(target?: HTMLElement): DOMRect {
    if (!this.cachedContainerRect && target) {
      this.cachedContainerRect = target.getBoundingClientRect();
    }
    return this.cachedContainerRect || target!.getBoundingClientRect();
  }

  onUnifiedMouseMove(event: MouseEvent) {
    if (this.brushMode() === 'pan') {
      this.showBrushCursor.set(false);
      return;
    }

    const container = this.getContainerRect(event.currentTarget as HTMLElement);
    const canvasRect = this.getCanvasRect();

    const clientX = event.clientX;
    const clientY = event.clientY;

    const isInside =
      clientX >= canvasRect.left &&
      clientX <= canvasRect.right &&
      clientY >= canvasRect.top &&
      clientY <= canvasRect.bottom;

    // Pintura no canvas é executada imediatamente para resposta tátil instantânea (zero lag)
    if (this.isDrawing) {
      this.drawFast(clientX, clientY);
    }

    // Coalesce a atualização dos signals visuais via requestAnimationFrame
    // para evitar disparar ciclos redundantes de dirty check do Angular a cada pixel
    this.pendingCursorX = clientX - container.left;
    this.pendingCursorY = clientY - container.top;
    this.pendingInside = isInside;

    if (!this.animFrameId) {
      this.animFrameId = requestAnimationFrame(() => {
        this.cursorX.set(this.pendingCursorX);
        this.cursorY.set(this.pendingCursorY);
        if (this.showBrushCursor() !== this.pendingInside) {
          this.showBrushCursor.set(this.pendingInside);
        }
        this.animFrameId = null;
      });
    }
  }

  private cancelDrawing() {
    if (this.isDrawing) {
      this.isDrawing = false;
      if (this.undoStack.length > 0 && this.editorCtx && this.editorCanvas) {
        const lastSnapshot = this.undoStack.pop()!;
        this.editorCtx.clearRect(0, 0, this.editorCanvas.width, this.editorCanvas.height);
        this.editorCtx.drawImage(lastSnapshot, 0, 0);
        this.canUndo.set(this.undoStack.length > 0);
      }
    }
  }

  onUnifiedTouchStart(event: TouchEvent) {
    if (event.touches.length >= 2) {
      // Gesto de Pinça (Pinch-to-zoom + Pan simultâneo com 2 dedos)
      event.preventDefault();
      this.cancelDrawing();
      this.isDraggingPan.set(false);
      this.isPinching = true;
      this.showBrushCursor.set(false);

      const t1 = event.touches[0];
      const t2 = event.touches[1];
      this.initialPinchDistance = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      this.initialZoom = this.zoom();
      this.initialPanX = this.panX();
      this.initialPanY = this.panY();
      this.initialPinchMidX = (t1.clientX + t2.clientX) / 2;
      this.initialPinchMidY = (t1.clientY + t2.clientY) / 2;
      return;
    }

    if (event.touches.length === 1) {
      const touch = event.touches[0];
      if (this.brushMode() === 'pan') {
        // Ferramenta Mover ativa com 1 dedo
        event.preventDefault();
        this.isDraggingPan.set(true);
        this.panStartX = touch.clientX - this.panX();
        this.panStartY = touch.clientY - this.panY();
      } else {
        // Modo Borracha ou Restaurar
        this.cachedContainerRect = (event.currentTarget as HTMLElement).getBoundingClientRect();
        if (this.editorCanvas) {
          this.cachedCanvasRect = this.editorCanvas.getBoundingClientRect();
        }
        this.startDrawFast(touch.clientX, touch.clientY);
      }
    }
  }

  onUnifiedTouchMove(event: TouchEvent) {
    if (event.touches.length >= 2 && this.isPinching) {
      event.preventDefault();
      const t1 = event.touches[0];
      const t2 = event.touches[1];

      // 1. Atualização do Zoom proporcional
      const currentDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      if (this.initialPinchDistance > 0) {
        const factor = currentDist / this.initialPinchDistance;
        let newZoom = Math.round(this.initialZoom * factor * 100) / 100;
        newZoom = Math.min(Math.max(0.5, newZoom), 5.0);
        this.zoom.set(newZoom);
      }

      // 2. Atualização do Pan baseado no deslocamento do ponto médio dos dedos
      const currentMidX = (t1.clientX + t2.clientX) / 2;
      const currentMidY = (t1.clientY + t2.clientY) / 2;
      const deltaX = currentMidX - this.initialPinchMidX;
      const deltaY = currentMidY - this.initialPinchMidY;
      this.panX.set(this.initialPanX + deltaX);
      this.panY.set(this.initialPanY + deltaY);
      return;
    }

    if (event.touches.length === 1 && !this.isPinching) {
      const touch = event.touches[0];
      if (this.isDraggingPan()) {
        event.preventDefault();
        this.panX.set(touch.clientX - this.panStartX);
        this.panY.set(touch.clientY - this.panStartY);
      } else if (this.isDrawing) {
        event.preventDefault();
        this.drawFast(touch.clientX, touch.clientY);
      }
    }
  }

  onUnifiedTouchEnd(event: TouchEvent) {
    if (this.isPinching) {
      if (event.touches.length < 2) {
        this.isPinching = false;
        this.cachedCanvasRect = null;
        this.cachedContainerRect = null;
      }
      return;
    }

    if (this.isDraggingPan()) {
      this.isDraggingPan.set(false);
      this.cachedCanvasRect = null;
      return;
    }

    this.endDraw();
  }

  hideCursor() {
    this.showBrushCursor.set(false);
    this.cachedContainerRect = null;
    this.cachedCanvasRect = null;
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
  }

  changeZoom(delta: number) {
    this.cachedCanvasRect = null;
    this.cachedContainerRect = null;
    let newZoom = Math.round((this.zoom() + delta) * 100) / 100;
    newZoom = Math.min(Math.max(0.5, newZoom), 5.0);
    this.zoom.set(newZoom);
  }

  onWheel(event: WheelEvent) {
    if (this.editorTab() !== 'brush') return;
    event.preventDefault();

    this.cachedCanvasRect = null;
    this.cachedContainerRect = null;

    const zoomIntensity = 0.15;
    const delta = event.deltaY < 0 ? zoomIntensity : -zoomIntensity;
    let newZoom = this.zoom() * (1 + delta);
    newZoom = Math.min(Math.max(0.5, newZoom), 5.0);
    this.zoom.set(newZoom);
  }

  resetZoom() {
    this.cachedCanvasRect = null;
    this.cachedContainerRect = null;
    this.zoom.set(1.0);
    this.panX.set(0);
    this.panY.set(0);
  }

  onCanvasContainerMouseDown(event: MouseEvent) {
    this.cachedContainerRect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (this.editorCanvas) {
      this.cachedCanvasRect = this.editorCanvas.getBoundingClientRect();
    }

    // Botão do meio/direito OU modo 'pan' com botão esquerdo
    if (this.brushMode() === 'pan' || event.button === 1 || event.button === 2) {
      event.preventDefault();
      this.isDraggingPan.set(true);
      this.panStartX = event.clientX - this.panX();
      this.panStartY = event.clientY - this.panY();

      const onMouseMove = (e: MouseEvent) => {
        if (!this.isDraggingPan()) return;
        this.panX.set(e.clientX - this.panStartX);
        this.panY.set(e.clientY - this.panStartY);
      };

      const onMouseUp = () => {
        this.isDraggingPan.set(false);
        this.cachedCanvasRect = null;
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
      return;
    }

    if (event.button === 0) {
      this.startDrawFast(event.clientX, event.clientY);
    }
  }

  onCanvasContainerMouseUp() {
    this.isDraggingPan.set(false);
    this.endDraw();
  }

  private saveStateForUndo() {
    if (!this.editorCanvas) return;
    const snapshot = document.createElement('canvas');
    snapshot.width = this.editorCanvas.width;
    snapshot.height = this.editorCanvas.height;
    snapshot.getContext('2d')!.drawImage(this.editorCanvas, 0, 0);

    this.undoStack.push(snapshot);
    if (this.undoStack.length > 25) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.canUndo.set(true);
    this.canRedo.set(false);
  }

  undo() {
    if (this.undoStack.length === 0 || !this.editorCtx || !this.editorCanvas) return;
    const current = document.createElement('canvas');
    current.width = this.editorCanvas.width;
    current.height = this.editorCanvas.height;
    current.getContext('2d')!.drawImage(this.editorCanvas, 0, 0);
    this.redoStack.push(current);

    const prev = this.undoStack.pop()!;
    this.editorCtx.clearRect(0, 0, this.editorCanvas.width, this.editorCanvas.height);
    this.editorCtx.drawImage(prev, 0, 0);
    this.canUndo.set(this.undoStack.length > 0);
    this.canRedo.set(true);
  }

  redo() {
    if (this.redoStack.length === 0 || !this.editorCtx || !this.editorCanvas) return;
    const current = document.createElement('canvas');
    current.width = this.editorCanvas.width;
    current.height = this.editorCanvas.height;
    current.getContext('2d')!.drawImage(this.editorCanvas, 0, 0);
    this.undoStack.push(current);

    const next = this.redoStack.pop()!;
    this.editorCtx.clearRect(0, 0, this.editorCanvas.width, this.editorCanvas.height);
    this.editorCtx.drawImage(next, 0, 0);
    this.canUndo.set(true);
    this.canRedo.set(this.redoStack.length > 0);
  }

  resetMaskToInitial() {
    if (!this.initialMaskCanvas || !this.editorCtx || !this.editorCanvas) return;
    this.saveStateForUndo();
    this.editorCtx.clearRect(0, 0, this.editorCanvas.width, this.editorCanvas.height);
    this.editorCtx.drawImage(this.initialMaskCanvas, 0, 0);
  }

  handleKeyDown(event: KeyboardEvent) {
    if (this.editorTab() !== 'brush') return;

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
      event.preventDefault();
      this.undo();
    } else if (
      (event.ctrlKey || event.metaKey) &&
      (event.key.toLowerCase() === 'y' || (event.key.toLowerCase() === 'z' && event.shiftKey))
    ) {
      event.preventDefault();
      this.redo();
    }
  }

  private getEventCoords(clientX: number, clientY: number) {
    const rect = this.getCanvasRect();
    const normX = (clientX - rect.left) / rect.width;
    const normY = (clientY - rect.top) / rect.height;

    return {
      x: normX * this.editorCanvas.width,
      y: normY * this.editorCanvas.height,
      scaleFactor: this.editorCanvas.width / rect.width,
      isInside: normX >= 0 && normX <= 1 && normY >= 0 && normY <= 1,
    };
  }

  private startDrawFast(clientX: number, clientY: number) {
    if (this.editorCanvas) {
      this.cachedCanvasRect = this.editorCanvas.getBoundingClientRect();
    }
    const pos = this.getEventCoords(clientX, clientY);
    if (!pos.isInside) return;

    this.saveStateForUndo();
    this.isDrawing = true;
    this.lastX = pos.x;
    this.lastY = pos.y;
    this.applyBrushDirect(pos.x, pos.y, pos.scaleFactor, false);
  }

  private drawFast(clientX: number, clientY: number) {
    if (!this.isDrawing) return;
    const pos = this.getEventCoords(clientX, clientY);
    this.applyBrushDirect(pos.x, pos.y, pos.scaleFactor, true);
    this.lastX = pos.x;
    this.lastY = pos.y;
  }

  endDraw() {
    this.isDrawing = false;
    this.cachedCanvasRect = null;
    this.cachedContainerRect = null;
  }

  private applyBrushDirect(x: number, y: number, scaleFactor: number, connect: boolean = false) {
    if (!this.editorCtx || !this.editorCanvas) return;
    const mode = this.brushMode();
    const radius = this.brushSize() * scaleFactor;

    this.editorCtx.lineCap = 'round';
    this.editorCtx.lineJoin = 'round';
    this.editorCtx.lineWidth = radius * 2;

    if (mode === 'erase') {
      this.editorCtx.globalCompositeOperation = 'destination-out';
      this.editorCtx.strokeStyle = 'rgba(0,0,0,1)';
      this.editorCtx.fillStyle = 'rgba(0,0,0,1)';
    } else {
      this.editorCtx.globalCompositeOperation = 'source-over';
      this.editorCtx.strokeStyle = this.originalPattern!;
      this.editorCtx.fillStyle = this.originalPattern!;
    }

    this.editorCtx.beginPath();
    if (connect) {
      this.editorCtx.moveTo(this.lastX, this.lastY);
      this.editorCtx.lineTo(x, y);
      this.editorCtx.stroke();
    } else {
      this.editorCtx.arc(x, y, radius, 0, Math.PI * 2);
      this.editorCtx.fill();
    }
  }

  async saveEdit() {
    const currentItem = this.item();
    let finalTransparentBlob: Blob;

    if (this.editorCanvas) {
      finalTransparentBlob = await new Promise<Blob>((resolve, reject) => {
        this.editorCanvas.toBlob((blob) => (blob ? resolve(blob) : reject()), 'image/png');
      });
    } else {
      const resp = await fetch(currentItem.transparentForeground!);
      finalTransparentBlob = await resp.blob();
    }

    const framingTransform: FramingTransform = {
      scaleMultiplier: this.framingScale(),
      offsetX: this.framingOffsetX(),
      offsetY: this.framingOffsetY(),
    };

    const studioDataUrl = await composeStudioImage(finalTransparentBlob, framingTransform);
    const transparentUrl = URL.createObjectURL(finalTransparentBlob);

    this.store.updateItemById(currentItem.id, {
      processedImage: studioDataUrl,
      transparentForeground: transparentUrl,
      framingTransform,
    });

    this.saved.emit({
      item: currentItem,
      transform: framingTransform,
      studioImage: studioDataUrl,
      transparentUrl,
    });

    this.modal().close();
  }

  ngOnDestroy() {
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    if (this.currentForegroundBitmap) {
      this.currentForegroundBitmap.close();
      this.currentForegroundBitmap = null;
    }
  }
}
