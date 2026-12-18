"""Access verification, service-wide rate limiting, and fail-closed atomic monthly quota."""

from __future__ import annotations

import asyncio
import hmac
import logging
import os
import time
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Protocol

from google.cloud import firestore, secretmanager

logger = logging.getLogger("scamshield.limits")

MAX_MONTHLY_REQUESTS = 500
RATE_LIMIT_MAX_ATTEMPTS = 10
RATE_LIMIT_WINDOW_SECONDS = 60.0
SECRET_CACHE_TTL_SECONDS = 300.0


class LimitError(Exception):
    """Typed security/quota error mapped cleanly to HTTP status codes."""

    def __init__(self, status_code: int, code: str, retryable: bool) -> None:
        super().__init__(code)
        self.status_code = status_code
        self.code = code
        self.retryable = retryable


class AccessCodeVerifier:
    """Verifies judge/demo Authorization bearer tokens using constant-time comparison."""

    def __init__(
        self,
        project_id: str | None = None,
        secret_name: str = "demo-access-code",
        local_override_code: str | None = None,
    ) -> None:
        self._project_id = project_id
        self._secret_name = secret_name
        self._local_override_code = local_override_code
        self._cached_code: str | None = None
        self._cached_at: float = 0.0
        self._lock = asyncio.Lock()
        self._sm_client: secretmanager.SecretManagerServiceClient | None = None

    def _fetch_secret_sync(self) -> str:
        if not self._project_id:
            raise LimitError(503, "SERVICE_UNAVAILABLE", retryable=True)
        if self._sm_client is None:
            self._sm_client = secretmanager.SecretManagerServiceClient()
        name = f"projects/{self._project_id}/secrets/{self._secret_name}/versions/latest"
        response = self._sm_client.access_secret_version(request={"name": name})
        secret_value = response.payload.data.decode("utf-8").strip()
        if not secret_value:
            raise LimitError(503, "SERVICE_UNAVAILABLE", retryable=True)
        return secret_value

    async def _get_expected_code(self) -> str:
        if self._local_override_code is not None and not os.getenv("K_SERVICE"):
            return self._local_override_code

        now = time.monotonic()
        if self._cached_code is not None and (now - self._cached_at) < SECRET_CACHE_TTL_SECONDS:
            return self._cached_code

        async with self._lock:
            now = time.monotonic()
            if self._cached_code is not None and (now - self._cached_at) < SECRET_CACHE_TTL_SECONDS:
                return self._cached_code
            try:
                code = await asyncio.to_thread(self._fetch_secret_sync)
            except LimitError:
                raise
            except Exception:
                logger.warning("secret_access_failed")
                raise LimitError(503, "SERVICE_UNAVAILABLE", retryable=True)
            self._cached_code = code
            self._cached_at = now
            return code

    async def verify_header(self, authorization_header: str | None) -> None:
        if not authorization_header:
            raise LimitError(401, "INVALID_ACCESS", retryable=False)
        parts = authorization_header.split(" ", 1)
        if len(parts) != 2 or parts[0].lower() != "bearer":
            raise LimitError(401, "INVALID_ACCESS", retryable=False)
        provided = parts[1].strip()
        if not provided:
            raise LimitError(401, "INVALID_ACCESS", retryable=False)

        expected = await self._get_expected_code()
        if not hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8")):
            raise LimitError(401, "INVALID_ACCESS", retryable=False)


class SlidingWindowRateLimiter:
    """Service-wide rate limiter (10 attempts per 60 seconds on max-instances=1 Cloud Run)."""

    def __init__(
        self,
        max_attempts: int = RATE_LIMIT_MAX_ATTEMPTS,
        window_seconds: float = RATE_LIMIT_WINDOW_SECONDS,
    ) -> None:
        self._max_attempts = max_attempts
        self._window_seconds = window_seconds
        self._timestamps: deque[float] = deque()
        self._lock = asyncio.Lock()

    async def check_and_record(self) -> None:
        async with self._lock:
            now = time.monotonic()
            cutoff = now - self._window_seconds
            while self._timestamps and self._timestamps[0] <= cutoff:
                self._timestamps.popleft()
            if len(self._timestamps) >= self._max_attempts:
                raise LimitError(429, "RATE_LIMITED", retryable=True)
            self._timestamps.append(now)


def current_month_key() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m")


