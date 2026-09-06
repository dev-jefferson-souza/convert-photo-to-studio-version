import { CommonModule } from '@angular/common';
import { Component, input, output, signal } from '@angular/core';

@Component({
  selector: 'app-modal-backdrop',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      class="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 md:p-6 modal-backdrop"
      [class.closing]="isClosing()"
      (click)="close()">
      <!-- Backdrop Dimmer / Blur -->
      <div class="absolute inset-0 bg-black/80 backdrop-blur-md"></div>

      <!-- Janela do Modal (Largura e altura estritamente controladas) -->
      <div
        class="relative z-10 w-[95vw] rounded-2xl shadow-2xl overflow-hidden flex flex-col border modal-content"
        [class.closing]="isClosing()"
        [ngClass]="[maxWidth(), height(), customClass()]"
        (click)="$event.stopPropagation()">

        <!-- Header Slot -->
        <ng-content select="[modal-header]"></ng-content>

        <!-- Body Content Slot -->
        <div class="flex-1 w-full min-h-0 flex flex-col overflow-hidden">
          <ng-content></ng-content>
        </div>

        <!-- Footer Slot -->
        <ng-content select="[modal-footer]"></ng-content>
      </div>
    </div>
  `
})
export class ModalBackdropComponent {
  readonly maxWidth = input<string>('max-w-5xl');
  readonly height = input<string>('h-[88dvh] max-h-[88dvh] sm:h-[90vh] sm:max-h-[90vh]');
  readonly customClass = input<string>('bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800');

  readonly closed = output<void>();
  readonly isClosing = signal<boolean>(false);

  /**
   * Dispara a animação de saída e notifica quando concluída.
   */
  close() {
    if (this.isClosing()) return;
    this.isClosing.set(true);
    setTimeout(() => {
      this.closed.emit();
      this.isClosing.set(false);
    }, 200);
  }
}
