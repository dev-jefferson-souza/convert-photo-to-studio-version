"""
StudioApp Backend — Hugging Face Spaces (Gradio + FastAPI + ZeroGPU)
Modelo: BiRefNet-General (Alta fidelidade, preservação de bordas suaves)
"""
import io
import os
import gc
import cv2
import time
import base64
import asyncio
import numpy as np
from PIL import Image
from fastapi import UploadFile, File, Response
from fastapi.middleware.cors import CORSMiddleware
from rembg import remove, new_session
import gradio as gr

# Tenta importar suporte a ZeroGPU do Hugging Face
try:
    import spaces
    has_spaces = True
except ImportError:
    has_spaces = False

# ═══════════════════════════════════════════════════════════════
# CONFIGURAÇÕES & MODELO
# ═══════════════════════════════════════════════════════════════
MAX_INFERENCE_SIZE = 1536
_session = None

def get_session():
    global _session
    if _session is None:
        providers = ["CUDAExecutionProvider", "CPUExecutionProvider"]
        print(f"[StudioApp] Inicializando BiRefNet-General com providers: {providers}...")
        try:
            _session = new_session("birefnet-general", providers=providers)
            print("[StudioApp] BiRefNet-General carregado com sucesso!")
        except Exception as e:
            print(f"[StudioApp] Falha ao carregar com CUDA ({e}), fallback para CPU...")
            _session = new_session("birefnet-general", providers=["CPUExecutionProvider"])
            print("[StudioApp] BiRefNet-General carregado em CPU como fallback!")
    return _session

process_lock = asyncio.Lock()


# ═══════════════════════════════════════════════════════════════
# FUNÇÕES DE PROCESSAMENTO
# ═══════════════════════════════════════════════════════════════
def downscale_for_inference(image: Image.Image) -> tuple[Image.Image, float]:
    w, h = image.size
    max_side = max(w, h)
    if max_side <= MAX_INFERENCE_SIZE:
        return image, 1.0
    scale = MAX_INFERENCE_SIZE / max_side
    resized = image.resize((int(w * scale), int(h * scale)), Image.Resampling.LANCZOS)
    return resized, scale


