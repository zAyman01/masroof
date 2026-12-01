"""Synthesize tests/voice/NN.mp3 from tests/voice/cases.json with edge-tts.

Synthetic Egyptian-Arabic neural voices only (no real recordings). Voices alternate
ar-EG-SalmaNeural / ar-EG-ShakirNeural by case index.

ar-EG-ShakirNeural currently closes the connection on Arabic-Indic digits
(ConnectionClosedBeforeAudio). On that error the text is retried with Latin digits:
the spoken words are the same, only the TTS input changes.

Run from the repo root:
    uv run --with edge-tts python scripts/gen-voice.py
"""

import asyncio
import json
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
VOICE_DIR = ROOT / "tests" / "voice"
VOICES = ("ar-EG-SalmaNeural", "ar-EG-ShakirNeural")
LATIN_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩٬٫", "0123456789,.")


async def synth(text: str, voice: str, out: Path) -> str:
    try:
        await edge_tts.Communicate(text, voice).save(str(out))
        return "as written"
    except edge_tts.exceptions.ConnectionClosedBeforeAudio:
        await edge_tts.Communicate(text.translate(LATIN_DIGITS), voice).save(str(out))
        return "latin digits"


async def main() -> None:
    cases = json.loads((VOICE_DIR / "cases.json").read_text(encoding="utf-8"))
    for i, case in enumerate(cases):
        voice = VOICES[i % len(VOICES)]
        out = VOICE_DIR / f"{case['id']}.mp3"
        how = await synth(case["text"], voice, out)
        print(f"{out.name}  {voice}  {how}  {out.stat().st_size} bytes")


if __name__ == "__main__":
    asyncio.run(main())
