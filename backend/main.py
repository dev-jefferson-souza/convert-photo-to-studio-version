"""
StudioApp Backend — Pipeline otimizado de remoção de fundo.

Estratégia: birefnet-general-lite (rápido, ~200MB) +
preservação da máscara soft da IA + pós-processamento mínimo.
"""
import io
import gc
import os
import cv2
import numpy as np
import base64
import time
import onnxruntime as ort
from fastapi import FastAPI, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from rembg import remove, new_session
from PIL import Image

# ═══════════════════════════════════════════════════════════════
# CONFIG
# ═══════════════════════════════════════════════════════════════
MAX_INFERENCE_SIZE = 2048
JPEG_QUALITY = 95
SHADOW_OPACITY = 0.12
SHADOW_OFFSET_RATIO = 0.012
SHADOW_BLUR_RATIO = 12

# ═══════════════════════════════════════════════════════════════
# ONNX Runtime
# ═══════════════════════════════════════════════════════════════
os.environ["OMP_NUM_THREADS"] = "4"
ort.set_default_logger_severity(3)

# ═══════════════════════════════════════════════════════════════
# App & Modelo
# ═══════════════════════════════════════════════════════════════
app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# birefnet-general-lite: rápido (~2-3s) e já produz máscara soft
# com gradientes naturais nas bordas. O segredo é NÃO destruir esses gradientes.
session = new_session("birefnet-general-lite")


# ═══════════════════════════════════════════════════════════════
# FUNÇÕES DE PROCESSAMENTO
# ═══════════════════════════════════════════════════════════════
def downscale_for_inference(image: Image.Image) -> tuple[Image.Image, float]:
    """Reduz imagens > MAX_INFERENCE_SIZE para acelerar inferência."""
    w, h = image.size
    max_side = max(w, h)
    if max_side <= MAX_INFERENCE_SIZE:
        return image, 1.0
    scale = MAX_INFERENCE_SIZE / max_side
    resized = image.resize((int(w * scale), int(h * scale)), Image.Resampling.LANCZOS)
    return resized, scale


