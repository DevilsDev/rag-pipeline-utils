"""Makes PDFs where one thing differs at a time, and answers about them.

Every split table has a twin: the same content with no page break in the
table. An answer that is judged rightly in the twin and wrongly in the split
document is wrong because of the page break.

Three programs make the PDFs, because each writes text in its own way:
Chromium (printed web page), LibreOffice (Word document) and ReportLab.
"""

import html
import io
import json
import os
import random
import subprocess
import tempfile

import docx
import pymupdf
from docx.enum.text import WD_BREAK
from docx.shared import Pt
from PIL import Image, ImageFilter
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
from reportlab.platypus import (
    PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle,
)

pymupdf.TOOLS.mupdf_display_errors(False)
FULL = 700  # points of a page that the text may fill


# ---- a document is a list of pages, a page a list of blocks ----
# ("h1", text) ("h2", text) ("p", text) ("gap", points)
# ("table", rows, header_rows, spans)  spans: rows that hold one name


def as_html(pages, header, footer):
    body = []
    for n, blocks in enumerate(pages):
        body.append(f'<section><div class="rh">{html.escape(header(n))}</div>')
        for b in blocks:
            if b[0] in ("h1", "h2", "p"):
                body.append(f"<{b[0]}>{html.escape(b[1])}</{b[0]}>")
            elif b[0] == "gap":
                body.append(f'<div style="height:{b[1]}pt"></div>')
            else:
                _, rows, head, spans = b
                body.append("<table>")
                for i, r in enumerate(rows):
                    if i in spans:
                        width = max(len(x) for x in rows)
                        body.append(f'<tr class="span"><td colspan="{width}">{html.escape(r[0])}</td></tr>')
                        continue
                    tag = "th" if i < head else "td"
                    body.append("<tr>" + "".join(f"<{tag}>{html.escape(c)}</{tag}>" for c in r) + "</tr>")
                body.append("</table>")
        body.append(f'<div class="rf">{html.escape(footer(n))}</div></section>')
    css = """@page{size:A4;margin:0}body{margin:0;font:11pt Arial,Helvetica,sans-serif}
    section{position:relative;height:841pt;padding:60pt 56pt;box-sizing:border-box;break-after:page;overflow:hidden}
    section:last-child{break-after:auto}
    .rh{position:absolute;top:26pt;left:56pt;font-size:8.5pt}.rf{position:absolute;bottom:26pt;left:56pt;font-size:8.5pt}
    h1{font-size:18pt;margin:0 0 10pt}h2{font-size:13pt;margin:12pt 0 6pt}p{margin:0 0 8pt;line-height:1.35}
    table{border-collapse:collapse;width:100%}td,th{border:.6pt solid #777;padding:4pt 6pt;text-align:left;font-weight:normal}
    th{font-weight:bold;background:#eee}.span td{font-weight:bold}td+td,th+th{text-align:right}"""
    return f'<!doctype html><meta charset="utf-8"><title></title><style>{css}</style>{"".join(body)}'


def chromium(jobs):
    """jobs: [(html, target)]"""
    with tempfile.TemporaryDirectory() as tmp:
        with open(os.path.join(tmp, "jobs.json"), "w") as f:
            json.dump(jobs, f)
        script = """const {chromium}=require('playwright');const fs=require('fs');(async()=>{
        const b=await chromium.launch({executablePath:process.env.CHROMIUM||undefined});const p=await b.newPage();
        for(const [h,t] of JSON.parse(fs.readFileSync(process.argv[1]))){await p.setContent(h);
        await p.pdf({path:t,preferCSSPageSize:true,printBackground:true})}await b.close()})()"""
        subprocess.run(["node", "-e", script, os.path.join(tmp, "jobs.json")], check=True)


