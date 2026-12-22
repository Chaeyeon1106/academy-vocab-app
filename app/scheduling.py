"""시험 범위와 재시험 날짜 계산. DB를 모르는 순수 함수만 둡니다."""
from datetime import date, datetime, timedelta, timezone

KOREAN_WEEKDAYS = "월화수목금토일"
KST = timezone(timedelta(hours=9))


def today_kst() -> date:
    """서버가 어느 나라에 있든 한국 날짜를 씁니다."""
    return datetime.now(KST).date()


def attends_on(attend_days, day: date) -> bool:
    return bool(attend_days) and KOREAN_WEEKDAYS[day.weekday()] in attend_days


def next_attend_date(after: date, attend_days, absent=frozenset()):
    """after 다음 날부터 찾은 첫 등원일."""
    if not attend_days:
        return None
    for offset in range(1, 61):
        day = after + timedelta(days=offset)
        if attends_on(attend_days, day) and day not in absent:
            return day
    return None


def iter_sessions(block: int, start_day: int = 1, start_round: int = 1, total_days=None):
    """
    등원일마다 볼 시험을 순서대로 냅니다: (종류, 시작 Day, 끝 Day, 회독)

    Day 10개를 끝낼 때마다 최종복습이 한 번 들어갑니다. 책이 끝나면 다음 회독 Day 1로
    돌아가며, 마지막 묶음이 책 끝을 넘지 않게 자릅니다.
    """
    day, round_number = start_day, start_round
    if total_days and day > total_days:
        day = 1
    while True:
        review_end = ((day - 1) // 10 + 1) * 10
        if total_days:
            review_end = min(review_end, total_days)
        end = day + block - 1
        if total_days:
            end = min(end, total_days)
        yield "regular", day, end, round_number
        # 한 번에 10일 이상 나가는 경우 지나간 최종복습을 모두 넣습니다.
        while end >= review_end:
            yield "final_review", (review_end - 1) // 10 * 10 + 1, review_end, round_number
            if total_days and review_end >= total_days:
                break
            review_end += 10
            if total_days:
                review_end = min(review_end, total_days)
        day = end + 1
        if total_days and day > total_days:
            day, round_number = 1, round_number + 1


def session_for(student, on_date: date, total_days=None, absent=frozenset()):
    """이 학생이 on_date에 볼 시험. 등원일이 아니거나 결석이면 None. 결석한 만큼 진도가 밀립니다."""
    if not (student.plan_days_per_test and student.plan_start_date and student.attend_days):
        return None
    if on_date < student.plan_start_date or on_date in absent or not attends_on(student.attend_days, on_date):
        return None
    index = 0
    day = student.plan_start_date
    while day < on_date:
        if attends_on(student.attend_days, day) and day not in absent:
            index += 1
        day += timedelta(days=1)
    sessions = iter_sessions(
        student.plan_days_per_test, student.plan_start_day or 1, student.plan_start_round or 1, total_days
    )
    for _ in range(index):
        next(sessions)
    kind, start, end, round_number = next(sessions)
    return {"type": kind, "start_day": start, "end_day": end, "round": round_number}
