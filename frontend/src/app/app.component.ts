import { CommonModule } from '@angular/common';
import { Component, computed, signal } from '@angular/core';
import JSZip from 'jszip';
import { environment } from '../environments/environment';
import {
  composeStudioImage,
  composeAlignedOriginalImage,
  analyzeSubjectFraming,
  FINAL_CANVAS_WIDTH,
  FINAL_CANVAS_HEIGHT,
  FramingTransform
} from './studio-compositor';

// ─── Config ─────────────────────────────────────────────────
const MAX_PROCESSING_SIZE = 1024;

// ─── Tipos ──────────────────────────────────────────────────
type ItemState = 'queued' | 'processing' | 'done' | 'error';

interface ImageItem {
  id: string;
  fileName: string;
  file: File;
  originalPreview: string;
  processedImage: string | null;
  transparentForeground?: string;
  framingTransform?: FramingTransform;
  state: ItemState;
  processingTime: number;
  errorMessage: string | null;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
})
export class AppComponent {
  // ─── Estado global ────────────────────────────────────────
  readonly images = signal<ImageItem[]>([]);
  readonly isDragging = signal(false);
  readonly isDarkMode = signal(localStorage.getItem('theme') === 'dark');
  readonly isProcessing = signal(false);

  // ─── Editor Modal (Enquadramento + Retoque) ─────────────────
  editingItem = signal<ImageItem | null>(null);
  editorTab = signal<'framing' | 'brush'>('framing');
  isEditorLoading = signal<boolean>(true);
  isClosingEditor = signal<boolean>(false);

  // Retoque / Pincel
  brushMode = signal<'erase' | 'restore'>('erase');
  brushSize = signal<number>(25);
  readonly canUndo = signal<boolean>(false);
  readonly canRedo = signal<boolean>(false);

  private editorCanvas!: HTMLCanvasElement;
  private editorCtx!: CanvasRenderingContext2D;


  // Enquadramento / Posicionamento
  readonly framingScale = signal<number>(1.0);
  readonly framingOffsetX = signal<number>(0);
  readonly framingOffsetY = signal<number>(0);
  readonly snapEnabled = signal<boolean>(true);
  readonly isSnapActiveX = signal<boolean>(false);
  readonly isSnapActiveY = signal<boolean>(false);
  readonly snapGuideY = signal<number | null>(null);
  readonly snapLabelX = signal<string>('');
  readonly snapLabelY = signal<string>('');

  private framingCanvas!: HTMLCanvasElement;
  private framingCtx!: CanvasRenderingContext2D;
  private currentAnalysis: any = null;
  private currentForegroundBitmap: ImageBitmap | null = null;
  private isDraggingSubject = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragInitialOffsetX = 0;
  private dragInitialOffsetY = 0;

  // Brush Cursor preview signals (coordenadas locais relativas ao canvas)
  readonly showBrushCursor = signal(false);
  readonly cursorX = signal(0);
  readonly cursorY = signal(0);


  // Zoom & Pan signals
  readonly zoom = signal(1);
  readonly panX = signal(0);
  readonly panY = signal(0);
  readonly isDraggingPan = signal(false);
  private panStartX = 0;
  private panStartY = 0;

  private originalImageObj!: HTMLImageElement;
  private isDrawing = false;
  private lastX = 0;
  private lastY = 0;

  // ─── Comparador modal ─────────────────────────────────────
  readonly showComparator = signal(false);
  readonly isClosingComparator = signal<boolean>(false);
  readonly selectedImage = signal<ImageItem | null>(null);
  readonly alignedOriginalPreview = signal<string | null>(null);
  readonly isAligningComparator = signal<boolean>(false);
  readonly sliderPosition = signal(50);
  private isDraggingSlider = false;
  private justFinishedDraggingSlider = false;
  private sliderContainerRect: DOMRect | null = null;




  // ─── Progresso de download do modelo ──────────────────────
  readonly modelDownloadProgress = signal(0);
  readonly isDownloadingModel = signal(false);
  private modelReady = false;

  // ─── Resolução Alvo (1440p vs Original) ─────────────────
  readonly targetResolution = signal<'1440p' | 'original'>(
    (localStorage.getItem('target_resolution') as '1440p' | 'original') || '1440p'
  );

  setTargetResolution(res: '1440p' | 'original') {
    this.targetResolution.set(res);
    localStorage.setItem('target_resolution', res);
  }

  // ─── Status de Fallback de Hardware (GPU vs CPU) ───────────
  readonly isCpuFallbackActive = signal<boolean>(false);

