import { CommonModule } from '@angular/common';
import { Component, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { PhotoStudioStore } from '../../core/state/photo-studio.store';
import { ImageItem } from '../../shared/models/image-item.model';
import { dataUrlToBlob } from '../../shared/utils/canvas.utils';
import { downloadSingleImage } from '../../shared/utils/zip.utils';
import { ButtonComponent } from '../../shared/components/button/button.component';
import { ModalBackdropComponent } from '../../shared/components/modal/modal-backdrop.component';
import { SpinnerComponent } from '../../shared/components/spinner/spinner.component';
import { composeAlignedOriginalImage } from '../editor/services/studio-compositor.service';

@Component({
  selector: 'app-comparator-modal',
  standalone: true,
  imports: [CommonModule, ButtonComponent, ModalBackdropComponent, SpinnerComponent],
  templateUrl: './comparator-modal.component.html',
})
export class ComparatorModalComponent {
  readonly store = inject(PhotoStudioStore);
  readonly item = input.required<ImageItem>();

  readonly close = output<void>();
  readonly openEditor = output<ImageItem>();

  readonly modal = viewChild.required<ModalBackdropComponent>('modalComp');

  readonly sliderPosition = signal(50);
  readonly alignedOriginalPreview = signal<string | null>(null);
  readonly isAligning = signal(false);

  private isDraggingSlider = false;
  private justFinishedDraggingSlider = false;
  private sliderContainerRect: DOMRect | null = null;

  constructor() {
    effect(() => {
      const currentItem = this.item();
      if (currentItem && currentItem.processedImage) {
        this.alignImage(currentItem);
      }
    });
  }

  async alignImage(item: ImageItem) {
    this.sliderPosition.set(50);
    this.alignedOriginalPreview.set(null);
    this.isAligning.set(true);

    try {
      let transparentBlob: Blob;
      if (item.transparentForeground) {
        const resp = await fetch(item.transparentForeground);
        transparentBlob = await resp.blob();
      } else {
        transparentBlob = dataUrlToBlob(item.processedImage!);
      }

      const alignedUrl = await composeAlignedOriginalImage(
        item.originalPreview,
        transparentBlob,
        item.framingTransform
      );
      this.alignedOriginalPreview.set(alignedUrl);
    } catch (e) {
      console.warn('Fallback para original preview:', e);
      this.alignedOriginalPreview.set(item.originalPreview);
    } finally {
      this.isAligning.set(false);
    }
  }

  onSliderMouseDown(event: MouseEvent) {
    event.preventDefault();
    const container = (event.target as HTMLElement).closest('.comparator-container') as HTMLElement;
    if (!container) return;
    this.sliderContainerRect = container.getBoundingClientRect();
    this.isDraggingSlider = true;
    this.updateSliderPos(event.clientX);

    const onMove = (e: MouseEvent) => {
      if (this.isDraggingSlider) {
        e.preventDefault();
        this.updateSliderPos(e.clientX);
      }
    };
    const onUp = () => {
      this.isDraggingSlider = false;
      this.justFinishedDraggingSlider = true;
      setTimeout(() => (this.justFinishedDraggingSlider = false), 150);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  onSliderTouchStart(event: TouchEvent) {
    const container = (event.target as HTMLElement).closest('.comparator-container') as HTMLElement;
    if (!container) return;
    this.sliderContainerRect = container.getBoundingClientRect();
    this.isDraggingSlider = true;
    if (event.touches.length > 0) {
      this.updateSliderPos(event.touches[0].clientX);
    }

    const onMove = (e: TouchEvent) => {
      if (this.isDraggingSlider && e.touches.length > 0) {
        this.updateSliderPos(e.touches[0].clientX);
      }
    };
    const onEnd = () => {
      this.isDraggingSlider = false;
      this.justFinishedDraggingSlider = true;
      setTimeout(() => (this.justFinishedDraggingSlider = false), 150);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
    };
    window.addEventListener('touchmove', onMove);
    window.addEventListener('touchend', onEnd);
  }

  private updateSliderPos(clientX: number) {
    if (!this.sliderContainerRect) return;
    const rect = this.sliderContainerRect;
    const x = clientX - rect.left;
    const percent = Math.max(0, Math.min(100, (x / rect.width) * 100));
    this.sliderPosition.set(percent);
  }

  onAdjustInEditor() {
    this.openEditor.emit(this.item());
  }

  onDownload() {
    downloadSingleImage(this.item());
  }

  onClose() {
    if (this.isDraggingSlider || this.justFinishedDraggingSlider) {
      return;
    }
    this.modal().close();
  }
}
