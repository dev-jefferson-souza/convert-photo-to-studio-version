import { FramingTransform } from './editor.model';

export type ItemState = 'queued' | 'processing' | 'done' | 'error';
export type TargetResolution = '1440p' | 'original';

export interface ImageItem {
  id: string;
  fileName: string;
  file: File;
  originalPreview: string;
  processedImage: string | null;
  transparentForeground?: string;
  framingTransform?: FramingTransform;
  state: ItemState;
  processingTime: number;
  errorMessage: string | null;
}
