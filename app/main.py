"""
학원 단어시험 관리

로컬 실행: uvicorn app.main:app --reload
화면:      http://127.0.0.1:8000/dashboard
API 문서:  http://127.0.0.1:8000/docs
"""
import os
from collections import defaultdict
from datetime import date
from pathlib import Path
from typing import Optional
from urllib.parse import quote

from fastapi import APIRouter, Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func
from sqlalchemy.orm import Session

from . import auth, demo, excel, models, printing, schemas
from .database import DEMO_MODE, Base, SessionLocal, engine, get_db
from .scheduling import attends_on, next_attend_date, session_for, today_kst

STATIC = Path(__file__).parent / "static"
MAX_UPLOAD = 10 * 1024 * 1024
SETUP_CODE = os.environ.get("SETUP_CODE", "")
ON_RENDER = bool(os.environ.get("RENDER"))

Base.metadata.create_all(bind=engine)
with SessionLocal() as _db:
    if DEMO_MODE:
        demo.ensure_seeded(_db)
    else:
        auth.upgrade_plaintext_passwords(_db)

app = FastAPI(title="학원 단어시험 관리 API")
public = APIRouter(prefix="/api")
# 이 라우터에 붙는 모든 주소는 로그인해야 쓸 수 있습니다.
api = APIRouter(prefix="/api", dependencies=[Depends(auth.require_teacher)])


def not_in_demo():
    if DEMO_MODE:
        raise HTTPException(403, "데모에서는 쓸 수 없는 기능이에요.")


def get_or_404(db: Session, model, id_: int, label: str):
    row = db.get(model, id_)
    if not row:
        raise HTTPException(404, f"{label} 찾을 수 없어요.")
    return row


async def read_upload(file: UploadFile) -> bytes:
    content = await file.read(MAX_UPLOAD + 1)
    if len(content) > MAX_UPLOAD:
        raise HTTPException(413, "파일은 10MB까지 올릴 수 있어요.")
    if not content:
        raise HTTPException(422, "빈 파일이에요.")
    return content


# ------------------------------ 화면 ------------------------------
@app.get("/", include_in_schema=False)
def home():
    return RedirectResponse("/dashboard")


@app.get("/dashboard", include_in_schema=False)
def dashboard():
    return FileResponse(STATIC / "index.html", headers={"Cache-Control": "no-cache"})


# ------------------------------ 로그인 ------------------------------
def teacher_out(t: models.Teacher) -> dict:
    return {"id": t.id, "name": t.name, "username": t.username}


@public.get("/me")
def me(teacher=Depends(auth.current_teacher_or_none), db: Session = Depends(get_db)):
    return {
        "user": teacher_out(teacher) if teacher else None,
        "demo": DEMO_MODE,
        "needs_setup": db.query(models.Teacher).count() == 0,
        "setup_code_required": bool(SETUP_CODE) or ON_RENDER,
    }


@public.post("/setup")
def setup(body: schemas.Setup, request: Request, response: Response, db: Session = Depends(get_db)):
    """첫 선생님 계정. 인터넷에 공개된 서버에서는 남이 먼저 만들지 못하게 설정 코드를 요구합니다."""
    if db.query(models.Teacher).count():
        raise HTTPException(409, "이미 계정이 있어요. 로그인해주세요.")
    if ON_RENDER and not SETUP_CODE:
        raise HTTPException(403, "서버 환경변수 SETUP_CODE를 먼저 설정해주세요.")
    if SETUP_CODE and not auth.hmac.compare_digest(body.setup_code.encode(), SETUP_CODE.encode()):
        raise HTTPException(403, "설정 코드가 맞지 않아요.")
    teacher = models.Teacher(name=body.name, username=body.username, password_hash=auth.hash_password(body.password))
    db.add(teacher)
    db.commit()
    auth.start_session(db, teacher, request, response)
    return teacher_out(teacher)


@public.post("/login")
def login(body: schemas.Login, request: Request, response: Response, db: Session = Depends(get_db)):
    teacher = auth.authenticate(db, body.username.strip(), body.password)
    auth.start_session(db, teacher, request, response)
    return teacher_out(teacher)


