export interface FramingTransform {
  scaleMultiplier: number; // 1.0 = padrão
  offsetX: number;         // deslocamento em X relativo à posição calculada
  offsetY: number;         // deslocamento em Y relativo à posição calculada
}

export interface FramingAnalysis {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  subjectWidth: number;
  subjectHeight: number;
  imageWidth: number;
  imageHeight: number;
  isBottomCut: boolean;
  isTopCut: boolean;
  isLeftCut: boolean;
  isRightCut: boolean;
  baseScale: number;
  baseDrawX: number;
  baseDrawY: number;
  baseDrawW: number;
  baseDrawH: number;
}

export type EditorTab = 'framing' | 'brush';
export type BrushMode = 'erase' | 'restore' | 'pan';
