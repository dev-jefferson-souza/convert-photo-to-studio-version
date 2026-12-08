# Studiofy — AI Product Photo Studio (`convert-photo-to-studio-version`)

Web & desktop application built to automate e-commerce apparel photo standardization—removing backgrounds, aligning subjects to studio framing, and providing manual retouching tools **100% in the browser**.

**Live Demo:** [convert-photo-to-studio-version.vercel.app](https://convert-photo-to-studio-version.vercel.app/)

## Why I Built This

Built to solve a real workflow bottleneck for an online clothing store: manually removing backgrounds, centering, and standardizing product photos took around **~50 seconds per photo**. With **Studiofy**, photos are processed in batches directly in the browser and come out standardized in **≤ 5 seconds** (in production, after initial client-side model load, subsequent photos process in **~0.9s each**).

## Key Features

- **100% Client-Side Batch Processing:** Upload multiple images at once (`PNG`, `JPG`, `WebP`, `AVIF`) with zero server cost via `@huggingface/transformers`.
- **Automatic Studio Framing:** Standardizes outputs to a clean studio canvas (`1080×1350`) with `1440p` / `Original` export resolution toggle and light/dark UI themes.
- **Editor Studio Pro:** Fine-tune framing with alignment rulers, scale slider, lock toggle, and snap presets (`Centro`, `Base`, `Topo`), plus a **Retoque** brush (`Borracha` / `Restaurar`, adjustable brush size, zoom, undo/redo).
- **1:1 Before & After Comparator:** Interactive split-slider modal to inspect cutout edges against the original photo.
- **Instant Batch Export:** Download individual cutouts or export all processed images together as a ZIP archive (`jszip`).
- **Desktop & Optional GPU Backend:** Includes Tauri v2 desktop wrapper (`src-tauri/`) and an optional FastAPI + `rembg` CUDA backend (`backend/`).

## Screenshots

### Landing & Batch Upload
![Studiofy Landing Screen](docs/screenshots/01-landing.png)

### Live Batch Processing & Results (`3 photos in 8.9s total`)
![Batch Processing](docs/screenshots/02-batch-processing.png)
![Batch Studio Results](docs/screenshots/03-batch-results.png)

### Editor Studio Pro (Enquadramento & Retoque) & Before/After Comparator
![Editor Studio Pro - Enquadramento](docs/screenshots/04-editor-enquadramento.png)
![Editor Studio Pro - Retoque](docs/screenshots/05-editor-retoque.png)
![Before and After Comparator](docs/screenshots/06-before-after-comparator.png)

## Project Structure

```text
├── frontend/                  # Angular 21 + Tailwind CSS + @huggingface/transformers + jszip
│   └── src/app/
│       ├── core/              # API service and reactive PhotoStudioStore
│       ├── features/
│       │   ├── upload/        # Multi-file drag-and-drop dropzone
│       │   ├── gallery/       # Side-by-side originals & studio results grid
│       │   ├── editor/        # Editor Studio Pro (framing rulers + retouch brush + compositor)
│       │   └── comparator/    # 1:1 Before & After split slider modal
│       └── shared/            # Reusable UI components, models, canvas & ZIP utilities
├── backend/                   # Optional FastAPI + rembg (ONNX Runtime GPU) + Hugging Face Space app
└── src-tauri/                 # Tauri v2 desktop app configuration
```

## Tech Stack

- **Front-end:** Angular 21, TypeScript 5.9, RxJS 7.8, Tailwind CSS v3, Bootstrap Icons
- **In-Browser AI & Export:** `@huggingface/transformers`, HTML5 Canvas, `jszip`
- **Testing & Quality:** Vitest 4, Prettier
- **Desktop & Optional Back-end:** Tauri v2, Python, FastAPI, `rembg`, ONNX Runtime GPU

## Getting Started (Frontend)

```bash
cd frontend
npm install
npm start
```

Open `http://localhost:4200/` in your browser.
