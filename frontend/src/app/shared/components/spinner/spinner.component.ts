import { CommonModule } from '@angular/common';
import { Component, input } from '@angular/core';

@Component({
  selector: 'app-spinner',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="relative flex items-center justify-center" [ngClass]="containerSizeClass()">
      <div
        class="w-full h-full rounded-full border-2 border-brand-pink/20 border-t-brand-pink animate-spin">
      </div>
      @if (showCenterPulse()) {
        <div class="absolute inset-0 flex items-center justify-center">
          <div class="w-2.5 h-2.5 rounded-full bg-brand-pink animate-pulse"></div>
        </div>
      }
    </div>
  `
})
export class SpinnerComponent {
  readonly size = input<'sm' | 'md' | 'lg'>('md');
  readonly showCenterPulse = input<boolean>(true);

  containerSizeClass(): string {
    switch (this.size()) {
      case 'sm':
        return 'w-6 h-6';
      case 'lg':
        return 'w-14 h-14';
      case 'md':
      default:
        return 'w-12 h-12';
    }
  }
}