@public.post("/demo-login")
def demo_login(request: Request, response: Response, db: Session = Depends(get_db)):
    if not DEMO_MODE:
        raise HTTPException(404, "데모 모드가 아니에요.")
    demo.ensure_seeded(db)
    teacher = db.query(models.Teacher).filter(models.Teacher.username == "demo").one()
    auth.start_session(db, teacher, request, response)
    return teacher_out(teacher)


@public.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    auth.end_session(db, request, response)
    return {"ok": True}


# ------------------------------ 선생님 ------------------------------
@api.post("/teachers", dependencies=[Depends(not_in_demo)])
def create_teacher(body: schemas.TeacherCreate, db: Session = Depends(get_db)):
    if db.query(models.Teacher).filter(models.Teacher.username == body.username).first():
        raise HTTPException(409, "이미 사용 중인 아이디예요.")
    teacher = models.Teacher(name=body.name, username=body.username, password_hash=auth.hash_password(body.password))
    db.add(teacher)
    db.commit()
    return teacher_out(teacher)


@api.delete("/teachers/{teacher_id}", dependencies=[Depends(not_in_demo)])
def delete_teacher(teacher_id: int, user=Depends(auth.require_teacher), db: Session = Depends(get_db)):
    teacher = get_or_404(db, models.Teacher, teacher_id, "선생님을")
    if teacher.id == user.id:
        raise HTTPException(409, "지금 로그인한 계정은 삭제할 수 없어요.")
    db.query(models.Student).filter(models.Student.teacher_id == teacher_id).update({"teacher_id": None})
    db.query(models.LoginSession).filter(models.LoginSession.teacher_id == teacher_id).delete()
    db.delete(teacher)
    db.commit()
    return {"ok": True}


@api.post("/password", dependencies=[Depends(not_in_demo)])
def change_password(body: schemas.PasswordChange, request: Request, response: Response,
                    user=Depends(auth.require_teacher), db: Session = Depends(get_db)):
    if not auth.verify_password(body.current_password, user.password_hash):
        raise HTTPException(403, "현재 비밀번호가 맞지 않아요.")
    user.password_hash = auth.hash_password(body.new_password)
    # 다른 기기의 로그인은 모두 풀고, 지금 기기만 다시 로그인시킵니다.
    db.query(models.LoginSession).filter(models.LoginSession.teacher_id == user.id).delete()
    db.commit()
    auth.start_session(db, user, request, response)
    return {"ok": True}


# ------------------------------ 목록 ------------------------------
def open_retests(db: Session, student_ids=None) -> list[models.ExamRecord]:
    """불합격했고 아직 재시험 기록이 없는 시험."""
    retaken = db.query(models.ExamRecord.original_exam_id).filter(models.ExamRecord.original_exam_id.isnot(None))
    query = db.query(models.ExamRecord).filter(
        models.ExamRecord.passed.is_(False), models.ExamRecord.id.notin_(retaken))
    if student_ids is not None:
        query = query.filter(models.ExamRecord.student_id.in_(student_ids))
    return query.order_by(models.ExamRecord.exam_date, models.ExamRecord.start_day).all()


def exam_out(r: models.ExamRecord) -> dict:
    return {
        "id": r.id, "student_id": r.student_id, "book_id": r.book_id, "round": r.round_number,
        "start_day": r.start_day, "end_day": r.end_day, "exam_date": r.exam_date, "score": r.score,
        "total": r.total_questions, "passed": r.passed, "is_retest": bool(r.is_retest),
        "original_exam_id": r.original_exam_id, "exam_type": r.exam_type,
    }


STUDENT_FIELDS = ("id", "name", "class_name", "attend_days", "is_active", "teacher_id", "current_book_id",
                  "plan_days_per_test", "plan_start_day", "plan_start_round", "plan_start_date")


