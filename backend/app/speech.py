"""Serialize access to eSpeak NG's process-wide voice and audio callback."""
import ctypes as ct
from functools import lru_cache
import os
import io
import wave
from pathlib import Path
from threading import Lock

import espeakng_loader

_lock = Lock()
_neural_lock = Lock()
_callback = ct.CFUNCTYPE(ct.c_int, ct.c_void_p, ct.c_int, ct.c_void_p)


@lru_cache(maxsize=3)
def _neural_voice(language):
    from piper import PiperVoice
    filename = {"hi":"hi_IN-rohan-medium.onnx", "kn":"kn_IN-google-medium.onnx",
                "en":"en_US-lessac-medium.onnx","gu":"gu_IN-google-medium.onnx",
                "ml":"ml_IN-arjun-medium.onnx","ta":"ta_IN-google-medium.onnx"}[language]
    model = Path(__file__).resolve().parents[1] / "voices" / filename
    return PiperVoice.load(str(model))


def neural_audio(text, language):
    with _neural_lock:
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as output:
            _neural_voice(language).synthesize_wav(text, output)
        return buffer.getvalue()


@lru_cache(maxsize=1)
def _engine():
    lib = ct.CDLL(espeakng_loader.get_library_path())
    rate = lib.espeak_Initialize(2, 0, os.fsencode(espeakng_loader.get_data_path()), 0)
    if rate <= 0:
        raise RuntimeError("Speech initialization failed")
    lib.espeak_Synth.argtypes = [ct.c_char_p, ct.c_size_t, ct.c_uint, ct.c_int,
                                 ct.c_uint, ct.c_uint, ct.c_void_p, ct.c_void_p]
    return lib, rate


def synthesize(text, language):
    with _lock:
        lib, rate = _engine()
        samples = bytearray()

        @_callback
        def receive(pointer, count, events):
            if pointer and count:
                samples.extend(ct.string_at(pointer, count * 2))
            return 0

        lib.espeak_SetSynthCallback(receive)
        encoded = text.encode("utf-8")
        if lib.espeak_SetVoiceByName(language.encode("ascii")) != 0:
            raise RuntimeError("Voice unavailable")
        if lib.espeak_Synth(encoded, len(encoded)+1, 0, 1, 0, 1, None, None) or not samples:
            raise RuntimeError("Speech synthesis failed")
        return bytes(samples), rate
