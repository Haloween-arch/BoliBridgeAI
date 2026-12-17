import asyncio
import base64
import hashlib
import hmac
import logging
import os
import re
import time
from collections import deque
from contextlib import asynccontextmanager
from datetime import date, datetime, timezone
from uuid import uuid4

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
import httpx
from dotenv import load_dotenv
from pydantic import BaseModel, Field, ValidationError
from typing import Literal
from sqlalchemy import select, text as sql
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

# Load backend/.env when running from backend/, and keep process variables
# authoritative for Docker and hosted deployments.
load_dotenv()

from . import database as store
from .engine import Confirmation, Correction, Draft, Setup, Terms, Turn, view
from .engine import Language
from .providers import LANGUAGES, answer_record, interpret, samples
from .tasks import task_routes
from .wage import ACK, RATE_REPLY, clarified_amount, selected_wage
from .speech import neural_audio, synthesize

log = logging.getLogger("bolibridge")
drafts = {}
traffic = {}


@asynccontextmanager
async def lifespan(app):
    store.Base.metadata.create_all(store.engine)
    yield


app = FastAPI(title="BoliBridge AI", version="1.0", lifespan=lifespan)
origins = os.getenv("ALLOWED_ORIGINS") or "http://localhost:3000,http://localhost:5173"
app.add_middleware(CORSMiddleware, allow_origins=[s.strip() for s in origins.split(",")], allow_methods=["GET","POST","PATCH","DELETE"], allow_headers=["Content-Type","Authorization"])


@app.middleware("http")
async def limits(request: Request, call_next):
    now = time.monotonic()
    for key in list(traffic):
        if traffic[key][-1] <= now - 60:
            del traffic[key]
    for key, item in list(drafts.items()):
        if item["seen"] <= now - 3600 and not item["lock"].locked():
            del drafts[key]
    if request.method in {"POST","PATCH","DELETE"}:
        ip = request.client.host if request.client else "local"
        window = traffic.setdefault(ip, deque())
        while window and window[0] <= now - 60:
            window.popleft()
        if len(window) >= 90:
            return JSONResponse({"detail":"Too many requests. Try again in a minute."}, 429)
        window.append(now)
        size = request.headers.get("content-length", "0")
        if not size.isdigit() or int(size) > 24000 or request.headers.get("transfer-encoding"):
            return JSONResponse({"detail":"Send a short text transcript."}, 413)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
@app.exception_handler(ValidationError)
async def invalid(request, exc):
    return JSONResponse({"detail":"Invalid input. Check the amount, time (HH:MM), or field value."}, 422)


@app.exception_handler(SQLAlchemyError)
async def database_error(request, exc):
    log.error('{"event":"storage_failure"}')
    return JSONResponse({"detail":"Storage is unavailable. Please retry."}, 503)


def owner(authorization: str = Header(default="")):
    if not re.fullmatch(r"Bearer [a-f0-9]{64}", authorization):
        raise HTTPException(401, "A browser session credential is required.")
    return hmac.new(os.getenv("SESSION_SECRET","").encode(), authorization[7:].encode(), hashlib.sha256).hexdigest()


def live():
    provider=os.getenv("AI_PROVIDER","").strip().lower()
    available=(bool(os.getenv("GROQ_API_KEY","").strip()) if provider=="groq" else
               bool(os.getenv("GEMINI_API_KEY","").strip()) if provider=="gemini" else
               bool(os.getenv("GEMINI_API_KEY","").strip() or os.getenv("GROQ_API_KEY","").strip()))
    return available and os.getenv("DEMO_MODE","auto").lower() not in {"true","1","yes"}


app.include_router(task_routes(owner))


def entry(cid, who):
    item = drafts.get(cid)
    if not item or item["owner"] != who:
        raise HTTPException(404, "Draft expired or unavailable in this session.")
    item["seen"] = time.monotonic()
    return item


@app.get("/api/health")
def health():
    with store.engine.connect() as conn:
        conn.execute(sql("SELECT 1"))
    return {"status":"ok"}


@app.get("/api/config")
def config():
    selected=os.getenv("AI_PROVIDER","").strip().lower()
    provider=("Gemini → Groq fallback" if selected not in {"gemini","groq"} and os.getenv("GEMINI_API_KEY","").strip() and os.getenv("GROQ_API_KEY","").strip()
              else selected or ("gemini" if os.getenv("GEMINI_API_KEY","").strip() else "groq" if os.getenv("GROQ_API_KEY","").strip() else None))
    return {"live":live(), "provider":provider, "speech":bool(os.getenv("GEMINI_API_KEY","").strip()), "languages":list(LANGUAGES)}


class SpeechRequest(BaseModel):
    text: str
    language: str


def wav_pcm(pcm: bytes, sample_rate: int = 24000) -> bytes:
    import io
    import wave
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(sample_rate)
        wav.writeframes(pcm)
    return output.getvalue()