def refine_mask_soft(alpha: np.ndarray) -> np.ndarray:
    """
    Refinamento que PRESERVA os gradientes naturais da IA.

    O modelo BiRefNet produz valores contínuos (0-255) nas bordas.
    Esses valores representam a probabilidade real de cada pixel ser
    foreground. Binarizar essa informação destrói a qualidade.

    Pipeline:
    1. Remove artefatos isolados (ilhas < 0.1% da área)
    2. Clamp suave: reforça interior (>240→255) e background (<15→0)
    3. GaussianBlur ultra-leve nas bordas para suavizar micro-serrilhado
    """
    h, w = alpha.shape
    alpha_f = alpha.astype(np.float32)

    # ─── 1. Remove artefatos isolados ────────────────────────
    # Binariza APENAS para detecção de componentes (não para a máscara final)
    _, binary_detect = cv2.threshold(alpha, 25, 255, cv2.THRESH_BINARY)
    min_area = int(h * w * 0.001)
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(
        binary_detect, connectivity=8
    )

    # Máscara de regiões válidas (componentes grandes)
    valid = np.zeros((h, w), dtype=np.float32)
    for i in range(1, num_labels):
        if stats[i, cv2.CC_STAT_AREA] >= min_area:
            valid[labels == i] = 1.0

    # Zera alpha de artefatos sem tocar nos gradientes válidos
    alpha_f *= valid

    # ─── 2. Clamp suave do interior e background ────────────
    # Interior sólido: empurra para 255 (evita transparência parcial no centro)
    alpha_f = np.where(alpha_f > 240, 255.0, alpha_f)
    # Background limpo: suprime ruído residual
    alpha_f = np.where(alpha_f < 15, 0.0, alpha_f)

    # ─── 3. Suavização ultra-leve nas bordas ─────────────────
    # Identifica narrow band de borda (valores entre 15 e 240)
    edge_band = ((alpha_f > 15) & (alpha_f < 240)).astype(np.uint8)
    # Expande a banda de detecção levemente
    edge_dilated = cv2.dilate(
        edge_band, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)),
        iterations=1
    )

    # Blur leve da máscara inteira
    ksize = max(3, (min(w, h) // 500) | 1)
    alpha_blurred = cv2.GaussianBlur(alpha_f, (ksize, ksize), 0)

    # Aplica blur APENAS na narrow band, preserva interior/exterior intactos
    edge_f = edge_dilated.astype(np.float32)
    alpha_f = alpha_f * (1.0 - edge_f) + alpha_blurred * edge_f

    return np.clip(alpha_f, 0, 255).astype(np.uint8)


def push_colors(img_bgr: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """
    Propaga cores do foreground sólido para a zona de borda.
    Remove contaminação de cor do fundo original nos pixels semi-transparentes.
    """
    alpha_f = alpha.astype(np.float32) / 255.0

    # Dilata os pixels do foreground (todas as cores se espalham para fora)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    pushed = cv2.dilate(img_bgr, kernel, iterations=2)

    # Substitui APENAS pixels de borda (semi-transparentes)
    edge = (alpha_f > 0.02) & (alpha_f < 0.92)
    result = img_bgr.copy()
    result[edge] = pushed[edge]

    return result


def compose(img_bgr: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """Composição premultiplied alpha com sombra sobre fundo branco."""
    h, w = alpha.shape

    # Sombra
    blur_size = max(75, (w // SHADOW_BLUR_RATIO) | 1)
    shadow = cv2.GaussianBlur(alpha, (blur_size, blur_size), 0)
    shadow = shadow.astype(np.float32) * SHADOW_OPACITY / 255.0
    offset_y = max(8, int(h * SHADOW_OFFSET_RATIO))
    shadow = cv2.warpAffine(shadow, np.float32([[1, 0, 0], [0, 1, offset_y]]), (w, h))

    # Composição premultiplied
    a = alpha.astype(np.float32) / 255.0
    a3 = a[:, :, np.newaxis]
    s3 = shadow[:, :, np.newaxis]
    white = (1.0 - s3) * 255.0

    result = img_bgr.astype(np.float32) * a3 + white * (1.0 - a3)
    return np.clip(result, 0, 255).astype(np.uint8)


# ═══════════════════════════════════════════════════════════════
# ENDPOINT
# ═══════════════════════════════════════════════════════════════
@app.post("/process")
async def process_image(file: UploadFile = File(...)):
    t0 = time.perf_counter()

    # 1. Leitura
    contents = await file.read()
    input_image = Image.open(io.BytesIO(contents)).convert("RGBA")
    original_size = input_image.size

    # 2. Downscale para inferência
    inference_image, scale = downscale_for_inference(input_image)

    # 3. Remoção de fundo com IA (BiRefNet-General-Lite)
    #    post_process_mask=False: preserva a máscara soft da IA sem binarizar
    output_image = remove(
        inference_image,
        session=session,
        post_process_mask=False
    )

    # 4. Se houve downscale, recupera resolução original
    if scale < 1.0:
        mask_small = output_image.getchannel("A")
        mask_full = mask_small.resize(original_size, Image.Resampling.LANCZOS)
        original_rgb = input_image.convert("RGB")
        output_image = original_rgb.copy()
        output_image.putalpha(mask_full)

    # 5. Converte para OpenCV
    rgba_np = np.array(output_image)
    bgra = cv2.cvtColor(rgba_np, cv2.COLOR_RGBA2BGRA)
    b, g, r, a = cv2.split(bgra)
    img_bgr = cv2.merge([b, g, r])

    # 6. Refina máscara (preservando gradientes soft)
    a_refined = refine_mask_soft(a)

    # 7. Color push (remove contaminação de cor nas bordas)
    img_clean = push_colors(img_bgr, a_refined)

    # 8. Composição final
    final_bgr = compose(img_clean, a_refined)

    # 9. Exportação
    final_rgb = cv2.cvtColor(final_bgr, cv2.COLOR_BGR2RGB)
    final_pil = Image.fromarray(final_rgb)
    buffered = io.BytesIO()
    final_pil.save(buffered, format="JPEG", quality=JPEG_QUALITY,
                   subsampling=0, progressive=True)
    img_str = base64.b64encode(buffered.getvalue()).decode("utf-8")

    del output_image, contents, rgba_np, bgra, final_bgr
    gc.collect()

    elapsed = round(time.perf_counter() - t0, 2)
    print(f"[StudioApp] {elapsed}s | {original_size[0]}x{original_size[1]} | scale={scale:.2f}")

    return {"status": "success", "image_base64": f"data:image/jpeg;base64,{img_str}"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000, timeout_keep_alive=120)
