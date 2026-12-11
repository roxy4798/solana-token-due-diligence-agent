#!/usr/bin/env python3
"""Build the demo video (1080p, <=3 min) from real app footage.

Pipeline (all local, reproducible):
  1. Voiceover per segment with gTTS (Edge TTS is unusable in this VM:
     the egress proxy's MITM strips the Connection header from the
     WebSocket 101 handshake, so edge-tts fails; gTTS works over plain
     HTTPS through the proxy).
  2. Video segments: real Xvfb/x11grab footage (video/raw/session.mp4),
     real app screenshots (vertical scroll), and ffmpeg drawtext cards.
  3. Subtitles (.srt) from the narration text + measured audio durations,
     burned in with the subtitles filter.
  4. Final: video/demo.mp4 (1920x1080, H.264 + AAC), verified with ffprobe.

Run:  python3 video/build-video.py   (from the project root)
Requires: ffmpeg, gtts (pip), the preview server NOT needed (footage is
pre-recorded), video/raw/session.mp4, screenshots/02- and 04-.
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / "video" / "work"
RAW = ROOT / "video" / "raw" / "session.mp4"
FONT_BOLD = "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"
FONT_REG = "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"
W, H = 1920, 1080

# (key, narration, video spec)
# video spec: ("session", start_s, max_len_s) | ("scroll", image) | ("card", kind)
SEGMENTS = [
    ("s1",
     "Every day, hundreds of new tokens launch on Solana. Most investors check a price, and stop there. "
     "But price tells you nothing about who owns the token, whether the supply can be inflated, or whether "
     "anyone can actually sell. This agent does the homework for you.",
     ("card", "title")),
    ("s2",
     "Give it any ticker or token address. I'll investigate Solana, the established token. Watch the pipeline: "
     "the agent resolves the token, pulls market data, reads the Solana pools, checks the largest holders and "
     "the mint authority, and then, this is the important part, it cross-checks every number across independent "
     "sources before writing anything down.",
     ("session", 2.0, 30.0)),
    ("s3",
     "Here's the memo. Solana trades around sixty dollars, market cap about thirty-five billion, down about "
     "thirty percent over thirty days. The largest pool holds almost two billion dollars in liquidity. And every "
     "number has its source and fetch time next to it, so you can check the agent's work.",
     ("scroll", ROOT / "screenshots" / "02-sol-memo.png")),
    ("s4",
     "Now the same agent on Bonk, a memecoin. Same pipeline, same rules, different facts. Thin liquidity in the "
     "top pool, ninety-seven percent below its all-time high, and holder concentration unknown. The agent doesn't "
     "change its mind about what counts as risky. The data does.",
     ("session", 108.0, 26.0)),
    ("s5",
     "And we don't ask you to trust the demo. Our eval harness ran the agent on ten tokens and checked every "
     "number in every memo against its source, and against a fresh independent fetch. Ten out of ten passed. "
     "No hallucinated numbers.",
     ("card", "eval")),
    ("s6",
     "Token Due-Diligence Agent. Live CoinGecko data, Solana onchain truth, and a memo you can verify line by "
     "line. Open source on GitHub.",
     ("card", "closing")),
]

# For s4, first 12s are session footage (BONK pipeline), then the BONK memo still.
S4_SPLIT = 12.0


def run(cmd, **kw):
    print("+", " ".join(str(c) for c in cmd))
    subprocess.run(cmd, check=True, **kw)


def ffprobe_duration(path: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "default=noprint_wrappers=1:nokey=1", str(path)],
        capture_output=True, text=True, check=True)
    return float(out.stdout.strip())


def tts(text: str, out: Path) -> float:
    from gtts import gTTS
    gTTS(text, lang="en", tld="com").save(str(out))
    return ffprobe_duration(out)


def wrap_text(text: str, width: int = 42) -> list[str]:
    words, lines, cur = text.split(), [], ""
    for w in words:
        if len(cur) + 1 + len(w) > width and cur:
            lines.append(cur)
            cur = w
        else:
            cur = f"{cur} {w}".strip()
    if cur:
        lines.append(cur)
    # subtitles: max 2 lines per cue; split longer cues into two cues later
    return lines


def make_card(kind: str, out: Path, duration: float) -> None:
    bg = "0x0b1220"
    if kind == "title":
        texts = [
            (f"fontfile={FONT_BOLD}:fontsize=84:fontcolor=white:x=(w-text_w)/2:y=380",
             "Token Due-Diligence Agent"),
            (f"fontfile={FONT_REG}:fontsize=44:fontcolor=#94a3b8:x=(w-text_w)/2:y=500",
             "Solana x CoinGecko - every number traced to its source"),
            (f"fontfile={FONT_BOLD}:fontsize=34:fontcolor=#22c55e:x=(w-text_w)/2:y=620",
             "AI Agents track  |  CoinGecko Long Tail Hackathon"),
        ]
    elif kind == "eval":
        texts = [
            (f"fontfile={FONT_BOLD}:fontsize=76:fontcolor=white:x=(w-text_w)/2:y=330",
             "EVAL:  10 / 10 TOKENS PASSED"),
            (f"fontfile={FONT_REG}:fontsize=40:fontcolor=#cbd5e1:x=(w-text_w)/2:y=470",
             "Every memo number matched its source and a fresh independent fetch."),
            (f"fontfile={FONT_REG}:fontsize=32:fontcolor=#94a3b8:x=(w-text_w)/2:y=580",
             "SOL 85  -  JUP 100  -  BONK 85  -  WIF 95  -  POPCAT 95"),
            (f"fontfile={FONT_REG}:fontsize=32:fontcolor=#94a3b8:x=(w-text_w)/2:y=640",
             "PYTH 90  -  RAY 95  -  ORCA 70  -  HNT 55  -  RENDER 45"),
        ]
    else:  # closing
        texts = [
            (f"fontfile={FONT_BOLD}:fontsize=72:fontcolor=white:x=(w-text_w)/2:y=360",
             "Token Due-Diligence Agent"),
            (f"fontfile={FONT_BOLD}:fontsize=40:fontcolor=#22c55e:x=(w-text_w)/2:y=500",
             "github.com/roxy4798/solana-token-due-diligence-agent"),
            (f"fontfile={FONT_REG}:fontsize=36:fontcolor=#94a3b8:x=(w-text_w)/2:y=600",
             "Live CoinGecko data  -  Solana onchain truth  -  Open source"),
        ]
    # drawtext splits options on ':' — escape colons inside the text.
    vf = ",".join(
        f"drawtext={opts}:text='{txt.replace(':', chr(92) + ':')}'"
        for opts, txt in texts
    )
    run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
         "-f", "lavfi", "-i", f"color=c={bg}:s={W}x{H}:d={duration}",
         "-vf", vf, "-frames:v", "1", str(out)])


def build_segment_video(key: str, spec, duration: float, out: Path) -> None:
    """Render the video part for one segment, exactly `duration` long."""
    if spec[0] == "card":
        png = WORK / f"card-{spec[1]}.png"
        make_card(spec[1], png, duration)
        run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
             "-loop", "1", "-i", str(png),
             "-vf", f"scale={W}:{H},zoompan=z='min(zoom+0.0004,1.08)':d=1:s={W}x{H}:fps=15",
             "-t", f"{duration}", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(out)])
    elif spec[0] == "session":
        _, start, max_len = spec
        take = min(max_len, duration)
        run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
             "-ss", f"{start}", "-i", str(RAW), "-t", f"{take}",
             "-vf", f"scale={W}:{H}:force_original_aspect_ratio=decrease,"
                    f"pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:black,fps=15",
             "-c:v", "libx264", "-pix_fmt", "yuv420p", str(out)])
        if take < duration:
            # freeze the last frame to fill the rest
            frozen = WORK / f"{key}-frozen.mp4"
            run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                 "-i", str(out), "-vf", f"tpad=stop_mode=clone:stop_duration={duration - take}",
                 "-c:v", "libx264", "-pix_fmt", "yuv420p", str(frozen)])
            frozen.replace(out)
    elif spec[0] == "scroll":
        img = spec[1]
        # slow vertical scroll through the tall full-page screenshot
        run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
             "-loop", "1", "-i", str(img),
             "-vf", f"scale={W}:-2,crop={W}:{H}:0:'(in_h-{H})*t/{duration}',fps=15",
             "-t", f"{duration}", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(out)])
    else:
        raise ValueError(spec)


def main() -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    (ROOT / "video").mkdir(exist_ok=True)

    # 1. voiceover + durations
    infos = []
    total = 0.0
    for key, text, spec in SEGMENTS:
        mp3 = WORK / f"{key}.mp3"
        if mp3.exists() and mp3.stat().st_size > 1000:
            dur = ffprobe_duration(mp3)
            print(f"{key}: reused {dur:.2f}s")
        else:
            dur = tts(text, mp3)
            print(f"{key}: {dur:.2f}s")
        infos.append({"key": key, "text": text, "spec": spec, "dur": dur,
                      "start": total})
        total += dur
    print(f"total voiceover: {total:.2f}s")
    if total > 175:
        print("WARNING: voiceover alone exceeds 2:55 — shorten narration", file=sys.stderr)

    # 2. SRT subtitles (one cue per segment, lines wrapped)
    srt_path = ROOT / "video" / "demo.srt"
    with open(srt_path, "w") as f:
        for i, info in enumerate(infos, 1):
            lines = wrap_text(info["text"])
            # split into <=2-line cues if needed
            chunks = [lines[j:j + 2] for j in range(0, len(lines), 2)]
            span = info["dur"] / len(chunks)
            for j, chunk in enumerate(chunks):
                s = info["start"] + j * span
                e = min(info["start"] + (j + 1) * span, info["start"] + info["dur"])

                def ts(t):
                    ms = int(round(t * 1000))
                    return (f"{ms // 3600000:02d}:{(ms // 60000) % 60:02d}:"
                            f"{(ms // 1000) % 60:02d},{ms % 1000:03d}")
                f.write(f"{i * 10 + j}\n{ts(s)} --> {ts(e)}\n" + "\n".join(chunk) + "\n\n")
    print("wrote", srt_path)

    # 3. per-segment video+audio
    seg_files = []
    for info in infos:
        key, dur, spec = info["key"], info["dur"], info["spec"]
        vid = WORK / f"{key}-video.mp4"
        if key == "s4":
            # session footage first, then BONK memo still for the remainder
            part1 = WORK / "s4a-video.mp4"
            build_segment_video("s4a", ("session", 108.0, S4_SPLIT), S4_SPLIT, part1)
            part2 = WORK / "s4b-video.mp4"
            build_segment_video("s4b", ("scroll", ROOT / "screenshots" / "04-bonk-memo.png"),
                                dur - S4_SPLIT, part2)
            with open(WORK / "s4-list.txt", "w") as fh:
                fh.write(f"file '{part1}'\nfile '{part2}'\n")
            run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                 "-f", "concat", "-safe", "0", "-i", str(WORK / "s4-list.txt"),
                 "-c", "copy", str(vid)])
        else:
            build_segment_video(key, spec, dur, vid)
        out = WORK / f"{key}.mp4"
        run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
             "-i", str(vid), "-i", str(WORK / f"{key}.mp3"),
             "-t", f"{dur}", "-c:v", "copy", "-c:a", "aac", "-shortest", str(out)])
        seg_files.append(out)

    # 4. concat + burn subtitles
    with open(WORK / "concat-list.txt", "w") as fh:
        for p in seg_files:
            fh.write(f"file '{p}'\n")
    final = ROOT / "video" / "demo.mp4"
    run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
         "-f", "concat", "-safe", "0", "-i", str(WORK / "concat-list.txt"),
         "-vf", f"subtitles={srt_path}:force_style='FontName=Noto Sans,FontSize=20,"
                f"PrimaryColour=&HFFFFFF,OutlineColour=&H80000000,BorderStyle=1,Outline=2,"
                f"MarginV=40'",
         "-c:v", "libx264", "-preset", "medium", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-movflags", "+faststart", str(final)])
    print("wrote", final)
    print("duration:", ffprobe_duration(final))
    print(json.dumps([{"key": i["key"], "dur": round(i["dur"], 2),
                       "start": round(i["start"], 2)} for i in infos], indent=1))


if __name__ == "__main__":
    main()