@app.post("/api/speak")
async def speak(data: SpeechRequest, who=Depends(owner)):
    if data.language not in LANGUAGES or not data.text.strip() or len(data.text) > 1200:
        raise HTTPException(422, "Speech text or language is invalid.")
    if data.language in LANGUAGES:
        try:
            wav = await asyncio.to_thread(neural_audio, data.text, data.language)
            return Response(wav, media_type="audio/wav", headers={"X-Speech-Engine":f"piper-{data.language}"})
        except (ImportError, OSError, RuntimeError, ValueError):
            log.warning('{"event":"neural_voice_unavailable","language":"%s"}', data.language)
    try:
        return await cloud_speech(data)
    except HTTPException:
        try:
            pcm, rate = await asyncio.to_thread(synthesize, data.text, data.language)
        except (RuntimeError, OSError):
            raise HTTPException(503, "Audio unavailable. You can continue using text.") from None
        return Response(wav_pcm(pcm, rate), media_type="audio/wav", headers={"X-Speech-Engine":"espeak-ng"})


async def cloud_speech(data):
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key:
        raise HTTPException(503, "Server speech needs a Gemini API key.")
    model = os.getenv("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts")
    payload = {
        "model": model,
        "input": [{"type":"user_input","content":[{"type":"text","text":data.text.strip()}]}],
        "response_format":{"type":"audio","mime_type":"audio/l16","sample_rate":24000},
        "generation_config":{"speech_config":[{"voice":"Kore"}]},
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(45.0, connect=5.0)) as client:
            result = await client.post("https://generativelanguage.googleapis.com/v1beta/interactions",
                                       headers={"x-goog-api-key":key}, json=payload)
    except httpx.TimeoutException:
        raise HTTPException(504, "Speech generation timed out. The transcript is still available.") from None
    except httpx.RequestError:
        raise HTTPException(503, "Speech service is unreachable. The transcript is still available.") from None
    if result.status_code == 429:
        raise HTTPException(429, "Gemini speech quota reached. The transcript is still available.")
    if not result.is_success:
        raise HTTPException(503, "Gemini could not generate speech. Check API access and retry.")
    try:
        body = result.json()
        encoded = body.get("output_audio", {}).get("data")
        if not encoded:
            encoded = next(content["data"] for step in reversed(body["steps"]) if step.get("type")=="model_output"
                           for content in step.get("content",[]) if content.get("type")=="audio")
        pcm = base64.b64decode(encoded, validate=True)
        if not pcm or len(pcm) > 12_000_000:
            raise ValueError("Invalid audio size")
    except (ValueError, KeyError, TypeError, StopIteration):
        raise HTTPException(502, "Gemini returned unusable audio. The transcript is still available.") from None
    return Response(wav_pcm(pcm), media_type="audio/wav", headers={"Cache-Control":"no-store"})


@app.post("/api/conversations", status_code=201)
async def create(data: Setup, who=Depends(owner)):
    if data.worker_language == data.employer_language:
        raise HTTPException(422, "Choose two different languages.")
    if data.mode == "live" and not live():
        raise HTTPException(503, "Live credentials are unavailable. Choose the sample demo.")
    if len(drafts) >= 2000 or sum(x["owner"] == who for x in drafts.values()) >= 40:
        raise HTTPException(429, "Too many temporary drafts. End a conversation first.")
    draft = Draft(**data.model_dump())
    drafts[draft.id] = {"draft":draft, "owner":who, "seen":time.monotonic(), "lock":asyncio.Lock()}
    return snapshot(draft)


def snapshot(draft):
    return {**view(draft), "samples": samples(draft.worker_language,draft.employer_language) if draft.mode == "demo" else []}


@app.get("/api/conversations/{cid}")
async def get(cid: str, who=Depends(owner)):
    return snapshot(entry(cid,who)["draft"])


@app.delete("/api/conversations/{cid}")
async def discard(cid: str, who=Depends(owner)):
    item = entry(cid,who)
    async with item["lock"]:
        drafts.pop(cid,None)
    return {"deleted":True}


