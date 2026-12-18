"""FastAPI application entrypoint, security middleware, and /api/analyze route."""

from __future__ import annotations

import utils.transport
import utils.session
import logging
import os
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import UploadFile
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.analysis import (
    DEFAULT_LOCATION,
    DEFAULT_MODEL_ID,
    AnalysisError,
    AnalyzerProtocol,
    GeminiAnalyzer,
    MockAnalyzer,
)
from app.limits import (
    AccessCodeVerifier,
    FirestoreQuotaStore,
    LimitError,
    LocalMemoryQuotaStore,
    QuotaStore,
    SlidingWindowRateLimiter,
)
from app.privacy import (
    MAX_REQUEST_BODY_BYTES,
    InputValidationError,
    sanitize_text_input,
    validate_and_clean_image,
)
from app.schemas import ErrorResponse

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
logger = logging.getLogger("scamshield.app")

STATIC_DIR = Path(__file__).resolve().parent / "static"

CSP_HEADER = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self'; "
    "img-src 'self' blob: data:; "
    "connect-src 'self'; "
    "object-src 'none'; "
    "base-uri 'none'; "
    "frame-ancestors 'none'"
)


class _BodyTooLargeError(Exception):
    pass


class BoundedBodyMiddleware:
    """Reject oversized HTTP request bodies BEFORE multipart parsing executes."""

    def __init__(self, app: ASGIApp, max_bytes: int = MAX_REQUEST_BODY_BYTES) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("method") != "POST":
            await self.app(scope, receive, send)
            return

        headers = dict(scope.get("headers", []))
        raw_cl = headers.get(b"content-length")
        if raw_cl is not None:
            try:
                if int(raw_cl.decode("ascii")) > self.max_bytes:
                    resp = JSONResponse(
                        status_code=413,
                        content=ErrorResponse(code="FILE_TOO_LARGE", retryable=False).model_dump(),
                    )
                    await resp(scope, receive, send)
                    return
            except ValueError:
                pass

        received_total = 0

        async def guarded_receive() -> Message:
            nonlocal received_total
            message = await receive()
            if message["type"] == "http.request":
                body_chunk = message.get("body", b"")
                received_total += len(body_chunk)
                if received_total > self.max_bytes:
                    raise _BodyTooLargeError()
            return message

        try:
            await self.app(scope, guarded_receive, send)
        except _BodyTooLargeError:
            resp = JSONResponse(
                status_code=413,
                content=ErrorResponse(code="FILE_TOO_LARGE", retryable=False).model_dump(),
            )
            await resp(scope, receive, send)


def _truthy(value: str | None) -> bool:
    return (value or "").strip().lower() in ("1", "true", "yes", "on")


