import { Injectable, computed, inject, signal } from '@angular/core';
import { composeStudioImage } from '../../features/editor/services/studio-compositor.service';
import { ImageItem, TargetResolution } from '../../shared/models/image-item.model';
import { prepareFileForUpload } from '../../shared/utils/canvas.utils';
import { ApiService } from '../services/api.service';

@Injectable({
  providedIn: 'root',
})
export class PhotoStudioStore {
  private apiService = inject(ApiService);

  // ─── Estado Global ──────────────────────────────────────────
  readonly images = signal<ImageItem[]>([]);
  readonly isDragging = signal(false);
  readonly isProcessing = signal(false);
  readonly isDarkMode = signal(localStorage.getItem('theme') === 'dark');
  readonly targetResolution = signal<TargetResolution>(
    (localStorage.getItem('target_resolution') as TargetResolution) || '1440p'
  );
  readonly isCpuFallbackActive = signal(false);

  // Modais ativos
  readonly selectedImage = signal<ImageItem | null>(null); // Comparador
  readonly editingItem = signal<ImageItem | null>(null);   // Editor

  // Textos dinâmicos de loading
  readonly loadingText = signal('Processando imagem...');
  readonly isTextFading = signal(false);
  private loadingPhrases = [
    'Analisando a foto...',
    'Detectando o sujeito principal...',
    'Refinando o recorte...',
    'Suavizando as bordas...',
    'Aplicando iluminação de estúdio...',
    'Finalizando...',
  ];
  private textIntervalId: any;

  // ─── Computeds ──────────────────────────────────────────────
  readonly hasImages = computed(() => this.images().length > 0);
  readonly totalCount = computed(() => this.images().length);
  readonly doneCount = computed(() => this.images().filter((i) => i.state === 'done').length);
  readonly errorCount = computed(() => this.images().filter((i) => i.state === 'error').length);
  readonly allDone = computed(
    () =>
      this.images().length > 0 &&
      this.images().every((i) => i.state === 'done' || i.state === 'error')
  );

  readonly formattedTotalTime = computed(() => {
    const totalSeconds = this.images()
      .filter((i) => i.state === 'done')
      .reduce((sum, i) => sum + i.processingTime, 0);

    if (totalSeconds < 60) {
      return `${totalSeconds.toFixed(1)}s`;
    }
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = Math.floor(totalSeconds % 60);
    return `${minutes}m ${seconds}s`;
  });

  // ─── Actions ────────────────────────────────────────────────
  toggleTheme() {
    this.isDarkMode.update((v) => !v);
    localStorage.setItem('theme', this.isDarkMode() ? 'dark' : 'light');
  }

  setTargetResolution(res: TargetResolution) {
    this.targetResolution.set(res);
    localStorage.setItem('target_resolution', res);
  }

  setIsDragging(dragging: boolean) {
    this.isDragging.set(dragging);
  }

  setSelectedImage(item: ImageItem | null) {
    this.selectedImage.set(item);
  }

  setEditingItem(item: ImageItem | null) {
    this.editingItem.set(item);
  }

  updateItem(index: number, changes: Partial<ImageItem>) {
    this.images.update((items) => {
      const updated = [...items];
      updated[index] = { ...updated[index], ...changes };
      return updated;
    });
  }

  updateItemById(id: string, changes: Partial<ImageItem>) {
    this.images.update((items) =>
      items.map((item) => (item.id === id ? { ...item, ...changes } : item))
    );

    if (this.selectedImage()?.id === id) {
      this.selectedImage.update((item) => (item ? { ...item, ...changes } : null));
    }
  }

  reset() {
    this.images.set([]);
    this.selectedImage.set(null);
    this.editingItem.set(null);
    this.isProcessing.set(false);
    this.stopLoadingTextCycle();
    this.isCpuFallbackActive.set(false);
  }

  addFiles(fileList: FileList) {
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

    Promise.all(readPromises).then(() => {
      this.images.update((prev) => [...prev, ...newItems]);
      if (!this.isProcessing()) {
        this.processQueue();
      }
    });
  }

  async processQueue() {
    this.isProcessing.set(true);
    this.startLoadingTextCycle();

    while (true) {
      // Se o usuário estiver no modal de edição/retoque, pausa a fila até o término da edição
      // para não disputar CPU/GPU e garantir que o pincel e o canvas funcionem com fluidez total.
      while (this.editingItem()) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }

      const items = this.images();
      const nextIndex = items.findIndex((i) => i.state === 'queued');

      if (nextIndex === -1) break;

      this.updateItem(nextIndex, { state: 'processing' });
      const item = this.images()[nextIndex];
      const startTime = performance.now();

      try {
        const fileToUpload = await prepareFileForUpload(item.file, this.targetResolution());

        // Cede a vez antes da requisição e das manipulações pesadas de canvas
        await new Promise((resolve) => setTimeout(resolve, 0));

        const { transparentBlob, isCpuFallback } = await this.apiService.removeBackground(fileToUpload);

        if (isCpuFallback) {
          this.isCpuFallbackActive.set(true);
        }

        // Cede a vez antes de compor a imagem de estúdio; se o usuário estiver editando, espera
        while (this.editingItem()) {
          await new Promise((resolve) => setTimeout(resolve, 250));
        }

        const transparentUrl = URL.createObjectURL(transparentBlob);
        const studioImage = await composeStudioImage(transparentBlob);
        const endTime = performance.now();
        const timeInSeconds = Number(((endTime - startTime) / 1000).toFixed(1));

        this.updateItem(nextIndex, {
          state: 'done',
          processedImage: studioImage,
          transparentForeground: transparentUrl,
          processingTime: timeInSeconds,
        });
      } catch (err) {
        console.error('Falha no processamento:', err);
        this.updateItem(nextIndex, {
          state: 'error',
          errorMessage: 'Falha no processamento',
        });
      }
    }

    this.stopLoadingTextCycle();
    this.isProcessing.set(false);
  }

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
}
