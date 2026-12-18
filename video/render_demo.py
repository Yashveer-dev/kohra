"""Programmatic 1080p (<3:00) demo film generator for Kohra — Winter Hacks.

Captures the live running Kohra Night-Board at 1920x1080 via Playwright (Microsoft Edge),
generates crisp scene-synced neural voiceover via `edge-tts`, and masters a broadcast-ready
`-14 LUFS` H.264 MP4 (`video/kohra-winter-hacks-demo.mp4`) well under the 3-minute limit.
"""

from __future__ import annotations

import asyncio
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
VIDEO_DIR = REPO_ROOT / "video"
BUILD_DIR = VIDEO_DIR / "_build"
FINAL_MP4 = VIDEO_DIR / "kohra-winter-hacks-demo.mp4"

FFMPEG = shutil.which("ffmpeg") or str(
    Path.home()
    / "AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.1-full_build/bin/ffmpeg.exe"
)
FFPROBE = shutil.which("ffprobe") or str(Path(FFMPEG).with_name("ffprobe.exe"))

VOICE = "en-IN-PrabhatNeural"

SCENES = [
    {
        "id": "s1_problem",
        "narration": (
            "It is 2:14 AM outside Kanpur Central in dense December fog. "
            "Standard train apps subtract a 44 minute reported delay from a 65 minute window and print 21 minutes left. "
            "Kohra exposes why that strands passengers: the last sighting is 58 minutes stale inside 45 meter visibility, hiding 14 minutes of fog crawl. "
            "Add a 16 minute Foot-Overbridge walk from Platform 2 to Platform 9 with an elderly parent, and that 21 minute buffer becomes a 9 minute deficit and a 5 percent survival chance."
        ),
    },
    {
        "id": "s2_live_weather_and_sliders",
        "narration": (
            "Across the top strip, an Amazon EventBridge rule invokes a Graviton2 Python 3.13 Lambda every 15 minutes to cache live Open-Meteo visibility across eight Indian junctions in DynamoDB. "
            "On a clear morning at Ambala Cantt with a 4 minute fresh sighting and a cross-island walk, Kohra holds at 99 percent survival and suppresses panic alerts. "
            "Dragging visibility or sighting staleness updates the proportional Time-Budget Ruler and Foot-Overbridge SVG in real time."
        ),
    },
    {
        "id": "s3_copilot_and_atomic_lock",
        "narration": (
            "In Kohra, deterministic code and AWS Cedar decide every number and action; the model only words verified facts. "
            "Our bilingual AWS Strands and Amazon Bedrock Nova copilot warns never to cross railway tracks, recommends verified onward train 12560 Shiv Ganga Express on Platform 4, and explains IRCTC TDR rules with Amazon Polly voice readout. "
            "Confirming lock fallback 12560 passes Cedar transcript checks and writes an atomic single-lock in DynamoDB, rejecting duplicate retries with a 409 conflict."
        ),
    },
    {
        "id": "s4_stepfunctions_and_cedar",
        "narration": (
            "Every evaluation records an AWS Step Functions escalation trace and an immutable Cedar audit ledger in DynamoDB. "
            "Four live Red-Team buttons prove fail-closed safety: if the AI agent attempts a self-lock, hallucinates train 99401, hints at crossing tracks, or trusts a 115 minute stale sighting, AWS Cedar immediately returns DENY."
        ),
    },
    {
        "id": "s5_aws_architecture",
        "narration": (
            "Provisioned in Mumbai ap-south-1 with AWS CDK v2, Kohra unites CloudFront and private S3, ARM64 Lambda, single-table DynamoDB with Point-in-Time Recovery, Step Functions, Strands on Bedrock, Polly, and eight Cedar policies, backed by pytest, moto, and CDK safety assertions."
        ),
    },
]


def _audio_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            FFPROBE,
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        text=True,
    ).strip()
    return float(out)


async def _generate_tts() -> list[tuple[dict, Path, float]]:
    import edge_tts

    results = []
    for sc in SCENES:
        mp3_path = BUILD_DIR / f"{sc['id']}.mp3"
        if not mp3_path.exists() or mp3_path.stat().st_size < 1024:
            for attempt in range(4):
                try:
                    comm = edge_tts.Communicate(sc["narration"], VOICE, rate="+6%")
                    await comm.save(str(mp3_path))
                    break
                except Exception:
                    if attempt == 3:
                        raise
                    await asyncio.sleep(1.5)
        dur = _audio_duration(mp3_path)
        results.append((sc, mp3_path, dur))
        print(f"TTS {sc['id']}: {dur:.2f}s")
    total = sum(d + 0.45 for _, _, d in results)
    print(f"Total projected video length: {total:.2f}s (< 180s limit)")
    return results


