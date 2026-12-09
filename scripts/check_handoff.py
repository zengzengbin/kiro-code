"""Check handoff.md: three fixed sections, item/length limits, evidence required, no dated log entries. Exit 1 on any violation."""
# 首行供 project-init 识别本脚本、用于升级，勿改。
import re
import sys
from pathlib import Path

EXPECTED = ["已完成", "正在做", "待验证"]
MAX_LINES = 60       # 全文有效行数（不计空行与注释）
MAX_DONE = 5         # 「已完成」条数
MAX_ITEM_CHARS = 150  # 单行字数

DATE = re.compile(
    r"\d{4}[-/.]\d{1,2}[-/.]\d{1,2}"
    r"|\d{4}年\d{1,2}月"
    r"|\d{1,2}月\d{1,2}[日号]"
    r"|(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?!\d)"
)
EVIDENCE = re.compile(r"证据[：:]\s*[^\s。，；;,.]")
EMPTY = {"无", "暂无"}
BULLET = re.compile(r"^\s*(?:[-*+]|\d+[.)、])\s+(?:\[[ xX]\]\s+)?")


def main() -> int:
    path = Path(sys.argv[1] if len(sys.argv) > 1 else "docs/handoff.md")
    if not path.is_file():
        print(f"FAIL: 未找到 {path}")
        return 1
    try:
        text = path.read_text(encoding="utf-8-sig")
    except UnicodeDecodeError:
        print(f"FAIL: {path} 不是 UTF-8 编码")
        return 1
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    lines = [l.rstrip() for l in text.splitlines() if l.strip()]
    errors, warnings = [], []

    h1 = [l for l in lines if re.match(r"^#\s", l)]
    if len(h1) > 1:
        errors.append(f"出现 {len(h1)} 个一级标题，疑似堆叠历史快照")

    h2 = [re.sub(r"^##\s+", "", l).strip() for l in lines if re.match(r"^##\s", l)]
    if h2 != EXPECTED:
        errors.append(f"二级标题应严格为 {EXPECTED}，实际为 {h2}")

    if any(re.match(r"^#{3,}\s", l) for l in lines):
        warnings.append("存在三级及以下标题，确认不是按日期堆叠的历史")

    dated = [l for l in lines if re.match(r"^#+\s.*\d{4}[-/.]\d{1,2}[-/.]\d{1,2}", l)]
    if dated:
        errors.append(f"标题含日期，疑似历史快照：{dated[:3]}")

    if len(lines) > MAX_LINES:
        errors.append(f"有效行数 {len(lines)} 超过 {MAX_LINES}，请精简（历史交给 Git）")

    section, done = None, 0
    for line in lines:
        if re.match(r"^##\s", line):
            section = re.sub(r"^##\s+", "", line).strip()
            continue
        if line.startswith("#"):
            continue
        body = BULLET.sub("", line).strip()
        if len(body) > MAX_ITEM_CHARS:
            errors.append(f"单条 {len(body)} 字，超过 {MAX_ITEM_CHARS}：{body[:20]}…")
        if DATE.match(body.lstrip("*_`[(【（ ")):
            errors.append(f"以日期开头，疑似流水账：{body[:20]}…")
        if section == "已完成":
            done += 1  # 每个非空行都算一条，换行续写或子列表同样计数
            if body not in EMPTY and not EVIDENCE.search(body):
                errors.append(f"「已完成」缺“证据：”：{body[:20]}…")
    if done > MAX_DONE:
        errors.append(f"「已完成」有 {done} 行，超过 {MAX_DONE}（每条一行），请删过时条目（历史交给 Git）")

    for w in warnings:
        print(f"WARN: {w}")
    for e in errors:
        print(f"FAIL: {e}")
    if not errors:
        print("OK: handoff.md 结构与篇幅合规")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
