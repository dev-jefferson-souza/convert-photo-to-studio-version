import { CommonModule } from '@angular/common';
import { Component, inject, input, output } from '@angular/core';
import { PhotoStudioStore } from '../../../core/state/photo-studio.store';
import { ImageItem } from '../../../shared/models/image-item.model';
import { downloadSingleImage } from '../../../shared/utils/zip.utils';
import { SpinnerComponent } from '../../../shared/components/spinner/spinner.component';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';

@Component({
  selector: 'app-image-card',
  standalone: true,
  imports: [CommonModule, SpinnerComponent, SkeletonComponent],
  template: `
    <div
      class="rounded-xl shadow-sm border overflow-hidden aspect-[4/5] flex items-center justify-center cursor-pointer transition-all hover:shadow-md group relative"
      [ngClass]="store.isDarkMode() ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200/80'"
      (click)="onCardClick()">

      <!-- MODO ORIGINAL -->
      @if (type() === 'original') {
        <img [src]="item().originalPreview" class="w-full h-full object-cover" [alt]="item().fileName">

        @if (item().state === 'done') {
          <!-- Overlay de Comparar ao hover -->
          <div class="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100">
            <div class="px-3 py-1.5 bg-black/60 rounded-lg text-white text-xs font-medium backdrop-blur-sm">
              Comparar
            </div>
          </div>

          <!-- Badge de tempo -->
          <div class="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded text-[10px] font-medium backdrop-blur-sm"
               [ngClass]="store.isDarkMode() ? 'bg-black/70 text-emerald-400' : 'bg-white/90 text-emerald-700 shadow-sm'">
            {{ item().processingTime }}s
          </div>
        }

        <!-- Badges de estado -->
        @if (item().state === 'processing') {
          <div class="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-brand-pink animate-pulse"></div>
        }
        @if (item().state === 'queued') {
          <div class="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full"
               [ngClass]="store.isDarkMode() ? 'bg-zinc-600' : 'bg-gray-300'"></div>
        }
      }

      <!-- MODO RESULTADO STUDIO -->
      @if (type() === 'result') {
        <!-- Done -->
        @if (item().state === 'done' && item().processedImage) {
          <div class="w-full h-full bg-white flex items-center justify-center relative group">
            <img [src]="item().processedImage!" class="w-full h-full object-cover fade-in" [alt]="'Resultado ' + item().fileName">

            <!-- Botões flutuantes de ação -->
            <div class="absolute bottom-2 right-2 flex flex-col gap-2">
              <button
                (click)="onOpenEditor($event)"
                title="Ajustar / Borracha"
                class="w-8 h-8 rounded-lg bg-zinc-800 text-white shadow-lg opacity-0 group-hover:opacity-100 transition-opacity hover:scale-105 active:scale-95 border border-zinc-700 flex items-center justify-center">
                <i class="bi bi-sliders text-xs"></i>
              </button>

              <button
                (click)="onDownload($event)"
                title="Baixar imagem"
                class="w-8 h-8 rounded-lg bg-gradient-to-r from-brand-pink to-[#ff3b8f] text-white shadow-lg opacity-0 group-hover:opacity-100 transition-opacity hover:scale-105 active:scale-95 flex items-center justify-center">
                <i class="bi bi-download text-xs"></i>
              </button>
            </div>
          </div>
        }

        <!-- Processing -->
        @if (item().state === 'processing') {
          <div class="absolute inset-0 flex flex-col items-center justify-center"
               [ngClass]="store.isDarkMode() ? 'bg-zinc-900' : 'bg-white'">
            <div class="absolute inset-0 overflow-hidden rounded-xl">
              <div class="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent to-transparent"
                   [ngClass]="store.isDarkMode() ? 'via-zinc-800/60' : 'via-brand-pink/10'"></div>
            </div>
            <div class="relative mb-3">
              <app-spinner size="md"></app-spinner>
            </div>
            <span class="text-[10px] font-medium text-brand-pink">
              Processando...
            </span>
          </div>
        }

        <!-- Queued -->
        @if (item().state === 'queued') {
          <div class="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4"
               [ngClass]="store.isDarkMode() ? 'bg-zinc-900' : 'bg-white'">
            <app-skeleton shape="rect" customClass="w-1/2 aspect-[3/4]"></app-skeleton>
            <app-skeleton shape="pill" customClass="w-1/3"></app-skeleton>
            <span class="text-[10px]" [ngClass]="store.isDarkMode() ? 'text-zinc-600' : 'text-gray-300'">Na fila...</span>
          </div>
        }

        <!-- Error -->
        @if (item().state === 'error') {
          <div class="absolute inset-0 flex flex-col items-center justify-center gap-1"
               [ngClass]="store.isDarkMode() ? 'bg-zinc-900' : 'bg-white'">
            <i class="bi bi-exclamation-triangle text-2xl text-red-400"></i>
            <span class="text-[10px] text-red-400">Erro</span>
          </div>
        }
      }

    </div>
  `
})
export class ImageCardComponent {
  readonly store = inject(PhotoStudioStore);
  readonly item = input.required<ImageItem>();
  readonly type = input<'original' | 'result'>('original');

  readonly compare = output<ImageItem>();
  readonly edit = output<ImageItem>();

  onCardClick() {
    if (this.item().state === 'done') {
      this.compare.emit(this.item());
    }
  }

  onOpenEditor(event: MouseEvent) {
    event.stopPropagation();
    this.edit.emit(this.item());
  }

  onDownload(event: MouseEvent) {
    event.stopPropagation();
    downloadSingleImage(this.item());
  }
}
