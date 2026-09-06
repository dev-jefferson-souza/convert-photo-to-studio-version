import { CommonModule } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger'
  | 'segment'
  | 'segment-active';

export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

@Component({
  selector: 'app-button',
  standalone: true,
  imports: [CommonModule],
  template: `
    <button
      [type]="type()"
      [title]="title()"
      [disabled]="disabled() || loading()"
      (click)="onClick($event)"
      [ngClass]="[
        baseClasses,
        variantClasses[variant()],
        sizeClasses[size()]
      ]">
      @if (loading()) {
        <svg class="animate-spin h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
      } @else if (icon() && iconPosition() === 'left') {
        <i class="bi" [ngClass]="iconClass()"></i>
      }
      <ng-content></ng-content>
      @if (!loading() && icon() && iconPosition() === 'right') {
        <i class="bi" [ngClass]="iconClass()"></i>
      }
    </button>
  `
})
export class ButtonComponent {
  readonly variant = input<ButtonVariant>('secondary');
  readonly size = input<ButtonSize>('md');
  readonly type = input<'button' | 'submit' | 'reset'>('button');
  readonly title = input<string>('');
  readonly icon = input<string>('');
  readonly iconPosition = input<'left' | 'right'>('left');
  readonly disabled = input<boolean>(false);
  readonly loading = input<boolean>(false);

  readonly clicked = output<MouseEvent>();

  readonly iconClass = computed(() => {
    const name = this.icon()?.trim();
    if (!name) return '';

    const formatted = name.startsWith('bi-') ? name : `bi-${name}`;
    const size = this.size();

    if (size === 'icon') {
      return `${formatted} text-sm sm:text-base shrink-0 leading-none`;
    }
    if (size === 'lg') {
      return `${formatted} text-base shrink-0 leading-none`;
    }
    if (size === 'sm') {
      return `${formatted} text-xs shrink-0 leading-none`;
    }
    return `${formatted} text-xs sm:text-sm shrink-0 leading-none`;
  });

  readonly baseClasses =
    'inline-flex items-center justify-center font-medium transition-all duration-300 ease-in-out select-none ' +
    'disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 shrink-0 whitespace-nowrap';

  readonly variantClasses: Record<ButtonVariant, string> = {
    primary:
      'bg-gradient-to-r from-brand-pink to-[#ff3b8f] text-white hover:shadow-lg hover:scale-105 shadow-brand-pink/20 shadow-md font-bold',
    secondary:
      'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white border border-zinc-700',
    outline:
      'border border-gray-200 dark:border-zinc-800 bg-gray-100 dark:bg-zinc-900 text-gray-600 dark:text-yellow-400 hover:bg-gray-200 dark:hover:bg-zinc-800',
    ghost:
      'text-zinc-400 hover:text-white hover:bg-zinc-800/60',
    danger:
      'bg-red-500 hover:bg-red-600 text-white shadow-sm',
    segment:
      'bg-transparent text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-zinc-200 font-medium',
    'segment-active':
      'bg-white dark:bg-zinc-800 text-gray-900 dark:text-white shadow-sm font-semibold'
  };

  readonly sizeClasses: Record<ButtonSize, string> = {
    sm: 'px-2.5 py-1 text-xs rounded-md gap-1.5',
    md: 'px-3.5 py-2 text-xs sm:text-sm rounded-xl gap-2',
    lg: 'px-5 py-2.5 text-sm rounded-xl gap-2.5 font-bold',
    icon: 'w-7 h-7 sm:w-8 sm:h-8 p-0 rounded-lg text-xs'
  };

  onClick(event: MouseEvent) {
    if (!this.disabled() && !this.loading()) {
      this.clicked.emit(event);
    }
  }
}
