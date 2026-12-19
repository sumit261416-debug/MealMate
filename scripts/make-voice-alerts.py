#!/usr/bin/env python3
"""
Makes the recorded voice alerts the apps play for important notifications, even when they are closed:
a short two-note chime, then a Hindi line spoken by macOS's "Lekha" voice.

    python3 scripts/make-voice-alerts.py

Writes apps/partner/assets/sounds/*.wav and apps/mobile/assets/sounds/*.wav (16-bit mono, 22.05 kHz,
which Android and iOS both play). To use a real recording instead, replace the .wav with one of the same
name, under 30 seconds. The names must match VOICE_ALERTS in apps/api/src/lib/push.ts. Android keeps a
channel's sound once it exists, so a changed sound only reaches phones that install the app fresh, unless
the name (and channel) changes too.
"""
import math
import os
import struct
import subprocess
import tempfile
import wave

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RATE = 22050

LINES = {
    "partner": {
        "new_order": "मील मेट पर नया ऑर्डर आया है।",
        "new_plan": "नया मील प्लान आया है।",
        "order_cancelled": "एक ऑर्डर कैंसल हो गया है।",
    },
    "mobile": {
        "order_accepted": "आपका ऑर्डर एक्सेप्ट हो गया है।",
        "on_the_way": "आपका खाना रास्ते में है।",
        "delivered": "आपका ऑर्डर डिलीवर हो गया है।",
    },
}


def chime() -> bytes:
    """Two soft bell notes (E6, then A5) with a quick fade, so the voice doesn't start abruptly."""
    out = bytearray()
    for freq, length in ((1318.5, 0.16), (880.0, 0.28)):
        count = int(RATE * length)
        for i in range(count):
            t = i / RATE
            envelope = min(1.0, i / (RATE * 0.005)) * math.exp(-t * 9)
            sample = 0.35 * envelope * (math.sin(2 * math.pi * freq * t) + 0.3 * math.sin(4 * math.pi * freq * t))
            out += struct.pack("<h", int(max(-1.0, min(1.0, sample)) * 32767))
    return bytes(out)


def silence(seconds: float) -> bytes:
    return b"\x00\x00" * int(RATE * seconds)


def speak(text: str) -> bytes:
    with tempfile.TemporaryDirectory() as tmp:
        aiff = os.path.join(tmp, "line.aiff")
        wav = os.path.join(tmp, "line.wav")
        subprocess.run(["say", "-v", "Lekha", "-r", "165", "-o", aiff, text], check=True)
        subprocess.run(["afconvert", "-f", "WAVE", "-d", f"LEI16@{RATE}", "-c", "1", aiff, wav], check=True)
        with wave.open(wav) as file:
            assert file.getframerate() == RATE and file.getsampwidth() == 2 and file.getnchannels() == 1
            return file.readframes(file.getnframes())


def main() -> None:
    for app, lines in LINES.items():
        folder = os.path.join(ROOT, "apps", app, "assets", "sounds")
        os.makedirs(folder, exist_ok=True)
        for name, text in lines.items():
            frames = chime() + silence(0.12) + speak(text) + silence(0.2)
            path = os.path.join(folder, f"{name}.wav")
            with wave.open(path, "wb") as file:
                file.setnchannels(1)
                file.setsampwidth(2)
                file.setframerate(RATE)
                file.writeframes(frames)
            print(f"{os.path.relpath(path, ROOT)}  {len(frames) / 2 / RATE:.1f}s  {text}")


if __name__ == "__main__":
    main()
