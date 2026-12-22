# 학원 단어시험 관리

등원 요일에 맞춰 학생별 시험 범위를 계산하고, 재시험지를 자동으로 만들어 인쇄하는 웹사이트입니다.

- **오늘**: 등원 학생의 시험 범위, 출석, 점수 입력, 시험지·재시험지 일괄 인쇄
- **학생**: 반별 목록, 진도, 자동 스케줄, 시험 기록
- **단어책**: 단어 엑셀 업로드(양식 제공), 최종시험지 파일 보관
- **기록**: 월별 달력으로 보는 합격·불합격
- **설정**: 선생님 계정, 비밀번호

컴퓨터 화면에 맞춰 만들었습니다. '오늘' 화면은 숫자 키로 틀린 개수를 넣고, 위아래 화살표로 줄을 옮기고, Enter로 저장하고 다음 학생으로 넘어갑니다.

색은 `app/static/app.css` 맨 위의 `:root`에서 바꿉니다. `--plum`이 메뉴·버튼 색, `--hi`가 강조색입니다.

## 내 컴퓨터에서 실행

```bash
pip install -r requirements.txt
uvicorn app.main:app --reload
```

http://127.0.0.1:8000 을 열면 첫 계정을 만드는 화면이 나옵니다.
예시 데이터로 보려면 환경변수 `DEMO_MODE=1`을 넣고 실행하세요.

## 배포 (Render)

시작 명령: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`

| 환경변수 | 용도 |
| --- | --- |
| `DATABASE_URL` | PostgreSQL 주소. **없으면 서버가 재시작할 때 데이터가 지워집니다.** |
| `SETUP_CODE` | 첫 계정을 만들 때 물어보는 코드. 남이 먼저 계정을 만들지 못하게 합니다. Render에서는 필수입니다. |
| `DEMO_MODE` | `1`이면 로그인 없이 체험하는 데모. `DATABASE_URL`을 무시하고 임시 데이터만 쓰며 매일 초기화합니다. |

실제 사용하는 사이트와 데모는 서로 다른 Render 서비스로 만드세요.

| 설정 | 데모 | 실제 사용 |
| --- | --- | --- |
| Build Command | `pip install -r requirements.txt` | 같음 |
| Start Command | `uvicorn app.main:app --host 0.0.0.0 --port $PORT` | 같음 |
| 환경변수 | `DEMO_MODE=1` | `DATABASE_URL`, `SETUP_CODE` |

- Render 무료 PostgreSQL은 30일 뒤 만료되므로, 실제 사용에는 만료되지 않는 DB(예: Neon)를 쓰세요.
- Render 무료 서비스는 15분 동안 접속이 없으면 잠들고, 다시 열 때 1분쯤 걸립니다.
- 파이썬 버전은 `.python-version`으로 고정합니다.

## 시험 범위 규칙

- 등원일마다 정한 Day 수만큼 나갑니다. 결석한 날은 세지 않고 다음 등원일로 밀립니다.
- Day 10개를 끝낼 때마다 최종복습이 들어갑니다. 책이 끝나면 다음 회독 Day 1로 돌아갑니다.
- 불합격한 시험은 다음 등원일에 재시험으로 나오고, 재시험 점수를 넣을 때까지 남아 있습니다.

## 폴더 구조

```
app/
  main.py        API와 화면 주소
  scheduling.py  시험 범위 계산
  printing.py    인쇄용 시험지
  excel.py       단어 엑셀 읽기
  auth.py        로그인
  demo.py        데모 예시 데이터
  models.py      DB 테이블
  schemas.py     입력값 검사
  static/        화면 (HTML, CSS, JavaScript)
tests/           자동 테스트
```

테스트: `pip install -r requirements-dev.txt` 후 `python -m pytest`
