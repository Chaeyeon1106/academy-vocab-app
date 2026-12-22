"""API가 받는 데이터의 형식과 검사 규칙."""
from datetime import date
from typing import Annotated, Optional

from pydantic import BaseModel, Field, StringConstraints, field_validator, model_validator

from .scheduling import KOREAN_WEEKDAYS

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Password = Annotated[str, Field(min_length=8, max_length=200)]
Positive = Annotated[int, Field(ge=1, le=9999)]


class Login(BaseModel):
    username: str
    password: str


class TeacherCreate(BaseModel):
    name: Name
    username: Name
    password: Password


class Setup(TeacherCreate):
    setup_code: str = ""


class PasswordChange(BaseModel):
    current_password: str
    new_password: Password


class BookIn(BaseModel):
    name: Name
    publisher: Optional[str] = None
    total_days: Optional[Positive] = None
    pass_cutoff: Optional[Annotated[int, Field(ge=0, le=999)]] = None


class StudentFields(BaseModel):
    class_name: Optional[str] = None
    attend_days: Optional[str] = None
    teacher_id: Optional[int] = None
    current_book_id: Optional[int] = None
    plan_days_per_test: Optional[Positive] = None
    plan_start_day: Optional[Positive] = None
    plan_start_round: Optional[Positive] = None
    plan_start_date: Optional[date] = None

    @field_validator("class_name")
    @classmethod
    def clean_class(cls, v):
        return (v or "").strip() or None

    @field_validator("attend_days")
    @classmethod
    def clean_days(cls, v):
        return "".join(d for d in KOREAN_WEEKDAYS if d in (v or "")) or None


class StudentsCreate(StudentFields):
    names: list[Name] = Field(min_length=1, max_length=100)


class StudentUpdate(StudentFields):
    name: Optional[Name] = None
    is_active: Optional[bool] = None

    @model_validator(mode="after")
    def no_null(self):
        for field in ("name", "is_active"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} 값이 비어 있어요")
        return self


class AttendanceSet(BaseModel):
    student_id: int
    date: date
    present: bool


class ExamIn(BaseModel):
    round_number: Positive = 1
    start_day: Positive
    end_day: Positive
    total_questions: Positive
    wrong: Annotated[int, Field(ge=0)]
    passed: bool
    exam_type: str = Field("regular", pattern="^(regular|final_review)$")
    original_exam_id: Optional[int] = None

    @model_validator(mode="after")
    def check_range(self):
        if self.end_day < self.start_day:
            raise ValueError("끝 Day가 시작 Day보다 빨라요")
        if self.wrong > self.total_questions:
            raise ValueError("틀린 개수가 문항 수보다 많아요")
        return self


class ExamsSave(BaseModel):
    student_id: int
    exam_date: date
    exams: list[ExamIn] = Field(min_length=1, max_length=100)
