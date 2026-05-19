import { Component, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';

type AppState = 'idle' | 'loading' | 'done' | 'error';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
})
export class AppComponent {
  // ─── Estado reativo via Signals ───────────────────────────────
  readonly state = signal<AppState>('idle');
  readonly isDragging = signal(false);
  readonly originalImage = signal<string | null>(null);
  readonly processedImage = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly processingTime = signal<number>(0);
  readonly isDarkMode = signal<boolean>(false);
  readonly loadingText = signal<string>('Processando imagem...');
  readonly isTextFading = signal<boolean>(false);

  // ─── Textos dinâmicos de Loading ──────────────────────────────
  private loadingPhrases = [
    'Analisando a foto...',
    'Separando a roupa do fundo...',
    'Refinando a máscara de recorte...',
    'Aplicando anti-aliasing nas bordas...',
    'Gerando iluminação de estúdio...',
    'Finalizando detalhes...'
  ];
  private textIntervalId: any;

  // ─── Estado derivado (computed) ──────────────────────────────
  readonly isIdle = computed(() => this.state() === 'idle');
  readonly isLoading = computed(() => this.state() === 'loading');
  readonly isDone = computed(() => this.state() === 'done');
  readonly isError = computed(() => this.state() === 'error');
  readonly hasImage = computed(() => this.originalImage() !== null);

  private startTime = 0;

  constructor(private http: HttpClient) {}

  // ─── Drag & Drop ─────────────────────────────────────────────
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
      this.handleFile(event.dataTransfer.files[0]);
    }
  }

  // ─── File Input ───────────────────────────────────────────────
  onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      this.handleFile(input.files[0]);
      input.value = ''; // permite reselecionar o mesmo arquivo
    }
  }

  // ─── Core Logic ───────────────────────────────────────────────
  handleFile(file: File) {
    if (!file.type.startsWith('image/')) {
      this.errorMessage.set('Formato inválido. Use JPG ou PNG.');
      this.state.set('error');
      return;
    }

    this.errorMessage.set(null);
    this.processedImage.set(null);

    // Preview imediato via FileReader
    const reader = new FileReader();
    reader.onload = () => {
      this.originalImage.set(reader.result as string);
      // Dispara processamento APÓS o preview estar pronto
      this.processOnServer(file);
    };
    reader.readAsDataURL(file);
  }

  private processOnServer(file: File) {
    this.state.set('loading');
    this.startTime = performance.now();
    this.startLoadingTextCycle();

    const formData = new FormData();
    formData.append('file', file);

    this.http
      .post<{ status: string; image_base64: string }>(
        'http://localhost:8000/process',
        formData
      )
      .subscribe({
        next: (res) => {
          this.processedImage.set(res.image_base64);
          this.processingTime.set(
            Math.round((performance.now() - this.startTime) / 1000)
          );
          this.state.set('done');
          this.stopLoadingTextCycle();
        },
        error: (err) => {
          console.error(err);
          this.errorMessage.set(
            'Falha ao conectar com o backend. O servidor Python está rodando na porta 8000?'
          );
          this.state.set('error');
          this.stopLoadingTextCycle();
        },
      });
  }

  // ─── Helpers ──────────────────────────────────────────────────
  private startLoadingTextCycle() {
    let index = 0;
    this.loadingText.set(this.loadingPhrases[0]);
    this.isTextFading.set(false);

    this.textIntervalId = setInterval(() => {
      // Inicia a transição de Fade Out
      this.isTextFading.set(true);
      
      // Espera 300ms (tempo da animação CSS) para trocar o texto e voltar
      setTimeout(() => {
        index = (index + 1) % this.loadingPhrases.length;
        this.loadingText.set(this.loadingPhrases[index]);
        this.isTextFading.set(false); // Inicia transição de Fade In
      }, 300);

    }, 2000);
  }

  private stopLoadingTextCycle() {
    if (this.textIntervalId) {
      clearInterval(this.textIntervalId);
    }
  }

  toggleTheme() {
    this.isDarkMode.update(v => !v);
  }

  // ─── Actions ──────────────────────────────────────────────────
  reset() {
    this.state.set('idle');
    this.originalImage.set(null);
    this.processedImage.set(null);
    this.errorMessage.set(null);
    this.processingTime.set(0);
  }

  downloadResult() {
    const img = this.processedImage();
    if (img) {
      const link = document.createElement('a');
      link.href = img;
      link.download = `studio-${Date.now()}.jpg`;
      link.click();
    }
  }
}
