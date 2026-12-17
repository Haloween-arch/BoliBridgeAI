"""Revision-aware employment terms. Only explicit corrections resolve conflicts."""
from typing import Literal
from uuid import uuid4
from datetime import datetime, timezone
from pydantic import BaseModel, Field, ConfigDict, field_validator
from fastapi import HTTPException

from . import indic

Language = Literal["hi", "kn", "en", "gu", "ta", "ml"]
Role = Literal["worker", "employer"]
Category = Literal["Construction", "Manufacturing", "Logistics", "Agriculture", "Domestic work", "General workplace"]
REQUIRED = ("daily_wage", "start_time", "end_time", "payment_frequency")


class Terms(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    daily_wage: float | None = Field(None, gt=0, le=10_000_000, allow_inf_nan=False)
    start_time: str | None = Field(None, pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    end_time: str | None = Field(None, pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    payment_frequency: str | None = None
    currency: str | None = Field(None, pattern=r"^[A-Z]{3}$")
    worker_name: str | None = None
    employer_name: str | None = None
    workplace: str | None = None
    job_role: str | None = None
    payment_date: str | None = None
    overtime_rate: float | None = Field(None, ge=0, le=10_000_000, allow_inf_nan=False)
    weekly_holiday: str | None = None
    assigned_tasks: str | None = None
    additional_conditions: str | None = None

    @field_validator("*", mode="before")
    @classmethod
    def reject_blank(cls, value):
        if isinstance(value, bool) or isinstance(value, str) and (not value.strip() or len(value) > 1500):
            raise ValueError("Enter a valid employment detail.")
        return value


class Setup(BaseModel):
    worker_language: Language = "hi"
    employer_language: Language = "kn"
    workplace_category: Category = "Construction"
    mode: Literal["demo", "live"] = "demo"


class Turn(BaseModel):
    speaker: Role
    text: str = Field(min_length=1, max_length=2000)
    revision: int


class Confirmation(BaseModel):
    speaker: Role
    response: str = Field(min_length=1, max_length=120)
    consent: bool
    revision: int


class Correction(BaseModel):
    speaker: Role
    field: str
    value: str = Field(min_length=1, max_length=1500)
    revision: int


class Draft(Setup):
    id: str = Field(default_factory=lambda: uuid4().hex)
    revision: int = 1
    messages: list[dict] = []
    fields: dict = {}
    localized: dict = {}
    sources: dict = {}
    issues: dict[str, str] = {}
    confirmed: dict = {"worker": False, "employer": False}
    consent: dict = {"worker": False, "employer": False}
    saved: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    def missing(self):
        return [k for k in REQUIRED if self.fields.get(k) is None]

    def check(self, revision):
        if self.saved or revision != self.revision:
            raise HTTPException(409, "This version has changed or was saved. Reload the record.")

    def revise(self):
        self.revision += 1
        self.confirmed = dict.fromkeys(self.confirmed, False)
        self.consent = dict.fromkeys(self.consent, False)

    def apply(self, fields, uncertain, localized, source, correction=False):
        validated = Terms.model_validate(fields).model_dump(exclude_none=True)
        before = (self.fields.copy(), self.issues.copy(), self.localized.copy())
        for key, value in validated.items():
            if key in uncertain:
                continue
            if key in self.fields and value != self.fields[key] and not correction:
                self.issues[key] = f"Choose the correct value: {self.fields[key]} or {value}."
                continue
            self.fields[key] = value
            self.sources[key] = source
            if key in localized:
                self.localized[key] = localized[key]
            elif correction:
                self.localized.pop(key, None)
            if correction or self.issues.get(key) == "Please clarify this detail.":
                self.issues.pop(key, None)
        for key in uncertain:
            if key in Terms.model_fields:
                self.issues[key] = "Please clarify this detail."
        start, end = self.fields.get("start_time"), self.fields.get("end_time")
        if start and end and end <= start:
            self.issues["hours"] = "Enter a later end time for this same-day shift."
        else:
            self.issues.pop("hours", None)
        if before != (self.fields, self.issues, self.localized):
            self.revise()

    def confirm(self, data):
        self.check(data.revision)
        answer = data.response.casefold().strip(" .!?।")
        if answer in {"no","change the amount","नहीं","नही","ಇಲ್ಲ","ના","இல்லை","ഇല്ല"}:
            self.revise()
            self.issues["daily_wage" if answer == "change the amount" else "review"] = "A participant requested a correction."
            return
        if answer not in {"yes","correct","confirm","हाँ","हां","सही है","ಹೌದು","ಸರಿ","હા","ஆம்","ஆமாம்","അതെ"}:
            raise HTTPException(422, "Please repeat yes or no, or enter a correction.")
        if self.missing() or self.issues:
            raise HTTPException(409, "Resolve the missing or disputed terms first.")
        self.confirmed[data.speaker] = True
        self.consent[data.speaker] = data.consent

LABELS = {
    "daily_wage": ("दैनिक मज़दूरी","ದಿನಗೂಲಿ"), "currency": ("मुद्रा","ಕರೆನ್ಸಿ"),
    "start_time": ("काम शुरू","ಕೆಲಸ ಆರಂಭ"), "end_time": ("काम समाप्त","ಕೆಲಸ ಮುಕ್ತಾಯ"),
    "payment_frequency": ("भुगतान का क्रम","ಪಾವತಿ ಅವಧಿ"), "payment_date": ("भुगतान की तारीख","ಪಾವತಿ ದಿನಾಂಕ"),
    "worker_name": ("श्रमिक","ಕಾರ್ಮಿಕ"), "employer_name": ("नियोक्ता","ಉದ್ಯೋಗದಾತ"),
    "workplace": ("कार्यस्थल","ಕೆಲಸದ ಸ್ಥಳ"), "job_role": ("काम की भूमिका","ಕೆಲಸದ ಪಾತ್ರ"),
    "overtime_rate": ("ओवरटाइम दर","ಹೆಚ್ಚುವರಿ ಕೆಲಸದ ದರ"), "weekly_holiday": ("साप्ताहिक अवकाश","ವಾರದ ರಜೆ"),
    "assigned_tasks": ("सौंपे गए काम","ನಿಯೋಜಿತ ಕೆಲಸ"), "additional_conditions": ("अन्य शर्तें","ಇತರ ಷರತ್ತುಗಳು"),
}
QUESTIONS = {
    "daily_wage": ("रोज़ की मज़दूरी कितनी होगी?", "ದಿನಗೂಲಿ ಎಷ್ಟು?"),
    "start_time": ("काम कितने बजे शुरू होगा?", "ಕೆಲಸ ಎಷ್ಟು ಗಂಟೆಗೆ ಪ್ರಾರಂಭವಾಗುತ್ತದೆ?"),
    "end_time": ("काम कितने बजे समाप्त होगा?", "ಕೆಲಸ ಎಷ್ಟು ಗಂಟೆಗೆ ಮುಗಿಯುತ್ತದೆ?"),
    "payment_frequency": ("श्रमिक को भुगतान कब मिलेगा?", "ಕಾರ್ಮಿಕರಿಗೆ ಯಾವಾಗ ಹಣ ಕೊಡುತ್ತೀರಿ?"),
}


def display_value(draft, key, lang):
    value = draft.fields.get(key)
    if lang == "en":
        if key == "daily_wage" and value is not None and draft.fields.get("currency") == "INR":
            return f"₹{value:g}"
        return "Unspecified" if value is None else str(value)
    if value is None:
        return "निर्दिष्ट नहीं" if lang == "hi" else "ನಿರ್ದಿಷ್ಟಪಡಿಸಿಲ್ಲ"
    if key == "daily_wage" and draft.fields.get("currency") == "INR":
        return f"₹{value:g}"
    if key == "payment_frequency" and value == "Every Saturday":
        return "हर शनिवार" if lang == "hi" else "ಪ್ರತಿ ಶನಿವಾರ"
    if key == "payment_frequency" and value == "Saturday only":
        return "केवल इस शनिवार" if lang == "hi" else "ಈ ಶನಿವಾರ ಮಾತ್ರ"
    return draft.localized.get(key, {}).get(lang, str(value))


def view(draft):
    missing = draft.missing()
    question = {}
    for i, lang in enumerate(("hi", "kn")):
        if draft.issues:
            key = next(iter(draft.issues))
            if key == "hours":
                question[lang] = ("काम सुबह कितने बजे शुरू और शाम कितने बजे खत्म होगा?", "ಕೆಲಸ ಬೆಳಿಗ್ಗೆ ಎಷ್ಟು ಗಂಟೆಗೆ ಆರಂಭವಾಗಿ ಸಂಜೆ ಎಷ್ಟು ಗಂಟೆಗೆ ಮುಗಿಯುತ್ತದೆ?")[i]
                continue
            if key == "end_time" and draft.issues[key] == "Please clarify this detail.":
                question[lang] = ("काम कितने बजे खत्म होगा — सुबह या शाम?", "ಕೆಲಸ ಎಷ್ಟು ಗಂಟೆಗೆ ಮುಗಿಯುತ್ತದೆ — ಬೆಳಿಗ್ಗೆ ಅಥವಾ ಸಂಜೆ?")[i]
                continue
            if key in QUESTIONS and draft.issues[key] == "Please clarify this detail.":
                question[lang] = QUESTIONS[key][i]
                continue
            label = LABELS.get(key, ("काम की जानकारी", "ಕೆಲಸದ ವಿವರ"))[i]
            question[lang] = f"{label} की सही जानकारी क्या है?" if i == 0 else f"{label} ಕುರಿತು ಸರಿಯಾದ ವಿವರವೇನು?"
        elif missing and missing[0] == "payment_frequency" and draft.fields.get("payment_date"):
            day = display_value(draft, "payment_date", lang)
            question[lang] = (f"भुगतान {day} को होगा। क्या यह सिर्फ़ इस बार है या नियमित रूप से?"
                              if lang == "hi" else f"{day} ಪಾವತಿ ಮಾಡಲಾಗುತ್ತದೆ. ಇದು ಈ ಬಾರಿ ಮಾತ್ರವೇ ಅಥವಾ ನಿಯಮಿತ ಪಾವತಿಯೇ?")
        elif missing:
            question[lang] = QUESTIONS[missing[0]][i]
    summary = {lang: "\n".join(f"{labels[i]}: {display_value(draft, key, lang)}" for key, labels in LABELS.items())
               for i, lang in enumerate(("hi", "kn"))}
    summary["en"] = "\n".join(f"{key.replace('_', ' ').capitalize()}: {display_value(draft, key, 'en')}" for key in LABELS)
    if draft.issues:
        key = next(iter(draft.issues))
        question["en"] = f"Please clarify the {key.replace('_', ' ')}. {draft.issues[key]}"
    elif missing:
        question["en"] = {"daily_wage":"What is the daily wage?", "start_time":"What time does work start?",
                          "end_time":"What time does work end?", "payment_frequency":"How often will the worker be paid?"}[missing[0]]
    for lang in indic.NAMES:
        labels = dict(zip(indic.FIELD_KEYS, indic.FIELD_NAMES[lang].split("|")))
        lines = []
        for key, label in labels.items():
            value = draft.fields.get(key)
            if key not in {"daily_wage","start_time","end_time","overtime_rate","currency"}:
                value = draft.localized.get(key, {}).get(lang) or value
            if value == "Every Saturday":
                value = indic.SATURDAY[lang]
            if key == "daily_wage" and value is not None and draft.fields.get("currency") == "INR":
                value = f"₹{value}"
            lines.append(f"{label}: {value if value is not None else indic.UNSPECIFIED[lang]}")
        summary[lang] = "\n".join(lines)
        if draft.issues or missing:
            key = next(iter(draft.issues), None) or missing[0]
            question[lang] = indic.ASK[lang] + ": " + labels.get(key, labels["start_time"]+" / "+labels["end_time"]) + "?"
    return {**draft.model_dump(), "missing": missing, "question": question, "summary": summary,
            "eligible": not (missing or draft.issues) and all(draft.confirmed.values()) and all(draft.consent.values())}
