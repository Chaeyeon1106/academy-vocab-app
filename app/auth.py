"""로그인: 비밀번호 해시, 세션 쿠키, 로그인 확인."""
import hashlib
import hmac
import secrets
import time
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from . import models
from .database import get_db

COOKIE = "vocab_session"
SESSION_DAYS = 14
MAX_FAILURES = 5
LOCK_SECONDS = 60

_failures: dict[str, list[float]] = {}


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"scrypt${salt.hex()}${_scrypt(password, salt).hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, salt, digest = stored.split("$")
        if scheme != "scrypt":
            return False
        return hmac.compare_digest(_scrypt(password, bytes.fromhex(salt)).hex(), digest)
    except ValueError:
        return False


_DUMMY_HASH = hash_password(secrets.token_hex(8))


def upgrade_plaintext_passwords(db: Session) -> None:
    """예전 버전은 비밀번호를 그대로 저장했습니다. 남아 있으면 해시로 바꿉니다."""
    for teacher in db.query(models.Teacher).all():
        if not teacher.password_hash.startswith("scrypt$"):
            teacher.password_hash = hash_password(teacher.password_hash)
    db.commit()


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def authenticate(db: Session, username: str, password: str) -> models.Teacher:
    now = time.monotonic()
    recent = [t for t in _failures.get(username, []) if now - t < LOCK_SECONDS]
    if len(recent) >= MAX_FAILURES:
        raise HTTPException(429, "로그인에 여러 번 실패했어요. 1분 뒤에 다시 시도해주세요.")
    teacher = db.query(models.Teacher).filter(models.Teacher.username == username).first()
    # 없는 아이디여도 같은 시간을 써서, 응답 속도로 아이디 존재 여부를 알 수 없게 합니다.
    ok = verify_password(password, teacher.password_hash if teacher else _DUMMY_HASH)
    if not (teacher and ok):
        if len(_failures) > 1000:
            _failures.clear()
        _failures[username] = recent + [now]
        raise HTTPException(401, "아이디 또는 비밀번호가 맞지 않아요.")
    _failures.pop(username, None)
    return teacher


def start_session(db: Session, teacher: models.Teacher, request: Request, response: Response) -> None:
    db.query(models.LoginSession).filter(models.LoginSession.expires_at < _now()).delete()
    token = secrets.token_urlsafe(32)
    db.add(models.LoginSession(
        token_hash=_token_hash(token), teacher_id=teacher.id,
        expires_at=_now() + timedelta(days=SESSION_DAYS),
    ))
    db.commit()
    https = request.headers.get("x-forwarded-proto", request.url.scheme) == "https"
    response.set_cookie(COOKIE, token, max_age=SESSION_DAYS * 86400, httponly=True, samesite="lax", secure=https)


def end_session(db: Session, request: Request, response: Response) -> None:
    token = request.cookies.get(COOKIE)
    if token:
        db.query(models.LoginSession).filter(models.LoginSession.token_hash == _token_hash(token)).delete()
        db.commit()
    response.delete_cookie(COOKIE)


def current_teacher_or_none(request: Request, db: Session = Depends(get_db)):
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    session = db.get(models.LoginSession, _token_hash(token))
    if not session or session.expires_at < _now():
        return None
    return session.teacher


def require_teacher(teacher=Depends(current_teacher_or_none)) -> models.Teacher:
    if not teacher:
        raise HTTPException(401, "로그인이 필요해요.")
    return teacher
