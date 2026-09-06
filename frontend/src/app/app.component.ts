import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { PhotoStudioStore } from './core/state/photo-studio.store';
import { ComparatorModalComponent } from './features/comparator/comparator-modal.component';
import { EditorModalComponent } from './features/editor/editor-modal.component';
import { GalleryComponent } from './features/gallery/gallery.component';
import { UploadDropzoneComponent } from './features/upload/upload-dropzone.component';
import { ButtonComponent } from './shared/components/button/button.component';
import { ImageItem } from './shared/models/image-item.model';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    UploadDropzoneComponent,
    GalleryComponent,
    ComparatorModalComponent,
    EditorModalComponent,
    ButtonComponent,
  ],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
})
export class AppComponent {
  readonly store = inject(PhotoStudioStore);

  onAddMoreFiles(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      this.store.addFiles(input.files);
      input.value = '';
    }
  }

  openEditorFromComparator(item: ImageItem) {
    this.store.setSelectedImage(null);
    setTimeout(() => {
      this.store.setEditingItem(item);
    }, 150);
  }
}
