/**
 * StudioCompositor — Composição e Auto-Enquadramento inteligente estilo estúdio.
 *
 * Analisa a geometria do sujeito recortado e ajusta automaticamente:
 * - Pernas cortadas na foto original -> Ancorado na base inferior + escala ampliada
 * - Cabeça cortada na foto original -> Ancorado no topo superior + escala ampliada
 * - Corpo inteiro -> Centralizado com margem harmônica
 *
 * Suporta reposicionamento e escala interativa do usuário.
 */

const JPEG_QUALITY = 0.95;
export const FINAL_CANVAS_WIDTH = 1080;
export const FINAL_CANVAS_HEIGHT = 1350;

export interface FramingTransform {
  scaleMultiplier: number; // 1.0 = padrão
  offsetX: number; // deslocamento em X relativo à posição calculada
  offsetY: number; // deslocamento em Y relativo à posição calculada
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

/**
 * Analisa os pixels do foreground para encontrar a Bounding Box e determinar o corte da foto original.
 */
export async function analyzeSubjectFraming(foregroundBlob: Blob | ImageBitmap): Promise<{ bitmap: ImageBitmap; analysis: FramingAnalysis }> {
  const bitmap = foregroundBlob instanceof ImageBitmap ? foregroundBlob : await createImageBitmap(foregroundBlob);
  const { width, height } = bitmap;

  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = width;
  tempCanvas.height = height;
  const tempCtx = tempCanvas.getContext('2d', { willReadFrequently: true })!;
  tempCtx.drawImage(bitmap, 0, 0);

  const imgData = tempCtx.getImageData(0, 0, width, height);
  const data = imgData.data;

  let minX = width, minY = height, maxX = 0, maxY = 0;
  let found = false;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 15) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }

  if (!found) {
    minX = 0; minY = 0; maxX = width; maxY = height;
  }

  const subjectWidth = Math.max(1, maxX - minX);
  const subjectHeight = Math.max(1, maxY - minY);

  // Detecta se as bordas foram cortadas no enquadramento original da câmera (limiar de 8px)
  const isBottomCut = maxY >= height - 8;
  const isTopCut = minY <= 8;
  const isLeftCut = minX <= 8;
  const isRightCut = maxX >= width - 8;

  let baseScale: number;
  let baseDrawX: number;
  let baseDrawY: number;

  if (isTopCut && isBottomCut) {
    // ─── Caso A: Ambos cortados (Topo e Base) ────────────────
    // Dá zoom suficiente para tocar o Topo (Y=0) e a Base (Y=1350)
    // Se também houver corte lateral, garante preenchimento de largura
    const scaleY = FINAL_CANVAS_HEIGHT / subjectHeight;
    const scaleX = (isLeftCut || isRightCut) ? (FINAL_CANVAS_WIDTH / subjectWidth) : scaleY;
    baseScale = Math.max(scaleY, scaleX);
    
    const drawW = subjectWidth * baseScale;
    baseDrawX = (FINAL_CANVAS_WIDTH - drawW) / 2;
    baseDrawY = 0;

  } else if (isLeftCut && isRightCut && isBottomCut) {
    // ─── Caso B: Cortado nas duas laterais e na base (Ex: foto em close-up / tronco)
    // Dá zoom para preencher as bordas laterais e ancora na base
    const scaleX = FINAL_CANVAS_WIDTH / subjectWidth;
    const scaleY = (FINAL_CANVAS_HEIGHT * 0.95) / subjectHeight;
    baseScale = Math.max(scaleX, scaleY);
    
    const drawW = subjectWidth * baseScale;
    const drawH = subjectHeight * baseScale;
    baseDrawX = (FINAL_CANVAS_WIDTH - drawW) / 2;
    baseDrawY = FINAL_CANVAS_HEIGHT - drawH; // Ancorado na base

  } else if (isBottomCut && !isTopCut) {
    // ─── Caso C: Pernas / base cortadas ───────────────────────
    // Se tiver cortes nas laterais, escala para preencher a largura sem cortes estranhos
    if (isLeftCut || isRightCut) {
      const scaleX = FINAL_CANVAS_WIDTH / subjectWidth;
      const scaleY = (FINAL_CANVAS_HEIGHT * 0.95) / subjectHeight;
      baseScale = Math.max(scaleX, scaleY);
    } else {
      const targetW = FINAL_CANVAS_WIDTH * 0.90;
      const targetH = FINAL_CANVAS_HEIGHT * 0.94;
      baseScale = Math.min(targetW / subjectWidth, targetH / subjectHeight);
    }
    
    const drawW = subjectWidth * baseScale;
    const drawH = subjectHeight * baseScale;
    baseDrawX = (FINAL_CANVAS_WIDTH - drawW) / 2;
    baseDrawY = FINAL_CANVAS_HEIGHT - drawH; // Ancorado na base!

  } else if (isTopCut && !isBottomCut) {
    // ─── Caso D: Topo da cabeça cortado ───────────────────────
    if (isLeftCut || isRightCut) {
      const scaleX = FINAL_CANVAS_WIDTH / subjectWidth;
      const scaleY = (FINAL_CANVAS_HEIGHT * 0.95) / subjectHeight;
      baseScale = Math.max(scaleX, scaleY);
    } else {
      const targetW = FINAL_CANVAS_WIDTH * 0.90;
      const targetH = FINAL_CANVAS_HEIGHT * 0.94;
      baseScale = Math.min(targetW / subjectWidth, targetH / subjectHeight);
    }
    
    const drawW = subjectWidth * baseScale;
    baseDrawX = (FINAL_CANVAS_WIDTH - drawW) / 2;
    baseDrawY = 0; // Ancorado no topo!

  } else {
    // ─── Caso E: Corpo inteiro (respiro harmônico em todas as bordas) ─
    const targetW = FINAL_CANVAS_WIDTH * 0.82;
    const targetH = FINAL_CANVAS_HEIGHT * 0.86;
    baseScale = Math.min(targetW / subjectWidth, targetH / subjectHeight);
    
    const drawW = subjectWidth * baseScale;
    const drawH = subjectHeight * baseScale;
    baseDrawX = (FINAL_CANVAS_WIDTH - drawW) / 2;
    baseDrawY = (FINAL_CANVAS_HEIGHT - drawH) / 2;
  }

  const baseDrawW = subjectWidth * baseScale;
  const baseDrawH = subjectHeight * baseScale;

  return {
    bitmap,
    analysis: {
      minX,
      minY,
      maxX,
      maxY,
      subjectWidth,
      subjectHeight,
      imageWidth: width,
      imageHeight: height,
      isBottomCut,
      isTopCut,
      isLeftCut,
      isRightCut,
      baseScale,
      baseDrawX,
      baseDrawY,
      baseDrawW,
      baseDrawH,
    }
  };
}