def create_app(
    *,
    analyzer: AnalyzerProtocol | None = None,
    verifier: AccessCodeVerifier | None = None,
    rate_limiter: SlidingWindowRateLimiter | None = None,
    quota_store: QuotaStore | None = None,
) -> FastAPI:
    """Create configured FastAPI app. Refuses mock flags when running on Cloud Run."""
    on_cloud_run = bool(os.getenv("K_SERVICE"))
    use_mock = _truthy(os.getenv("SCAMSHIELD_USE_MOCK"))
    use_local_quota = _truthy(os.getenv("SCAMSHIELD_LOCAL_QUOTA"))

    if on_cloud_run and (use_mock or use_local_quota):
        raise RuntimeError("Mock flags must never be enabled on Cloud Run.")

    project_id = os.getenv("GOOGLE_CLOUD_PROJECT")
    location = os.getenv("GOOGLE_CLOUD_LOCATION", DEFAULT_LOCATION)
    model_id = os.getenv("GEMINI_MODEL", DEFAULT_MODEL_ID)
    secret_name = os.getenv("DEMO_ACCESS_SECRET_NAME", "demo-access-code")
    local_demo_code = None if on_cloud_run else os.getenv("DEMO_ACCESS_CODE")

    if analyzer is None:
        analyzer = (
            MockAnalyzer()
            if use_mock
            else GeminiAnalyzer(project_id=project_id, location=location, model_id=model_id)
        )
    if verifier is None:
        verifier = AccessCodeVerifier(
            project_id=project_id,
            secret_name=secret_name,
            local_override_code=local_demo_code,
        )
    if rate_limiter is None:
        rate_limiter = SlidingWindowRateLimiter()
    if quota_store is None:
        quota_store = (
            LocalMemoryQuotaStore()
            if use_local_quota
            else FirestoreQuotaStore(project_id=project_id)
        )

    app = FastAPI(title="ScamShield AI", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.analyzer = analyzer
    app.state.verifier = verifier
    app.state.rate_limiter = rate_limiter
    app.state.quota_store = quota_store

    app.add_middleware(BoundedBodyMiddleware, max_bytes=MAX_REQUEST_BODY_BYTES)

    @app.middleware("http")
    async def security_headers_middleware(request: Request, call_next: Any) -> Any:
        response = await call_next(request)
        response.headers["Content-Security-Policy"] = CSP_HEADER
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(_request: Request, _exc: Exception) -> JSONResponse:
        # Never expose raw exceptions, stack traces, or user payloads
        logger.error("unhandled_internal_error")
        return JSONResponse(
            status_code=503,
            content=ErrorResponse(code="SERVICE_UNAVAILABLE", retryable=True).model_dump(),
            headers={"Cache-Control": "no-store"},
        )

    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

    @app.get("/")
    async def index() -> FileResponse:
        return FileResponse(STATIC_DIR / "index.html")

    @app.get("/health")
    @app.get("/healthz")
    async def healthz() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/api/analyze")
    async def analyze(request: Request) -> JSONResponse:
        # 1. Authenticate demo code before parsing multipart body or touching quota
        try:
            await app.state.verifier.verify_header(request.headers.get("authorization"))
        except LimitError as exc:
            return _error_response(exc.status_code, exc.code, exc.retryable)

        # 2. Enforce service-wide rate limit before expensive parsing or paid calls
        try:
            await app.state.rate_limiter.check_and_record()
        except LimitError as exc:
            return _error_response(exc.status_code, exc.code, exc.retryable)

        # 3. Parse multipart form safely
        form = await request.form()
        try:
            consent_val = str(form.get("consent", "")).strip().lower()
            if consent_val != "true":
                return _error_response(422, "CONSENT_REQUIRED", False)

            raw_text_field = form.get("text")
            raw_image_field = form.get("image")

            has_text = isinstance(raw_text_field, str) and raw_text_field != ""
            has_image = isinstance(raw_image_field, UploadFile)

            if has_text and has_image:
                return _error_response(422, "CONFLICTING_INPUTS", False)
            if not has_text and not has_image:
                return _error_response(422, "EMPTY_INPUT", False)

            cleaned_text: str | None = None
            cleaned_image_bytes: bytes | None = None
            cleaned_image_mime: str | None = None
            source_type = "text"

            try:
                if has_text:
                    assert isinstance(raw_text_field, str)
                    cleaned_text = sanitize_text_input(raw_text_field)
                else:
                    assert isinstance(raw_image_field, UploadFile)
                    source_type = "image"
                    raw_bytes = await raw_image_field.read(2 * 1024 * 1024 + 1)
                    clean_img = validate_and_clean_image(
                        raw_bytes, raw_image_field.content_type
                    )
                    cleaned_image_bytes = clean_img.data
                    cleaned_image_mime = clean_img.mime_type
            except InputValidationError as exc:
                return _error_response(exc.status_code, exc.code, exc.retryable)
        finally:
            await form.close()

        # 4. Pre-check input token budget (<= 2000 tokens) before consuming monthly quota
        try:
            await app.state.analyzer.check_input_tokens(
                text=cleaned_text,
                image_bytes=cleaned_image_bytes,
                image_mime=cleaned_image_mime,
            )
        except AnalysisError as exc:
            return _error_response(exc.status_code, exc.code, exc.retryable)

        # 5. Atomically reserve 1 of the 500 monthly slots (fail closed if store unavailable)
        try:
            reservation = await app.state.quota_store.reserve_slot()
        except LimitError as exc:
            return _error_response(exc.status_code, exc.code, exc.retryable)

        # 6. Execute single model inference call (no retries)
        try:
            result = await app.state.analyzer.analyze(
                text=cleaned_text,
                image_bytes=cleaned_image_bytes,
                image_mime=cleaned_image_mime,
            )
        except AnalysisError as exc:
            await app.state.quota_store.record_outcome(reservation.month_key, success=False)
            logger.info("analysis_failed code=%s source=%s", exc.code, source_type)
            return _error_response(exc.status_code, exc.code, exc.retryable)

        await app.state.quota_store.record_outcome(reservation.month_key, success=True)
        logger.info(
            "analysis_ok risk=%s category=%s source=%s quota_used=%d",
            result.risk,
            result.category,
            source_type,
            reservation.reserved_count,
        )
        return JSONResponse(
            status_code=200,
            content=result.model_dump(),
            headers={"Cache-Control": "no-store"},
        )

    return app


def _error_response(status_code: int, code: str, retryable: bool) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content=ErrorResponse(code=code, retryable=retryable).model_dump(),
        headers={"Cache-Control": "no-store"},
    )


app = create_app()
