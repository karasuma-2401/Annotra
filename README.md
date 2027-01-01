# Annotra

Open-source Computer Vision annotation & quality-review platform for **single images** and **Before / After image pairs**.

[Live App](https://annotra-studio.vercel.app) · [Source Code](https://github.com/karasuma-2401/Annotra) · [License (MIT)](LICENSE)

---

## Highlights

- **7 Built-in CV Templates:** Object Detection (BBox), Instance Segmentation (Polygon), Oriented Bounding Box (OBB), Keypoints, Image Classification (Single & Multi-label), Before/After Change Detection, and RescuePair Audit.
- **Purpose-Built Before / After Pair Tools:** Side-by-Side synced zoom, interactive **Split Curtain Slider**, and **Flicker / Auto-Flicker** comparison overlay.
- **Streamlined Annotation & Review UX:** Vertical Tool & Geometry Rail, Focus Mode (`D`), floating canvas quick-bar, 1-key proposal acceptance (`A`), Step-2 visual diff overlay, Light/Dark themes, and instant **English / Vietnamese (`VI / EN`)** toggle.
- **Flexible Workflows & Scientific Quality Metrics:**
  - Choose per-project between **1-Step (Solo / Fast)**, **2-Step (Annotate → Review)**, or **Double-Blind Consensus**.
  - Built-in **Inter-Annotator Agreement (IAA)** metrics in Reports: **Mean Box IoU**, **Box F1 @ 0.5**, **Cohen's Kappa ($\kappa$)**, and per-class breakdown.
  - 1-click invite links, batch invites, version history, and audit trail.
- **Standard CV Export & Open AI Assist:**
  - 1-click export to **YOLO (`.zip` with `data.yaml` + `classes.txt`, Detection / Seg / OBB)**, **MS COCO (`.json`)**, **Pascal VOC (`.zip`)**, and **CSV (`.csv`)**.
  - Import AI predictions JSON with confidence scores + interactive confidence threshold slider, or connect your own **ML Webhook** (YOLO / GroundingDINO / SAM) — see [`scripts/examples/ml_webhook_server.py`](scripts/examples/ml_webhook_server.py).

---

## Quick Start (60 Seconds via Docker)

### 1. Self-Host (SQLite + Local Disk — zero external services needed)

```bash
git clone https://github.com/karasuma-2401/Annotra.git
cd Annotra
docker compose up --build
```

Open `http://localhost:8000`, set your administrator password on first launch, create a project, and drag-and-drop images or a `.zip` dataset right in the browser.

### 2. Try Demo Sandbox Mode (3 pre-seeded CV projects + 1-click Demo login)

```bash
STUDIO_DEMO=1 docker compose up --build
```

Open `http://localhost:8000` and click **Try Demo Sandbox** to explore Object Detection (with AI confidence scores), Polygon Segmentation, and Before/After Change Detection immediately.

### 3. Production Team Mode (PostgreSQL)

```bash
cp .env.example .env
# Edit .env with your PostgreSQL credentials
docker compose --profile postgres up --build
```

---

## Local Development (Without Docker)

Requirements: **Python 3.12+** and **Node.js 20+**.

```bash
python -m venv .venv
# Windows: .venv\Scripts\python.exe -m pip install -r requirements.txt
# Linux/macOS: .venv/bin/python -m pip install -r requirements.txt

npm ci
npm run build
```

Run local server (supports both zero-manifest self-host mode and optional `STUDIO_MANIFEST`):

```bash
# Quick local demo sandbox
STUDIO_DEMO=1 STUDIO_MANIFEST="" .venv/Scripts/python.exe -m uvicorn backend.server:app --port 8000
```

On Windows with an existing fixture, you can also run `scripts/Start-Studio.cmd`.

---

## Architecture

React (TypeScript + Vite) frontend and FastAPI (SQLAlchemy + Pydantic) backend live in one repository with enforced layer boundaries (`tests/unit/test_architecture.py`):

| Directory | Responsibility |
| --- | --- |
| `backend/domain` | Pure domain models, dynamic schema validators, CV exporters (`formats.py`), IAA metrics (`iaa.py`) |
| `backend/infrastructure` | SQLite/PostgreSQL engine (`database.py`) and Local Disk / Cloudflare R2 image storage (`storage.py`) |
| `backend/services` | Multi-project registry, web upload/pairing (`projects.py`), workflow rules (`workflow.py`), demo seeder (`demo_seed.py`) |
| `backend/api` | Auth/invites (`team.py`), projects/export/AI (`projects.py`), reports/IAA (`operations.py`), notifications (`activity.py`) |
| `frontend/src/features` | Multi-project hub & Export/AI modals, multi-geometry Editor & Pair Compare, Admin Dashboard, Insights, Workflow |
| `tests` | Python unit tests, architecture tests, batch integration, and Playwright E2E suite |
| `scripts/examples` | Example BYO Model Webhook server (`ml_webhook_server.py`) |

---

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `V` / `B` / `Space` | Select · Draw (BBox / Polygon / OBB / Keypoint) · Pan |
| `1` – `9` | Pick class (or toggle label in Classification mode) |
| `Enter` / `Backspace` / `Esc` | Close polygon · Undo polygon vertex · Cancel / Reset |
| `A` / `Delete` | Accept AI proposal · Delete box or Reject proposal |
| `Tab` / `Shift+Tab` | Jump to next / previous pending box |
| `D` / `G` / `H` | Focus Mode (dim inactive) · 3×3 Grid · Hide/Show boxes |
| `[` / `]` | Previous / Next sample |
| `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Enter` | Undo · Redo · Submit & Next |

---

## Testing & Backup

```bash
# Python unit & architecture tests
.venv/Scripts/python.exe -m unittest discover -s tests/unit -v

# Batch integration test
.venv/Scripts/python.exe -m tests.integration.check_batch

# Playwright E2E tests
npm test

# SQLite backup with SHA-256 verification
.venv/Scripts/python.exe -m scripts.ops.backup
```
