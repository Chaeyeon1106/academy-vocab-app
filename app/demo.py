"""데모 모드용 예시 데이터. DEMO_MODE=1 일 때만, 임시 DB에만 씁니다."""
import random
import secrets
from datetime import timedelta

from . import models
from .auth import hash_password
from .database import Base, DEMO_MODE, engine
from .scheduling import session_for, today_kst

WORDS = """ability absent accept accident achieve active actually advice afraid against
agree allow ancient anger announce anxious appear approach argue arrive
artist asleep attack attend attitude average avoid award aware balance
basic battle beauty behave belief belong benefit beyond blame blind
borrow bother brave breath brief bright broad build burden calm
cancel capital capture careful carry castle cause celebrate central century
chance character charge cheat choice citizen claim classic climate collect
comfort common compare compete complain complete concern condition conduct confident
confuse connect consider consist contact contain continue control convince correct
cough courage create crime crisis crowd cruel culture curious custom
damage danger debate decade decide declare decline defend degree delay
deliver demand deny depend describe desert deserve destroy detail develop
device diet differ dig direct disagree disappear discover discuss disease
divide doubt drown due duty eager earn economy edge educate
effect effort elect emotion employ empty encourage enemy energy engage
enormous enter entire envy equal escape essential event evidence exact
examine excellent exchange excite excuse exercise exist expand expect expensive
experience expert explain explore express extra extreme factor fail familiar
fancy fault favor fear feature fierce figure final firm flat
flavor flood flow focus follow force foreign forgive formal fortune""".split()

STUDENTS = [
    ("김하늘", "중등 A", "월수금", 0), ("박서준", "중등 A", "월수금", 0), ("이도윤", "중등 A", "월수금", 0),
    ("정유나", "중등 A", "월수금", 0), ("최지호", "중등 B", "화목토", 0), ("한소율", "중등 B", "화목토", 0),
    ("오시우", "중등 B", "화목토", 0), ("윤채원", "자율반", "월화수목금토일", 1),
    ("임건우", "자율반", "월화수목금토일", 1), ("송다은", "자율반", "월화수목금토일", 1),
]
_seeded_on = None


def ensure_seeded(db) -> None:
    """날짜가 바뀌면 예시 데이터를 오늘 기준으로 새로 만듭니다."""
    global _seeded_on
    if not DEMO_MODE:
        raise RuntimeError("데모 모드에서만 쓸 수 있습니다")
    today = today_kst()
    if _seeded_on == today:
        return
    db.close()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    rng = random.Random(7)

    teacher = models.Teacher(name="데모 선생님", username="demo", password_hash=hash_password(secrets.token_hex(16)))
    books = [models.Book(name="중등 기본 어휘", publisher="예시", total_days=20, pass_cutoff=2),
             models.Book(name="중등 심화 어휘", publisher="예시", total_days=20, pass_cutoff=2)]
    db.add_all([teacher, *books])
    db.flush()
    for b, book in enumerate(books):
        order = WORDS if b == 0 else WORDS[::-1]
        for round_number in (1, 2, 3):
            db.add_all(models.Word(book_id=book.id, round_number=round_number, day_number=i // 10 + 1, word=w)
                       for i, w in enumerate(order))

    for n, (name, class_name, days, b) in enumerate(STUDENTS):
        student = models.Student(
            name=name, class_name=class_name, attend_days=days, teacher_id=teacher.id, current_book_id=books[b].id,
            plan_days_per_test=2, plan_start_day=1 + n % 4 * 2, plan_start_round=1, is_active=True,
            plan_start_date=today - timedelta(days=21 if b == 0 else 9),
        )
        db.add(student)
        db.flush()
        day = student.plan_start_date
        while day < today:
            s = session_for(student, day, 20)
            for d in range(s["start_day"], s["end_day"] + 1) if s and s["type"] == "regular" else ():
                wrong = 4 if rng.random() < .22 else rng.choice([0, 0, 1, 1, 2])
                exam = models.ExamRecord(
                    student_id=student.id, book_id=books[b].id, round_number=s["round"], start_day=d, end_day=d,
                    exam_date=day, total_questions=10, score=10 - wrong, passed=wrong <= 2,
                    is_retest=False, exam_type="regular")
                db.add(exam)
                db.flush()
                if wrong > 2 and (today - day).days > 4:
                    db.add(models.ExamRecord(
                        student_id=student.id, book_id=books[b].id, round_number=s["round"], start_day=d, end_day=d,
                        exam_date=day + timedelta(days=2), total_questions=10, score=9, passed=True,
                        is_retest=True, original_exam_id=exam.id, exam_type="regular"))
            day += timedelta(days=1)
    db.commit()
    _seeded_on = today
