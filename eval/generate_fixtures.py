"""Generate synthetic PNG screenshot fixtures for acceptance cases 02, 04, 09, 14, 18, 19."""

from __future__ import annotations

import html
from pathlib import Path

from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

FIXTURES_DIR = Path(__file__).resolve().parent / "fixtures"
CHROME_PATH = r"C:\Program Files\Google\Chrome\Application\chrome.exe"

TEXT_SCREENSHOT_CASES = {
    "02": ("Message", "Police video verification. Transfer money now or face arrest."),
    "04": ("संदेश", "Refund लेने के लिए अपना UPI PIN हमें भेजें।"),
    "09": ("Chat", "Unknown recruiter here. Continue this interview on my private chat only."),
    "14": ("बैंक अलर्ट", "अपना OTP किसी को भी न बताएं।"),
}


def render_chat_screenshots() -> None:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROME_PATH, headless=True)
        page = browser.new_page(viewport={"width": 640, "height": 340}, device_scale_factor=1)
        for case_id, (header_title, msg) in TEXT_SCREENSHOT_CASES.items():
            escaped_title = html.escape(header_title)
            escaped_msg = html.escape(msg)
            page.set_content(
                f"""<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  body {{
    margin: 0;
    background: #ece5dd;
    font-family: "Nirmala UI", "Segoe UI", Arial, sans-serif;
    display: flex;
    flex-direction: column;
    height: 100vh;
  }}
  .top {{
    background: #075e54;
    color: #fff;
    padding: 14px 20px;
    font-size: 20px;
    font-weight: 600;
  }}
  .chat {{
    padding: 28px 24px;
    flex: 1;
    display: flex;
    align-items: center;
  }}
  .bubble {{
    background: #ffffff;
    color: #111111;
    padding: 18px 22px;
    border-radius: 14px;
    font-size: 26px;
    line-height: 1.5;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.14);
    max-width: 540px;
  }}
</style>
</head>
<body>
  <div class="top">{escaped_title}</div>
  <div class="chat">
    <div class="bubble">{escaped_msg}</div>
  </div>
</body>
</html>"""
            )
            page.screenshot(path=str(FIXTURES_DIR / f"{case_id}.png"))
        browser.close()


def render_unclear_images() -> None:
    # Case 18: All-white image with no text
    img18 = Image.new("RGB", (480, 240), (255, 255, 255))
    img18.save(FIXTURES_DIR / "18.png", format="PNG")

    # Case 19: Unreadable crop showing only half a letter (cropped edge of a thick stroke)
    canvas = Image.new("RGB", (200, 140), (255, 255, 255))
    draw = ImageDraw.Draw(canvas)
    # Draw just the bottom-left corner curve of a partial glyph touching the crop edge
    draw.arc((-90, -80, 60, 80), start=0, end=90, fill=(20, 20, 20), width=14)
    canvas.save(FIXTURES_DIR / "19.png", format="PNG")


def main() -> None:
    FIXTURES_DIR.mkdir(parents=True, exist_ok=True)
    render_chat_screenshots()
    render_unclear_images()
    print("Generated fixtures:", sorted(p.name for p in FIXTURES_DIR.glob("*.png")))


if __name__ == "__main__":
    main()
