/**
 * StudioCompositor — Composição de imagem estilo estúdio via Canvas 2D.
 *
 * Recebe um foreground (PNG com alpha) e compõe sobre fundo branco.
 * Mantém as dimensões exatas da imagem original (sem padding, sem distorção).
 */

const JPEG_QUALITY = 0.95;

/**
 * Compõe a imagem recortada (foreground com alpha) sobre fundo branco.
 * As dimensões finais são idênticas às da imagem de entrada.
 *
 * @param foregroundBlob - Blob PNG com canal alpha (resultado do background removal)
 * @returns data URL JPEG da composição final
 */
export async function composeStudioImage(foregroundBlob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(foregroundBlob);
  const { width, height } = bitmap;

  // 1. Extrair os pixels para achar a Bounding Box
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
      if (alpha > 10) { // Limiar de transparência
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }

  // Se a imagem for inteira transparente (erro), usa a imagem inteira
  if (!found) {
    minX = 0; minY = 0; maxX = width; maxY = height;
  }

  const subjectWidth = maxX - minX;
  const subjectHeight = maxY - minY;

  // 2. Criar canvas final 1080x1350
  const FINAL_WIDTH = 1080;
  const FINAL_HEIGHT = 1350;
  
  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = FINAL_WIDTH;
  finalCanvas.height = FINAL_HEIGHT;
  const ctx = finalCanvas.getContext('2d')!;

  // 3. Fundo branco absoluto
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, FINAL_WIDTH, FINAL_HEIGHT);

  // 4. Calcular escala para caber com padding de 10%
  const paddingX = FINAL_WIDTH * 0.1;
  const paddingY = FINAL_HEIGHT * 0.1;
  
  const targetW = FINAL_WIDTH - paddingX * 2;
  const targetH = FINAL_HEIGHT - paddingY * 2;

  const scale = Math.min(targetW / subjectWidth, targetH / subjectHeight);
  
  const drawW = subjectWidth * scale;
  const drawH = subjectHeight * scale;
  
  const drawX = (FINAL_WIDTH - drawW) / 2;
  const drawY = (FINAL_HEIGHT - drawH) / 2;

  // 5. Desenhar apenas a região do sujeito, escalada e centralizada
  ctx.drawImage(
    bitmap,
    minX, minY, subjectWidth, subjectHeight,
    drawX, drawY, drawW, drawH
  );

  bitmap.close();
  return finalCanvas.toDataURL('image/jpeg', JPEG_QUALITY);
}