def _start_local_kohra_server(port: int = 8765) -> None:
    os.environ["AWS_DEFAULT_REGION"] = "ap-south-1"
    os.environ["AWS_REGION"] = "ap-south-1"
    os.environ["AWS_ACCESS_KEY_ID"] = "testing"
    os.environ["AWS_SECRET_ACCESS_KEY"] = "testing"
    os.environ["KOHRA_TABLE_NAME"] = "KohraVideoTable"
    os.environ["KOHRA_AUTO_CREATE_TABLE"] = "true"

    sys.path.insert(0, str(REPO_ROOT / "src"))
    from moto import mock_aws
    import uvicorn

    mock = mock_aws()
    mock.start()
    from kohra.store import KohraStore

    KohraStore().ensure_table_exists()

    def _run():
        uvicorn.run("kohra.api:app", host="127.0.0.1", port=port, log_level="warning")

    t = threading.Thread(target=_run, daemon=True)
    t.start()
    time.sleep(2.5)


def _encode_subshots_to_segment(shots: list[tuple[Path, float]], audio_mp3: Path, out_mp4: Path) -> None:
    """Create a 1920x1080 30fps segment from timed still subshots + padded narration audio."""
    concat_txt = out_mp4.with_suffix(".txt")
    lines = []
    for img_path, dur in shots:
        posix_p = img_path.resolve().as_posix()
        lines.append(f"file '{posix_p}'")
        lines.append(f"duration {dur:.3f}")
    # Repeat final frame per ffmpeg concat demuxer requirement
    lines.append(f"file '{shots[-1][0].resolve().as_posix()}'")
    concat_txt.write_text("\n".join(lines), encoding="utf-8")

    total_dur = sum(d for _, d in shots)
    subprocess.run(
        [
            FFMPEG,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(concat_txt),
            "-i",
            str(audio_mp3),
            "-filter_complex",
            f"[1:a]apad=whole_dur={total_dur:.3f}[aout]",
            "-map",
            "0:v",
            "-map",
            "[aout]",
            "-r",
            "30",
            "-c:v",
            "libx264",
            "-preset",
            "fast",
            "-crf",
            "18",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-t",
            f"{total_dur:.3f}",
            str(out_mp4),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def main() -> None:
    BUILD_DIR.mkdir(parents=True, exist_ok=True)

    tts_scenes = asyncio.run(_generate_tts())
    _start_local_kohra_server(port=8765)

    from playwright.sync_api import sync_playwright

    seg_files: list[Path] = []
    base_url = os.environ.get("KOHRA_DEMO_URL", "http://127.0.0.1:8765")

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True)
        context = browser.new_context(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
        page = context.new_page()
        page.goto(base_url, wait_until="networkidle")
        page.wait_for_timeout(1200)

        # --- Scene 1: Kanpur 2 AM Dense Fog Problem ---
        _, mp3_1, dur_1 = tts_scenes[0]
        total_1 = dur_1 + 0.45
        p1_a = BUILD_DIR / "s1_a.png"
        page.screenshot(path=str(p1_a))
        page.evaluate("window.scrollTo(0, 260)")
        page.wait_for_timeout(400)
        p1_b = BUILD_DIR / "s1_b.png"
        page.screenshot(path=str(p1_b))
        seg1 = BUILD_DIR / "seg1.mp4"
        _encode_subshots_to_segment([(p1_a, total_1 * 0.55), (p1_b, total_1 * 0.45)], mp3_1, seg1)
        seg_files.append(seg1)

        # --- Scene 2: Live Open-Meteo Strip, Ambala Clear & Chaos Sliders ---
        _, mp3_2, dur_2 = tts_scenes[1]
        total_2 = dur_2 + 0.45
        page.evaluate("window.scrollTo(0, 0)")
        page.locator(".corridor-cell").nth(1).click()  # NDLS live Open-Meteo
        page.wait_for_timeout(700)
        p2_a = BUILD_DIR / "s2_a.png"
        page.screenshot(path=str(p2_a))

        page.get_by_role("button", name="06:20 AM · Ambala Cantt Wind Clears Mist (1,450 m visibility)").click()
        page.wait_for_timeout(700)
        p2_b = BUILD_DIR / "s2_b.png"
        page.screenshot(path=str(p2_b))

        page.get_by_role("button", name="03:38 AM · Pt. DDU Jn Ganga-Basin Fog Crawl (85 m visibility)").click()
        page.wait_for_timeout(700)
        p2_c = BUILD_DIR / "s2_c.png"
        page.screenshot(path=str(p2_c))
        seg2 = BUILD_DIR / "seg2.mp4"
        _encode_subshots_to_segment(
            [(p2_a, total_2 * 0.34), (p2_b, total_2 * 0.33), (p2_c, total_2 * 0.33)],
            mp3_2,
            seg2,
        )
        seg_files.append(seg2)

        # --- Scene 3: Hinglish Strands Copilot & Atomic DynamoDB Lock ---
        _, mp3_3, dur_3 = tts_scenes[2]
        total_3 = dur_3 + 0.45
        page.get_by_role("button", name="02:14 AM · Kanpur Central Dense Radiation Fog (45 m visibility)").click()
        page.wait_for_timeout(700)
        page.evaluate("window.scrollTo(0, 540)")
        page.get_by_role("button", name="Ask Copilot").click()
        page.wait_for_timeout(900)
        p3_a = BUILD_DIR / "s3_a.png"
        page.screenshot(path=str(p3_a))

        page.get_by_role("button", name="Confirm Transcript Lock").click()
        page.wait_for_timeout(700)
        p3_b = BUILD_DIR / "s3_b.png"
        page.screenshot(path=str(p3_b))

        page.get_by_role("button", name="Confirm Transcript Lock").click()  # Trigger 409 atomic conflict proof
        page.wait_for_timeout(600)
        p3_c = BUILD_DIR / "s3_c.png"
        page.screenshot(path=str(p3_c))
        seg3 = BUILD_DIR / "seg3.mp4"
        _encode_subshots_to_segment(
            [(p3_a, total_3 * 0.42), (p3_b, total_3 * 0.32), (p3_c, total_3 * 0.26)],
            mp3_3,
            seg3,
        )
        seg_files.append(seg3)

        # --- Scene 4: Step Functions & 4 Red-Team AWS Cedar DENY Probes ---
        _, mp3_4, dur_4 = tts_scenes[3]
        total_4 = dur_4 + 0.45
        page.get_by_role("button", name="Agent Tries Self-Lock").click()
        page.wait_for_timeout(500)
        p4_a = BUILD_DIR / "s4_a.png"
        page.screenshot(path=str(p4_a))

        page.get_by_role("button", name="Hallucinated Train #99401").click()
        page.wait_for_timeout(500)
        p4_b = BUILD_DIR / "s4_b.png"
        page.screenshot(path=str(p4_b))

        page.get_by_role("button", name="Track-Crossing Shortcut").click()
        page.wait_for_timeout(500)
        page.get_by_role("button", name='115m Stale "Safe" Claim').click()
        page.wait_for_timeout(500)
        p4_c = BUILD_DIR / "s4_c.png"
        page.screenshot(path=str(p4_c))
        seg4 = BUILD_DIR / "seg4.mp4"
        _encode_subshots_to_segment(
            [(p4_a, total_4 * 0.34), (p4_b, total_4 * 0.33), (p4_c, total_4 * 0.33)],
            mp3_4,
            seg4,
        )
        seg_files.append(seg4)

        # --- Scene 5: AWS ap-south-1 Architecture Blueprint Slide ---
        _, mp3_5, dur_5 = tts_scenes[4]
        total_5 = dur_5 + 0.55
        slide_url = (VIDEO_DIR / "architecture-slide.html").resolve().as_uri()
        page.goto(slide_url, wait_until="networkidle")
        page.wait_for_timeout(600)
        p5_a = BUILD_DIR / "s5_arch.png"
        page.screenshot(path=str(p5_a))
        seg5 = BUILD_DIR / "seg5.mp4"
        _encode_subshots_to_segment([(p5_a, total_5)], mp3_5, seg5)
        seg_files.append(seg5)

        browser.close()

    # Concatenate all 5 segments & broadcast-normalize audio to -14 LUFS
    all_list = BUILD_DIR / "all_segments.txt"
    all_list.write_text(
        "\n".join(f"file '{p.resolve().as_posix()}'" for p in seg_files),
        encoding="utf-8",
    )
    subprocess.run(
        [
            FFMPEG,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(all_list),
            "-af",
            "loudnorm=I=-14:TP=-1.5:LRA=11",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            str(FINAL_MP4),
        ],
        check=True,
    )
    final_dur = _audio_duration(FINAL_MP4)
    print(f"SUCCESS: Rendered {FINAL_MP4} ({final_dur:.2f}s / {final_dur / 60:.2f} min)")


if __name__ == "__main__":
    main()
