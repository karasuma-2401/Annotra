"""Example Bring-Your-Own (BYO) ML Model Webhook server for Annotra.

Run locally:
    pip install fastapi uvicorn pillow
    uvicorn scripts.examples.ml_webhook_server:app --host 0.0.0.0 --port 9000

Then in Annotra -> Admin -> Export & AI -> AI Predictions & Webhook, set:
    http://host.docker.internal:9000/predict   (or http://127.0.0.1:9000/predict)
"""

from __future__ import annotations

import base64
import io
from typing import Any

from fastapi import FastAPI
from PIL import Image
from pydantic import BaseModel

app = FastAPI(title="Annotra BYO ML Webhook Example")


class PredictRequest(BaseModel):
    project_id: str
    sample_id: str
    task_type: str = "detection"
    classes: list[str] = []
    images_base64: dict[str, str]


@app.post("/predict")
def predict(req: PredictRequest) -> dict[str, Any]:
    """Replace the dummy box below with your YOLOv8, GroundingDINO, or SAM inference."""
    predictions: list[dict[str, Any]] = []
    default_cls = req.classes[0] if req.classes else "object"

    for side, b64 in req.images_base64.items():
        img = Image.open(io.BytesIO(base64.b64decode(b64)))
        w, h = img.size

        # Example: return a centered bounding box (or polygon/obb/keypoint) with confidence
        if req.task_type == "segmentation":
            predictions.append(
                {
                    "side": side,
                    "cls": default_cls,
                    "shape": "polygon",
                    "points": [
                        [round(w * 0.25), round(h * 0.25)],
                        [round(w * 0.75), round(h * 0.25)],
                        [round(w * 0.75), round(h * 0.75)],
                        [round(w * 0.25), round(h * 0.75)],
                    ],
                    "confidence": 0.88,
                }
            )
        elif req.task_type == "keypoint":
            predictions.append(
                {
                    "side": side,
                    "cls": default_cls,
                    "shape": "keypoint",
                    "points": [[round(w * 0.5), round(h * 0.5)]],
                    "confidence": 0.91,
                }
            )
        else:
            predictions.append(
                {
                    "side": side,
                    "cls": default_cls,
                    "shape": "obb" if req.task_type == "obb" else "bbox",
                    "xy": [
                        round(w * 0.2),
                        round(h * 0.2),
                        round(w * 0.8),
                        round(h * 0.8),
                    ],
                    "angle": 15.0 if req.task_type == "obb" else 0.0,
                    "confidence": 0.9,
                }
            )

    return {"predictions": predictions}