@dataclass
class QuotaReservation:
    month_key: str
    reserved_count: int


class QuotaStore(Protocol):
    async def reserve_slot(self) -> QuotaReservation:
        ...

    async def record_outcome(self, month_key: str, success: bool) -> None:
        ...


class FirestoreQuotaStore:
    """Durable atomic monthly reservation store backed by Cloud Firestore."""

    def __init__(
        self,
        project_id: str | None = None,
        collection_name: str = "quota",
        monthly_limit: int = MAX_MONTHLY_REQUESTS,
    ) -> None:
        self._project_id = project_id
        self._collection_name = collection_name
        self._monthly_limit = monthly_limit
        self._client: firestore.Client | None = None

    def _get_client(self) -> firestore.Client:
        if self._client is None:
            self._client = firestore.Client(project=self._project_id)
        return self._client

    def _reserve_sync(self, month_key: str) -> QuotaReservation:
        client = self._get_client()
        doc_ref = client.collection(self._collection_name).document(month_key)
        transaction = client.transaction()

        @firestore.transactional
        def _txn(txn: firestore.Transaction) -> int:
            snapshot = doc_ref.get(transaction=txn)
            current_reserved = 0
            completed = 0
            failed = 0
            if snapshot.exists:
                data = snapshot.to_dict() or {}
                current_reserved = int(data.get("reserved", 0))
                completed = int(data.get("completed", 0))
                failed = int(data.get("failed", 0))
            if current_reserved >= self._monthly_limit:
                raise LimitError(429, "QUOTA_EXCEEDED", retryable=False)
            next_reserved = current_reserved + 1
            txn.set(
                doc_ref,
                {
                    "reserved": next_reserved,
                    "completed": completed,
                    "failed": failed,
                    "updated_at": firestore.SERVER_TIMESTAMP,
                },
                merge=True,
            )
            return next_reserved

        reserved_count = _txn(transaction)
        return QuotaReservation(month_key=month_key, reserved_count=reserved_count)

    async def reserve_slot(self) -> QuotaReservation:
        month_key = current_month_key()
        try:
            return await asyncio.to_thread(self._reserve_sync, month_key)
        except LimitError:
            raise
        except Exception:
            logger.error("firestore_quota_unavailable")
            raise LimitError(503, "SERVICE_UNAVAILABLE", retryable=True)

    def _record_outcome_sync(self, month_key: str, success: bool) -> None:
        client = self._get_client()
        doc_ref = client.collection(self._collection_name).document(month_key)
        field = "completed" if success else "failed"
        doc_ref.set(
            {
                field: firestore.Increment(1),
                "updated_at": firestore.SERVER_TIMESTAMP,
            },
            merge=True,
        )

    async def record_outcome(self, month_key: str, success: bool) -> None:
        try:
            await asyncio.to_thread(self._record_outcome_sync, month_key, success)
        except Exception:
            # Never fail an already-computed response if outcome metric increment fails
            logger.warning("firestore_outcome_update_failed")


class LocalMemoryQuotaStore:
    """In-memory atomic monthly quota store strictly for local non-Cloud-Run tests."""

    def __init__(
        self,
        initial_reserved: int = 0,
        monthly_limit: int = MAX_MONTHLY_REQUESTS,
    ) -> None:
        self._monthly_limit = monthly_limit
        self._counts: dict[str, dict[str, int]] = {}
        if initial_reserved > 0:
            self._counts[current_month_key()] = {
                "reserved": initial_reserved,
                "completed": initial_reserved,
                "failed": 0,
            }
        self._lock = asyncio.Lock()

    async def reserve_slot(self) -> QuotaReservation:
        month_key = current_month_key()
        async with self._lock:
            entry = self._counts.setdefault(
                month_key, {"reserved": 0, "completed": 0, "failed": 0}
            )
            if entry["reserved"] >= self._monthly_limit:
                raise LimitError(429, "QUOTA_EXCEEDED", retryable=False)
            entry["reserved"] += 1
            return QuotaReservation(month_key=month_key, reserved_count=entry["reserved"])

    async def record_outcome(self, month_key: str, success: bool) -> None:
        async with self._lock:
            entry = self._counts.setdefault(
                month_key, {"reserved": 0, "completed": 0, "failed": 0}
            )
            entry["completed" if success else "failed"] += 1
