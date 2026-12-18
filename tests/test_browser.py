"""End-to-end Playwright browser tests for privacy, consent, accessibility, and offline help."""

from __future__ import annotations

import io
import os
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest
from PIL import Image, PngImagePlugin
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CHROME_PATH = r"C:\Program Files\Google\Chrome\Application\chrome.exe"


def _wait_ready(url: str) -> None:
    deadline = time.monotonic() + 15.0
    with httpx.Client(trust_env=False) as client:
        while time.monotonic() < deadline:
            try:
                if client.get(url, timeout=1.0).status_code == 200:
                    return
            except Exception:
                pass
            time.sleep(0.2)
    raise RuntimeError("Test server failed to start")


@pytest.fixture(scope="module")
def live_test_server():
    env = os.environ.copy()
    env["SCAMSHIELD_USE_MOCK"] = "1"
    env["SCAMSHIELD_LOCAL_QUOTA"] = "1"
    env["DEMO_ACCESS_CODE"] = "browser-test-code"

    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8091"],
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        _wait_ready("http://127.0.0.1:8091/healthz")
        yield "http://127.0.0.1:8091"
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


def test_browser_privacy_consent_reset_offline_and_responsive(live_test_server: str, tmp_path: Path) -> None:
    # Create a PNG with EXIF/PNGInfo metadata and bright white background
    src_img_path = tmp_path / "private_name_screenshot.png"
    img = Image.new("RGB", (300, 200), (255, 255, 255))
    meta = PngImagePlugin.PngInfo()
    meta.add_text("SecretHeader", "PrivateExifValue")
    img.save(src_img_path, format="PNG", pnginfo=meta)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROME_PATH, headless=True)

        # 1. Desktop (1440px), Tablet (768px), Mobile (360px), 200% zoom, and reduced motion
        for width, height, scale in [(1440, 900, 1), (768, 1024, 1), (360, 780, 1), (720, 450, 2)]:
            ctx = browser.new_context(
                viewport={"width": width, "height": height},
                device_scale_factor=scale,
                reduced_motion="reduce",
            )
            page = ctx.new_page()
            page.goto(live_test_server, wait_until="networkidle")
            has_overflow = page.evaluate(
                "document.documentElement.scrollWidth > document.documentElement.clientWidth"
            )
            assert not has_overflow, f"Horizontal overflow at {width}x{height} (scale={scale})"
            ctx.close()

        # 2. Functional, privacy, and network checks
        ctx = browser.new_context(viewport={"width": 1280, "height": 860})
        page = ctx.new_page()
        api_calls: list[str] = []
        uploaded_payloads: list[tuple[str, bytes]] = []

        def _capture_request(req):
            if "/api/analyze" in req.url:
                api_calls.append(req.url)

        page.on("request", _capture_request)
        page.goto(live_test_server, wait_until="networkidle")

        # No request before consent
        page.locator('[data-example-id="01"]').click()
        assert page.locator("#analyse-btn").is_disabled()
        assert api_calls == []

        # Non-clickable embedded URL check (Case 10: parcel.example)
        page.locator("#message-input").fill("Parcel held. Open this unexpected tracking link: parcel.example")
        page.locator("#consent-checkbox").check()
        page.locator("#analyse-btn").click()
        page.locator("#unlock-code-input").fill("browser-test-code")
        page.locator("#unlock-submit-btn").click()
        page.locator("#result-view").wait_for(state="visible", timeout=5000)

        clickable_links_in_result = page.locator("#result-view a").count()
        assert clickable_links_in_result == 0, "Embedded URLs in results must never be clickable"

        # Language switch makes ZERO network calls
        calls_before_lang = len(api_calls)
        page.locator("#lang-toggle-btn").click()
        assert page.locator("html").get_attribute("lang") == "hi"
        assert len(api_calls) == calls_before_lang

        # Family warning draft contains no personal/original text
        page.locator("#warn-family-btn").click()
        draft = page.locator("#family-draft-text").input_value()
        assert "parcel.example" not in draft
        page.locator("#family-close-btn").click()

        # Reset clears state and returns focus
        page.locator("#check-another-btn").click()
        assert page.locator("#scanner-view").is_visible()
        assert page.locator("#message-input").input_value() == ""
        assert not page.locator("#consent-checkbox").is_checked()

        # Screenshot upload: verify only flattened pixels (no original filename, no SecretHeader, has black mask)
        def _intercept_upload(route):
            body = route.request.post_data_buffer or b""
            uploaded_payloads.append((route.request.url, body))
            route.abort()

        page.route("**/api/analyze", _intercept_upload)
        page.locator("#tab-screenshot").click()
        page.locator("#screenshot-input").set_input_files(str(src_img_path))
        page.locator("#editor-area").wait_for(state="visible", timeout=5000)
        page.locator("#add-mask-btn").click()
        page.locator("#preview-image").wait_for(state="visible", timeout=5000)
        page.locator("#consent-checkbox").check()
        page.locator("#analyse-btn").click()
        page.wait_for_timeout(400)

        assert len(uploaded_payloads) == 1
        raw_multipart = uploaded_payloads[0][1]
        assert b"private_name_screenshot" not in raw_multipart
        assert b"PrivateExifValue" not in raw_multipart
        assert b"redacted.png" in raw_multipart

        # Extract PNG bytes from multipart and verify black mask pixels exist in flattened image
        png_start = raw_multipart.find(b"\x89PNG\r\n\x1a\n")
        assert png_start != -1
        png_end = raw_multipart.find(b"IEND\xaeB`\x82", png_start)
        assert png_end != -1
        uploaded_png = raw_multipart[png_start : png_end + 8]
        with Image.open(io.BytesIO(uploaded_png)) as uploaded_img:
            # Center pixel should be pure black from the added mask box
            assert uploaded_img.getpixel((150, 100)) == (0, 0, 0)

        # Emergency help works even when API fails
        page.locator("#header-paid-btn").click()
        assert page.locator("#help-dialog").is_visible()
        assert page.locator("#help-1930-btn").get_attribute("href") == "tel:1930"
        assert page.locator("#help-portal-btn").get_attribute("href") == "https://cybercrime.gov.in/"
        page.locator("#help-close-btn").click()

        ctx.close()
        browser.close()
