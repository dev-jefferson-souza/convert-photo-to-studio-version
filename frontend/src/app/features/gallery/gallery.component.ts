import { CommonModule } from '@angular/common';
import { Component, inject, output } from '@angular/core';
import { PhotoStudioStore } from '../../core/state/photo-studio.store';
import { ImageItem } from '../../shared/models/image-item.model';
import { downloadImagesAsZip } from '../../shared/utils/zip.utils';
import { ButtonComponent } from '../../shared/components/button/button.component';
import { ImageCardComponent } from './components/image-card.component';

@Component({
  selector: 'app-gallery',
  standalone: true,
  imports: [CommonModule, ButtonComponent, ImageCardComponent],
  templateUrl: './gallery.component.html',
})
export class GalleryComponent {
  readonly store = inject(PhotoStudioStore);

  readonly compareImage = output<ImageItem>();
  readonly editImage = output<ImageItem>();

  onDownloadAll() {
    downloadImagesAsZip(this.store.images());
  }
}
