import tempfile
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session
from app import database as db
from app.main import app, drafts, traffic


@pytest.fixture
def api(monkeypatch):
    with tempfile.TemporaryDirectory() as directory:
        engine = create_engine("sqlite:///" + (Path(directory)/"test.db").as_posix(), connect_args={"check_same_thread":False})
        monkeypatch.setattr(db,"engine",engine)
        monkeypatch.delenv("GEMINI_API_KEY",raising=False)
        monkeypatch.delenv("GROQ_API_KEY",raising=False)
        monkeypatch.setenv("AI_PROVIDER","auto")
        drafts.clear()
        traffic.clear()
        with TestClient(app,headers={"Authorization":"Bearer " + "1"*64}) as client:
            yield client
        engine.dispose()


def send(api,d,speaker,text):
    r = api.post(f"/api/conversations/{d['id']}/messages",json={"speaker":speaker,"text":text,"revision":d["revision"]})
    assert r.status_code==200,r.text
    return r.json()


def test_worker_cannot_set_employer_wage(api):
    draft = api.post("/api/conversations", json={"worker_language":"en", "employer_language":"hi"}).json()
    line = "The daily wage will be 900 rupees."
    draft = send(api, draft, "worker", line)
    assert draft["messages"][-1]["translated_text"]
    assert "daily_wage" not in draft["fields"] and "currency" not in draft["fields"]
    draft = send(api, draft, "worker", "Come at 8 AM, work until 5 PM, and your daily wage will be "+chr(0x20b9)+"800.")
    assert not draft["fields"]
    response = api.patch(f"/api/conversations/{draft['id']}/terms",json={"speaker":"worker","field":"start_time","value":"07:30","revision":draft["revision"]})
    assert response.status_code == 403
    draft = send(api, draft, "employer", line)
    assert draft["fields"]["daily_wage"] == 900


def ready(api):
    d = api.post("/api/conversations",json={}).json()
    for line in d["samples"]:
        d = send(api,d,**line)
        if len(d["messages"]) == 2:
            assert d["missing"] == ["payment_frequency"]
            assert "ಯಾವಾಗ" in d["question"]["kn"]
    assert not d["missing"]
    return d


def confirm(api,d,speaker,consent=True):
    return api.post(f"/api/conversations/{d['id']}/confirm",json={"revision":d["revision"],"response":"हाँ" if speaker=="worker" else "ಹೌದು","speaker":speaker,"consent":consent})


def save(api,d):
    return api.post("/api/agreements",json={"conversation_id":d["id"],"revision":d["revision"]})


def test_keyless(api):
    assert api.get("/api/config").json()["live"] is False
    assert api.post("/api/conversations",json={"mode":"live"}).status_code==503
    assert api.get("/api/health").json()["status"]=="ok"
    speech=api.post("/api/speak",json={"text":"ನಮಸ್ಕಾರ","language":"kn"})
    assert speech.status_code==200 and speech.content.startswith(b"RIFF")
    assert speech.headers["X-Speech-Engine"] == "piper-kn"


@pytest.mark.parametrize(("worker","employer"),[("en","kn"),("kn","en"),("en","hi"),("hi","en")])
def test_english_workflow(api,worker,employer):
    d=api.post("/api/conversations",json={"worker_language":worker,"employer_language":employer}).json()
    assert d["question"]["en"]=="What is the daily wage?"
    for line in d["samples"]:
        d=send(api,d,**line)
    assert "₹800" in d["summary"]["en"] and "Every Saturday" in d["summary"]["en"]
    for speaker in ["worker","employer"]:
        d=api.post(f"/api/conversations/{d['id']}/confirm",json={"speaker":speaker,"revision":d["revision"],"response":"yes","consent":True}).json()
    assert save(api,d).status_code==201


def test_demo_and_retention(api):
    d=ready(api)
    assert d["fields"]["daily_wage"]==800
    assert d["sources"]["daily_wage"]==d["messages"][1]["id"]
    with Session(db.engine) as session:
        assert session.scalar(select(func.count()).select_from(db.Message))==0
    assert "ಪ್ರತಿ ಶನಿವಾರ" in d["summary"]["kn"]


def test_revision_and_consent(api):
    d=ready(api)
    assert save(api,d).status_code==409
    d=confirm(api,d,"worker").json()
    assert d["confirmed"]=={"worker":True,"employer":False}
    d=confirm(api,d,"employer",False).json()
    assert save(api,d).status_code==409
    d=confirm(api,d,"employer").json()
    old=d
    d=send(api,d,"employer","The daily wage will be 900 rupees.")
    assert "daily_wage" in d["issues"] and d["fields"]["daily_wage"]==800
    assert confirm(api,old,"worker").status_code==409
    d=api.patch(f"/api/conversations/{d['id']}/terms",json={"speaker":"employer","field":"daily_wage","value":"900","revision":d["revision"]}).json()
    assert d["fields"]["daily_wage"]==900 and not any(d["confirmed"].values()) and not d["issues"]
    d=confirm(api,d,"worker").json()
    d=confirm(api,d,"employer").json()
    assert save(api,d).status_code==201
    assert save(api,d).json()["id"]==d["id"]
    drafts.clear()
    assert api.get("/api/agreements").json()[0]["fields"]["daily_wage"]==900
    other={"Authorization":"Bearer "+"2"*64}
    assert api.get("/api/agreements",headers=other).json()==[]
    assert api.delete("/api/agreements/"+d["id"],headers=other).status_code==404
    assert api.delete("/api/agreements/"+d["id"]).status_code==200
    assert api.get("/api/agreements").json()==[]