def refine_mask_soft(alpha: np.ndarray) -> np.ndarray:
    h, w = alpha.shape
    alpha_f = alpha.astype(np.float32)

    # 1. Remove artefatos isolados
    _, binary_detect = cv2.threshold(alpha, 25, 255, cv2.THRESH_BINARY)
    min_area = int(h * w * 0.001)
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(
        binary_detect, connectivity=8
    )

    valid = np.zeros((h, w), dtype=np.float32)
    for i in range(1, num_labels):
        if stats[i, cv2.CC_STAT_AREA] >= min_area:
            valid[labels == i] = 1.0

    alpha_f *= valid

    # 2. Clamp suave
    alpha_f = np.where(alpha_f > 240, 255.0, alpha_f)
    alpha_f = np.where(alpha_f < 15, 0.0, alpha_f)

    # 3. Suavização ultra-leve nas bordas
    edge_band = ((alpha_f > 15) & (alpha_f < 240)).astype(np.uint8)
    edge_dilated = cv2.dilate(
        edge_band, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)), iterations=1
    )

    ksize = max(3, (min(w, h) // 500) | 1)
    alpha_blurred = cv2.GaussianBlur(alpha_f, (ksize, ksize), 0)

    edge_f = edge_dilated.astype(np.float32)
    alpha_f = alpha_f * (1.0 - edge_f) + alpha_blurred * edge_f

    return np.clip(alpha_f, 0, 255).astype(np.uint8)


def push_colors(img_bgr: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    alpha_f = alpha.astype(np.float32) / 255.0
    alpha_3ch = alpha_f[:, :, np.newaxis]
    edge_zone = ((alpha_f > 0.05) & (alpha_f < 0.95)).astype(np.uint8)

    if not np.any(edge_zone):
        return img_bgr

    solid_mask = (alpha_f >= 0.95).astype(np.uint8) * 255
    if not np.any(solid_mask):
        return img_bgr

    edge_dilated = cv2.dilate(
        edge_zone, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)), iterations=1
    )
    blend_weight = (alpha_3ch * 0.7 + 0.3)
    img_clean = (img_bgr.astype(np.float32) * blend_weight).astype(np.uint8)
    result = np.where(edge_dilated[:, :, np.newaxis] > 0, img_clean, img_bgr)
    return result


def _core_background_removal(input_image: Image.Image) -> tuple[str, Image.Image]:
    """Executa o pipeline completo de remoção e refinamento de fundo."""
    original_size = input_image.size
    inference_image, scale = downscale_for_inference(input_image)

    output_image = remove(
        inference_image,
        session=get_session(),
        post_process_mask=False
    )

    if scale < 1.0:
        mask_small = output_image.getchannel("A")
        mask_full = mask_small.resize(original_size, Image.Resampling.LANCZOS)
        original_rgb = input_image.convert("RGB")
        output_image = original_rgb.copy()
        output_image.putalpha(mask_full)

    rgba_np = np.array(output_image)
    bgra = cv2.cvtColor(rgba_np, cv2.COLOR_RGBA2BGRA)
    b, g, r, a = cv2.split(bgra)
    img_bgr = cv2.merge([b, g, r])

    a_refined = refine_mask_soft(a)
    img_clean = push_colors(img_bgr, a_refined)

    b_c, g_c, r_c = cv2.split(img_clean)
    final_bgra = cv2.merge([b_c, g_c, r_c, a_refined])

    # Gera PNG binário
    success, encoded_img = cv2.imencode('.png', final_bgra, [cv2.IMWRITE_PNG_COMPRESSION, 1])
    if not success:
        raise RuntimeError("Falha na codificação PNG")
    png_bytes = encoded_img.tobytes()

    # Gera PIL Image para preview no Gradio
    final_rgba = cv2.cvtColor(final_bgra, cv2.COLOR_BGRA2RGBA)
    result_pil = Image.fromarray(final_rgba)

    return png_bytes, result_pil


# Aplica o decorator @spaces.GPU se estiver no ambiente ZeroGPU do Hugging Face
# Isso garante que tanto a API REST quanto o Gradio recebam alocação de hardware prioritário
if has_spaces:
    execute_background_removal = spaces.GPU(_core_background_removal, duration=14)
else:
    execute_background_removal = _core_background_removal


# ═══════════════════════════════════════════════════════════════
# INTERFACE VISUAL GRADIO
# ═══════════════════════════════════════════════════════════════
def gradio_infer(img):
    if img is None:
        return None
    if isinstance(img, np.ndarray):
        pil_img = Image.fromarray(img).convert("RGBA")
    else:
        pil_img = img.convert("RGBA")
    _, result_pil = execute_background_removal(pil_img)
    return result_pil


with gr.Blocks(title="StudioApp — BiRefNet API") as demo:
    gr.Markdown("# 📸 StudioApp — BiRefNet Background Removal")
    gr.Markdown(
        "API oficial ativa em `/process`. Teste interativamente fotos abaixo:"
    )
    with gr.Row():
        with gr.Column():
            input_component = gr.Image(type="pil", label="Foto Original")
            btn = gr.Button("Remover Fundo (BiRefNet)", variant="primary")
        with gr.Column():
            output_component = gr.Image(type="pil", label="Resultado Transparente")

    btn.click(fn=gradio_infer, inputs=input_component, outputs=output_component)


# ═══════════════════════════════════════════════════════════════
# ATIVAÇÃO DO FASTAPI & CORS (Dentro do demo.app do Gradio)
# ═══════════════════════════════════════════════════════════════
demo.app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@demo.app.get("/health")
@demo.app.get("/gradio_api/health")
def health_check():
    return {"status": "ok", "engine": "BiRefNet-General"}


@demo.app.post("/process")
@demo.app.post("/gradio_api/process")
async def process_image(file: UploadFile = File(...)):
    async with process_lock:
        t0 = time.perf_counter()
        contents = await file.read()
        input_image = Image.open(io.BytesIO(contents)).convert("RGBA")

        used_fallback = False
        try:
            # 1. Tenta executar na GPU Nvidia A10G (ZeroGPU)
            png_bytes, _ = await asyncio.to_thread(execute_background_removal, input_image)
        except Exception as e:
            print(f"[StudioApp Space] ZeroGPU indisponível ou cota esgotada ({e}). Fallback para CPU...")
            used_fallback = True
            # 2. Fallback resiliente para CPU (garante que o serviço nunca falhe)
            png_bytes, _ = await asyncio.to_thread(_core_background_removal, input_image)

        elapsed = round(time.perf_counter() - t0, 2)
        engine_name = "cpu" if used_fallback else "gpu"
        print(f"[StudioApp Space] {elapsed}s | {engine_name} | {input_image.size[0]}x{input_image.size[1]}")

        headers = {
            "X-Compute-Engine": engine_name,
            "X-Quota-Exceeded": "true" if used_fallback else "false",
            "Access-Control-Expose-Headers": "X-Compute-Engine, X-Quota-Exceeded"
        }

        return Response(content=png_bytes, media_type="image/png", headers=headers)


# Garante que as rotas FastAPI adicionadas a demo.app sejam preservadas pelo Gradio
_orig_launch = demo.launch

def _custom_launch(*args, **kwargs):
    if not kwargs.get("_app"):
        kwargs["_app"] = demo.app
    return _orig_launch(*args, **kwargs)

demo.launch = _custom_launch

# No Hugging Face Gradio Spaces, usa-se demo.launch()
if __name__ == "__main__":
    demo.launch()

