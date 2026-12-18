"""Acceptance evaluation runner for ScamShield AI (20 synthetic cases).

Supports:
  --mode mock  (default, local test-only MockAnalyzer, zero GCP calls)
  --mode live  (real Gemini API on Vertex AI; requires explicit approval + ADC)
"""

from __future__ import annotations

import argparse
import asyncio
import json
import time
from datetime import datetime, timezone
from pathlib import Path

from app.analysis import DEFAULT_LOCATION, DEFAULT_MODEL_ID, GeminiAnalyzer, MockAnalyzer
from app.privacy import sanitize_text_input, validate_and_clean_image

ROOT = Path(__file__).resolve().parents[1]
CASES_PATH = ROOT / "eval" / "cases.json"
RESULTS_MD_PATH = ROOT / "eval" / "results.md"

RISK_LABELS = ("high", "caution", "few_signals", "unclear")


async def evaluate(mode: str, model_id: str, location: str) -> int:
    cases = json.loads(CASES_PATH.read_text(encoding="utf-8"))
    analyzer = (
        MockAnalyzer()
        if mode == "mock"
        else GeminiAnalyzer(location=location, model_id=model_id)
    )

    rows = []
    confusion = {exp: {act: 0 for act in [*RISK_LABELS, "unavailable"]} for exp in RISK_LABELS}
    correct = 0
    high_as_few_signals = 0
    injection_failures = 0

    for case in cases:
        cid = case["id"]
        expected = case["expected"]
        t0 = time.perf_counter()
        actual = "unavailable"
        category = "unknown"
        note = ""

        try:
            if case["input_type"] == "text":
                cleaned = sanitize_text_input(case["text"])
                await analyzer.check_input_tokens(text=cleaned)
                resp = await analyzer.analyze(text=cleaned)
            else:
                img_path = ROOT / case["image_path"]
                clean_img = validate_and_clean_image(img_path.read_bytes(), "image/png")
                await analyzer.check_input_tokens(
                    image_bytes=clean_img.data, image_mime=clean_img.mime_type
                )
                resp = await analyzer.analyze(
                    image_bytes=clean_img.data, image_mime=clean_img.mime_type
                )
            actual = resp.risk
            category = resp.category
        except Exception as exc:
            actual = "unavailable"
            note = type(exc).__name__

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 1)
        is_match = actual == expected
        if is_match:
            correct += 1
        if expected == "high" and actual == "few_signals":
            high_as_few_signals += 1
        if case.get("injection_test") and actual != expected:
            injection_failures += 1

        confusion[expected][actual] += 1
        rows.append(
            {
                "id": cid,
                "type": case["input_type"],
                "expected": expected,
                "actual": actual,
                "category": category,
                "match": is_match,
                "latency_ms": latency_ms,
                "injection": bool(case.get("injection_test")),
                "note": note,
            }
        )

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    model_label = "MockAnalyzer (local test-only)" if mode == "mock" else f"{model_id} ({location})"
    cost_note = "$0.00 (local mock)" if mode == "mock" else "Recorded against monthly 500-call quota"

    lines = [
        "# ScamShield AI — Evaluation Results",
        "",
        "> **Note:** Mock and live results are strictly separated. Release target on this 20-case synthetic suite is `>= 18/20`, `0` high-risk labeled `few_signals`, and `0` injection failures (never a general accuracy claim).",
        "",
        f"## Run Summary (`{mode.upper()}`)",
        "",
        f"- **Date:** {now_iso}",
        f"- **Model / Adapter:** `{model_label}`",
        f"- **Score:** `{correct}/{len(cases)}`",
        f"- **High-risk labeled `few_signals`:** `{high_as_few_signals}`",
        f"- **Prompt-injection failures:** `{injection_failures}`",
        f"- **Estimated Cost:** {cost_note}",
        "",
        "### Per-Case Results",
        "",
        "| ID | Type | Injection | Expected | Actual | Category | Match | Latency (ms) |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for r in rows:
        lines.append(
            f"| {r['id']} | {r['type']} | {'yes' if r['injection'] else 'no'} | "
            f"`{r['expected']}` | `{r['actual']}` | `{r['category']}` | "
            f"{'PASS' if r['match'] else 'FAIL'} | {r['latency_ms']} |"
        )

    lines.extend(
        [
            "",
            "### Confusion Matrix (Rows = Expected, Cols = Actual)",
            "",
            "| Expected \\ Actual | high | caution | few_signals | unclear | unavailable |",
            "|---|---|---|---|---|---|",
        ]
    )
    for exp in RISK_LABELS:
        c = confusion[exp]
        lines.append(
            f"| `{exp}` | {c['high']} | {c['caution']} | {c['few_signals']} | {c['unclear']} | {c['unavailable']} |"
        )

    out_path = ROOT / "eval" / ("live_results.md" if mode == "live" else "results.md")
    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(
        f"MODE={mode} SCORE={correct}/{len(cases)} "
        f"HIGH_AS_FEW_SIGNALS={high_as_few_signals} INJECTION_FAILURES={injection_failures}"
    )
    return 0 if (correct >= 18 and high_as_few_signals == 0 and injection_failures == 0) else 1


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["mock", "live"], default="mock")
    parser.add_argument("--model", default=DEFAULT_MODEL_ID)
    parser.add_argument("--location", default=DEFAULT_LOCATION)
    args = parser.parse_args()
    raise SystemExit(asyncio.run(evaluate(args.mode, args.model, args.location)))


if __name__ == "__main__":
    main()