@api.get("/bootstrap")
def bootstrap(db: Session = Depends(get_db)):
    """화면에 필요한 기본 목록을 한 번에 돌려줍니다."""
    word_counts = dict(db.query(models.Word.book_id, func.count()).group_by(models.Word.book_id).all())
    progress = {}
    for sid, bid, rnd, last in db.query(
        models.ExamRecord.student_id, models.ExamRecord.book_id, models.ExamRecord.round_number,
        func.max(models.ExamRecord.end_day),
    ).group_by(models.ExamRecord.student_id, models.ExamRecord.book_id, models.ExamRecord.round_number):
        progress[(sid, bid)] = max(progress.get((sid, bid), (0, 0)), (rnd, last))
    retests = defaultdict(int)
    for r in open_retests(db):
        retests[r.student_id] += 1

    students = []
    for s in db.query(models.Student).order_by(models.Student.class_name, models.Student.name):
        row = {f: getattr(s, f) for f in STUDENT_FIELDS}
        rnd, last = progress.get((s.id, s.current_book_id), (None, None))
        students.append(row | {"last_round": rnd, "last_day": last, "open_retests": retests[s.id]})
    return {
        "today": today_kst(),
        "teachers": [teacher_out(t) for t in db.query(models.Teacher).order_by(models.Teacher.name)],
        "books": [{"id": b.id, "name": b.name, "publisher": b.publisher, "total_days": b.total_days,
                   "pass_cutoff": b.pass_cutoff, "words": word_counts.get(b.id, 0)}
                  for b in db.query(models.Book).order_by(models.Book.name)],
        "files": [{"id": f.id, "book_id": f.book_id, "start_day": f.start_day, "end_day": f.end_day,
                   "version": f.version_label} for f in db.query(models.FinalReviewFile)
                  .order_by(models.FinalReviewFile.book_id, models.FinalReviewFile.start_day)],
        "students": students,
    }


# ------------------------------ 오늘 ------------------------------
def day_plan(db: Session, day: date) -> list[dict]:
    """day에 등원하는 학생별 출석·시험 범위·볼 재시험·이미 입력한 점수."""
    students = [s for s in db.query(models.Student).filter(models.Student.is_active.is_(True))
                .order_by(models.Student.class_name, models.Student.name) if attends_on(s.attend_days, day)]
    ids = [s.id for s in students]
    absences = defaultdict(set)
    for sid, d in db.query(models.Attendance.student_id, models.Attendance.date).filter(
            models.Attendance.student_id.in_(ids)):
        absences[sid].add(d)
    totals = dict(db.query(models.Book.id, models.Book.total_days).all())
    files = {(f.book_id, f.start_day, f.end_day): f.id for f in db.query(models.FinalReviewFile)}
    recorded, retests = defaultdict(list), defaultdict(list)
    for r in db.query(models.ExamRecord).filter(
            models.ExamRecord.student_id.in_(ids), models.ExamRecord.exam_date == day).order_by(models.ExamRecord.start_day):
        recorded[r.student_id].append(exam_out(r))
    for r in open_retests(db, ids):
        if r.exam_date < day:
            retests[r.student_id].append(r)

    rows = []
    for s in students:
        absent = absences[s.id]
        session = session_for(s, day, totals.get(s.current_book_id), absent)
        file_id = None
        if session and session["type"] == "final_review":
            file_id = files.get((s.current_book_id, session["start_day"], session["end_day"]))
        rows.append({
            "student_id": s.id, "present": day not in absent, "session": session, "final_file_id": file_id,
            "recorded": recorded[s.id],
            "retests": [exam_out(r) | {
                # 원래 재시험 보기로 한 등원일이 지났으면 밀린 것
                "overdue": (next_attend_date(r.exam_date, s.attend_days) or day) < day,
            } for r in retests[s.id]],
        })
    return rows


@api.get("/day")
def get_day(on: Optional[date] = None, db: Session = Depends(get_db)):
    day = on or today_kst()
    return {"date": day, "rows": day_plan(db, day)}


@api.post("/attendance")
def set_attendance(body: schemas.AttendanceSet, db: Session = Depends(get_db)):
    get_or_404(db, models.Student, body.student_id, "학생을")
    db.query(models.Attendance).filter(
        models.Attendance.student_id == body.student_id, models.Attendance.date == body.date).delete()
    if not body.present:
        db.add(models.Attendance(student_id=body.student_id, date=body.date))
    db.commit()
    return {"ok": True}


# ------------------------------ 학생 ------------------------------
def check_refs(db: Session, body: schemas.StudentFields):
    if body.teacher_id:
        get_or_404(db, models.Teacher, body.teacher_id, "선생님을")
    if body.current_book_id:
        get_or_404(db, models.Book, body.current_book_id, "단어책을")


