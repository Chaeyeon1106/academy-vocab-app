import os
import tempfile
from datetime import date, timedelta
from types import SimpleNamespace

os.environ.setdefault("DATABASE_URL", "sqlite:///" + os.path.join(tempfile.mkdtemp(), "test.db"))

import pytest
from fastapi.testclient import TestClient

from app import auth, excel, models
from app.database import Base, SessionLocal, engine
from app.main import app
from app.scheduling import iter_sessions, session_for

MON = date(2026, 12, 21)


@pytest.fixture
def anon():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    auth._failures.clear()
    return TestClient(app)


@pytest.fixture
def client(anon):
    r = anon.post("/api/setup", json={"name": "원장", "username": "admin", "password": "password1"})
    assert r.status_code == 200
    return anon


@pytest.fixture
def student(client):
    book = client.post("/api/books", json={"name": "보카"}).json()["id"]
    r = client.post(f"/api/books/{book}/words", files={"file": ("w.xlsx", excel.template())})
    assert r.json() == {"sheet": "학원용", "added": 10, "skipped": 0, "last_day": 2, "cutoff": 3}
    return client.post("/api/students", json={
        "names": ["<b>하늘</b>"], "class_name": "A/반", "attend_days": "수월", "current_book_id": book,
        "plan_days_per_test": 1, "plan_start_date": MON.isoformat()}).json()["ids"][0]


def save(client, sid, day, **kw):
    exam = {"start_day": 1, "end_day": 1, "total_questions": 5, "wrong": 4, "passed": False} | kw
    return client.post("/api/exams", json={"student_id": sid, "exam_date": day.isoformat(), "exams": [exam]})


def row(client, day):
    return client.get("/api/day", params={"on": day.isoformat()}).json()["rows"]


def take(n, *args):
    it = iter_sessions(*args)
    return [next(it) for _ in range(n)]


def test_schedule_inserts_review_every_ten_days():
    assert take(4, 5) == [("regular", 1, 5, 1), ("regular", 6, 10, 1), ("final_review", 1, 10, 1), ("regular", 11, 15, 1)]


def test_schedule_wraps_without_skipping_days():
    assert take(6, 4, 9, 1, 12) == [
        ("regular", 9, 12, 1), ("final_review", 1, 10, 1), ("final_review", 11, 12, 1),
        ("regular", 1, 4, 2), ("regular", 5, 8, 2), ("regular", 9, 12, 2)]


def test_absence_pushes_schedule_back():
    s = SimpleNamespace(plan_days_per_test=5, plan_start_date=MON, attend_days="월수", plan_start_day=1, plan_start_round=1)
    wed = MON + timedelta(days=2)
    assert session_for(s, wed)["start_day"] == 6
    assert session_for(s, wed, absent={MON})["start_day"] == 1
    assert session_for(s, wed, absent={wed}) is None
    assert session_for(s, MON + timedelta(days=1)) is None


def test_everything_requires_login(anon):
    open_paths = {"/api/me", "/api/setup", "/api/login", "/api/logout", "/api/demo-login"}
    checked = 0
    for route in app.routes:
        path = getattr(route, "path", "")
        if path.startswith("/api") and path not in open_paths:
            for method in route.methods:
                assert anon.request(method, path.replace("{", "").replace("}", "")).status_code == 401, path
                checked += 1
    assert checked > 15


def test_setup_only_once_and_password_hashed(client):
    assert client.post("/api/setup", json={"name": "x", "username": "x", "password": "password1"}).status_code == 409
    with SessionLocal() as db:
        assert db.query(models.Teacher).one().password_hash.startswith("scrypt$")


def test_login_logout_and_lockout(client):
    client.post("/api/logout")
    assert client.get("/api/bootstrap").status_code == 401
    for _ in range(5):
        assert client.post("/api/login", json={"username": "admin", "password": "no"}).status_code == 401
    assert client.post("/api/login", json={"username": "admin", "password": "password1"}).status_code == 429
    auth._failures.clear()
    assert client.post("/api/login", json={"username": "admin", "password": "password1"}).status_code == 200
    assert client.get("/api/bootstrap").status_code == 200


def test_plaintext_passwords_are_upgraded(anon):
    with SessionLocal() as db:
        db.add(models.Teacher(name="옛", username="old", password_hash="1234"))
        db.commit()
        auth.upgrade_plaintext_passwords(db)
    assert anon.post("/api/login", json={"username": "old", "password": "1234"}).status_code == 200


def test_retest_flow(client, student):
    wed = MON + timedelta(days=2)
    assert save(client, student, MON).status_code == 200
    assert save(client, student, MON).status_code == 200  # 다시 저장해도 쌓이지 않음
    assert len(client.get("/api/exams").json()) == 1
    assert row(client, MON)[0]["retests"] == []  # 시험 본 당일에는 재시험 아님
    original, = row(client, wed)[0]["retests"]
    assert original["overdue"] is False
    assert row(client, MON + timedelta(days=7))[0]["retests"][0]["overdue"] is True
    save(client, student, wed, original_exam_id=original["id"])  # 재시험도 불합격 → 다시 재시험
    second, = row(client, MON + timedelta(days=7))[0]["retests"]
    assert second["id"] != original["id"]
    save(client, student, MON + timedelta(days=7), original_exam_id=second["id"], wrong=0, passed=True)
    assert row(client, MON + timedelta(days=9))[0]["retests"] == []


def test_attendance_and_print(client, student):
    save(client, student, MON)
    wed = (MON + timedelta(days=2)).isoformat()
    html = client.get("/api/print", params={"kind": "retest", "on": wed, "class_name": "A/반"}).text
    assert "apple" in html and "familiar" not in html and "<b>하늘" not in html
    assert "familiar" in client.get("/api/print", params={"kind": "test", "on": wed}).text
    client.post("/api/attendance", json={"student_id": student, "date": wed, "present": False})
    assert "인쇄할 시험지가 없어요" in client.get("/api/print", params={"kind": "retest", "on": wed}).text
    assert "apple" in client.get("/api/print", params={"kind": "retest", "student_id": student}).text


def test_files_and_delete(client, student):
    book = client.get("/api/bootstrap").json()["books"][0]["id"]
    fid = client.post("/api/files", data={"book_id": book, "start_day": 1, "end_day": 2},
                      files={"file": ("최종.hwp", b"hwp!")}).json()["id"]
    assert client.get(f"/api/files/{fid}").content == b"hwp!"
    save(client, student, MON)
    original = client.get("/api/exams").json()[0]["id"]
    save(client, student, MON + timedelta(days=2), original_exam_id=original)
    assert client.delete(f"/api/books/{book}").status_code == 409
    assert client.delete(f"/api/students/{student}").status_code == 200
    assert client.get("/api/exams").json() == []
    assert client.delete(f"/api/books/{book}").status_code == 200


def test_bad_input(client, student):
    book = client.get("/api/bootstrap").json()["books"][0]["id"]
    assert client.post(f"/api/books/{book}/words", files={"file": ("a.xlsx", b"nope")}).status_code == 422
    assert client.post(f"/api/books/{book}/words", data={"sheet_name": "없음"},
                       files={"file": ("a.xlsx", excel.template())}).status_code == 422
    assert save(client, student, MON, wrong=6).status_code == 422
    assert client.patch(f"/api/students/{student}", json={"name": None}).status_code == 422
