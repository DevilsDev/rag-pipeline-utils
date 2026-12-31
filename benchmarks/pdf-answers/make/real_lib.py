"""Test cases from real PDFs.

The true values are read with PyMuPDF, not with this library, so a table that
the library reads wrongly can't end up as the truth. Each document was also
compared with its rendered pages by eye.
"""

import json
import os
import re

import pymupdf

pymupdf.TOOLS.mupdf_display_errors(False)


def grid(page, table=0):
    """The rows of a ruled table. PyMuPDF merges unruled neighbours into one
    row with line breaks: split them where every cell has the same number of
    lines, and leave out the rows where that isn't clear."""
    found = page.find_tables(strategy="lines").tables[table]
    rows = []
    for row in found.extract():
        cells = [(c or "").strip() for c in row]
        counts = {len(c.split("\n")) for c in cells if c}
        if len(counts) == 1 and counts != {1}:
            split = [c.split("\n") if c else [""] * max(counts) for c in cells]
            rows += [list(r) for r in zip(*split)]
        elif len(counts) <= 1 or len({len(c.split("\n")) for c in cells[1:] if c}) <= 1:
            rows.append([c.replace("\n", " ") for c in cells])
    return rows


def number(value):
    return re.sub(r"[^\d.\-]", "", value)


def usable(value):
    return bool(value) and value not in ('"', "“", "-", "n/a", "0", "0.0")


def spread(items, n):
    if len(items) <= n:
        return items
    return [items[round(i * (len(items) - 1) / (n - 1))] for i in range(n)]


def cut(source, pages, target):
    """The named pages (from 1) as their own PDF, with the page content as it is."""
    source = pymupdf.open(source)
    doc = pymupdf.open()
    for p in pages:
        doc.insert_pdf(source, from_page=p - 1, to_page=p - 1, links=False, annots=False)
    doc.save(target, garbage=4, deflate=True)


def cases(name, files, layout, facts, say, ask, columns=None, before=5, after=9, kinds=None):
    """`facts`: dicts with owner, row, col, value, page (in the cut PDF), in
    document order. `say(fact, value, variant)` words the answer. `columns`:
    groups of columns that can be mistaken for each other (same unit)."""
    known = {(f["owner"], f["row"], f["col"]): f["value"] for f in facts}
    good = [f for f in facts if usable(f["value"])]
    first = min(f["page"] for f in good)
    picked = spread([f for f in good if f["page"] == first], before) + spread(
        [f for f in good if f["page"] != first], after
    )
    owners = list(dict.fromkeys(f["owner"] for f in facts))
    out = []

    def add(fact, i, kind, value):
        if kinds and kind not in kinds:
            return
        # "--" says that nothing was measured: "had -- mg/L" claims nothing.
        if not any(c.isdigit() for c in value):
            return
        out.append(
            {
                "id": f"{name}/{len(out) + 1}",
                "layout": layout,
                "files": files,
                "page": fact["page"],
                "file": fact.get("file", files[0]),
                "kind": kind,
                "question": ask(fact),
                "answer": say(fact, value, i % 2),
            }
        )

    for i, fact in enumerate(picked):
        true = number(fact["value"])
        add(fact, i, "right-value", fact["value"])
        near = [
            f["value"]
            for f in facts
            if f["owner"] == fact["owner"] and f["col"] == fact["col"]
            and usable(f["value"]) and number(f["value"]) != true
        ]
        if near:
            add(fact, i, "other-row", near[(i * 7) % len(near)])
        group = next((g for g in columns or [] if fact["col"] in g), [])
        side = [
            v for c in group
            if (v := known.get((fact["owner"], fact["row"], c))) and usable(v) and number(v) != true
        ]
        if side:
            add(fact, i, "other-column", side[i % len(side)])
        other = [
            v for o in owners
            if o != fact["owner"] and (v := known.get((o, fact["row"], fact["col"])))
            and usable(v) and number(v) != true
        ]
        if other:
            add(fact, i, "other-owner", other[i % len(other)])
    return out


def clean(facts, title):
    """The same values as one tidy Markdown table per owner: the sources that
    checkAnswer would get if reading the PDF lost nothing."""
    out = []
    for owner in dict.fromkeys(f["owner"] for f in facts):
        mine = [f for f in facts if f["owner"] == owner]
        cols = list(dict.fromkeys(f["col"] for f in mine))
        rows = {}
        for f in mine:
            rows.setdefault(f["row"], {})[f["col"]] = f["value"]
        out.append(
            f"## {title} {owner}\n\n| | {' | '.join(cols)} |\n| {' | '.join(['---'] * (len(cols) + 1))} |\n"
            + "\n".join(f"| {r} | {' | '.join(v.get(c, '') for c in cols)} |" for r, v in rows.items())
        )
    return out


def write(folder, new, tidy):
    with open(os.path.join(folder, "real-tidy.json"), "w", encoding="utf8") as f:
        json.dump(tidy, f, ensure_ascii=False, indent=1)
        f.write("\n")
    with open(os.path.join(folder, "real.jsonl"), "w", encoding="utf8") as f:
        f.writelines(json.dumps(c, ensure_ascii=False) + "\n" for c in new)
    counts = {}
    for c in new:
        counts.setdefault(c["layout"], {}).setdefault(c["kind"], 0)
        counts[c["layout"]][c["kind"]] += 1
    print(len(new), json.dumps(counts, indent=1))
