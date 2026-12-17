"""Resolve a daily-rate clarification against one attributable employer offer."""
import re

RATE_REPLY = re.compile(r"(?:(ok+|okay|yes|हाँ|ಹೌದು|હા|ஆம்|അതെ)[,\s]+)?(?:₹\s*)?(\d+(?:,\d{3})*(?:\.\d{1,2})?)(?:\s*(?:rupees?|रुपये|रुपए))?[.!।]?", re.I)
ACK = {"en":"Okay", "hi":"ठीक है", "kn":"ಸರಿ", "gu":"બરાબર", "ta":"சரி", "ml":"ശരി"}


def selected_wage(issues, reply):
    """Accept a short answer to the currently displayed two-price question."""
    if next(iter(issues), None) != "daily_wage":
        return None
    choices = re.fullmatch(r"Choose the correct value: ([\d.]+) or ([\d.]+)\.", issues["daily_wage"])
    match = RATE_REPLY.fullmatch(reply.strip())
    if choices and match:
        amount = float(match[2].replace(",", ""))
        if amount in map(float, choices.groups()):
            return amount

OFFER = re.compile(
    r"(?:ಕೆಲಸಕ್ಕೆ|काम के लिए|for (?:the |this )?(?:work|job))\s*"
    r"(?:₹\s*)?(\d+(?:,\d+)*(?:\.\d{1,2})?)\s*(?:ರೂಪಾಯಿ|रुपये|रुपए|rupees?)"
    r"(?:\s+(?:ಆಗಬಹುದು|हो सकते हैं|हो सकता है))?[.!।]?", re.I)
DAILY = re.compile(
    r"(?:ಹೌದು[, ]*|हाँ[, ]*|yes[, ]*)?(?:ಇದು (?:ಒಂದು ದಿನದ ಕೂಲಿ|ದಿನಗೂಲಿ)(?:\s*\(ಸಂಬಳ\))?"
    r"|यह (?:एक दिन की मज़दूरी|दैनिक वेतन)(?: है)?|(?:it is|this is) (?:the |a )?daily wage)"
    r"(?:[.!।]\s*|$)", re.I)


def clarified_amount(messages, reply):
    if not DAILY.match(reply.strip()) or re.search(r"[?？]|\d|ಅಲ್ಲ|ಇಲ್ಲ|ಬದಲು|नहीं|नही|बदले|\bnot\b|\binstead\b", reply, re.I):
        return None
    offers = []
    for turn in reversed(messages):
        if turn["speaker"] != "employer":
            continue
        match = OFFER.fullmatch(turn["original_text"].strip())
        if not match:
            break
        offers.append(match[1].replace(",", ""))
    return offers[0] if len(set(offers)) == 1 else None