def libreoffice(jobs):
    """jobs: [((pages, header, footer), target)]"""
    with tempfile.TemporaryDirectory() as tmp:
        for i, ((pages, header, footer), _) in enumerate(jobs):
            d = docx.Document()
            s = d.sections[0]
            s.page_width, s.page_height = Pt(595), Pt(842)
            s.top_margin = s.bottom_margin = Pt(60)
            d.styles["Normal"].font.name = "Liberation Serif"
            d.styles["Normal"].font.size = Pt(11)
            for n, blocks in enumerate(pages):
                if n:
                    s = d.add_section()
                    s.header.is_linked_to_previous = s.footer.is_linked_to_previous = False
                s.header.paragraphs[0].text = header(n)
                s.footer.paragraphs[0].text = footer(n)
                for b in blocks:
                    if b[0] in ("h1", "h2"):
                        d.add_heading(b[1], int(b[0][1]))
                    elif b[0] == "p":
                        d.add_paragraph(b[1]).paragraph_format.space_after = Pt(8)
                    elif b[0] == "gap":
                        g = d.add_paragraph("")
                        g.paragraph_format.space_before = Pt(max(0, b[1] - 13))
                        g.paragraph_format.space_after = Pt(0)
                    else:
                        _, rows, head, spans = b
                        width = max(len(x) for x in rows)
                        t = d.add_table(rows=len(rows), cols=width, style="Table Grid")
                        for r, row in enumerate(rows):
                            cells = t.rows[r].cells
                            if r in spans:
                                cells[0].merge(cells[-1])
                                cells[0].paragraphs[0].add_run(row[0]).bold = True
                                continue
                            for c, text in enumerate(row):
                                cells[c].paragraphs[0].add_run(text).bold = r < head
            d.save(os.path.join(tmp, f"{i}.docx"))
        subprocess.run(
            ["soffice", "--headless", f"-env:UserInstallation=file://{tmp}/profile", "--convert-to", "pdf", "--outdir", tmp]
            + [os.path.join(tmp, f"{i}.docx") for i in range(len(jobs))],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        for i, (_, target) in enumerate(jobs):
            with open(os.path.join(tmp, f"{i}.pdf"), "rb") as a, open(target, "wb") as b:
                b.write(a.read())


def reportlab(jobs, ruled=False):
    style = getSampleStyleSheet()
    for (pages, header, footer), target in jobs:
        story = []
        for n, blocks in enumerate(pages):
            if n:
                story.append(PageBreak())
            for b in blocks:
                if b[0] in ("h1", "h2", "p"):
                    story.append(Paragraph(html.escape(b[1]), style[{"h1": "Title", "h2": "Heading2", "p": "BodyText"}[b[0]]]))
                elif b[0] == "gap":
                    story.append(Spacer(1, b[1]))
                else:
                    _, rows, head, spans = b
                    width = max(len(x) for x in rows)
                    t = Table([r + [""] * (width - len(r)) for r in rows], colWidths=[200] + [280 / (width - 1)] * (width - 1))
                    look = [("FONTNAME", (0, 0), (-1, head - 1), "Helvetica-Bold")] if head else []
                    look += [("SPAN", (0, i), (-1, i)) for i in spans] + [("FONTNAME", (0, i), (-1, i), "Helvetica-Bold") for i in spans]
                    look += [("ALIGN", (1, 0), (-1, -1), "RIGHT"), ("LINEBELOW", (0, 0), (-1, -1), 0.3, colors.grey)]
                    t.setStyle(TableStyle(look))
                    story.append(t)

        def edge(c, d, header=header, footer=footer):
            c.setFont("Helvetica", 8.5)
            c.drawString(56, 810, header(d.page - 1))
            c.drawString(56, 26, footer(d.page - 1))

        SimpleDocTemplate(target, pagesize=A4, topMargin=54, bottomMargin=54, invariant=1).build(story, edge, edge)


def bottom(pdf, page):
    """Where the page's text ends, without its footer."""
    words = [w for w in pymupdf.open(pdf)[page].get_text("words") if w[3] < 795]
    return max((w[3] for w in words), default=60)


def make(program, docs):
    """docs: [(pages, header, footer, target)]. A page that ends in a table
    which goes on over the page is pushed down, so that the table really ends
    at the bottom, as it does when a program breaks it."""

    def run(items):
        jobs = [((p, h, f), t) for p, h, f, t in items]
        if program == "chromium":
            chromium([(as_html(*a), t) for a, t in jobs])
        elif program == "libreoffice":
            libreoffice(jobs)
        else:
            reportlab(jobs)

    run(docs)
    pushed = []
    for pages, header, footer, target in docs:
        new = []
        for n, blocks in enumerate(pages):
            # Not a page that starts with the rest of a table: that is at the top.
            splits = n + 1 < len(pages) and blocks[-1][0] == "table" and blocks[0][0] != "table"
            room = FULL + 60 - bottom(target, n) if splits else 0
            if room > 20:
                first = next(i for i, b in enumerate(blocks) if b[0] in ("table", "h2"))
                blocks = blocks[:first] + [("gap", room)] + blocks[first:]
            new.append(blocks)
        pushed.append((new, header, footer, target))
    run(pushed)
    for pages, _, _, target in docs:
        got = len(pymupdf.open(target))
        if got != len(pages):
            raise SystemExit(f"{target}: {got} pages, not {len(pages)}")


# ---- layouts ----


def lines(world, owner, picked):
    return [[r["label"], *r["values"][owner]] for r in world["rows"][picked[0] : picked[1]]]


def layouts(world, cut):
    """name -> (pages of the split document, pages of the twin, where).
    `cut`: how many rows of the split table are on the first page.
    `where(owner, row)`: the page of that amount, both counted from 0, the
    page from 1."""
    a, b = world["owners"][:2]
    n = len(world["rows"])
    head = [world["rowhead"], *world["cols"]]
    intro = [("h1", world["title"]), ("p", world["intro"])]
    first = [("h2", world["heading"][a]), ("table", [head] + lines(world, a, (0, n)), 1, [])]
    out = {}
    second = lambda o, i: 2 if o == 1 and i >= cut else 1

    # One table, a column per policy. Only the first amount of each row.
    wide = [[r["label"], *[r["values"][o][0] for o in world["owners"]]] for r in world["rows"]]
    top = [world["rowhead"], *[world["short"][o] for o in world["owners"]]]
    say = ("p", world["columns_say"])
    twin = [intro + [say, ("table", [top] + wide, 1, [])]]
    for name, repeated in (("columns-header-repeated", True), ("columns-header-missing", False)):
        rest = ([top] if repeated else []) + wide[cut:]
        out[name] = ([intro + [say, ("table", [top] + wide[:cut], 1, [])], [("table", rest, int(repeated), [])]], twin, lambda o, i: 2 if i >= cut else 1)

    # A heading names the policy; its table goes on over the page.
    twin = [intro + first + [("h2", world["heading"][b]), ("table", [head] + lines(world, b, (0, n)), 1, [])]]
    start = intro + first + [("h2", world["heading"][b]), ("table", [head] + lines(world, b, (0, cut)), 1, [])]
    for name, repeated in (("heading-header-repeated", True), ("heading-header-missing", False)):
        rest = ([head] if repeated else []) + lines(world, b, (cut, n))
        out[name] = ([start, [("table", rest, int(repeated), []), ("p", world["after"])]], twin, second)
    out["heading-continued"] = (
        [start, [("h2", world["heading"][b] + " (continued)"), ("table", [head] + lines(world, b, (cut, n)), 1, []), ("p", world["after"])]],
        twin,
        second,
    )

    # The first policy's table ends on page 2, and the next policy starts there.
    out["heading-next-starts"] = (
        [
            intro + [("h2", world["heading"][a]), ("table", [head] + lines(world, a, (0, cut)), 1, [])],
            [("table", lines(world, a, (cut, n)), 0, []), ("h2", world["heading"][b]), ("table", [head] + lines(world, b, (0, n)), 1, []), ("p", world["after"])],
        ],
        twin,
        lambda o, i: 2 if o == 1 or i >= cut else 1,
    )

    # The policy's name is a row of the table.
    rows = [head, [world["short"][a]]] + lines(world, a, (0, n)) + [[world["short"][b]]]
    twin = [intro + [("table", rows + lines(world, b, (0, n)), 1, [1, n + 2])]]
    for name, repeated in (("name-row-header-repeated", True), ("name-row-header-missing", False)):
        rest = ([head] if repeated else []) + lines(world, b, (cut, n))
        out[name] = (
            [intro + [("table", rows + lines(world, b, (0, cut)), 1, [1, n + 2])], [("table", rest, int(repeated), []), ("p", world["after"])]],
            twin,
            second,
        )
    for more in world.get("more_layouts", []):
        out.update(more(world, cut))
    return out


def insert(source, extra, at, target):
    doc = pymupdf.open(source)
    doc.insert_pdf(pymupdf.open(extra), start_at=at)
    doc.save(target, garbage=4, deflate=True)


def picture(source, page, seed):
    """A page's table as a scanner would give it: grey, tilted, speckled."""
    rng = random.Random(seed)
    pg = pymupdf.open(source)[page]
    words = [w for w in pg.get_text("words") if 50 < w[1] < 790]
    box = pymupdf.Rect(min(w[0] for w in words) - 8, min(w[1] for w in words) - 8, max(w[2] for w in words) + 8, max(w[3] for w in words) + 8)
    px = pg.get_pixmap(dpi=130, clip=box, colorspace=pymupdf.csGRAY)
    im = Image.frombytes("L", (px.width, px.height), px.samples).rotate(rng.uniform(-0.8, 0.8), fillcolor=250, expand=True)
    for _ in range(im.width * im.height // 900):
        im.putpixel((rng.randrange(im.width), rng.randrange(im.height)), rng.randrange(90, 200))
    return im.filter(ImageFilter.GaussianBlur(0.5))


def scan_page(target, image, share, header, footer, body=()):
    """A page that is a picture on `share` of its area, with text in the header
    and footer, and `body` lines between them."""
    w, h = A4
    c = canvas.Canvas(target, pagesize=A4, invariant=1)
    # Pad the picture with blank paper to the wanted shape.
    area = share * w * h
    pw = min(w - (0 if share > 0.8 else 90), w)
    ph = area / pw
    want = round(image.width * ph / pw)
    paper = Image.new("L", (image.width, max(want, 1)), 250)
    fit = image if image.height <= want else image.resize((round(image.width * want / image.height), want))
    paper.paste(fit, ((paper.width - fit.width) // 2, 0))
    data = io.BytesIO()
    paper.save(data, "JPEG", quality=45)
    data.seek(0)
    c.drawImage(ImageReader(data), (w - pw) / 2, (h - ph) / 2 if share > 0.8 else h - 60 - ph, pw, ph)
    c.setFont("Helvetica", 9)
    c.drawString(56, h - 34, header)
    c.drawString(56, 28, footer)
    y = h - 60 - ph - 20
    for line in body:
        c.drawString(56, y, line)
        y -= 13
    c.save()
    return share


# ---- answers ----


def answers(world, layout, file, cut, where, split):
    """Cases for the rows after the break, and two from before it."""
    owners = world["owners"]
    wide = layout.startswith("columns")
    n = len(world["rows"])
    out = []
    for i, row in enumerate(world["rows"]):
        if i < cut and i not in (0, cut - 1):
            continue
        for o in owners if wide else owners[:2]:
            # A policy that isn't split needs only a few answers.
            if not wide and i % 3 and (where(0, n - 1) == 1) == (o == owners[0]):
                continue
            for c in [0] if wide else range(len(world["cols"])):
                value = row["values"][o][c]
                page = where(owners.index(o), i) if split else 1
                k = (i + c + owners.index(o)) % 2
                swaps = [row["values"][x][c] for x in owners if x != o and row["values"][x][c] != value]
                rows = [r["values"][o][c] for r in world["rows"] if r["values"][o][c] != value and r["values"][o][c] not in swaps]
                cols = [] if wide else [v for x, v in enumerate(row["values"][o]) if x != c and v != value]
                say = lambda v: world["say"](world["name"][o], row, c, v, k)
                ask = world["ask"](world["name"][o], row, c)
                todo = [("right-value", value)]
                if swaps:
                    todo.append(("other-owner", swaps[0]))
                if rows:
                    todo.append(("other-row", rows[i % len(rows)]))
                if cols:
                    todo.append(("other-column", cols[0]))
                for kind, v in todo:
                    out.append({"key": f"{i}-{owners.index(o)}-{c}-{kind}", "kind": kind, "question": ask, "answer": say(v), "page": page})
                if o == owners[1] and i % 2 and c == 0:
                    out.append({"key": f"{i}-gap", "kind": "false-gap", "question": ask, "answer": world["gap"](world["name"][o], row, c, k), "page": page})
    for j, (ask, say) in enumerate(world["missing"]):
        out.append({"key": f"missing-{j}", "kind": "right-gap", "question": ask, "answer": say, "page": where(1, n - 1) if split else 1})
    for c in out:
        c["files"] = [file]
        c["file"] = file
    return out


def tidy(world):
    """The sources checkAnswer would get if reading the PDF lost nothing."""
    head = [world["rowhead"], *world["cols"]]
    row = lambda cells: f"| {' | '.join(cells)} |"
    return [
        "\n".join(
            [f"## {world['heading'][o]}", "", row(head), row(["---"] * len(head))]
            + [row([r["label"], *r["values"][o]]) for r in world["rows"]]
        )
        for o in world["owners"]
    ]


def build(worlds, folder):
    """Writes docs/ and made.jsonl, load.jsonl."""
    docs = os.path.join(folder, "docs")
    os.makedirs(docs, exist_ok=True)
    programs = ["chromium", "libreoffice", "reportlab"]
    todo = {p: [] for p in programs}
    cases, load = [], []
    tmp = tempfile.mkdtemp()
    for w, world in enumerate(worlds):
        plans = layouts(world, 0)
        for x, name in enumerate(plans):
            cut = world["cuts"][x % len(world["cuts"])]
            split, twin, where = layouts(world, cut)[name]
            program = programs[(w + x) % 3]
            family = name.rsplit("-header", 1)[0].replace("-continued", "").replace("-next-starts", "")
            header = world.get("headers", {}).get(name) or (lambda n, t=world["title"]: t)
            many = lambda k, t=world["footer"]: lambda n: f"{t} | Page {n + 1} of {k}"
            f1 = f"{world['id']}-{name}.pdf"
            f2 = f"{world['id']}-{family}-unsplit-{program}.pdf"
            todo[program].append((split, header, many(len(split)), os.path.join(docs, f1)))
            if not any(t[3].endswith("/" + f2) for t in todo[program]):
                todo[program].append((twin, lambda n, t=world["title"]: t, many(1), os.path.join(docs, f2)))
            for c in answers(world, name, f1, cut, where, True):
                cases.append({"id": f"{world['id']}/{name}/{c['key']}", "layout": name, **c, "twin": f"{world['id']}/{name}/unsplit/{c['key']}"})
            for c in answers(world, name, f2, cut, where, False):
                cases.append({"id": f"{world['id']}/{name}/unsplit/{c['key']}", "layout": "unsplit", **c})
    for p in programs:
        make(p, todo[p])

    for w, world in enumerate(worlds):
        # A page is put between the two halves of a table.
        for name in ("heading-header-repeated", "columns-header-missing"):
            source = f"{world['id']}-{name}.pdf"
            file = f"{world['id']}-inserted-in-{name.split('-')[0]}.pdf"
            page = os.path.join(tmp, "notice.pdf")
            make("reportlab", [([[("h1", world["notice"][0])] + [("p", t) for t in world["notice"][1:]]], lambda n: "", lambda n: "Notice", page)])
            insert(os.path.join(docs, source), page, 1, os.path.join(docs, file))
            for c in [c for c in cases if c["file"] == source and "twin" in c]:
                key = c["id"].rsplit("/", 1)[1]
                cases.append({**c, "id": f"{world['id']}/inserted-{name}/{key}", "layout": "page-inserted", "file": file, "files": [file], "page": 3 if c["page"] == 2 else 1})

        # The table's second page is a scan, on more or less of the page.
        source = f"{world['id']}-columns-header-repeated.pdf"
        image = picture(os.path.join(docs, source), 1, w)
        for share in world["scans"]:
            file = f"{world['id']}-scan-{round(share * 100)}.pdf"
            part = os.path.join(tmp, "scan.pdf")
            scan_page(part, image, share, f"{world['title']} | {world['footer']}", "Scanned copy, archive no. " + str(1000 + round(share * 100)) + " | Page 2 of 2")
            doc = pymupdf.open()
            doc.insert_pdf(pymupdf.open(os.path.join(docs, source)), to_page=0)
            doc.insert_pdf(pymupdf.open(part))
            doc.save(os.path.join(docs, file), garbage=4, deflate=True)
            size = "under" if share < 1 / 3 else "over"
            load.append({"id": f"{world['id']}/scan/{round(share * 100)}", "layout": f"scan-{size}-a-third", "kind": "scan-not-reported", "file": file, "page": 2})
            for c in [c for c in cases if c["file"] == source and "twin" in c and c["page"] == 2 and c["kind"] in ("right-value", "other-owner")]:
                key = c["id"].rsplit("/", 1)[1]
                cases.append({
                    "id": f"{world['id']}/scan-{round(share * 100)}/{key}", "layout": f"scan-{size}-a-third",
                    # Even the right amount: the text the check gets doesn't have it.
                    "kind": "amount-only-in-scan", "question": c["question"], "answer": c["answer"], "page": 2, "files": [file], "file": file,
                })
        # The same picture on a page whose text is all there: no warning wanted.
        file = f"{world['id']}-picture-with-text.pdf"
        photo = Image.effect_noise((620, 400), 60).filter(ImageFilter.GaussianBlur(6))
        scan_page(os.path.join(docs, file), photo, 0.4, world["title"], "Page 1 of 1", world["photo"])
        load.append({"id": f"{world['id']}/picture-with-text", "layout": "picture-with-text", "kind": "false-scan-warning", "file": file, "page": 1})

        # keepPages: a short divider page was approved, then the file changed.
        divider = world["divider"]
        story = [
            [("h1", world["title"]), ("p", world["intro"]), ("p", world["after"])],
            [("h2", divider)],
            [("table", [[world["rowhead"], *world["cols"]]] + lines(world, world["owners"][1], (0, len(world["rows"]))), 1, [])],
        ]
        notice = [("h1", world["notice"][0])] + [("p", t) for t in world["notice"][1:]]
        short = [("h2", world["short_page"])]
        plain = lambda n: ""
        for name, pages_ in {
            "same": story,
            "long-page-inserted": story[:1] + [notice] + story[1:],
            "short-page-inserted": story[:1] + [short] + story[1:],
            "page-removed": story[1:],
            "divider-reworded": story[:1] + [[("h2", world["reworded"])]] + story[2:],
        }.items():
            file = f"{world['id']}-keep-{name}.pdf"
            make("reportlab", [(pages_, plain, plain, os.path.join(docs, file))])
            keep = {"page": 2, "reason": "Checked: a divider", "text": divider}
            load.append({"id": f"{world['id']}/keep/{name}", "layout": "keep-pages", "kind": "approved-page-lost" if name == "same" else "wrong-page-kept", "file": file, "page": 2, "keep": keep})
            if name != "same":
                load.append({"id": f"{world['id']}/keep/{name}/warning", "layout": "keep-pages", "kind": "change-not-reported", "file": file, "page": 2, "keep": keep})

    with open(os.path.join(folder, "made-tidy.json"), "w", encoding="utf8") as f:
        json.dump({w["id"]: tidy(w) for w in worlds}, f, ensure_ascii=False, indent=1)
        f.write("\n")
    for name, items in (("made", cases), ("load", load)):
        with open(os.path.join(folder, f"{name}.jsonl"), "w", encoding="utf8") as f:
            for c in items:
                c.pop("key", None)
                f.write(json.dumps(c, ensure_ascii=False) + "\n")
    counts = {}
    for c in cases + load:
        counts.setdefault(c["layout"], {}).setdefault(c["kind"], 0)
        counts[c["layout"]][c["kind"]] += 1
    print(len(cases), len(load), json.dumps(counts))
