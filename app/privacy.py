"""Privacy, input sanitization, sensitive value blocking, and image cleaning."""

from __future__ import annotations

import io
import re
from dataclasses import dataclass

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_TEXT_LENGTH = 3000
MAX_IMAGE_BYTES = 2 * 1024 * 1024  # 2 MiB
MAX_IMAGE_PIXELS = 4_000_000       # 4 million pixels
MAX_REQUEST_BODY_BYTES = 2_621_440 # ~2.5 MiB envelope before multipart parsing

# Guard Pillow against decompression bombs prior to full pixel decode
Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS


class InputValidationError(Exception):
    """Structured client-input error mapped cleanly to HTTP error codes."""

    def __init__(self, status_code: int, code: str, retryable: bool = False) -> None:
        super().__init__(code)
        self.status_code = status_code
        self.code = code
        self.retryable = retryable


# Match actual secret values (OTP/PIN/CVV paired with digits), NOT scam demand phrases like "OTP bhejo"
_SECRET_VALUE_PATTERNS = [
    re.compile(
        r"(?i)\b(?:otp|one[\s-]*time[\s-]*pass(?:word|code)?|upi[\s-]*pin|m[\s-]*pin|atm[\s-]*pin|pin|passcode)\b"
        r"(?:\s*(?:is|hai|no\.?|number|code|:|=|-|—)){0,3}\s*[:=\-]?\s*\b\d{4,8}\b"
    ),
    re.compile(
        r"(?i)\b\d{4,8}\b\s*(?:is\s+(?:my|your|the)|hai)\s*(?:otp|upi[\s-]*pin|m[\s-]*pin|atm[\s-]*pin|pin|passcode)\b"
    ),
    re.compile(r"(?i)\b(?:cvv|cvc)\b(?:\s*(?:is|no\.?|:|=|-)){0,2}\s*\b\d{3,4}\b"),
]

# Match potential card numbers (13-19 digits, optionally grouped by spaces/hyphens)
_CARD_CANDIDATE_RE = re.compile(r"(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)")

# Redact contact identifiers while preserving amounts (₹999) and time expressions (10 minutes, 1 baje, 10 AM)
_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b")
_UPI_ID_RE = re.compile(r"\b[A-Za-z0-9._\-]{2,}@[A-Za-z][A-Za-z0-9.\-]{1,}\b")
_PHONE_RE = re.compile(
    r"(?<!\d)(?:\+91[\s\-]?|0)?[6-9]\d{9}(?!\d)|(?<!\d)\+\d{1,3}[\s\-]?\d{6,12}(?!\d)"
)
_AADHAAR_OR_GROUPED_ID_RE = re.compile(r"(?<!\d)\d{4}[\s\-]\d{4}[\s\-]\d{4}(?!\d)")
_LONG_ACCOUNT_RE = re.compile(r"(?<!\d)\d{9,18}(?!\d)")
_IFSC_RE = re.compile(r"\b[A-Z]{4}0[A-Z0-9]{6}\b")


def _luhn_valid(digits: str) -> bool:
    """Return True if a numeric string satisfies the Luhn checksum."""
    if not digits.isdigit() or not (13 <= len(digits) <= 19):
        return False
    total = 0
    reverse = digits[::-1]
    for idx, ch in enumerate(reverse):
        num = int(ch)
        if idx % 2 == 1:
            num *= 2
            if num > 9:
                num -= 9
        total += num
    return total % 10 == 0


def contains_sensitive_secret(text: str) -> bool:
    """Detect obvious OTP, PIN, CVV, or Luhn-valid payment card values."""
    for pattern in _SECRET_VALUE_PATTERNS:
        if pattern.search(text):
            return True
    for match in _CARD_CANDIDATE_RE.finditer(text):
        digits = re.sub(r"[ -]", "", match.group(0))
        if _luhn_valid(digits):
            return True
    return False


def redact_contact_details(text: str) -> str:
    """Mask emails, UPI handles, phone numbers, IFSCs, and long account/ID numbers.

    Preserves harmless currency amounts (e.g. '₹999') and time limits (e.g. '10 minutes').
    """
    masked = _EMAIL_RE.sub("[redacted-email]", text)
    masked = _UPI_ID_RE.sub("[redacted-upi]", masked)
    masked = _AADHAAR_OR_GROUPED_ID_RE.sub("[redacted-id]", masked)
    masked = _PHONE_RE.sub("[redacted-phone]", masked)
    masked = _IFSC_RE.sub("[redacted-ifsc]", masked)
    masked = _LONG_ACCOUNT_RE.sub("[redacted-account]", masked)
    return masked


