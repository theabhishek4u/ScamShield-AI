"""Unit tests for privacy redaction, schema validation, quote matching, and templates."""

from __future__ import annotations

import io
import pytest
from PIL import Image, PngImagePlugin
from pydantic import ValidationError

from app.analysis import validate_and_finalize_draft
from app.privacy import (
    InputValidationError,
    contains_sensitive_secret,
    redact_contact_details,
    sanitize_text_input,
    validate_and_clean_image,
)
from app.schemas import AnalysisResponse, GeminiDraftResponse, LocalizedText
from app.templates import ACTION_TEMPLATES, DEFAULT_ACTIONS_BY_RISK, get_reviewed_actions


def test_blocks_real_otp_pin_cvv_and_luhn_card() -> None:
    assert contains_sensitive_secret("My OTP is 482910") is True
    assert contains_sensitive_secret("UPI PIN: 1234") is True
    assert contains_sensitive_secret("4321 is my ATM PIN") is True
    assert contains_sensitive_secret("CVV 912") is True
    assert contains_sensitive_secret("Card 4532 0151 1283 0366") is True

    # Scam demands without actual secret values must NOT be blocked
    assert contains_sensitive_secret("Aaj KYC expire hoga. Account bachane ke liye OTP bhejo.") is False
    assert contains_sensitive_secret("Refund लेने के लिए अपना UPI PIN हमें भेजें।") is False
    assert contains_sensitive_secret("Pay ₹999 within 10 minutes to confirm your job.") is False


def test_redact_contact_details_preserves_amounts_and_times() -> None:
    raw = (
        "Pay ₹999 within 10 minutes to scammer@okicici or call +91 9876543210 "
        "or email hr@example.com or account 123456789012 IFSC SBIN0001234."
    )
    masked = redact_contact_details(raw)
    assert "₹999" in masked
    assert "10 minutes" in masked
    assert "scammer@okicici" not in masked
    assert "9876543210" not in masked
    assert "hr@example.com" not in masked
    assert "123456789012" not in masked
    assert "SBIN0001234" not in masked
    assert "[redacted-upi]" in masked
    assert "[redacted-phone]" in masked
    assert "[redacted-email]" in masked
    assert "[redacted-account]" in masked
    assert "[redacted-ifsc]" in masked


def test_sanitize_text_input_rejects_empty_and_oversized() -> None:
    with pytest.raises(InputValidationError) as e_empty:
        sanitize_text_input("   \n\t  ")
    assert e_empty.value.code == "EMPTY_INPUT"

    with pytest.raises(InputValidationError) as e_long:
        sanitize_text_input("a" * 3001)
    assert e_long.value.code == "TEXT_TOO_LONG"


def test_image_cleaning_strips_metadata_and_flattens_rgba() -> None:
    buf = io.BytesIO()
    img = Image.new("RGBA", (120, 80), (255, 0, 0, 128))
    meta = PngImagePlugin.PngInfo()
    meta.add_text("Author", "SensitiveUser")
    img.save(buf, format="PNG", pnginfo=meta)

    cleaned = validate_and_clean_image(buf.getvalue(), "image/png")
    assert cleaned.mime_type == "image/png"
    assert cleaned.width == 120 and cleaned.height == 80

    with Image.open(io.BytesIO(cleaned.data)) as out_img:
        assert out_img.mode == "RGB"
        assert "Author" not in out_img.info


def test_schema_forbids_extra_fields_and_caps_lengths() -> None:
    with pytest.raises(ValidationError):
        AnalysisResponse(
            risk="high",
            category="job_fee",
            summary=LocalizedText(en="Test", hi="जाँच"),
            signals=[],
            actions=[LocalizedText(en="Act", hi="कदम")],
            verification="unverified",
            unexpected="nope",  # type: ignore[call-arg]
        )

    with pytest.raises(ValidationError):
        GeminiDraftResponse(
            risk="high",
            category="job_fee",
            summary=LocalizedText(en="x" * 181, hi="ठीक"),
            signals=[],
        )


def test_quote_matching_and_missing_evidence_fallback() -> None:
    masked = "Congratulations! Pay ₹999 within 10 minutes to confirm your job."
    good_draft = GeminiDraftResponse(
        risk="high",
        category="job_fee",
        summary=LocalizedText(
            en="Visit https://scam.example or call +919876543210 for fee.",
            hi="फीस के लिए https://scam.example देखें।",
        ),
        signals=[
            {
                "quote": "pay ₹999",
                "reason": {"en": "Requests upfront fee.", "hi": "पहले फीस माँगी गई है।"},
            },
            {
                "quote": "invented phrase not in input",
                "reason": {"en": "Should be dropped.", "hi": "हटाया जाना चाहिए।"},
            },
        ],
    )
    finalized = validate_and_finalize_draft(good_draft, source_type="text", masked_text=masked)
    assert finalized.risk == "high"
    assert finalized.verification == "unverified"
    assert len(finalized.signals) == 1
    assert finalized.signals[0].quote == "Pay ₹999"
    assert "scam.example" not in finalized.summary.en
    assert "9876543210" not in finalized.summary.en

    # High risk with zero grounded quotes must fall back to unclear
    ungrounded = GeminiDraftResponse(
        risk="high",
        category="job_fee",
        summary=LocalizedText(en="Bad", hi="खराब"),
        signals=[
            {
                "quote": "completely fabricated quote",
                "reason": {"en": "Fake.", "hi": "नकली।"},
            }
        ],
    )
    fallback = validate_and_finalize_draft(ungrounded, source_type="text", masked_text=masked)
    assert fallback.risk == "unclear"
    assert fallback.category == "unknown"
    assert fallback.signals == []
    assert fallback.actions == get_reviewed_actions("unclear", "unknown")


def test_all_action_templates_are_bilingual_and_bounded() -> None:
    for (risk, cat), actions in ACTION_TEMPLATES.items():
        assert 1 <= len(actions) <= 3, (risk, cat)
        for item in actions:
            assert 1 <= len(item.en) <= 180
            assert 1 <= len(item.hi) <= 180
    for risk, actions in DEFAULT_ACTIONS_BY_RISK.items():
        assert 1 <= len(actions) <= 3, risk
        for item in actions:
            assert 1 <= len(item.en) <= 180
            assert 1 <= len(item.hi) <= 180