@api.post("/students")
def create_students(body: schemas.StudentsCreate, db: Session = Depends(get_db)):
    check_refs(db, body)
    shared = body.model_dump(exclude={"names"})
    students = [models.Student(name=name, is_active=True, **shared) for name in body.names]
    db.add_all(students)
    db.commit()
    return {"ids": [s.id for s in students]}


@api.patch("/students/{student_id}")
def update_student(student_id: int, body: schemas.StudentUpdate, db: Session = Depends(get_db)):
    student = get_or_404(db, models.Student, student_id, "학생을")
    check_refs(db, body)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(student, field, value)
    db.commit()
    return {"ok": True}


@api.delete("/students/{student_id}")
def delete_student(student_id: int, db: Session = Depends(get_db)):
    student = get_or_404(db, models.Student, student_id, "학생을")
    exams = db.query(models.ExamRecord).filter(models.ExamRecord.student_id == student_id)
    exams.update({"original_exam_id": None})
    exams.delete()
    db.query(models.Attendance).filter(models.Attendance.student_id == student_id).delete()
    db.delete(student)
    db.commit()
    return {"ok": True}


# ------------------------------ 단어책 ------------------------------
@api.post("/books")
def create_book(body: schemas.BookIn, db: Session = Depends(get_db)):
    if db.query(models.Book).filter(models.Book.name == body.name).first():
        raise HTTPException(409, "같은 이름의 단어책이 있어요.")
    book = models.Book(**body.model_dump())
    db.add(book)
    db.commit()
    return {"id": book.id}


@api.put("/books/{book_id}")
def update_book(book_id: int, body: schemas.BookIn, db: Session = Depends(get_db)):
    book = get_or_404(db, models.Book, book_id, "단어책을")
    for field, value in body.model_dump().items():
        setattr(book, field, value)
    db.commit()
    return {"ok": True}


@api.delete("/books/{book_id}")
def delete_book(book_id: int, db: Session = Depends(get_db)):
    book = get_or_404(db, models.Book, book_id, "단어책을")
    if db.query(models.Student).filter(models.Student.current_book_id == book_id).first():
        raise HTTPException(409, "이 책을 쓰는 학생이 있어요. 학생의 단어책을 먼저 바꿔주세요.")
    if db.query(models.ExamRecord).filter(models.ExamRecord.book_id == book_id).first():
        raise HTTPException(409, "이 책으로 본 시험 기록이 있어 삭제할 수 없어요.")
    for f in db.query(models.FinalReviewFile).filter(models.FinalReviewFile.book_id == book_id).all():
        remove_file(db, f)
    db.query(models.Word).filter(models.Word.book_id == book_id).delete()
    db.delete(book)
    db.commit()
    return {"ok": True}


