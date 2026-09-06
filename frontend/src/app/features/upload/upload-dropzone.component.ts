import { CommonModule } from '@angular/common';
import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { PhotoStudioStore } from '../../core/state/photo-studio.store';

@Component({
  selector: 'app-upload-dropzone',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      class="w-full max-w-xl transition-all duration-300 cursor-pointer"
      (dragenter)="onDragEnter($event)"
      (dragover)="onDragOver($event)"
      (dragleave)="onDragLeave($event)"
      (drop)="onDrop($event)"
      (click)="fileInput.click()">

      <div
        class="border-2 border-dashed rounded-2xl p-8 sm:p-12 text-center transition-all duration-300 flex flex-col items-center justify-center relative overflow-hidden group"
        [ngClass]="[
          store.isDragging()
            ? 'border-brand-pink bg-brand-pink/5 scale-[1.01]'
            : (store.isDarkMode()
                ? 'border-zinc-800 hover:border-zinc-700 bg-zinc-900/40 hover:bg-zinc-900/70'
                : 'border-gray-300 hover:border-brand-pink/60 bg-white hover:bg-pink-50/20 shadow-sm')
        ]">

        <div
          class="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl flex items-center justify-center mb-4 transition-transform group-hover:scale-110 duration-300"
          [ngClass]="store.isDarkMode() ? 'bg-zinc-800 text-brand-pink' : 'bg-pink-50 text-brand-pink'">
          <svg class="w-8 h-8 sm:w-10 sm:h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 16.5V9.75m0 0l3 3m-3-3l-3 3M6.75 19.5a4.5 4.5 0 01-1.41-8.775 5.25 5.25 0 0110.233-2.33 3 3 0 013.758 3.848A3.752 3.752 0 0118 19.5H6.75z" />
          </svg>
        </div>

        <h3 class="text-base sm:text-lg font-bold mb-1" [ngClass]="store.isDarkMode() ? 'text-white' : 'text-gray-800'">
          Arraste e solte suas fotos aqui
        </h3>
        <p class="text-xs sm:text-sm mb-4" [ngClass]="store.isDarkMode() ? 'text-zinc-400' : 'text-gray-500'">
          ou clique para selecionar do computador
        </p>

        <span class="inline-flex items-center gap-1.5 text-[11px] font-medium px-3 py-1 rounded-full border"
              [ngClass]="store.isDarkMode() ? 'border-zinc-800 bg-zinc-950 text-zinc-400' : 'border-gray-200 bg-gray-50 text-gray-500'">
          <span>PNG, JPG, WebP</span>
          <span>·</span>
          <span>Processamento em lote</span>
        </span>

        <input
          #fileInput
          type="file"
          multiple
          accept="image/*"
          class="hidden"
          (change)="onFileSelected($event)" />
      </div>
    </div>
  `
})
export class UploadDropzoneComponent {
  readonly store = inject(PhotoStudioStore);
  readonly fileInput = viewChild.required<ElementRef<HTMLInputElement>>('fileInput');

  onDragEnter(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.store.setIsDragging(true);
  }

  onDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
  }

  onDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.store.setIsDragging(false);
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.store.setIsDragging(false);

    if (event.dataTransfer?.files?.length) {
      this.store.addFiles(event.dataTransfer.files);
    }
  }

  onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      this.store.addFiles(input.files);
      input.value = '';
    }
  }

  triggerUpload() {
    this.fileInput().nativeElement.click();
  }
}