def sanitize_text_input(raw_text: str) -> str:
    """Strip, validate bounds, block sensitive secrets, and redact contact details."""
    cleaned = raw_text.strip()
    if not cleaned:
        raise InputValidationError(422, "EMPTY_INPUT")
    if len(cleaned) > MAX_TEXT_LENGTH:
        raise InputValidationError(422, "TEXT_TOO_LONG")
    if contains_sensitive_secret(cleaned):
        raise InputValidationError(422, "SENSITIVE_SECRET_BLOCKED")
    return redact_contact_details(cleaned)


@dataclass(frozen=True)
class CleanImage:
    """Metadata-free opaque PNG or JPEG image bytes ready for inference."""

    data: bytes
    mime_type: str
    width: int
    height: int


def _has_valid_magic_bytes(raw_bytes: bytes) -> str | None:
    if raw_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return "PNG"
    if raw_bytes.startswith(b"\xff\xd8\xff"):
        return "JPEG"
    return None


def validate_and_clean_image(raw_bytes: bytes, declared_content_type: str | None) -> CleanImage:
    """Validate actual image bytes, reject spoofed/animated/oversized images, strip metadata."""
    if not raw_bytes:
        raise InputValidationError(422, "EMPTY_IMAGE")
    if len(raw_bytes) > MAX_IMAGE_BYTES:
        raise InputValidationError(413, "FILE_TOO_LARGE")

    if declared_content_type and declared_content_type.lower() not in (
        "image/png",
        "image/jpeg",
        "image/jpg",
        "application/octet-stream",
    ):
        raise InputValidationError(415, "UNSUPPORTED_MEDIA_TYPE")

    magic_format = _has_valid_magic_bytes(raw_bytes)
    if magic_format is None:
        raise InputValidationError(415, "UNSUPPORTED_MEDIA_TYPE")

    # Step 1: Header & structural verification before decoding full pixel buffer
    try:
        with Image.open(io.BytesIO(raw_bytes)) as probe:
            fmt = (probe.format or "").upper()
            if fmt != magic_format or fmt not in ("PNG", "JPEG"):
                raise InputValidationError(415, "UNSUPPORTED_MEDIA_TYPE")
            width, height = probe.size
            if width <= 0 or height <= 0 or width * height > MAX_IMAGE_PIXELS:
                raise InputValidationError(422, "IMAGE_DIMENSIONS_EXCEEDED")
            if getattr(probe, "is_animated", False) or getattr(probe, "n_frames", 1) > 1:
                raise InputValidationError(415, "ANIMATED_IMAGE_UNSUPPORTED")
            probe.verify()
    except InputValidationError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise InputValidationError(413, "IMAGE_PIXELS_EXCEEDED")
    except (UnidentifiedImageError, OSError, ValueError):
        raise InputValidationError(422, "CORRUPT_IMAGE")

    # Step 2: Re-open and flatten onto an opaque canvas, stripping all metadata/EXIF chunks
    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            transposed = ImageOps.exif_transpose(img)
            t_w, t_h = transposed.size
            if t_w <= 0 or t_h <= 0 or t_w * t_h > MAX_IMAGE_PIXELS:
                raise InputValidationError(422, "IMAGE_DIMENSIONS_EXCEEDED")

            if transposed.mode in ("RGBA", "LA") or (
                transposed.mode == "P" and "transparency" in transposed.info
            ):
                rgba = transposed.convert("RGBA")
                opaque = Image.new("RGB", rgba.size, (0, 0, 0))
                opaque.paste(rgba, mask=rgba.split()[3])
            else:
                opaque = transposed.convert("RGB")

            out = io.BytesIO()
            if magic_format == "PNG":
                opaque.save(out, format="PNG", optimize=True)
                out_mime = "image/png"
            else:
                opaque.save(out, format="JPEG", quality=88, optimize=True)
                out_mime = "image/jpeg"

            cleaned_bytes = out.getvalue()
            if len(cleaned_bytes) > MAX_IMAGE_BYTES:
                # Re-encode as JPEG at lower quality if PNG exceeded 2 MiB after strip
                fallback = io.BytesIO()
                opaque.save(fallback, format="JPEG", quality=82, optimize=True)
                cleaned_bytes = fallback.getvalue()
                out_mime = "image/jpeg"
            if len(cleaned_bytes) > MAX_IMAGE_BYTES:
                raise InputValidationError(413, "FILE_TOO_LARGE")

            return CleanImage(
                data=cleaned_bytes,
                mime_type=out_mime,
                width=opaque.width,
                height=opaque.height,
            )
    except InputValidationError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise InputValidationError(413, "IMAGE_PIXELS_EXCEEDED")
    except (UnidentifiedImageError, OSError, ValueError):
        raise InputValidationError(422, "CORRUPT_IMAGE")
