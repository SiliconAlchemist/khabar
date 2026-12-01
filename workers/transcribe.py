"""Transcribe a bounded local WAV or MP4 with a locally installed faster-whisper model."""
import json
import os
import sys

import av
import numpy as np
from faster_whisper import WhisperModel


def decode(path):
    with open(path, "rb") as source:
        header = source.read(12)
        source.seek(0)
        media_format = "wav" if header.startswith(b"RIFF") else "mov"
        with av.open(source, format=media_format, options={"protocol_whitelist": "file", "enable_drefs": "0"}) as media:
            resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
            chunks = []
            samples = 0
            for frame in media.decode(audio=0):
                for output in resampler.resample(frame):
                    samples += output.samples
                    if samples > 16000 * 1800:
                        raise ValueError("Recording exceeds 30 minutes")
                    chunks.append(output.to_ndarray().ravel())
            for output in resampler.resample(None):
                chunks.append(output.to_ndarray().ravel())
            if not chunks:
                raise ValueError("Empty audio track")
            return np.concatenate(chunks).astype(np.float32) / 32768.0


if __name__ == "__main__":
    audio = decode(sys.argv[1])
    model = WhisperModel(os.environ.get("KHABAR_WHISPER_MODEL", "turbo"), device="cpu",
                         compute_type="int8", local_files_only=True)
    segments, info = model.transcribe(audio, vad_filter=True)
    if info.language != "en":
        raise ValueError("Khabar accepts recordings in English")
    print(json.dumps([{"startMs": round(s.start * 1000), "endMs": round(s.end * 1000),
                       "text": s.text.strip()} for s in segments if s.text.strip()]))

