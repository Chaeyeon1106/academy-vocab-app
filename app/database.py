"""
DB 연결 설정.

- 로컬: 아무 설정이 없으면 SQLite 파일(vocab_app.db)을 씁니다.
- 배포: DATABASE_URL 환경변수에 PostgreSQL 주소를 넣으면 그쪽에 저장합니다.
- 데모: DEMO_MODE=1 이면 DATABASE_URL을 무시하고 임시 SQLite만 씁니다.
        (데모는 데이터를 주기적으로 초기화하므로 실제 DB를 절대 건드리지 않게 합니다)
"""
import os
import tempfile

from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

DEMO_MODE = os.environ.get("DEMO_MODE", "").lower() in {"1", "true", "yes"}


def normalize_url(url: str) -> str:
    """postgres:// 로 시작하는 주소도 psycopg 드라이버로 연결되게 바꿉니다."""
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


if DEMO_MODE:
    DATABASE_URL = "sqlite:///" + os.path.join(tempfile.mkdtemp(prefix="vocab-demo-"), "demo.db")
else:
    DATABASE_URL = normalize_url(os.environ.get("DATABASE_URL") or "sqlite:///./vocab_app.db")

if DATABASE_URL.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
else:
    # 연결을 나눠 쓰는 주소(-pooler)에서도 안전하도록 준비된 쿼리를 쓰지 않습니다.
    connect_args = {"prepare_threshold": None}
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    """각 API 요청마다 DB 세션을 하나씩 만들어주고, 끝나면 자동으로 닫아주는 함수."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
