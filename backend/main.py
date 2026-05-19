import io
import gc
import cv2
import numpy as np
import base64
from fastapi import FastAPI, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from rembg import remove, new_session
from PIL import Image

app = FastAPI()

# Configuração de CORS para permitir que o Angular chame a API
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # No MVP permitiremos todas as origens
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Modelo BiRefNet-General-Lite: arquitetura moderna (2024) que entende
# contexto semântico muito melhor que o u2net. Ele não confunde padrões
# coloridos de roupas com o fundo. É "lite" (~200MB), muito mais rápido
# que o bria-rmbg (1GB) e mais preciso que o u2net para e-commerce.
session = new_session("birefnet-general-lite")


def refine_mask(alpha: np.ndarray) -> np.ndarray:
    """
    Pós-processamento CONSERVADOR da máscara:
    1. Remove resíduos pequenos flutuando (ex: pedaços de planta isolados)
    2. Suaviza bordas serrilhadas (anti-aliasing)
    NÃO preenche buracos internos — isso preserva gaps legítimos como espaço entre pernas.
    """
    h, w = alpha.shape

    # 1. Binariza a máscara
    _, binary = cv2.threshold(alpha, 128, 255, cv2.THRESH_BINARY)

    # 2. Morfologia leve: fecha micro-gaps nas bordas (costura, fiapo) sem preencher áreas grandes
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    binary = cv2.morphologyEx(binary, cv2.MORPH_CLOSE, kernel, iterations=1)

    # 3. Remove resíduos pequenos (componentes conectados menores que 0.3% da área total)
    min_area = int(h * w * 0.003)
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(binary, connectivity=8)
    cleaned = np.zeros_like(binary)
    for i in range(1, num_labels):
        if stats[i, cv2.CC_STAT_AREA] >= min_area:
            cleaned[labels == i] = 255

    # 4. Anti-aliasing suave nas bordas
    smoothed = cv2.GaussianBlur(cleaned, (5, 5), 0)

    return smoothed


def apply_shadow_and_background(rgba_image: Image.Image) -> Image.Image:
    """
    Recebe a imagem recortada (RGBA), refina a máscara, gera sombra
    a partir do canal Alpha e compõe sobre um fundo branco.
    """
    # Converte PIL para OpenCV (formato BGRA)
    open_cv_image = np.array(rgba_image)
    open_cv_image = cv2.cvtColor(open_cv_image, cv2.COLOR_RGBA2BGRA)

    # Separa os canais (OpenCV BGRA = Azul, Verde, Vermelho, Alpha)
    b, g, r, a = cv2.split(open_cv_image)

    # Refina a máscara alpha (preenche buracos, remove resíduos, suaviza bordas)
    a = refine_mask(a)

    # Imagem base colorida (sem alpha)
    img_bgr = cv2.merge([b, g, r])

    # 1. Cria a sombra a partir da máscara alpha refinada
    h, w = a.shape
    # Sombra bem espalhada e suave
    blur_size = max(75, (w // 10) | 1)
    shadow_blurred = cv2.GaussianBlur(a, (blur_size, blur_size), 0)

    # Opacidade leve e natural (15%)
    shadow_blurred = cv2.addWeighted(shadow_blurred, 0.15, np.zeros_like(shadow_blurred), 0, 0)

    # Deslocamento sutil (1.5% da altura)
    offset_x = 0
    offset_y = max(10, int(h * 0.015))
    M = np.float32([[1, 0, offset_x], [0, 1, offset_y]])
    shadow_shifted = cv2.warpAffine(shadow_blurred, M, (w, h))

    # 2. Fundo branco
    bg_white = np.ones_like(img_bgr) * 255

    # 3. Composição vetorizada (sem loop Python — muito mais rápido)
    alpha_mask = a.astype(np.float32) / 255.0
    shadow_mask = shadow_shifted.astype(np.float32) / 255.0

    # Expande dimensão para broadcasting com os 3 canais BGR
    alpha_3d = alpha_mask[:, :, np.newaxis]
    shadow_3d = shadow_mask[:, :, np.newaxis]

    # Composição em uma única operação vetorial
    bg_with_shadow = bg_white.astype(np.float32) * (1.0 - shadow_3d)
    final_img = img_bgr.astype(np.float32) * alpha_3d + bg_with_shadow * (1.0 - alpha_3d)
    final_img = np.clip(final_img, 0, 255).astype(np.uint8)

    # Retorna para PIL Image (RGB)
    final_rgb = cv2.cvtColor(final_img, cv2.COLOR_BGR2RGB)
    return Image.fromarray(final_rgb)


@app.post("/process")
async def process_image(file: UploadFile = File(...)):
    # Lemos a imagem enviada
    contents = await file.read()
    input_image = Image.open(io.BytesIO(contents)).convert("RGBA")

    # 1. Remove Fundo com IA (BiRefNet-General-Lite)
    output_image = remove(
        input_image,
        session=session,
        post_process_mask=True
    )

    # 2. Aplica refinamento de máscara + sombra + fundo branco
    final_image = apply_shadow_and_background(output_image)

    # 3. Exporta em alta qualidade
    buffered = io.BytesIO()
    final_image.save(buffered, format="JPEG", quality=100, subsampling=0)
    img_str = base64.b64encode(buffered.getvalue()).decode("utf-8")

    # Libera memória explicitamente
    del output_image, contents
    gc.collect()

    return {"status": "success", "image_base64": f"data:image/jpeg;base64,{img_str}"}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