/**
 * Compõe o sujeito recortado sobre o canvas branco de estúdio com auto-enquadramento ou transform customizada.
 */
export async function composeStudioImage(
  foregroundBlob: Blob,
  customTransform?: FramingTransform
): Promise<string> {
  const { bitmap, analysis } = await analyzeSubjectFraming(foregroundBlob);

  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = FINAL_CANVAS_WIDTH;
  finalCanvas.height = FINAL_CANVAS_HEIGHT;
  const ctx = finalCanvas.getContext('2d')!;

  // 1. Fundo branco puro de estúdio
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, FINAL_CANVAS_WIDTH, FINAL_CANVAS_HEIGHT);

  // 2. Aplica transformação customizada se fornecida
  const scaleMult = customTransform ? customTransform.scaleMultiplier : 1.0;
  const offX = customTransform ? customTransform.offsetX : 0;
  const offY = customTransform ? customTransform.offsetY : 0;

  const currentScale = analysis.baseScale * scaleMult;
  const drawW = analysis.subjectWidth * currentScale;
  const drawH = analysis.subjectHeight * currentScale;

  let drawX = analysis.baseDrawX + (analysis.baseDrawW - drawW) / 2 + offX;
  let drawY = analysis.baseDrawY + (analysis.isBottomCut ? (analysis.baseDrawH - drawH) : (analysis.baseDrawH - drawH) / 2) + offY;

  // 3. Renderiza o sujeito com interpolação de alta qualidade
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.drawImage(
    bitmap,
    analysis.minX, analysis.minY, analysis.subjectWidth, analysis.subjectHeight,
    drawX, drawY, drawW, drawH
  );

  bitmap.close();
  return finalCanvas.toDataURL('image/jpeg', JPEG_QUALITY);
}

/**
 * Renderiza a foto original alinhada geometricamente pixel a pixel com a foto recortada de estúdio,
 * permitindo comparação direta por Slider sem nenhum salto de escala ou posição.
 */
export async function composeAlignedOriginalImage(
  originalBlobOrUrl: Blob | string,
  foregroundBlob: Blob,
  customTransform?: FramingTransform
): Promise<string> {
  const { bitmap: fgBitmap, analysis } = await analyzeSubjectFraming(foregroundBlob);
  fgBitmap.close();

  // Carrega a imagem original com tratamento robusto (onload / onerror / complete)
  const origImg = new Image();
  await new Promise<void>((resolve, reject) => {
    origImg.onload = () => resolve();
    origImg.onerror = (err) => reject(new Error(`Falha ao carregar imagem original: ${err}`));
    if (typeof originalBlobOrUrl === 'string') {
      origImg.src = originalBlobOrUrl;
    } else {
      origImg.src = URL.createObjectURL(originalBlobOrUrl);
    }
    if (origImg.complete && origImg.naturalWidth > 0) {
      resolve();
    }
  });

  const canvas = document.createElement('canvas');
  canvas.width = FINAL_CANVAS_WIDTH;
  canvas.height = FINAL_CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, FINAL_CANVAS_WIDTH, FINAL_CANVAS_HEIGHT);

  const scaleMult = customTransform ? customTransform.scaleMultiplier : 1.0;
  const offX = customTransform ? customTransform.offsetX : 0;
  const offY = customTransform ? customTransform.offsetY : 0;

  const currentScale = analysis.baseScale * scaleMult;
  const drawW = analysis.subjectWidth * currentScale;
  const drawH = analysis.subjectHeight * currentScale;

  const drawX = analysis.baseDrawX + (analysis.baseDrawW - drawW) / 2 + offX;
  const drawY = analysis.baseDrawY + (analysis.isBottomCut ? (analysis.baseDrawH - drawH) : (analysis.baseDrawH - drawH) / 2) + offY;

  // Calcula a posição e escala da imagem original inteira para o sujeito casar 1:1
  const origScale = currentScale;
  const origDrawW = analysis.imageWidth * origScale;
  const origDrawH = analysis.imageHeight * origScale;
  const origDrawX = drawX - (analysis.minX * origScale);
  const origDrawY = drawY - (analysis.minY * origScale);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(origImg, origDrawX, origDrawY, origDrawW, origDrawH);

  if (typeof originalBlobOrUrl !== 'string' && origImg.src.startsWith('blob:')) {
    URL.revokeObjectURL(origImg.src);
  }

  return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
}

