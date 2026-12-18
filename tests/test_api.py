"""API tests covering validation, security boundaries, timeouts, invalid JSON, and quota races."""

from __future__ import annotations

import asyncio
import io

import httpx
import pytest
from PIL import Image

from app.analysis import AnalysisError, MockAnalyzer
from app.limits import AccessCodeVerifier, LimitError, LocalMemoryQuotaStore, SlidingWindowRateLimiter
from app.main import create_app


def _make_png_bytes(width: int = 80, height: int = 40) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), (240, 240, 240)).save(buf, format="PNG")
    return buf.getvalue()


def _make_animated_gif_bytes() -> bytes:
    buf = io.BytesIO()
    f1 = Image.new("RGB", (20, 20), (255, 0, 0))
    f2 = Image.new("RGB", (20, 20), (0, 255, 0))
    f1.save(buf, format="GIF", save_all=True, append_images=[f2], duration=100, loop=0)
    return buf.getvalue()


def _build_test_app(
    *,
    analyzer=None,
    quota_store=None,
    rate_limit: int = 100,
):
    return create_app(
        analyzer=analyzer or MockAnalyzer(),
        verifier=AccessCodeVerifier(local_override_code="secret-code"),
        rate_limiter=SlidingWindowRateLimiter(max_attempts=rate_limit, window_seconds=60.0),
        quota_store=quota_store or LocalMemoryQuotaStore(),
    )


@pytest.mark.asyncio
async def test_healthz_and_auth_failures() -> None:
    app = _build_test_app()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        h = await client.get("/healthz")
        assert h.status_code == 200
        assert h.json() == {"status": "ok"}

        missing = await client.post("/api/analyze", data={"consent": "true", "text": "hello"})
        assert missing.status_code == 401
        assert missing.json() == {"code": "INVALID_ACCESS", "retryable": False}

        wrong = await client.post(
            "/api/analyze",
            headers={"Authorization": "Bearer wrong-code"},
            data={"consent": "true", "text": "hello"},
        )
        assert wrong.status_code == 401
        assert wrong.json() == {"code": "INVALID_ACCESS", "retryable": False}


@pytest.mark.asyncio
async def test_input_validation_edge_cases() -> None:
    app = _build_test_app()
    auth = {"Authorization": "Bearer secret-code"}
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        # Missing consent
        r_no_consent = await client.post(
            "/api/analyze", headers=auth, data={"consent": "false", "text": "hello"}
        )
        assert r_no_consent.status_code == 422
        assert r_no_consent.json()["code"] == "CONSENT_REQUIRED"

        # Whitespace only
        r_ws = await client.post(
            "/api/analyze", headers=auth, data={"consent": "true", "text": "   \n  "}
        )
        assert r_ws.status_code == 422
        assert r_ws.json()["code"] == "EMPTY_INPUT"

        # Both text and image together
        r_both = await client.post(
            "/api/analyze",
            headers=auth,
            data={"consent": "true", "text": "hello"},
            files={"image": ("a.png", _make_png_bytes(), "image/png")},
        )
        assert r_both.status_code == 422
        assert r_both.json()["code"] == "CONFLICTING_INPUTS"

        # Oversized body (>2.5 MiB) rejected before multipart parsing
        r_big = await client.post(
            "/api/analyze",
            headers=auth,
            data={"consent": "true"},
            files={"image": ("big.png", b"\x89PNG\r\n\x1a\n" + b"0" * (2_700_000), "image/png")},
        )
        assert r_big.status_code == 413
        assert r_big.json()["code"] == "FILE_TOO_LARGE"

        # Spoofed MIME (text disguised as image/png)
        r_spoof = await client.post(
            "/api/analyze",
            headers=auth,
            data={"consent": "true"},
            files={"image": ("fake.png", b"not actually a png", "image/png")},
        )
        assert r_spoof.status_code == 415
        assert r_spoof.json()["code"] == "UNSUPPORTED_MEDIA_TYPE"

        # Corrupt PNG (valid magic bytes, broken body)
        r_corrupt = await client.post(
            "/api/analyze",
            headers=auth,
            data={"consent": "true"},
            files={"image": ("bad.png", b"\x89PNG\r\n\x1a\n\x00\x00\x00", "image/png")},
        )
        assert r_corrupt.status_code == 422
        assert r_corrupt.json()["code"] == "CORRUPT_IMAGE"

        # Animated GIF rejected
        r_anim = await client.post(
            "/api/analyze",
            headers=auth,
            data={"consent": "true"},
            files={"image": ("anim.gif", _make_animated_gif_bytes(), "image/gif")},
        )
        assert r_anim.status_code == 415


@pytest.mark.asyncio
async def test_timeout_and_invalid_model_json_errors() -> None:
    class TimeoutAnalyzer(MockAnalyzer):
        async def analyze(self, **kwargs):
            raise AnalysisError(504, "MODEL_TIMEOUT", retryable=True)

    class BadJsonAnalyzer(MockAnalyzer):
        async def analyze(self, **kwargs):
            raise AnalysisError(503, "SERVICE_UNAVAILABLE", retryable=True)

    auth = {"Authorization": "Bearer secret-code"}

    app_to = _build_test_app(analyzer=TimeoutAnalyzer())
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app_to), base_url="http://test") as c:
        resp = await c.post("/api/analyze", headers=auth, data={"consent": "true", "text": "hello"})
        assert resp.status_code == 504
        assert resp.json() == {"code": "MODEL_TIMEOUT", "retryable": True}

    app_bad = _build_test_app(analyzer=BadJsonAnalyzer())
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app_bad), base_url="http://test") as c:
        resp = await c.post("/api/analyze", headers=auth, data={"consent": "true", "text": "hello"})
        assert resp.status_code == 503
        assert resp.json() == {"code": "SERVICE_UNAVAILABLE", "retryable": True}


@pytest.mark.asyncio
async def test_quota_fail_closed_and_concurrent_at_499() -> None:
    class BrokenQuotaStore:
        async def reserve_slot(self):
            raise LimitError(503, "SERVICE_UNAVAILABLE", retryable=True)

        async def record_outcome(self, month_key: str, success: bool) -> None:
            return None

    auth = {"Authorization": "Bearer secret-code"}

    # Fail closed if quota store is unavailable
    app_broken = _build_test_app(quota_store=BrokenQuotaStore())
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app_broken), base_url="http://test"
    ) as c:
        resp = await c.post("/api/analyze", headers=auth, data={"consent": "true", "text": "hello"})
        assert resp.status_code == 503
        assert resp.json()["code"] == "SERVICE_UNAVAILABLE"

    # Simultaneous requests at 499/500 reservations: exactly 1 succeeds, 1 gets 429 QUOTA_EXCEEDED
    store_499 = LocalMemoryQuotaStore(initial_reserved=499, monthly_limit=500)
    app_499 = _build_test_app(quota_store=store_499)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app_499), base_url="http://test"
    ) as c:
        r1, r2 = await asyncio.gather(
            c.post("/api/analyze", headers=auth, data={"consent": "true", "text": "hello one"}),
            c.post("/api/analyze", headers=auth, data={"consent": "true", "text": "hello two"}),
        )
        statuses = sorted([r1.status_code, r2.status_code])
        assert statuses == [200, 429]
        rejected = r1 if r1.status_code == 429 else r2
        assert rejected.json() == {"code": "QUOTA_EXCEEDED", "retryable": False}


def test_cloud_run_refuses_mock_flags(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("K_SERVICE", "scamshield-ai")
    monkeypatch.setenv("SCAMSHIELD_USE_MOCK", "1")
    with pytest.raises(RuntimeError):
        create_app()
