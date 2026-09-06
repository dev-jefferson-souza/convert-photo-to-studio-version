import { Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';

export interface RemoteProcessResult {
  transparentBlob: Blob;
  isCpuFallback: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class ApiService {
  /**
   * Envia o arquivo de imagem para o backend para remoção de fundo.
   */
  async removeBackground(file: File): Promise<RemoteProcessResult> {
    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch(environment.apiUrl, {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`Erro do servidor: ${response.statusText}`);
    }

    // Detecta se o backend acionou fallback para CPU por esgotamento de cota de GPU
    const computeEngine = response.headers.get('x-compute-engine');
    const quotaExceeded = response.headers.get('x-quota-exceeded');
    const isCpuFallback = computeEngine === 'cpu' || quotaExceeded === 'true';

    const contentType = response.headers.get('content-type') || '';
    let transparentBlob: Blob;

    if (contentType.includes('application/json')) {
      const data = await response.json();
      if (data.status !== 'success') {
        throw new Error('Falha no processamento da imagem');
      }
      const base64Response = await fetch(data.image_base64);
      transparentBlob = await base64Response.blob();
    } else {
      // Resposta binária direta (PNG/WebP)
      transparentBlob = await response.blob();
    }

    return { transparentBlob, isCpuFallback };
  }
}
