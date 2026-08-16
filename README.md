# 학원 단어시험 진도 관리 API (1단계: 백엔드 뼈대)

## 폴더 구조
```
academy_vocab_app/
├── requirements.txt
└── app/
    ├── __init__.py
    ├── database.py   # DB 연결 설정 (지금은 SQLite)
    ├── models.py      # 테이블 정의 (teachers, students, books, words, exam_records)
    ├── schemas.py     # API가 주고받는 데이터 형식
    └── main.py        # 실제 API 엔드포인트들
```

## 로컬에서 실행하는 법

1. 이 폴더를 VSCode로 열기

2. 가상환경 만들고 켜기
```bash
python -m venv venv
# Windows
venv\Scripts\activate
# Mac / Linux
source venv/bin/activate
```

3. 패키지 설치
```bash
pip install -r requirements.txt
```

4. 서버 실행
```bash
uvicorn app.main:app --reload
```

5. 브라우저에서 확인
- http://127.0.0.1:8000/docs 로 들어가면 Swagger UI가 뜹니다.
- 여기서 각 API를 클릭해서 "Try it out" 버튼으로 실제 데이터를 넣고 테스트해볼 수 있습니다.
- 처음 실행하면 같은 폴더에 `vocab_app.db` 라는 SQLite 파일이 자동으로 생깁니다. 이게 실제 DB 파일입니다.