@api.get("/words/template")
def word_template():
    return Response(
        excel.template(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename*=UTF-8''" + quote("단어 양식.xlsx")})


@api.get("/words")
def list_words(book_id: int, start_day: int, end_day: int, round_number: int = 1, db: Session = Depends(get_db)):
    rows = db.query(models.Word).filter(
        models.Word.book_id == book_id, models.Word.round_number == round_number,
        models.Word.day_number.between(start_day, end_day)).order_by(models.Word.day_number, models.Word.id)
    return [{"id": w.id, "day": w.day_number, "word": w.word} for w in rows]


@api.post("/books/{book_id}/words", dependencies=[Depends(not_in_demo)])
async def upload_words(book_id: int, sheet_name: str = Form(""), file: UploadFile = File(...),
                       db: Session = Depends(get_db)):
    book = get_or_404(db, models.Book, book_id, "단어책을")
    try:
        parsed = excel.parse_words(await read_upload(file), sheet_name.strip() or None)
    except excel.ExcelError as e:
        raise HTTPException(422, str(e))
    existing = {(w.day_number, w.round_number, w.word)
                for w in db.query(models.Word).filter(models.Word.book_id == book_id)}
    new = [w for w in parsed["words"] if w not in existing]
    db.add_all(models.Word(book_id=book_id, day_number=d, round_number=r, word=w) for d, r, w in new)
    last_day = max(d for d, _, _ in parsed["words"])
    book.total_days = max(book.total_days or 0, last_day)
    if parsed["cutoff"] is not None:
        book.pass_cutoff = parsed["cutoff"]
    db.commit()
    return {"sheet": parsed["sheet"], "added": len(new), "skipped": len(parsed["words"]) - len(new),
            "last_day": last_day, "cutoff": parsed["cutoff"]}


# ------------------------------ 최종시험지 파일 ------------------------------
@api.post("/files", dependencies=[Depends(not_in_demo)])
async def upload_file(book_id: int = Form(...), start_day: int = Form(..., ge=1), end_day: int = Form(..., ge=1),
                      version: str = Form("A"), file: UploadFile = File(...), db: Session = Depends(get_db)):
    get_or_404(db, models.Book, book_id, "단어책을")
    if end_day < start_day:
        raise HTTPException(422, "끝 Day가 시작 Day보다 빨라요.")
    content = await read_upload(file)
    record = models.FinalReviewFile(book_id=book_id, start_day=start_day, end_day=end_day,
                                    version_label=version.strip() or "A", file_path=file.filename or "file")
    db.add(record)
    db.flush()
    db.add(models.FinalReviewBlob(file_id=record.id, content=content))
    db.commit()
    return {"id": record.id}


@api.get("/files/{file_id}")
def download_file(file_id: int, db: Session = Depends(get_db)):
    record = get_or_404(db, models.FinalReviewFile, file_id, "파일을")
    blob = get_or_404(db, models.FinalReviewBlob, file_id, "저장된 파일 내용을")
    name = f"{record.book.name} {record.start_day}~{record.end_day} {record.version_label}{Path(record.file_path).suffix}"
    return Response(blob.content, media_type="application/octet-stream", headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote(name, safe='')}",
        "X-Content-Type-Options": "nosniff"})


def remove_file(db: Session, record: models.FinalReviewFile):
    db.query(models.ExamRecord).filter(models.ExamRecord.used_file_id == record.id).update({"used_file_id": None})
    db.query(models.FinalReviewBlob).filter(models.FinalReviewBlob.file_id == record.id).delete()
    db.delete(record)


@api.delete("/files/{file_id}", dependencies=[Depends(not_in_demo)])
def delete_file(file_id: int, db: Session = Depends(get_db)):
    remove_file(db, get_or_404(db, models.FinalReviewFile, file_id, "파일을"))
    db.commit()
    return {"ok": True}


# ------------------------------ 시험 기록 ------------------------------
@api.get("/exams")
def list_exams(student_id: Optional[int] = None, start: Optional[date] = None, end: Optional[date] = None,
               db: Session = Depends(get_db)):
    query = db.query(models.ExamRecord)
    if student_id is not None:
        query = query.filter(models.ExamRecord.student_id == student_id)
    if start:
        query = query.filter(models.ExamRecord.exam_date >= start)
    if end:
        query = query.filter(models.ExamRecord.exam_date <= end)
    return [exam_out(r) for r in query.order_by(
        models.ExamRecord.exam_date.desc(), models.ExamRecord.student_id, models.ExamRecord.start_day).limit(5000)]


@api.post("/exams")
def save_exams(body: schemas.ExamsSave, db: Session = Depends(get_db)):
    """여러 시험을 한 번에 저장. 같은 날 같은 시험을 다시 저장하면 새로 쌓지 않고 고칩니다."""
    student = get_or_404(db, models.Student, body.student_id, "학생을")
    for e in body.exams:
        query = db.query(models.ExamRecord).filter(models.ExamRecord.student_id == student.id)
        if e.original_exam_id:
            original = query.filter(models.ExamRecord.id == e.original_exam_id).first()
            if not original:
                raise HTTPException(404, "재시험의 원래 시험을 찾을 수 없어요.")
            if body.exam_date < original.exam_date:
                raise HTTPException(422, "재시험 날짜가 원래 시험보다 빨라요.")
            key = dict(book_id=original.book_id, round_number=original.round_number, start_day=original.start_day,
                       end_day=original.end_day, exam_type=original.exam_type,
                       original_exam_id=original.id, is_retest=True)
            record = query.filter(models.ExamRecord.original_exam_id == original.id).first()
        else:
            if not student.current_book_id:
                raise HTTPException(422, "이 학생은 배정된 단어책이 없어요.")
            key = dict(book_id=student.current_book_id, round_number=e.round_number, start_day=e.start_day,
                       end_day=e.end_day, exam_type=e.exam_type, original_exam_id=None, is_retest=False)
            record = query.filter_by(**key, exam_date=body.exam_date).first()
        if not record:
            record = models.ExamRecord(student_id=student.id, **key)
            db.add(record)
        record.exam_date = body.exam_date
        record.total_questions = e.total_questions
        record.score = e.total_questions - e.wrong
        record.passed = e.passed
        db.flush()
    db.commit()
    return {"saved": len(body.exams)}


