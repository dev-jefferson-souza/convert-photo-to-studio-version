import { CommonModule } from '@angular/common';
import { Component, computed, signal } from '@angular/core';
import JSZip from 'jszip';
import { composeStudioImage } from './studio-compositor';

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

  // ─── Editor Manual ──────────────────────────────────────────
  editingItem = signal<ImageItem | null>(null);
  brushMode = signal<'erase' | 'restore'>('erase');
  brushSize = signal<number>(20);
  
  private editorCanvas!: HTMLCanvasElement;
  private editorCtx!: CanvasRenderingContext2D;
  private workingCanvas!: HTMLCanvasElement;
  private workingCtx!: CanvasRenderingContext2D;
  
  // Brush Cursor preview signals
  readonly showBrushCursor = signal(false);
  readonly cursorX = signal(0);
  readonly cursorY = signal(0);
  readonly cursorScale = signal(1);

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
  readonly selectedImage = signal<ImageItem | null>(null);
  readonly sliderPosition = signal(50);
  private isDraggingSlider = false;

  // ─── Progresso de download do modelo ──────────────────────
  readonly modelDownloadProgress = signal(0);
  readonly isDownloadingModel = signal(false);
  private modelReady = false;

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
   * Envia a imagem original inteira para o Backend Python
   * e recebe a imagem transparente (PNG) de volta.
   */
  private async processRemotely(file: File): Promise<{transparentUrl: string, studioImage: string}> {
    const formData = new FormData();
    formData.append('file', file);

    try {
      const response = await fetch('http://localhost:8000/process', {
        method: 'POST',
        body: formData
      });

      if (!response.ok) {
        throw new Error(`Erro do servidor: ${response.statusText}`);
      }

      const data = await response.json();
      if (data.status !== 'success') {
        throw new Error('Falha no processamento da imagem');
      }

      // Converte Base64 (PNG transparente) de volta para Blob
      const base64Response = await fetch(data.image_base64);
      const transparentBlob = await base64Response.blob();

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
  openComparator(item: ImageItem) {
    if (item.state !== 'done') return;
    this.selectedImage.set(item);
    this.sliderPosition.set(50);
    this.showComparator.set(true);
  }

  closeComparator() {
    if (this.isDragging()) {
      return;
    }
    this.showComparator.set(false);
    this.selectedImage.set(null);
  }

  onSliderMouseDown(event: MouseEvent) {
    event.preventDefault();
    this.isDraggingSlider = true;
    this.updateSliderFromEvent(event);

    const onMove = (e: MouseEvent) => {
      if (this.isDraggingSlider) this.updateSliderFromEvent(e);
    };
    const onUp = () => {
      this.isDraggingSlider = false;
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  onSliderTouchStart(event: TouchEvent) {
    this.isDraggingSlider = true;
    this.updateSliderFromTouch(event);

    const onMove = (e: TouchEvent) => {
      if (this.isDraggingSlider) this.updateSliderFromTouch(e);
    };
    const onEnd = () => {
      this.isDraggingSlider = false;
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
    };
    document.addEventListener('touchmove', onMove);
    document.addEventListener('touchend', onEnd);
  }

  private updateSliderFromEvent(event: MouseEvent) {
    const container = (event.target as HTMLElement).closest('.comparator-container');
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const percent = Math.max(0, Math.min(100, (x / rect.width) * 100));
    this.sliderPosition.set(percent);
  }

  private updateSliderFromTouch(event: TouchEvent) {
    const container = (event.target as HTMLElement).closest('.comparator-container');
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const x = event.touches[0].clientX - rect.left;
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
    document.body.appendChild(link); // Necessário no Windows/alguns browsers
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async downloadAll() {
    const doneItems = this.images().filter(i => i.state === 'done' && i.processedImage);
    if (doneItems.length === 0) return;

    // Uma imagem: download direto
    if (doneItems.length === 1) {
      this.downloadImage(doneItems[0]);
      return;
    }

    // Múltiplas: gera ZIP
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

  // ─── Editor Manual Logic ────────────────────────────────────
  
  async openEditor(item: ImageItem) {
    const originalPreview = item.originalPreview;
    const transparentForeground = item.transparentForeground;
    if (!transparentForeground || !originalPreview) return;
    this.brushSize.set(20);
    this.zoom.set(1);
    this.panX.set(0);
    this.panY.set(0);
    this.showBrushCursor.set(false);
    this.editingItem.set(item);
    
    // Aguarda o Angular renderizar o modal
    setTimeout(async () => {
      const canvas = document.getElementById('editorCanvas') as HTMLCanvasElement;
      if (!canvas) return;
      
      this.editorCanvas = canvas;
      this.editorCtx = canvas.getContext('2d')!;
      
      this.workingCanvas = document.createElement('canvas');
      this.workingCtx = this.workingCanvas.getContext('2d')!;
      
      // Carrega imagens originais e máscara transparente
      this.originalImageObj = new Image();
      this.originalImageObj.src = originalPreview;
      await new Promise(r => this.originalImageObj.onload = r);
      
      const transImg = new Image();
      transImg.src = transparentForeground;
      await new Promise(r => transImg.onload = r);
      
      // Ajusta tamanho interno dos canvases para bater com a imagem original
      const w = this.originalImageObj.width;
      const h = this.originalImageObj.height;
      this.editorCanvas.width = w;
      this.editorCanvas.height = h;
      this.workingCanvas.width = w;
      this.workingCanvas.height = h;
      
      // Desenha a máscara inicial na working canvas
      this.workingCtx.clearRect(0, 0, w, h);
      this.workingCtx.drawImage(transImg, 0, 0, w, h);
      
      this.renderEditor();
    }, 100);
  }
  
  closeEditor() {
    this.editingItem.set(null);
  }
  
  async saveEdit() {
    const item = this.editingItem();
    if (!item) return;
    
    // Converte a nova workingCanvas (com o recorte corrigido) para Blob
    const newTransparentBlob = await new Promise<Blob>((resolve, reject) => {
      this.workingCanvas.toBlob(blob => blob ? resolve(blob) : reject(), 'image/png');
    });
    
    // Gera novo fundo branco
    const studioDataUrl = await composeStudioImage(newTransparentBlob);
    const transparentUrl = URL.createObjectURL(newTransparentBlob);
    
    // Atualiza estado do item
    const index = this.images().findIndex(i => i.id === item.id);
    if (index !== -1) {
      this.updateItem(index, {
        processedImage: studioDataUrl,
        transparentForeground: transparentUrl
      });
      // Atualiza também se for a selectedImage
      if (this.selectedImage()?.id === item.id) {
        this.selectedImage.set({ ...item, processedImage: studioDataUrl, transparentForeground: transparentUrl });
      }
    }
    
    this.closeEditor();
  }

  updateCursorPosition(event: MouseEvent | TouchEvent) {
    const canvas = document.getElementById('editorCanvas') as HTMLCanvasElement;
    const container = canvas?.parentElement;
    if (!canvas || !container) return;
    
    const rect = container.getBoundingClientRect();
    this.cursorScale.set(rect.width / canvas.width);
    
    let clientX, clientY;
    if (window.TouchEvent && event instanceof TouchEvent) {
      if (event.touches.length > 0) {
        clientX = event.touches[0].clientX;
        clientY = event.touches[0].clientY;
      } else {
        return;
      }
    } else {
      const mouseEvent = event as MouseEvent;
      clientX = mouseEvent.clientX;
      clientY = mouseEvent.clientY;
    }
    
    if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
      this.cursorX.set(clientX - rect.left);
      this.cursorY.set(clientY - rect.top);
      this.showBrushCursor.set(true);
    } else {
      this.showBrushCursor.set(false);
    }
  }

  hideCursor() {
    this.showBrushCursor.set(false);
  }

  onWheel(event: WheelEvent) {
    if (!this.editingItem()) return;
    event.preventDefault();
    
    const zoomIntensity = 0.1;
    const delta = event.deltaY > 0 ? -zoomIntensity : zoomIntensity;
    let newZoom = this.zoom() * (1 + delta);
    newZoom = Math.min(Math.max(0.5, newZoom), 5); // limite de zoom 0.5x a 5x
    
    this.zoom.set(newZoom);
  }

  onCanvasContainerMouseDown(event: MouseEvent) {
    if (event.button === 1 || event.button === 2) {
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
  }
  
  private renderEditor() {
    const w = this.editorCanvas.width;
    const h = this.editorCanvas.height;
    this.editorCtx.clearRect(0, 0, w, h);
    
    // Fundo original levemente transparente para referência
    this.editorCtx.globalAlpha = 0.15;
    this.editorCtx.drawImage(this.originalImageObj, 0, 0, w, h);
    
    // Máscara atualizada em opacidade total
    this.editorCtx.globalAlpha = 1.0;
    this.editorCtx.drawImage(this.workingCanvas, 0, 0, w, h);
  }
  
  private getEventPos(e: MouseEvent | TouchEvent) {
    const rect = this.editorCanvas.getBoundingClientRect();
    const clientX = e instanceof MouseEvent ? e.clientX : e.touches[0].clientX;
    const clientY = e instanceof MouseEvent ? e.clientY : e.touches[0].clientY;
    
    // Mapeia do tamanho visual para o tamanho real do canvas
    const scaleX = this.editorCanvas.width / rect.width;
    const scaleY = this.editorCanvas.height / rect.height;
    
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY
    };
  }
  
  startDraw(e: MouseEvent | TouchEvent) {
    if (e instanceof MouseEvent && e.button !== 0) return;
    e.preventDefault();
    this.isDrawing = true;
    const pos = this.getEventPos(e);
    this.lastX = pos.x;
    this.lastY = pos.y;
    this.applyBrush(pos.x, pos.y);
  }
  
  draw(e: MouseEvent | TouchEvent) {
    if (!this.isDrawing) return;
    e.preventDefault();
    const pos = this.getEventPos(e);
    this.applyBrush(pos.x, pos.y, true);
    this.lastX = pos.x;
    this.lastY = pos.y;
  }
  
  endDraw() {
    this.isDrawing = false;
  }
  
  private applyBrush(x: number, y: number, connect: boolean = false) {
    const mode = this.brushMode();
    const radius = this.brushSize() * (this.editorCanvas.width / 500); // Scale brush dynamically
    
    this.workingCtx.lineCap = 'round';
    this.workingCtx.lineJoin = 'round';
    this.workingCtx.lineWidth = radius * 2;
    
    if (mode === 'erase') {
      this.workingCtx.globalCompositeOperation = 'destination-out';
      this.workingCtx.strokeStyle = 'rgba(0,0,0,1)';
      
      this.workingCtx.beginPath();
      if (connect) {
        this.workingCtx.moveTo(this.lastX, this.lastY);
        this.workingCtx.lineTo(x, y);
      } else {
        this.workingCtx.moveTo(x, y);
        this.workingCtx.lineTo(x, y);
      }
      this.workingCtx.stroke();
    } else {
      // Restore mode
      this.workingCtx.globalCompositeOperation = 'source-over';
      
      this.workingCtx.save();
      this.workingCtx.beginPath();
      if (connect) {
        this.workingCtx.moveTo(this.lastX, this.lastY);
        this.workingCtx.lineTo(x, y);
      } else {
        this.workingCtx.moveTo(x, y);
        this.workingCtx.lineTo(x, y);
      }
      
      // Instead of simple stroke, we create a clipping region around the stroke 
      // and draw the original image over it to restore pixels
      // To do this easily, we can use a temporary canvas or just clip context
      
      // Criar path largo para o clip
      const path = new Path2D();
      path.arc(x, y, radius, 0, Math.PI * 2);
      if (connect) {
         // aproximação com vários círculos
         const dx = x - this.lastX;
         const dy = y - this.lastY;
         const dist = Math.sqrt(dx*dx + dy*dy);
         const steps = Math.max(1, dist / 5);
         for (let i=0; i<steps; i++) {
            const nx = this.lastX + dx * (i/steps);
            const ny = this.lastY + dy * (i/steps);
            path.arc(nx, ny, radius, 0, Math.PI * 2);
         }
      }
      
      this.workingCtx.clip(path);
      this.workingCtx.drawImage(this.originalImageObj, 0, 0, this.workingCanvas.width, this.workingCanvas.height);
      this.workingCtx.restore();
    }
    
    this.renderEditor();
  }
}
