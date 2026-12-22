"""인쇄용 시험지 HTML. 사용자가 입력한 글자는 모두 escape 합니다."""
from html import escape

STYLE = """
@page { size: A4; margin: 12mm; }
* { box-sizing: border-box; }
body { font-family: Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif; margin: 0; color: #111; }
.bar { position: sticky; top: 0; display: flex; gap: 16px; align-items: center; padding: 12px 24px; background: #2e2459; color: #fff; }
.bar button { font: inherit; font-weight: 700; padding: 8px 18px; border: 0; border-radius: 6px; background: #fff; color: #2e2459; cursor: pointer; }
.note { margin: 16px 24px; padding: 12px 16px; background: #fff4e0; border-radius: 6px; line-height: 1.6; }
.sheet { padding: 24px; max-width: 210mm; margin: 0 auto; }
.sheet + .sheet { break-before: page; }
header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 14px; }
h1 { font-size: 20px; margin: 0; }
header p { white-space: pre; }
h1 small, header p { font-size: 13px; font-weight: 400; color: #444; margin: 0; }
h2 { font-size: 14px; margin: 16px 0 6px; break-after: avoid; }
.words { columns: 2; column-gap: 20px; }
.word { display: grid; grid-template-columns: 30px 1fr 44px; border: 1px solid #999; margin-top: -1px; font-size: 13.5px; break-inside: avoid; }
.word > * { padding: 4px 7px; overflow-wrap: anywhere; }
.word > :first-child { text-align: center; color: #555; }
.word > :last-child { border-left: 1px solid #999; }
@media print { .bar, .note { display: none; } .sheet { padding: 0; max-width: none; } }
"""


def _section(section) -> str:
    rows = "".join(
        f"<div class='word'><span>{i}</span><span>{escape(word)}</span><span></span></div>"
        for i, word in enumerate(section["words"], 1)
    )
    return f"<h2>{escape(section['title'])}</h2><div class='words'>{rows}</div>"


def render(title: str, sheets: list[dict], notes: list[str]) -> str:
    """sheets: [{name, class_name, meta, sections: [{title, words}]}] 학생 한 명이 한 장(이상)."""
    body = "".join(
        f"""<section class="sheet"><header>
            <h1>{escape(s['name'])} <small>{escape(s['class_name'] or '')}</small></h1>
            <p>{escape(s['meta'])}</p></header>{''.join(map(_section, s['sections']))}</section>"""
        for s in sheets
    )
    note = f"<div class='note'>{'<br>'.join(map(escape, notes))}</div>" if notes else ""
    button = "<button onclick='window.print()'>인쇄하기</button>" if sheets else ""
    return f"""<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>{escape(title)}</title><style>{STYLE}</style></head>
<body><div class="bar">{button}<span>{escape(title)} · 학생 {len(sheets)}명</span></div>{note}{body}</body></html>"""