@api.delete("/exams/{exam_id}")
def delete_exam(exam_id: int, db: Session = Depends(get_db)):
    record = get_or_404(db, models.ExamRecord, exam_id, "시험 기록을")
    db.query(models.ExamRecord).filter(models.ExamRecord.original_exam_id == exam_id).update({"original_exam_id": None})
    db.delete(record)
    db.commit()
    return {"ok": True}


# ------------------------------ 인쇄 ------------------------------
@api.get("/print", response_class=HTMLResponse)
def print_sheets(kind: str = "retest", on: Optional[date] = None, class_name: Optional[str] = None,
                 student_id: Optional[int] = None, db: Session = Depends(get_db)):
    """
    kind=test   : on 날짜의 정규 시험지
    kind=retest : on 날짜에 볼 재시험지. student_id만 주면 날짜와 상관없이 남은 재시험 전부
    """
    if kind not in {"test", "retest"}:
        raise HTTPException(422, "kind는 test 또는 retest예요.")
    day = on or today_kst()
    students = {s.id: s for s in db.query(models.Student)}
    books = {b.id: b for b in db.query(models.Book)}
    jobs, notes = [], []  # jobs: (학생, [(책, 회독, 시작, 끝, 제목)])

    if kind == "retest" and student_id and not on:
        jobs.append((get_or_404(db, models.Student, student_id, "학생을"),
                     [exam_out(r) for r in open_retests(db, [student_id])]))
    else:
        for row in day_plan(db, day):
            s = students[row["student_id"]]
            if not row["present"] or (student_id and s.id != student_id) or (class_name and s.class_name != class_name):
                continue
            if kind == "retest":
                jobs.append((s, row["retests"]))
            elif row["session"]:
                if row["final_file_id"]:
                    notes.append(f"{s.name}: 최종복습은 올려둔 시험지 파일로 인쇄하세요.")
                else:
                    jobs.append((s, [row["session"] | {"book_id": s.current_book_id}]))

    sheets = []
    for s, exams in jobs:
        sections = []
        for e in exams:
            book = books.get(e["book_id"])
            words = [w for (w,) in db.query(models.Word.word).filter(
                models.Word.book_id == e["book_id"], models.Word.round_number == e["round"],
                models.Word.day_number.between(e["start_day"], e["end_day"]),
            ).order_by(models.Word.day_number, models.Word.id)]
            days = f"Day {e['start_day']}" + (f"~{e['end_day']}" if e["end_day"] != e["start_day"] else "")
            title = f"{book.name if book else '단어책 없음'} · {e['round']}회독 {days}"
            if words:
                sections.append({"title": f"{title} ({len(words)}개)", "words": words})
            else:
                notes.append(f"{s.name}: {title} 단어가 등록되지 않아 빠졌어요.")
        if sections:
            label = "재시험" if kind == "retest" else "단어시험"
            sheets.append({"name": s.name, "class_name": s.class_name, "sections": sections,
                           "meta": f"{label} · {day.isoformat()} · 점수        /        "})
    if not sheets:
        notes.append("인쇄할 시험지가 없어요.")
    title = ("재시험지" if kind == "retest" else "시험지") + (f" · {class_name}" if class_name else "")
    return HTMLResponse(printing.render(title, sheets, notes))


app.include_router(public)
app.include_router(api)
app.mount("/static", StaticFiles(directory=STATIC), name="static")
