import { TargetResolution } from '../models/image-item.model';

/**
 * Converte data URL para Blob para download ou composição confiável.
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(',');
  const mime = header.match(/:(.*?);/)?.[1] || 'image/jpeg';
  const bytes = atob(b64);
  const arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

/**
 * Gera nome de arquivo padronizado com prefixo studio- e extensão .jpg.
 */
export function studioFileName(originalName: string): string {
  const baseName = originalName.replace(/\.[^.]+$/, '');
  return `studio-${baseName}.jpg`;
}

/**
 * Prepara o arquivo para upload: se a resolução alvo for 1440p e a imagem
 * for maior que 2560px, redimensiona no navegador para otimizar tráfego.
 */
export async function prepareFileForUpload(file: File, targetResolution: TargetResolution): Promise<File> {
  if (targetResolution === 'original') {
    return file;
  }

  return new Promise<File>((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxSide = Math.max(img.naturalWidth, img.naturalHeight);
      const TARGET_MAX = 2560; // Padrão 1440p / 2K

      if (maxSide <= TARGET_MAX) {
        resolve(file);
        return;
      }

      const scale = TARGET_MAX / maxSide;
      const targetW = Math.round(img.naturalWidth * scale);
      const targetH = Math.round(img.naturalHeight * scale);

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, targetW, targetH);

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const resizedFile = new File([blob], file.name, { type: file.type || 'image/jpeg' });
          resolve(resizedFile);
        },
        file.type || 'image/jpeg',
        0.95
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}
