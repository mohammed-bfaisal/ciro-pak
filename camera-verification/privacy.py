"""Face blur before a frame leaves the service (spec 7.6, T-34).

Faces are detected only to be blurred. No recognition, no embeddings, nothing stored.
Uses the Haar cascade that ships with OpenCV. It misses profile faces and small faces,
so this is a best effort privacy pass and the UI must not claim guaranteed anonymity.
"""

from __future__ import annotations

import cv2
import numpy as np

_CASCADE = None


def _cascade():
    global _CASCADE
    if _CASCADE is None:
        _CASCADE = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    return _CASCADE


def blur_faces(img: np.ndarray, min_size: int = 24) -> tuple[np.ndarray, int]:
    """Returns a blurred copy and the number of regions blurred."""
    out = img.copy()
    gray = cv2.cvtColor(out, cv2.COLOR_BGR2GRAY)
    faces = _cascade().detectMultiScale(gray, scaleFactor=1.1, minNeighbors=4, minSize=(min_size, min_size))
    for (x, y, w, h) in faces:
        pad = int(0.15 * w)
        x0, y0 = max(0, x - pad), max(0, y - pad)
        x1, y1 = min(out.shape[1], x + w + pad), min(out.shape[0], y + h + pad)
        roi = out[y0:y1, x0:x1]
        k = max(15, (x1 - x0) // 2 | 1)
        out[y0:y1, x0:x1] = cv2.GaussianBlur(roi, (k, k), 0)
    return out, len(faces)
