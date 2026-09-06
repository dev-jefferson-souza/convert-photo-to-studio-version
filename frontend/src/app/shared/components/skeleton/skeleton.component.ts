import { CommonModule } from '@angular/common';
import { Component, input } from '@angular/core';

@Component({
  selector: 'app-skeleton',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      class="animate-pulse bg-gray-200 dark:bg-zinc-800"
      [ngClass]="[shapeClasses(), customClass()]">
    </div>
  `
})
export class SkeletonComponent {
  readonly shape = input<'rect' | 'circle' | 'pill' | 'card'>('rect');
  readonly customClass = input<string>('');

  shapeClasses(): string {
    switch (this.shape()) {
      case 'circle':
        return 'rounded-full';
      case 'pill':
        return 'rounded-full h-2';
      case 'card':
        return 'rounded-xl aspect-[4/5] w-full';
      case 'rect':
      default:
        return 'rounded-lg';
    }
  }
}
