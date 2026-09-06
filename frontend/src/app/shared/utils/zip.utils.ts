import JSZip from 'jszip';
import { ImageItem } from '../models/image-item.model';
import { dataUrlToBlob, studioFileName } from './canvas.utils';

/**
 * Baixa uma imagem individual processada.
 */
export function downloadSingleImage(item: ImageItem): void {
  if (!item.processedImage) return;

  const blob = dataUrlToBlob(item.processedImage);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = studioFileName(item.fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Baixa todas as imagens concluídas em um arquivo ZIP.
 */
export async function downloadImagesAsZip(items: ImageItem[]): Promise<void> {
  const doneItems = items.filter(i => i.state === 'done' && i.processedImage);
  if (doneItems.length === 0) return;

  if (doneItems.length === 1) {
    downloadSingleImage(doneItems[0]);
    return;
  }

  const zip = new JSZip();
  for (const item of doneItems) {
    const blob = dataUrlToBlob(item.processedImage!);
    zip.file(studioFileName(item.fileName), blob);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(zipBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'studio-images.zip';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