@pytest.mark.parametrize("reply", ["okk 1000", "1000"])
def test_employer_answers_wage_conflict(api, monkeypatch, reply):
    d = ready(api)
    async def new_offer(*args):
        return {"translation":"1000 per day", "fields":{"daily_wage":1000}, "localized":{}, "uncertain":[]}
    monkeypatch.setattr("app.main.interpret", new_offer)
    d = send(api, d, "employer", "1000 per day")
    assert d["fields"]["daily_wage"] == 800 and "daily_wage" in d["issues"]
    d = send(api, d, "employer", reply)
    assert d["fields"]["daily_wage"] == 1000 and "daily_wage" not in d["issues"]
    assert d["sources"]["daily_wage"] == d["messages"][-1]["id"]


@pytest.mark.parametrize(("key","value"),[("daily_wage","-1"),("daily_wage","NaN"),("start_time","25:10"),("end_time","09:70")])
def test_invalid(api,key,value):
    d=ready(api)
    r=api.patch(f"/api/conversations/{d['id']}/terms",json={"speaker":"employer","field":key,"value":value,"revision":d["revision"]})
    assert r.status_code==422
    assert api.get("/api/conversations/"+d["id"]).json()["revision"]==d["revision"]


def test_unsupported_and_private(api):
    d=ready(api)
    assert api.get("/api/conversations/"+d["id"],headers={"Authorization":"Bearer "+"2"*64}).status_code==404
    assert api.post(f"/api/conversations/{d['id']}/messages",json={"speaker":"worker","text":"invent terms","revision":d["revision"]}).status_code==422


def test_clarify_hindi_clock(api, monkeypatch):
    from app import providers
    monkeypatch.setenv("GROQ_API_KEY","test")
    async def uncertain(*args):
        return {"translation":"ಕೆಲಸ ಸಂಜೆ ಐದು ಗಂಟೆಗೆ ಮುಗಿಯುತ್ತದೆ.", "fields":{}, "localized":{}, "uncertain":["end_time"]}
    monkeypatch.setattr(providers,"_live",uncertain)
    d=api.post("/api/conversations",json={"mode":"live","worker_language":"kn","employer_language":"hi"}).json()
    d=send(api,d,"employer","5:00 तक काम होगा")
    assert "end_time" not in d["fields"] and "शाम" in d["question"]["hi"]
    d=send(api,d,"employer","काम शाम 5 बजे खत्म होगा।")
    assert d["fields"]["end_time"]=="17:00" and not d["issues"]


def test_partially_specified_shift_and_short_reply(api, monkeypatch):
    monkeypatch.setenv("AI_PROVIDER","groq")
    monkeypatch.setenv("GROQ_API_KEY","test")
    d=api.post("/api/conversations",json={"mode":"live","worker_language":"kn","employer_language":"hi"}).json()
    d=send(api,d,"employer","काम सुबह 8:00 से लेकर 5:00 तक होगा")
    assert d["fields"]=={"start_time":"08:00"} and "शाम" in d["question"]["hi"]
    d=send(api,d,"employer","शाम 5 बजे")
    assert d["fields"]["end_time"]=="17:00" and not d["issues"]


def test_employer_confirms_prior_wage(api, monkeypatch):
    import app.main as main
    async def interpret(*args):
        return {"translation":"यह एक दिन की मज़दूरी है।","fields":{},"uncertain":["daily_wage"],"localized":{}}
    monkeypatch.setattr(main,"interpret",interpret)
    d=api.post("/api/conversations",json={}).json()
    d=send(api,d,"employer","ಕೆಲಸಕ್ಕೆ 2000 ರೂಪಾಯಿ ಆಗಬಹುದು")
    d=send(api,d,"worker","और कब काम करना होगा")
    d=send(api,d,"employer","ಇದು ಒಂದು ದಿನದ ಕೂಲಿ (ಸಂಬಳ). ಕೆಲಸ ಪೂರ್ತಿ ಮುಗಿಯಲು ಎಷ್ಟು ದಿನ ಬೇಕಾಗುತ್ತದೋ, ಅಷ್ಟು ದಿನದ ಹಣ ಕೊಡಬೇಕಾಗುತ್ತದೆ")
    assert d["fields"]=={"daily_wage":2000,"currency":"INR"}
    assert "daily_wage" not in d["issues"] and not any(d["confirmed"].values())


def test_wage_reply_needs_one_clear_offer():
    from app.wage import clarified_amount
    offer={"speaker":"employer","original_text":"ಕೆಲಸಕ್ಕೆ 2000 ರೂಪಾಯಿ ಆಗಬಹುದು"}
    assert clarified_amount([offer],"ಹೌದು") is None
    assert clarified_amount([offer,{**offer,"original_text":"ಕೆಲಸಕ್ಕೆ 900 ರೂಪಾಯಿ"}],"ಇದು ಒಂದು ದಿನದ ಕೂಲಿ.") is None
