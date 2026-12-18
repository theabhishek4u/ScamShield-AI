"""Strict Pydantic schemas for ScamShield AI requests, model output, and API responses."""

from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator

RiskLevel = Literal["high", "caution", "few_signals", "unclear"]
ScamCategory = Literal[
    "job_fee",
    "impersonation",
    "kyc",
    "upi",
    "lottery",
    "other",
    "unknown",
]


class StrictModel(BaseModel):
    """Base model forbidding unexpected fields."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class LocalizedText(StrictModel):
    """Bilingual English and Hindi short text."""

    en: str = Field(..., min_length=1, max_length=180)
    hi: str = Field(..., min_length=1, max_length=180)


class EvidenceSignal(StrictModel):
    """One evidence phrase cited from input with bilingual explanation."""

    quote: str = Field(..., min_length=1, max_length=80)
    reason: LocalizedText


class GeminiSignalDraft(StrictModel):
    """Model-generated signal draft before server quote verification."""

    quote: str = Field(
        ...,
        min_length=1,
        max_length=80,
        description="Short exact phrase copied from the message or visible screenshot text (max 80 chars).",
    )
    reason: LocalizedText


class GeminiDraftResponse(StrictModel):
    """Structured schema requested from Gemini; server derives actions and verification."""

    risk: RiskLevel
    category: ScamCategory
    summary: LocalizedText
    signals: list[GeminiSignalDraft] = Field(default_factory=list, max_length=3)

    @field_validator("signals")
    @classmethod
    def check_signals_count(cls, value: list[GeminiSignalDraft]) -> list[GeminiSignalDraft]:
        if len(value) > 3:
            return value[:3]
        return value


class AnalysisResponse(StrictModel):
    """Validated API response returned to the browser."""

    risk: RiskLevel
    category: ScamCategory
    summary: LocalizedText
    signals: list[EvidenceSignal] = Field(default_factory=list, max_length=3)
    actions: list[LocalizedText] = Field(..., min_length=1, max_length=3)
    verification: Literal["unverified"] = "unverified"


class ErrorResponse(StrictModel):
    """Consistent error envelope with zero internal details."""

    code: str = Field(..., min_length=1, max_length=64)
    retryable: bool