@app.post("/api/conversations/{cid}/messages")
async def message(cid: str, data: Turn, who=Depends(owner)):
    item = entry(cid, who)
    async with item["lock"]:
        draft = item["draft"]
        draft.check(data.revision)
        if len(draft.messages) >= 80:
            raise HTTPException(409, "This draft has reached its 80-turn limit.")
        speaker = data.speaker
        source, target = draft.worker_language, draft.employer_language
        if speaker == "employer":
            source, target = target, source
        history = list(draft.messages[-6:])
        if history:
            history[-1] = {**history[-1], "draft_context": {
                "recorded_terms": draft.fields, "unresolved": draft.issues,
                "clarification_shown": view(draft)["question"].get(source),
            }}
        text = data.text.strip()
        chosen = selected_wage(draft.issues, text) if speaker == "employer" else None
        rate_reply = RATE_REPLY.fullmatch(text)
        if chosen is not None:
            translated = (ACK[target] + ", " if rate_reply[1] else "") + rate_reply[2]
            if "₹" in text or re.search(r"rupees?|रुपये|रुपए", text, re.I):
                translated = translated.replace(rate_reply[2], "₹" + rate_reply[2])
            result = {"translation":translated, "fields":{"daily_wage":chosen}, "localized":{}, "uncertain":[]}
        else:
            result = await interpret(draft.mode, speaker, text, source, target, draft.workplace_category, history)
        turn_id = uuid4().hex
        if speaker == "worker":
            # Keep negotiation in the transcript; only self-identification is a worker-supplied term.
            for group in ("fields", "localized"):
                result[group] = {k:v for k,v in result[group].items() if k == "worker_name"}
            result["uncertain"] = [k for k in result["uncertain"] if k == "worker_name"]
        if speaker == "employer" and "daily_wage" not in draft.fields:
            amount = clarified_amount(draft.messages, data.text)
            if amount and result["fields"].get("daily_wage") in (None, float(amount), amount):
                result["fields"].update(daily_wage=amount, currency="INR")
                result["uncertain"] = [k for k in result["uncertain"] if k not in {"daily_wage", "currency"}]
        # An acknowledged numeric counteroffer classified as a wage can revise
        # the rate immediately. Other fields still use normal conflict checks.
        if (speaker == "employer" and rate_reply and rate_reply[1]
                and str(result["fields"].get("daily_wage", "")).replace(".", "", 1).isdigit()
                and float(result["fields"]["daily_wage"]) == float(rate_reply[2].replace(",", ""))
                and "daily_wage" not in result["uncertain"]):
            chosen = float(rate_reply[2].replace(",", ""))
        if chosen is not None:
            draft.apply({"daily_wage":chosen}, [], result["localized"], turn_id, correction=True)
        draft.apply(result["fields"], result["uncertain"], result["localized"], turn_id)
        draft.messages.append({"id":turn_id,"speaker":speaker,"source_language":source,"target_language":target,
                               "original_text":data.text,"translated_text":result["translation"],"created_at":datetime.now(timezone.utc).isoformat()})
        return snapshot(draft)


@app.patch("/api/conversations/{cid}/terms")
async def correct(cid: str, data: Correction, who=Depends(owner)):
    item = entry(cid,who)
    async with item["lock"]:
        draft = item["draft"]
        draft.check(data.revision)
        if data.field != "worker_name" and data.speaker != "employer":
            raise HTTPException(403, "Only the employer can enter employment terms.")
        if data.field not in Terms.model_fields:
            raise HTTPException(422, "Choose an employment field.")
        draft.apply({data.field:data.value}, [], {}, "participant correction", True)
        if "review" in draft.issues:
            draft.issues.pop("review")
            draft.revise()
        return snapshot(draft)


@app.post("/api/conversations/{cid}/confirm")
async def confirm(cid: str, data: Confirmation, who=Depends(owner)):
    item = entry(cid,who)
    async with item["lock"]:
        draft = item["draft"]
        draft.confirm(data)
        return snapshot(draft)


class Save(BaseModel):
    conversation_id: str
    revision: int


@app.post("/api/agreements", status_code=201)
async def save(data: Save, who=Depends(owner)):
    with Session(store.engine) as db:
        existing = db.scalar(select(store.Agreement).where(store.Agreement.id==data.conversation_id, store.Agreement.session_id==who))
        if existing and existing.data["revision"] == data.revision:
            return existing.data
    item = entry(data.conversation_id,who)
    async with item["lock"]:
        draft = item["draft"]
        draft.check(data.revision)
        state = view(draft)
        if not state["eligible"]:
            raise HTTPException(409, "Both participants must confirm and consent to saving this revision.")
        record = store.persist(draft,state,who)
        draft.saved = True
        return record


@app.get("/api/agreements")
def agreements(who=Depends(owner)):
    with Session(store.engine) as db:
        return [r.data for r in db.scalars(select(store.Agreement).where(store.Agreement.session_id==who).order_by(store.Agreement.created_at.desc()))]


@app.get("/api/agreements/{key}")
def agreement(key: str, who=Depends(owner)):
    with Session(store.engine) as db:
        return store.owned(db,store.Agreement,key,who).data


class RecordQuestion(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    language: Language


@app.post("/api/agreements/{key}/questions")
async def ask_record(key: str, data: RecordQuestion, who=Depends(owner)):
    record = agreement(key, who)
    if not live():
        raise HTTPException(503, "Live record assistant is unavailable.")
    return {"answer": await answer_record(data.question, data.language, record["summary"].get(data.language) or record["summary"]["en"])}


@app.delete("/api/agreements/{key}")
async def remove_agreement(key: str, who=Depends(owner)):
    with Session(store.engine) as db, db.begin():
        store.erase(db,key,who)
    drafts.pop(key,None)
    return {"deleted":True}
