import { CommonModule } from '@angular/common';
import { Component, input, output } from '@angular/core';
import { BrushMode } from '../../../shared/models/editor.model';

@Component({
  selector: 'app-brush-panel',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      class="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-2.5 sm:p-3 border-b text-xs min-w-0"
      [ngClass]="isDarkMode() ? 'border-zinc-800 bg-zinc-950' : 'border-gray-200 bg-gray-50'">

      <!-- Linha 1 no Mobile: Modo Borracha/Restaurador + Tamanho Pincel -->
      <div class="flex items-center justify-between sm:justify-start gap-2 sm:gap-3 w-full sm:w-auto shrink-0">
        <!-- Modos de Pincel e Mover -->
        <div class="flex rounded-lg p-0.5 border shrink-0"
             [ngClass]="isDarkMode() ? 'bg-zinc-800 border-zinc-700/60' : 'bg-gray-200 border-gray-300'">
          <button
            (click)="setBrushMode.emit('erase')"
            type="button"
            [class.bg-zinc-700]="brushMode() === 'erase' && isDarkMode()"
            [class.bg-white]="brushMode() === 'erase' && !isDarkMode()"
            [class.text-white]="brushMode() === 'erase' && isDarkMode()"
            [class.text-gray-900]="brushMode() === 'erase' && !isDarkMode()"
            [class.shadow-sm]="brushMode() === 'erase'"
            [class.text-zinc-400]="brushMode() !== 'erase' && isDarkMode()"
            [class.text-gray-600]="brushMode() !== 'erase' && !isDarkMode()"
            class="px-2 sm:px-2.5 py-1 rounded-md text-[11px] sm:text-xs font-semibold transition-colors flex items-center gap-1 shrink-0 whitespace-nowrap">
            <i class="bi bi-eraser-fill text-xs"></i>
            <span>Borracha</span>
          </button>

          <button
            (click)="setBrushMode.emit('restore')"
            type="button"
            [class.bg-zinc-700]="brushMode() === 'restore' && isDarkMode()"
            [class.bg-white]="brushMode() === 'restore' && !isDarkMode()"
            [class.text-white]="brushMode() === 'restore' && isDarkMode()"
            [class.text-gray-900]="brushMode() === 'restore' && !isDarkMode()"
            [class.shadow-sm]="brushMode() === 'restore'"
            [class.text-zinc-400]="brushMode() !== 'restore' && isDarkMode()"
            [class.text-gray-600]="brushMode() !== 'restore' && !isDarkMode()"
            class="px-2 sm:px-2.5 py-1 rounded-md text-[11px] sm:text-xs font-semibold transition-colors flex items-center gap-1 shrink-0 whitespace-nowrap">
            <i class="bi bi-brush-fill text-xs"></i>
            <span>Restaurar</span>
          </button>

          <button
            (click)="setBrushMode.emit('pan')"
            type="button"
            title="Mover e navegar pela foto"
            [class.bg-zinc-700]="brushMode() === 'pan' && isDarkMode()"
            [class.bg-white]="brushMode() === 'pan' && !isDarkMode()"
            [class.text-white]="brushMode() === 'pan' && isDarkMode()"
            [class.text-gray-900]="brushMode() === 'pan' && !isDarkMode()"
            [class.shadow-sm]="brushMode() === 'pan'"
            [class.text-zinc-400]="brushMode() !== 'pan' && isDarkMode()"
            [class.text-gray-600]="brushMode() !== 'pan' && !isDarkMode()"
            class="px-2 sm:px-2.5 py-1 rounded-md text-[11px] sm:text-xs font-semibold transition-colors flex items-center gap-1 shrink-0 whitespace-nowrap">
            <i class="bi bi-arrows-move text-xs"></i>
            <span>Mover</span>
          </button>
        </div>

        <!-- Controle de Tamanho do Pincel -->
        <div class="flex items-center gap-1.5 shrink-0 ml-auto sm:ml-2"
             [class.opacity-40]="brushMode() === 'pan'">
          <span class="font-medium whitespace-nowrap text-[11px] sm:text-xs" [ngClass]="isDarkMode() ? 'text-zinc-400' : 'text-gray-600'">Tamanho:</span>
          <input
            type="range" [min]="5" [max]="80" [value]="brushSize()"
            [disabled]="brushMode() === 'pan'"
            (input)="setBrushSize.emit(+$any($event.target).value)"
            class="w-16 sm:w-24 accent-brand-pink h-1.5 rounded-lg appearance-none cursor-pointer shrink-0"
            [ngClass]="isDarkMode() ? 'bg-zinc-800' : 'bg-gray-200'">
          <span
            class="font-mono text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded shrink-0"
            [ngClass]="isDarkMode() ? 'bg-zinc-800 text-white' : 'bg-gray-200 text-gray-800'">
            {{ brushSize() }}px
          </span>
        </div>
      </div>

      <!-- Linha 2 no Mobile: Zoom + Histórico Undo/Redo/Original -->
      <div class="flex items-center justify-between sm:justify-start gap-1.5 sm:gap-2 w-full sm:w-auto shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0"
           [ngClass]="isDarkMode() ? 'border-zinc-800/80' : 'border-gray-200/80'">

        <!-- Zoom Interativo (Botões - / + e Reset) -->
        <div class="flex items-center gap-1 shrink-0">
          <span class="font-medium whitespace-nowrap text-[11px]" [ngClass]="isDarkMode() ? 'text-zinc-400' : 'text-gray-600'">Zoom:</span>
          
          <button
            (click)="changeZoom.emit(-0.25)"
            [disabled]="zoom() <= 0.5"
            type="button"
            title="Diminuir Zoom"
            class="w-6 h-6 rounded flex items-center justify-center border font-bold text-xs disabled:opacity-30 transition-colors shrink-0"
            [ngClass]="isDarkMode() ? 'bg-zinc-800 border-zinc-700/60 text-zinc-300 hover:bg-zinc-700' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-100 shadow-xs'">
            <i class="bi bi-dash"></i>
          </button>

          <span
            (click)="resetZoom.emit()"
            title="Clique para redefinir zoom para 100%"
            class="font-mono font-medium px-1.5 py-0.5 rounded text-[10px] cursor-pointer select-none"
            [ngClass]="isDarkMode() ? 'bg-zinc-800 text-white hover:bg-zinc-700' : 'bg-gray-200 text-gray-800 hover:bg-gray-300'">
            {{ (zoom() * 100).toFixed(0) }}%
          </span>

          <button
            (click)="changeZoom.emit(0.25)"
            [disabled]="zoom() >= 5.0"
            type="button"
            title="Aumentar Zoom"
            class="w-6 h-6 rounded flex items-center justify-center border font-bold text-xs disabled:opacity-30 transition-colors shrink-0"
            [ngClass]="isDarkMode() ? 'bg-zinc-800 border-zinc-700/60 text-zinc-300 hover:bg-zinc-700' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-100 shadow-xs'">
            <i class="bi bi-plus"></i>
          </button>

          @if (zoom() !== 1.0) {
            <button
              (click)="resetZoom.emit()"
              title="Resetar Zoom e Centralizar"
              type="button"
              class="px-1.5 py-0.5 rounded text-[10px] font-semibold text-brand-pink hover:underline shrink-0 flex items-center gap-0.5">
              <i class="bi bi-arrows-angle-contract text-[10px]"></i>
              <span>100%</span>
            </button>
          }
        </div>

        <!-- Histórico -->
        <div class="flex items-center gap-1 shrink-0 ml-auto sm:ml-2">
          <button
            (click)="undo.emit()"
            [disabled]="!canUndo()"
            title="Desfazer (Ctrl+Z)"
            type="button"
            class="px-2 py-1 rounded-lg font-medium transition-all flex items-center gap-1 border disabled:opacity-40 disabled:cursor-not-allowed shrink-0 whitespace-nowrap text-[11px]"
            [ngClass]="isDarkMode() ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border-zinc-700/60' : 'bg-white hover:bg-gray-100 text-gray-700 border-gray-300 shadow-xs'">
            <i class="bi bi-arrow-counterclockwise text-xs"></i>
            <span>Desfazer</span>
          </button>

          <button
            (click)="redo.emit()"
            [disabled]="!canRedo()"
            title="Refazer (Ctrl+Y)"
            type="button"
            class="px-2 py-1 rounded-lg font-medium transition-all flex items-center gap-1 border disabled:opacity-40 disabled:cursor-not-allowed shrink-0 whitespace-nowrap text-[11px]"
            [ngClass]="isDarkMode() ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border-zinc-700/60' : 'bg-white hover:bg-gray-100 text-gray-700 border-gray-300 shadow-xs'">
            <i class="bi bi-arrow-clockwise text-xs"></i>
            <span>Refazer</span>
          </button>

          <button
            (click)="resetMask.emit()"
            title="Restaurar recorte original da IA"
            type="button"
            class="px-2 py-1 rounded-lg font-medium transition-all flex items-center gap-1 shrink-0 whitespace-nowrap text-[11px]"
            [ngClass]="isDarkMode() ? 'bg-zinc-800/60 hover:bg-zinc-800 text-zinc-400 hover:text-white' : 'bg-gray-100 hover:bg-gray-200 text-gray-600'">
            <i class="bi bi-arrow-repeat text-xs"></i>
            <span class="hidden sm:inline">Original</span>
          </button>
        </div>

      </div>
    </div>
  `
})
export class BrushPanelComponent {
  readonly brushMode = input.required<BrushMode>();
  readonly brushSize = input.required<number>();
  readonly zoom = input.required<number>();
  readonly canUndo = input.required<boolean>();
  readonly canRedo = input.required<boolean>();
  readonly isDarkMode = input<boolean>(false);

  readonly setBrushMode = output<BrushMode>();
  readonly setBrushSize = output<number>();
  readonly changeZoom = output<number>();
  readonly resetZoom = output<void>();
  readonly undo = output<void>();
  readonly redo = output<void>();
  readonly resetMask = output<void>();
}
