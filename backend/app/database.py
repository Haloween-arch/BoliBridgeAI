import os
from datetime import datetime, timezone
from uuid import uuid4
from sqlalchemy import JSON, Column, ForeignKey, String, create_engine, delete, select
from sqlalchemy.orm import DeclarativeBase, Session

url = os.getenv("DATABASE_URL") or "sqlite:///./bolibridge.db"
for prefix in ("postgres://", "postgresql://"):
    if url.startswith(prefix):
        url = url.replace(prefix, "postgresql+psycopg://", 1)
engine = create_engine(url, pool_pre_ping=True, connect_args={"check_same_thread": False} if url.startswith("sqlite") else {})


class Base(DeclarativeBase):
    pass


class Conversation(Base):
    __tablename__ = "conversations"
    id = Column(String, primary_key=True)
    session_id = Column(String, nullable=False, index=True)
    setup = Column(JSON, nullable=False)
    created_at = Column(String, nullable=False)


class Message(Base):
    __tablename__ = "messages"
    id = Column(String, primary_key=True)
    conversation_id = Column(String, ForeignKey("conversations.id"), nullable=False)
    turn = Column(JSON, nullable=False)


class Agreement(Base):
    __tablename__ = "agreements"
    id = Column(String, ForeignKey("conversations.id"), primary_key=True)
    session_id = Column(String, index=True, nullable=False)
    data = Column(JSON, nullable=False)
    created_at = Column(String, nullable=False)


class Task(Base):
    __tablename__ = "tasks"
    id = Column(String, primary_key=True, default=lambda: uuid4().hex)
    session_id = Column(String, index=True, nullable=False)
    agreement_id = Column(String, ForeignKey("agreements.id"), nullable=False)
    title = Column(String, nullable=False)
    due_date = Column(String)
    status = Column(String, nullable=False, default="open")
    created_at = Column(String, default=lambda: datetime.now(timezone.utc).isoformat())


def owned(db, model, key, owner):
    from fastapi import HTTPException
    row = db.scalar(select(model).where(model.id == key, model.session_id == owner))
    if row is None:
        raise HTTPException(404, "Record unavailable in this session.")
    return row


def persist(draft, data, owner):
    with Session(engine) as db, db.begin():
        db.add(Conversation(id=draft.id, session_id=owner, created_at=draft.created_at,
                            setup=draft.model_dump(include={"worker_language","employer_language","workplace_category","mode"})))
        db.flush()
        for turn in draft.messages:
            db.add(Message(id=turn["id"], conversation_id=draft.id, turn=turn))
        record = {key: data[key] for key in ("id","revision","fields","localized","sources","confirmed","consent","summary","workplace_category","mode","worker_language","employer_language")}
        record["created_at"] = datetime.now(timezone.utc).isoformat()
        db.add(Agreement(id=draft.id, session_id=owner, data=record, created_at=record["created_at"]))
    return record


def erase(db, key, owner):
    record = owned(db, Agreement, key, owner)
    db.execute(delete(Task).where(Task.agreement_id == key))
    db.execute(delete(Message).where(Message.conversation_id == key))
    db.delete(record)
    db.flush()
    db.delete(owned(db, Conversation, key, owner))
