"""단어 엑셀 읽기와 양식 만들기."""
import io
import re

import openpyxl

DAY_HEADER = re.compile(r"day\s*(\d+)(?:\s*\(\s*(\d+)\s*회독\s*\))?", re.IGNORECASE)
CUTOFF = re.compile(r"통과\s*(?:기준)?\s*:\s*-?(\d+)")
PREFERRED_SHEET = "학원용"


class ExcelError(ValueError):
    """사용자에게 그대로 보여줄 수 있는 오류."""


def parse_words(content: bytes, sheet_name=None) -> dict:
    """
    한 줄에 Day 두 개가 나란히 있는 학원 양식을 읽습니다.
    머리줄: No. | Day 1 (1회독) | 통과 기준: -3 | No. | Day 2 (1회독) | ...
    """
    try:
        wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True, read_only=True)
    except Exception:
        raise ExcelError("엑셀 파일을 열 수 없어요. .xlsx 형식으로 저장한 뒤 다시 올려주세요.")
    if sheet_name and sheet_name not in wb.sheetnames:
        raise ExcelError(f"'{sheet_name}' 시트가 없어요. 이 파일의 시트: {', '.join(wb.sheetnames)}")
    name = sheet_name or (PREFERRED_SHEET if PREFERRED_SHEET in wb.sheetnames else wb.sheetnames[0])

    words, seen, cutoff = [], set(), None
    headers = [None, None]  # 왼쪽/오른쪽 칸의 (Day, 회독)
    for row in wb[name].iter_rows(values_only=True):
        c = (tuple(row) + (None,) * 6)[:6]
        if str(c[0]).strip() == "No.":
            for side, cell in enumerate((c[1], c[4])):
                m = DAY_HEADER.search(str(cell)) if cell else None
                headers[side] = (int(m.group(1)), int(m.group(2) or 1)) if m else None
            for cell in (c[2], c[5]):
                m = CUTOFF.search(str(cell)) if cell and cutoff is None else None
                if m:
                    cutoff = int(m.group(1))
            continue
        for side, cell in enumerate((c[1] or c[2], c[4] or c[5])):
            if cell and headers[side]:
                key = (*headers[side], str(cell).strip())
                if key[2] and key not in seen:
                    seen.add(key)
                    words.append(key)
    if not words:
        raise ExcelError(f"'{name}' 시트에서 단어를 찾지 못했어요. 양식을 내려받아 머리줄 모양을 비교해보세요.")
    return {"sheet": name, "words": words, "cutoff": cutoff}


def template() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = PREFERRED_SHEET
    ws.append(["No.", "Day 1 (1회독)", "통과 기준: -3", "No.", "Day 2 (1회독)", "통과 기준: -3"])
    left = ["apple", "borrow", "curious", "decide", "effort"]
    right = ["familiar", "gather", "honest", "improve", "journey"]
    for i, (a, b) in enumerate(zip(left, right), 1):
        ws.append([i, a, None, i, b, None])
    for col, width in zip("ABCDEF", (6, 26, 16, 6, 26, 16)):
        ws.column_dimensions[col].width = width
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()
