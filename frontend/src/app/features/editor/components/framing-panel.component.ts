import { CommonModule } from '@angular/common';
import { Component, input, output } from '@angular/core';

@Component({
  selector: 'app-framing-panel',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      class="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3 sm:px-6 py-2 border-b text-xs min-w-0"
      [ngClass]="isDarkMode() ? 'border-zinc-800 bg-zinc-950/80' : 'border-gray-200 bg-gray-50/90'">

      <!-- Controle de Escala / Zoom + Trava -->
      <div class="flex items-center justify-between sm:justify-start gap-2 sm:gap-3 w-full sm:w-auto shrink-0">
        <div class="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <span class="font-medium whitespace-nowrap text-[11px] sm:text-xs" [ngClass]="isDarkMode() ? 'text-zinc-400' : 'text-gray-600'">Escala:</span>
          <button
            (click)="adjustScale.emit(-0.05)"
            type="button"
            class="w-6 h-6 sm:w-7 sm:h-7 rounded-lg font-bold flex items-center justify-center transition-colors shrink-0"
            [ngClass]="isDarkMode() ? 'bg-zinc-800 hover:bg-zinc-700 text-white' : 'bg-gray-200 hover:bg-gray-300 text-gray-700'">−</button>
          <input
            type="range" min="0.5" max="1.8" step="0.01"
            [value]="framingScale()"
            (input)="scaleChange.emit(+$any($event.target).value)"
            class="w-20 sm:w-32 accent-brand-pink h-1.5 rounded-lg appearance-none cursor-pointer shrink-0"
            [ngClass]="isDarkMode() ? 'bg-zinc-800' : 'bg-gray-200'">
          <button
            (click)="adjustScale.emit(0.05)"
            type="button"
            class="w-6 h-6 sm:w-7 sm:h-7 rounded-lg font-bold flex items-center justify-center transition-colors shrink-0"
            [ngClass]="isDarkMode() ? 'bg-zinc-800 hover:bg-zinc-700 text-white' : 'bg-gray-200 hover:bg-gray-300 text-gray-700'">+</button>
          <span
            class="font-mono font-medium px-1.5 py-0.5 rounded text-[10px] sm:text-[11px] min-w-[38px] text-center shrink-0"
            [ngClass]="isDarkMode() ? 'bg-zinc-800 text-white' : 'bg-gray-200 text-gray-800'">
            {{ (framingScale() * 100).toFixed(0) }}%
          </span>
        </div>

        <!-- Trava Magnética -->
        <div class="flex items-center gap-1.5 shrink-0 ml-auto sm:ml-2">
          <label class="flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap"
                 [ngClass]="isDarkMode() ? 'text-zinc-300 hover:text-white' : 'text-gray-700 hover:text-black'">
            <div class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" [checked]="snapEnabled()" (change)="toggleSnap.emit()" class="sr-only">
              <div class="w-7 h-3.5 rounded-full transition-colors"
                   [ngClass]="snapEnabled() ? 'bg-gradient-to-r from-brand-pink to-[#ff3b8f]' : (isDarkMode() ? 'bg-zinc-700' : 'bg-gray-300')"></div>
              <div class="absolute left-0.5 top-0.5 w-2.5 h-2.5 bg-white rounded-full shadow-md transition-transform"
                   [class.translate-x-3.5]="snapEnabled()"></div>
            </div>
            <span class="text-[11px] sm:text-xs">Trava</span>
          </label>
        </div>
      </div>

      <!-- Alinhamentos Rápidos -->
      <div class="flex items-center justify-between sm:justify-start gap-1 sm:gap-1.5 w-full sm:w-auto shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0"
           [ngClass]="isDarkMode() ? 'border-zinc-800/80' : 'border-gray-200/80'">
        <button
          (click)="alignCenter.emit()" title="Centralizar Horizontalmente" type="button"
          class="flex-1 sm:flex-initial px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg font-medium transition-all flex items-center justify-center gap-1 border shrink-0 whitespace-nowrap text-[11px] sm:text-xs"
          [ngClass]="isDarkMode() ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white border-zinc-700/60' : 'bg-white hover:bg-gray-100 text-gray-700 border-gray-300 shadow-xs'">
          <i class="bi bi-align-center text-xs"></i>
          Centro
        </button>

        <button
          (click)="alignBottom.emit()" title="Alinhar na Base (Inferior)" type="button"
          class="flex-1 sm:flex-initial px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg font-medium transition-all flex items-center justify-center gap-1 border shrink-0 whitespace-nowrap text-[11px] sm:text-xs"
          [ngClass]="isDarkMode() ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white border-zinc-700/60' : 'bg-white hover:bg-gray-100 text-gray-700 border-gray-300 shadow-xs'">
          <i class="bi bi-align-bottom text-xs"></i>
          Base
        </button>

        <button
          (click)="alignTop.emit()" title="Alinhar no Topo" type="button"
          class="flex-1 sm:flex-initial px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg font-medium transition-all flex items-center justify-center gap-1 border shrink-0 whitespace-nowrap text-[11px] sm:text-xs"
          [ngClass]="isDarkMode() ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white border-zinc-700/60' : 'bg-white hover:bg-gray-100 text-gray-700 border-gray-300 shadow-xs'">
          <i class="bi bi-align-top text-xs"></i>
          Topo
        </button>

        <button
          (click)="resetFraming.emit()" title="Resetar Auto-Enquadramento" type="button"
          class="flex-1 sm:flex-initial px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg font-medium transition-all flex items-center justify-center gap-1 shrink-0 whitespace-nowrap text-[11px] sm:text-xs"
          [ngClass]="isDarkMode() ? 'bg-zinc-800/60 hover:bg-zinc-800 text-zinc-400 hover:text-white' : 'bg-gray-100 hover:bg-gray-200 text-gray-600'">
          <i class="bi bi-arrow-counterclockwise text-xs"></i>
          Resetar
        </button>
      </div>
    </div>
  `
})
export class FramingPanelComponent {
  readonly framingScale = input.required<number>();
  readonly snapEnabled = input.required<boolean>();
  readonly isDarkMode = input<boolean>(false);

  readonly scaleChange = output<number>();
  readonly adjustScale = output<number>();
  readonly toggleSnap = output<void>();
  readonly alignCenter = output<void>();
  readonly alignBottom = output<void>();
  readonly alignTop = output<void>();
  readonly resetFraming = output<void>();
}
