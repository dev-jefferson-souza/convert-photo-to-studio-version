import { Component, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';

// ─── Tipos ──────────────────────────────────────────────────
type ItemState = 'queued' | 'processing' | 'done' | 'error';

interface ImageItem {
  id: string;
  fileName: string;
  file: File;
  originalPreview: string;
  processedImage: string | null;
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
  readonly isDarkMode = signal(false);
  readonly isProcessing = signal(false);

  // ─── Comparador modal ─────────────────────────────────────
  readonly showComparator = signal(false);
  readonly selectedImage = signal<ImageItem | null>(null);
  readonly sliderPosition = signal(50);
  private isDraggingSlider = false;

  // ─── Textos dinâmicos de loading ──────────────────────────
  readonly loadingText = signal('Processando imagem...');
  readonly isTextFading = signal(false);
  private loadingPhrases = [
    'Analisando a foto...',
    'Separando a roupa do fundo...',
    'Refinando a máscara de recorte...',
    'Aplicando anti-aliasing nas bordas...',
    'Gerando iluminação de estúdio...',
    'Finalizando detalhes...'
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
  readonly totalTime = computed(() =>
    this.images()
      .filter(i => i.state === 'done')
      .reduce((sum, i) => sum + i.processingTime, 0)
  );

  constructor(private http: HttpClient) {}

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
      const t0 = performance.now();

      try {
        const result = await this.processOnServer(item.file);
        const elapsed = Math.round((performance.now() - t0) / 1000);

        this.updateItem(nextIndex, {
          processedImage: result.image_base64,
          state: 'done',
          processingTime: elapsed,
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

  private processOnServer(file: File): Promise<{ status: string; image_base64: string }> {
    return new Promise((resolve, reject) => {
      const formData = new FormData();
      formData.append('file', file);

      this.http
        .post<{ status: string; image_base64: string }>(
          'http://localhost:8000/process',
          formData
        )
        .subscribe({
          next: (res) => resolve(res),
          error: (err) => reject(err),
        });
    });
  }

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

  downloadImage(item: ImageItem) {
    if (item.processedImage) {
      const link = document.createElement('a');
      link.href = item.processedImage;
      link.download = `studio-${item.fileName}`;
      link.click();
    }
  }

  downloadAll() {
    this.images()
      .filter(i => i.state === 'done' && i.processedImage)
      .forEach((item, idx) => {
        setTimeout(() => this.downloadImage(item), idx * 300);
      });
  }

  trackById(_index: number, item: ImageItem): string {
    return item.id;
  }
}
