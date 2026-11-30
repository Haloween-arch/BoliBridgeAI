from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session
from . import database as store


class TaskChoice(BaseModel):
    agreement_id: str
    kind: Literal["payment","work"]


class Completion(BaseModel):
    status: Literal["open","completed"]


def suggestions(record):
    fields = record["fields"]
    today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    items = []
    if fields.get("payment_frequency") == "Every Saturday":
        when = today + timedelta(days=(5 - today.weekday()) % 7)
        items.append({"kind":"payment","title":"Payment due on Saturday","due_date":when.isoformat()})
    if fields.get("assigned_tasks"):
        items.append({"kind":"work","title":str(fields["assigned_tasks"]),"due_date":None})
    return [{**x,"agreement_id":record["id"]} for x in items]


def serialize(row):
    return {k:getattr(row,k) for k in ("id","agreement_id","title","due_date","status","created_at")}


def task_routes(owner):
    router=APIRouter(prefix="/api/tasks")

    @router.get("")
    def listing(who=Depends(owner)):
        with Session(store.engine) as db:
            tasks=[serialize(t) for t in db.scalars(select(store.Task).where(store.Task.session_id==who).order_by(store.Task.created_at.desc()))]
            records=db.scalars(select(store.Agreement).where(store.Agreement.session_id==who))
            options=[x for r in records for x in suggestions(r.data) if not any(t["agreement_id"]==x["agreement_id"] and t["title"]==x["title"] and t["due_date"]==x["due_date"] for t in tasks)]
            return {"tasks":tasks,"suggestions":options}

    @router.post("",status_code=201)
    async def add(choice:TaskChoice,who=Depends(owner)):
        with Session(store.engine) as db, db.begin():
            record=store.owned(db,store.Agreement,choice.agreement_id,who)
            option=next((s for s in suggestions(record.data) if s["kind"]==choice.kind),None)
            if not option:
                raise HTTPException(422,"No matching confirmed information.")
            existing=db.scalar(select(store.Task).where(store.Task.agreement_id==record.id,store.Task.title==option["title"],store.Task.due_date==option["due_date"]))
            if existing:
                return serialize(existing)
            row=store.Task(session_id=who,agreement_id=record.id,title=option["title"],due_date=option["due_date"])
            db.add(row)
            db.flush()
            return serialize(row)

    @router.patch("/{key}")
    async def change(key:str,data:Completion,who=Depends(owner)):
        with Session(store.engine) as db,db.begin():
            row=store.owned(db,store.Task,key,who)
            row.status=data.status
            return serialize(row)

    @router.delete("/{key}")
    async def remove(key:str,who=Depends(owner)):
        with Session(store.engine) as db,db.begin():
            db.delete(store.owned(db,store.Task,key,who))
        return {"deleted":True}
    return router