  // ─── Textos dinâmicos de loading ──────────────────────────
  readonly loadingText = signal('Processando imagem...');
  readonly isTextFading = signal(false);
  private loadingPhrases = [
    'Analisando a foto...',
    'Detectando o sujeito principal...',
    'Refinando o recorte...',
    'Suavizando as bordas...',
    'Aplicando iluminação de estúdio...',
    'Finalizando...'
  ];
  private textIntervalId: any;

  // ─── Computeds ────────────────────────────────────────────
  readonly hasImages = computed(() => this.images().length > 0);
  readonly totalCount = computed(() => this.images().length);
  readonly doneCount = computed(() => this.images().filter(i => i.state === 'done').length);
  readonly errorCount = computed(() => this.images().filter(i => i.state === 'error').length);
  readonly allDone = computed(() =>
    this.images().length > 0 &&
    this.images().every(i => i.state === 'done' || i.state === 'error')
  );
  readonly formattedTotalTime = computed(() => {
    const totalSeconds = this.images()
      .filter(i => i.state === 'done')
      .reduce((sum, i) => sum + i.processingTime, 0);

    if (totalSeconds < 60) {
      return `${totalSeconds.toFixed(1)}s`;
    }
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = Math.floor(totalSeconds % 60);
    return `${minutes}m ${seconds}s`;
  });

  // ─── Drag & Drop ──────────────────────────────────────────
  onDragEnter(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragging.set(true);
  }

  onDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
  }

  onDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragging.set(false);
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragging.set(false);

    if (event.dataTransfer?.files?.length) {
      this.handleFiles(event.dataTransfer.files);
    }
  }

  // ─── File Input ───────────────────────────────────────────
  onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      this.handleFiles(input.files);
      input.value = '';
    }
  }

  // ─── Core Logic ───────────────────────────────────────────
  handleFiles(fileList: FileList) {
    const newItems: ImageItem[] = [];

    const readPromises: Promise<void>[] = [];

    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      if (!file.type.startsWith('image/')) continue;

      const item: ImageItem = {
        id: `${Date.now()}-${i}`,
        fileName: file.name,
        file,
        originalPreview: '',
        processedImage: null,
        state: 'queued',
        processingTime: 0,
        errorMessage: null,
      };

      const p = new Promise<void>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => {
          item.originalPreview = reader.result as string;
          resolve();
        };
        reader.readAsDataURL(file);
      });

      readPromises.push(p);
      newItems.push(item);
    }

    // Após todos os previews carregarem, atualiza o state e inicia o processamento
    Promise.all(readPromises).then(() => {
      this.images.update(prev => [...prev, ...newItems]);
      if (!this.isProcessing()) {
        this.processQueue();
      }
    });
  }

  // ─── Fila de Processamento Sequencial ─────────────────────
  private async processQueue() {
    this.isProcessing.set(true);
    this.startLoadingTextCycle();

    while (true) {
      // Pega o próximo item na fila
      const items = this.images();
      const nextIndex = items.findIndex(i => i.state === 'queued');

      if (nextIndex === -1) break; // Nada mais na fila

      // Marca como "processing"
      this.updateItem(nextIndex, { state: 'processing' });

      const item = this.images()[nextIndex];
      const startTime = performance.now();

      try {
        const result: any = await this.processRemotely(item.file);
        const endTime = performance.now();
        const timeInSeconds = Number(((endTime - startTime) / 1000).toFixed(1));

        this.updateItem(nextIndex, {
          state: 'done',
          processedImage: result.studioImage,
          transparentForeground: result.transparentUrl,
          processingTime: timeInSeconds,
        });
      } catch (err) {
        console.error(err);
        this.updateItem(nextIndex, {
          state: 'error',
          errorMessage: 'Falha no processamento',
        });
      }
    }

    this.stopLoadingTextCycle();
    this.isProcessing.set(false);
  }

  /**
   * Prepara o arquivo para upload: se a resolução alvo for 1440p e a imagem
   * for maior que 2560px, redimensiona no navegador para otimizar tráfego.
   */
  private async prepareFileForUpload(file: File): Promise<File> {
    if (this.targetResolution() === 'original') {
      return file;
    }

    return new Promise<File>((resolve) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const maxSide = Math.max(img.naturalWidth, img.naturalHeight);
        const TARGET_MAX = 2560; // Padrão 1440p / 2K

        if (maxSide <= TARGET_MAX) {
          resolve(file);
          return;
        }

        const scale = TARGET_MAX / maxSide;
        const targetW = Math.round(img.naturalWidth * scale);
        const targetH = Math.round(img.naturalHeight * scale);

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(file);
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, targetW, targetH);

        canvas.toBlob((blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const resizedFile = new File([blob], file.name, { type: file.type || 'image/jpeg' });
          resolve(resizedFile);
        }, file.type || 'image/jpeg', 0.95);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(file);
      };
      img.src = url;
    });
  }

  /**
   * Envia a imagem para o Backend (Hugging Face Spaces em Prod ou Localhost em Dev)
   * e recebe a imagem transparente (PNG direto ou Base64) de volta.
   */
  private async processRemotely(file: File): Promise<{ transparentUrl: string, studioImage: string }> {
    const fileToUpload = await this.prepareFileForUpload(file);
    const formData = new FormData();
    formData.append('file', fileToUpload);

    try {
      const response = await fetch(environment.apiUrl, {
        method: 'POST',
        body: formData
      });

      if (!response.ok) {
        throw new Error(`Erro do servidor: ${response.statusText}`);
      }

      // Detecta se o backend acionou fallback para CPU por esgotamento de cota de GPU
      const computeEngine = response.headers.get('x-compute-engine');
      const quotaExceeded = response.headers.get('x-quota-exceeded');
      if (computeEngine === 'cpu' || quotaExceeded === 'true') {
        this.isCpuFallbackActive.set(true);
      }

      const contentType = response.headers.get('content-type') || '';
      let transparentBlob: Blob;

      if (contentType.includes('application/json')) {
        const data = await response.json();
        if (data.status !== 'success') {
          throw new Error('Falha no processamento da imagem');
        }
        const base64Response = await fetch(data.image_base64);
        transparentBlob = await base64Response.blob();
      } else {
        // Resposta binária direta (PNG/WebP)
        transparentBlob = await response.blob();
      }

      const transparentUrl = URL.createObjectURL(transparentBlob);
      const studioImage = await composeStudioImage(transparentBlob);

      return { transparentUrl, studioImage };

    } catch (e) {
      console.error("Backend Error:", e);
      throw e;
    }
  }

  // Código do WebWorker removido (agora processado remotamente)

  private updateItem(index: number, changes: Partial<ImageItem>) {
    this.images.update(items => {
      const updated = [...items];
      updated[index] = { ...updated[index], ...changes };
      return updated;
    });
  }

  // ─── Comparador ───────────────────────────────────────────
  async openComparator(item: ImageItem) {
    if (item.state !== 'done' || !item.processedImage) return;
    this.selectedImage.set(item);
    this.sliderPosition.set(50);
    this.alignedOriginalPreview.set(null);
    this.isAligningComparator.set(true);
    this.showComparator.set(true);

    try {
      let transparentBlob: Blob;
      if (item.transparentForeground) {
        const resp = await fetch(item.transparentForeground);
        transparentBlob = await resp.blob();
      } else {
        transparentBlob = this.dataUrlToBlob(item.processedImage);
      }

      const alignedUrl = await composeAlignedOriginalImage(
        item.originalPreview,
        transparentBlob,
        item.framingTransform
      );
      this.alignedOriginalPreview.set(alignedUrl);
    } catch (e) {
      console.warn('Fallback para original preview:', e);
      this.alignedOriginalPreview.set(item.originalPreview);
    } finally {
      this.isAligningComparator.set(false);
    }
  }

  closeComparator() {
    if (this.isDragging() || this.isClosingComparator() || this.isDraggingSlider || this.justFinishedDraggingSlider) {
      return;
    }
    this.isClosingComparator.set(true);
    setTimeout(() => {
      this.showComparator.set(false);
      this.selectedImage.set(null);
      this.alignedOriginalPreview.set(null);
      this.isClosingComparator.set(false);
    }, 200);
  }

  onSliderMouseDown(event: MouseEvent) {
    event.preventDefault();
    const container = (event.target as HTMLElement).closest('.comparator-container') as HTMLElement;
    if (!container) return;
    this.sliderContainerRect = container.getBoundingClientRect();
    this.isDraggingSlider = true;
    this.updateSliderPos(event.clientX);

    const onMove = (e: MouseEvent) => {
      if (this.isDraggingSlider) {
        e.preventDefault();
        this.updateSliderPos(e.clientX);
      }
    };
    const onUp = () => {
      this.isDraggingSlider = false;
      this.justFinishedDraggingSlider = true;
      setTimeout(() => this.justFinishedDraggingSlider = false, 150);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  onSliderTouchStart(event: TouchEvent) {
    const container = (event.target as HTMLElement).closest('.comparator-container') as HTMLElement;
    if (!container) return;
    this.sliderContainerRect = container.getBoundingClientRect();
    this.isDraggingSlider = true;
    if (event.touches.length > 0) {
      this.updateSliderPos(event.touches[0].clientX);
    }

    const onMove = (e: TouchEvent) => {
      if (this.isDraggingSlider && e.touches.length > 0) {
        this.updateSliderPos(e.touches[0].clientX);
      }
    };
    const onEnd = () => {
      this.isDraggingSlider = false;
      this.justFinishedDraggingSlider = true;
      setTimeout(() => this.justFinishedDraggingSlider = false, 150);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
    };
    window.addEventListener('touchmove', onMove);
    window.addEventListener('touchend', onEnd);
  }

  private updateSliderPos(clientX: number) {
    if (!this.sliderContainerRect) return;
    const rect = this.sliderContainerRect;
    const x = clientX - rect.left;
    const percent = Math.max(0, Math.min(100, (x / rect.width) * 100));
    this.sliderPosition.set(percent);
  }


  // ─── Loading Text Cycle ───────────────────────────────────
  private startLoadingTextCycle() {
    let index = 0;
    this.loadingText.set(this.loadingPhrases[0]);
    this.isTextFading.set(false);

    this.textIntervalId = setInterval(() => {
      this.isTextFading.set(true);
      setTimeout(() => {
        index = (index + 1) % this.loadingPhrases.length;
        this.loadingText.set(this.loadingPhrases[index]);
        this.isTextFading.set(false);
      }, 300);
    }, 2000);
  }

  private stopLoadingTextCycle() {
    if (this.textIntervalId) {
      clearInterval(this.textIntervalId);
    }
  }

  // ─── Actions ──────────────────────────────────────────────
  toggleTheme() {
    this.isDarkMode.update(v => !v);
    localStorage.setItem('theme', this.isDarkMode() ? 'dark' : 'light');
  }

  reset() {
    this.images.set([]);
    this.showComparator.set(false);
    this.selectedImage.set(null);
    this.isProcessing.set(false);
    this.stopLoadingTextCycle();
    this.isCpuFallbackActive.set(false);
  }

  addMore(fileInput: HTMLInputElement) {
    fileInput.click();
  }

  /**
   * Converte data URL para Blob para download confiável.
   */
  private dataUrlToBlob(dataUrl: string): Blob {
    const [header, b64] = dataUrl.split(',');
    const mime = header.match(/:(.*?);/)?.[1] || 'image/jpeg';
    const bytes = atob(b64);
    const arr = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  /**
   * Gera nome de arquivo com extensão .jpg garantida.
   */
  private studioFileName(originalName: string): string {
    const baseName = originalName.replace(/\.[^.]+$/, '');
    return `studio-${baseName}.jpg`;
  }

  downloadImage(item: ImageItem) {
    if (!item.processedImage) return;

    const blob = this.dataUrlToBlob(item.processedImage);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = this.studioFileName(item.fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async downloadAll() {
    const doneItems = this.images().filter(i => i.state === 'done' && i.processedImage);
    if (doneItems.length === 0) return;

    if (doneItems.length === 1) {
      this.downloadImage(doneItems[0]);
      return;
    }

    const zip = new JSZip();
    for (const item of doneItems) {
      const blob = this.dataUrlToBlob(item.processedImage!);
      zip.file(this.studioFileName(item.fileName), blob);
    }

    const zipBlob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(zipBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'studio-images.zip';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  trackById(_index: number, item: ImageItem): string {
    return item.id;
  }

  // ─── Editor Manual Logic (Enquadramento + Retoque) ─────────

  async openEditor(item: ImageItem, initialTab: 'framing' | 'brush' = 'framing') {

    const originalPreview = item.originalPreview;
    const transparentForeground = item.transparentForeground;
    if (!transparentForeground || !originalPreview) return;

    this.isEditorLoading.set(true);
    this.editorTab.set(initialTab);
    this.brushSize.set(25);
    this.zoom.set(1);
    this.panX.set(0);
    this.panY.set(0);
    this.showBrushCursor.set(false);

    // Restaura ou inicializa transformações de enquadramento
    const initialTransform = item.framingTransform || { scaleMultiplier: 1.0, offsetX: 0, offsetY: 0 };
    this.framingScale.set(initialTransform.scaleMultiplier);
    this.framingOffsetX.set(initialTransform.offsetX);
    this.framingOffsetY.set(initialTransform.offsetY);
    this.isSnapActiveX.set(false);
    this.isSnapActiveY.set(false);

    this.editingItem.set(item);

    setTimeout(async () => {
      await this.initEditorResources(item);
      this.isEditorLoading.set(false);
    }, 80);
  }

  private async initEditorResources(item: ImageItem) {
    // 1. Carrega imagem original e imagem transparente
    this.originalImageObj = new Image();
    this.originalImageObj.src = item.originalPreview;
    await new Promise(r => this.originalImageObj.onload = r);

    const transImg = new Image();
    transImg.src = item.transparentForeground!;
    await new Promise(r => transImg.onload = r);

    // 2. Cria ImageBitmap para análise de enquadramento
    this.currentForegroundBitmap = await createImageBitmap(transImg);
    const { analysis } = await analyzeSubjectFraming(this.currentForegroundBitmap);
    this.currentAnalysis = analysis;

    // 3. Inicializa Canvas de Retoque (Brush) com Camadas de Alta Performance
    const brushCanvas = document.getElementById('editorCanvas') as HTMLCanvasElement;
    const bgCanvas = document.getElementById('editorBgCanvas') as HTMLCanvasElement;
    if (brushCanvas && bgCanvas) {
      this.editorCanvas = brushCanvas;
      this.editorCtx = brushCanvas.getContext('2d', { willReadFrequently: true })!;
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

      // Camada 1: Fundo estático renderizado 1 única vez
      this.editorBgCtx.clearRect(0, 0, w, h);
      this.editorBgCtx.fillStyle = '#ffffff';
      this.editorBgCtx.fillRect(0, 0, w, h);
      this.editorBgCtx.globalAlpha = 0.25;
      this.editorBgCtx.drawImage(this.originalImageObj, 0, 0, w, h);

      // Camada 2: Imagem recortada ativa na GPU
      this.editorCtx.clearRect(0, 0, w, h);
      this.editorCtx.drawImage(transImg, 0, 0, w, h);

      // Pré-renderiza canvas de referência para o restaurador na GPU
      const origResized = document.createElement('canvas');
      origResized.width = w;
      origResized.height = h;
      const origResizedCtx = origResized.getContext('2d')!;
      origResizedCtx.drawImage(this.originalImageObj, 0, 0, w, h);
      this.originalPattern = this.editorCtx.createPattern(origResized, 'no-repeat');

      // Salva máscara inicial e reseta histórico de Undo/Redo na GPU (zero stalls)
      this.initialMaskCanvas = document.createElement('canvas');
      this.initialMaskCanvas.width = w;
      this.initialMaskCanvas.height = h;
      this.initialMaskCanvas.getContext('2d')!.drawImage(this.editorCanvas, 0, 0);

      this.undoStack = [];
      this.redoStack = [];
      this.canUndo.set(false);
      this.canRedo.set(false);
    }


    // 4. Inicializa Canvas de Enquadramento (Framing)
    const framingCanvas = document.getElementById('framingCanvas') as HTMLCanvasElement;
    if (framingCanvas) {
      this.framingCanvas = framingCanvas;
      this.framingCtx = framingCanvas.getContext('2d')!;
      this.framingCanvas.width = FINAL_CANVAS_WIDTH;
      this.framingCanvas.height = FINAL_CANVAS_HEIGHT;
      this.renderFraming();
    }
  }

  async switchTab(tab: 'framing' | 'brush') {
    this.editorTab.set(tab);

    if (tab === 'framing' && this.editorCanvas) {
      // Atualiza o bitmap de enquadramento com as correções feitas na borracha
      const blob = await new Promise<Blob>((resolve) => this.editorCanvas.toBlob(b => resolve(b!), 'image/png'));
      if (this.currentForegroundBitmap) {
        this.currentForegroundBitmap.close();
      }
      this.currentForegroundBitmap = await createImageBitmap(blob);
      const { analysis } = await analyzeSubjectFraming(this.currentForegroundBitmap);
      this.currentAnalysis = analysis;
    }

    setTimeout(() => {
      if (tab === 'framing') {
        const framingCanvas = document.getElementById('framingCanvas') as HTMLCanvasElement;
        if (framingCanvas) {
          this.framingCanvas = framingCanvas;
          this.framingCtx = framingCanvas.getContext('2d')!;
          this.framingCanvas.width = FINAL_CANVAS_WIDTH;
          this.framingCanvas.height = FINAL_CANVAS_HEIGHT;
          this.renderFraming();
        }
      }
    }, 50);
  }



  // ─── Renderização do Enquadramento (Canvas 1080x1350) ───────
  renderFraming() {
    if (!this.framingCanvas || !this.framingCtx || !this.currentAnalysis || !this.currentForegroundBitmap) return;

    const ctx = this.framingCtx;
    const analysis = this.currentAnalysis;
    const scaleMult = this.framingScale();
    const offX = this.framingOffsetX();
    const offY = this.framingOffsetY();

    // 1. Limpa fundo com branco de estúdio
    ctx.fillStyle = '#ffffff';

    ctx.fillRect(0, 0, FINAL_CANVAS_WIDTH, FINAL_CANVAS_HEIGHT);

    // 2. Calcula dimensões e posição
    const currentScale = analysis.baseScale * scaleMult;
    const drawW = analysis.subjectWidth * currentScale;
    const drawH = analysis.subjectHeight * currentScale;

    const drawX = analysis.baseDrawX + (analysis.baseDrawW - drawW) / 2 + offX;
    const drawY = analysis.baseDrawY + (analysis.isBottomCut ? (analysis.baseDrawH - drawH) : (analysis.baseDrawH - drawH) / 2) + offY;

    // 3. Desenha o sujeito recortado
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      this.currentForegroundBitmap,
      analysis.minX, analysis.minY, analysis.subjectWidth, analysis.subjectHeight,
      drawX, drawY, drawW, drawH
    );

    // 4. Desenha linhas de guia / réguas / snap magnético
    this.renderGuidesAndSnap(ctx, drawX, drawY, drawW, drawH);
  }

  private renderGuidesAndSnap(ctx: CanvasRenderingContext2D, drawX: number, drawY: number, drawW: number, drawH: number) {
    const targetCenterX = FINAL_CANVAS_WIDTH / 2;
    const targetCenterY = FINAL_CANVAS_HEIGHT / 2;

    ctx.save();

    // ─── Guia Vertical (Eixo X) ──────────────────────────────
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

    // ─── Guia Horizontal (Eixo Y) ────────────────────────────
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
      // Guia central suave padrão
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.06)';
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(0, targetCenterY);
      ctx.lineTo(FINAL_CANVAS_WIDTH, targetCenterY);
      ctx.stroke();
    }

    // Caixa delimitadora ao redor do sujeito
    ctx.strokeStyle = 'rgba(255, 59, 143, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(drawX, drawY, drawW, drawH);

    ctx.restore();
  }

  // ─── Eventos de Mouse/Touch no Enquadramento ─────────────────
  onFramingMouseDown(event: MouseEvent | TouchEvent) {
    if (event instanceof MouseEvent && event.button !== 0) return;
    event.preventDefault();

    this.isDraggingSubject = true;
    const clientX = event instanceof MouseEvent ? event.clientX : event.touches[0].clientX;
    const clientY = event instanceof MouseEvent ? event.clientY : event.touches[0].clientY;

    this.dragStartX = clientX;
    this.dragStartY = clientY;
    this.dragInitialOffsetX = this.framingOffsetX();
    this.dragInitialOffsetY = this.framingOffsetY();
  }

  onFramingMouseMove(event: MouseEvent | TouchEvent) {
    if (!this.isDraggingSubject || !this.currentAnalysis) return;
    event.preventDefault();

    const clientX = event instanceof MouseEvent ? event.clientX : event.touches[0].clientX;
    const clientY = event instanceof MouseEvent ? event.clientY : event.touches[0].clientY;

    const rect = this.framingCanvas.getBoundingClientRect();
    const scaleFactor = FINAL_CANVAS_WIDTH / rect.width;

    let deltaX = (clientX - this.dragStartX) * scaleFactor;
    let deltaY = (clientY - this.dragStartY) * scaleFactor;

    let targetOffsetX = this.dragInitialOffsetX + deltaX;
    let targetOffsetY = this.dragInitialOffsetY + deltaY;

    // ─── Trava Magnética Inteligente (Smart Snap nos 2 Eixos) ──
    if (this.snapEnabled()) {
      const snapThreshold = 18; // sensibilidade magnética em pixels

      const analysis = this.currentAnalysis;
      const currentScale = analysis.baseScale * this.framingScale();
      const drawW = analysis.subjectWidth * currentScale;
      const drawH = analysis.subjectHeight * currentScale;

      const nominalDrawX = analysis.baseDrawX + (analysis.baseDrawW - drawW) / 2;
      const nominalDrawY = analysis.baseDrawY + (analysis.isBottomCut ? (analysis.baseDrawH - drawH) : (analysis.baseDrawH - drawH) / 2);

      // 1. Snap no Centro Horizontal (X = 540)
      const currentDrawX = nominalDrawX + targetOffsetX;
      const currentCenterX = currentDrawX + drawW / 2;
      const distCenterX = currentCenterX - (FINAL_CANVAS_WIDTH / 2);

      if (Math.abs(distCenterX) < snapThreshold) {
        targetOffsetX = (FINAL_CANVAS_WIDTH / 2) - nominalDrawX - (drawW / 2);
        this.isSnapActiveX.set(true);
        this.snapLabelX.set('Centro Horizontal');
      } else {
        this.isSnapActiveX.set(false);
      }

      // 2. Snap Vertical (Base, Topo e Centro Vertical)
      const currentDrawY = nominalDrawY + targetOffsetY;
      const distBottom = (currentDrawY + drawH) - FINAL_CANVAS_HEIGHT;
      const distTop = currentDrawY - 0;
      const currentCenterY = currentDrawY + drawH / 2;
      const distCenterY = currentCenterY - (FINAL_CANVAS_HEIGHT / 2);

      if (Math.abs(distBottom) < snapThreshold) {
        // Snap na Base Inferior (Y = 1350)
        targetOffsetY = FINAL_CANVAS_HEIGHT - nominalDrawY - drawH;
        this.isSnapActiveY.set(true);
        this.snapGuideY.set(FINAL_CANVAS_HEIGHT - 1);
        this.snapLabelY.set('Alinhado na Base');
      } else if (Math.abs(distTop) < snapThreshold) {
        // Snap no Topo Superior (Y = 0)
        targetOffsetY = 0 - nominalDrawY;
        this.isSnapActiveY.set(true);
        this.snapGuideY.set(1);
        this.snapLabelY.set('Alinhado no Topo');
      } else if (Math.abs(distCenterY) < snapThreshold) {
        // Snap no Centro Vertical (Y = 675)
        targetOffsetY = (FINAL_CANVAS_HEIGHT / 2) - nominalDrawY - (drawH / 2);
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

    this.framingOffsetX.set((FINAL_CANVAS_WIDTH / 2) - nominalDrawX - (drawW / 2));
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
    const nominalDrawY = analysis.baseDrawY + (analysis.isBottomCut ? (analysis.baseDrawH - drawH) : (analysis.baseDrawH - drawH) / 2);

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
    const nominalDrawY = analysis.baseDrawY + (analysis.isBottomCut ? (analysis.baseDrawH - drawH) : (analysis.baseDrawH - drawH) / 2);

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


  closeEditor() {
    if (this.isClosingEditor()) return;
    this.isClosingEditor.set(true);
    setTimeout(() => {
      this.editingItem.set(null);
      if (this.currentForegroundBitmap) {
        this.currentForegroundBitmap.close();
        this.currentForegroundBitmap = null;
      }
      this.isClosingEditor.set(false);
    }, 200);
  }


  async saveEdit() {
    const item = this.editingItem();
    if (!item) return;

    // 1. Obtém o Blob do recorte transparente (se alterado na aba de retoque)
    let finalTransparentBlob: Blob;
    if (this.editorCanvas) {
      finalTransparentBlob = await new Promise<Blob>((resolve, reject) => {
        this.editorCanvas.toBlob(blob => blob ? resolve(blob) : reject(), 'image/png');
      });
    } else {
      const resp = await fetch(item.transparentForeground!);
      finalTransparentBlob = await resp.blob();
    }


    // 2. Aplica a transformação de enquadramento definida pelo usuário
    const framingTransform: FramingTransform = {
      scaleMultiplier: this.framingScale(),
      offsetX: this.framingOffsetX(),
      offsetY: this.framingOffsetY(),
    };

    // 3. Compõe a imagem final com o enquadramento personalizado
    const studioDataUrl = await composeStudioImage(finalTransparentBlob, framingTransform);
    const transparentUrl = URL.createObjectURL(finalTransparentBlob);

    // 4. Atualiza o item na lista
    const index = this.images().findIndex(i => i.id === item.id);
    if (index !== -1) {
      this.updateItem(index, {
        processedImage: studioDataUrl,
        transparentForeground: transparentUrl,
        framingTransform: framingTransform
      });
      if (this.selectedImage()?.id === item.id) {
        this.selectedImage.set({
          ...item,
          processedImage: studioDataUrl,
          transparentForeground: transparentUrl,
          framingTransform: framingTransform
        });
      }
    }

    // 5. Se o comparador estiver aberto em segundo plano, re-alinha a foto original com o novo enquadramento
    if (this.showComparator()) {
      this.isAligningComparator.set(true);
      composeAlignedOriginalImage(item.originalPreview, finalTransparentBlob, framingTransform)
        .then(alignedUrl => {
          this.alignedOriginalPreview.set(alignedUrl);
        })
        .catch(err => {
          console.warn('Erro ao atualizar comparador pós-edição:', err);
        })
        .finally(() => {
          this.isAligningComparator.set(false);
        });
    }

    this.closeEditor();
  }

  // ─── Otimizações de Renderização e Cursor do Retoque ──────
  private originalPattern: CanvasPattern | null = null;
  private editorBgCanvas: HTMLCanvasElement | null = null;
  private editorBgCtx: CanvasRenderingContext2D | null = null;
  private initialMaskCanvas: HTMLCanvasElement | null = null;
  private undoStack: HTMLCanvasElement[] = [];
  private redoStack: HTMLCanvasElement[] = [];

  onUnifiedMouseMove(event: MouseEvent) {
    const container = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.cursorX.set(event.clientX - container.left);
    this.cursorY.set(event.clientY - container.top);

    if (this.editorCanvas) {
      const canvasRect = this.editorCanvas.getBoundingClientRect();
      const isInside = event.clientX >= canvasRect.left && event.clientX <= canvasRect.right &&
        event.clientY >= canvasRect.top && event.clientY <= canvasRect.bottom;
      this.showBrushCursor.set(isInside);
    }

    if (this.isDrawing) {
      this.drawFast(event.clientX, event.clientY);
    }
  }

  onUnifiedTouchStart(event: TouchEvent) {
    if (event.touches.length > 0) {
      const touch = event.touches[0];
      this.startDrawFast(touch.clientX, touch.clientY);
    }
  }

  onUnifiedTouchMove(event: TouchEvent) {
    if (event.touches.length > 0) {
      const touch = event.touches[0];
      if (this.isDrawing) {
        this.drawFast(touch.clientX, touch.clientY);
      }
    }
  }

  hideCursor() {
    this.showBrushCursor.set(false);
  }

  onWheel(event: WheelEvent) {
    if (!this.editingItem() || this.editorTab() !== 'brush') return;
    event.preventDefault();

    const zoomIntensity = 0.15;
    const delta = event.deltaY < 0 ? zoomIntensity : -zoomIntensity;
    let newZoom = this.zoom() * (1 + delta);
    newZoom = Math.min(Math.max(0.5, newZoom), 5.0);

    this.zoom.set(newZoom);
  }

  resetZoom() {
    this.zoom.set(1.0);
    this.panX.set(0);
    this.panY.set(0);
  }

  onCanvasContainerMouseDown(event: MouseEvent) {
    if (event.button === 0) {
      // Botão esquerdo: Inicia o Retoque / Borracha
      this.startDrawFast(event.clientX, event.clientY);
    } else if (event.button === 1 || event.button === 2) {
      // Botão meio ou direito: Pan / Mover imagem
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
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    }
  }

  onCanvasContainerMouseUp() {
    this.isDraggingPan.set(false);
    this.endDraw();
  }

  // ─── Histórico de Retoque por Offscreen Canvas (Zero GPU Stalls) ───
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
    if (!this.editingItem() || this.editorTab() !== 'brush') return;

    // Ctrl+Z / Cmd+Z -> Undo
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
      event.preventDefault();
      this.undo();
    }
    // Ctrl+Y ou Ctrl+Shift+Z -> Redo
    else if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === 'y' || (event.key.toLowerCase() === 'z' && event.shiftKey))) {
      event.preventDefault();
      this.redo();
    }
  }

  private getEventCoords(clientX: number, clientY: number) {
    const rect = this.editorCanvas.getBoundingClientRect();
    // Razão exata de 0.0 a 1.0 dentro do canvas com qualquer Zoom/Pan
    const normX = (clientX - rect.left) / rect.width;
    const normY = (clientY - rect.top) / rect.height;

    return {
      x: normX * this.editorCanvas.width,
      y: normY * this.editorCanvas.height,
      scaleFactor: this.editorCanvas.width / rect.width,
      isInside: normX >= 0 && normX <= 1 && normY >= 0 && normY <= 1
    };
  }

  private startDrawFast(clientX: number, clientY: number) {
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
}






