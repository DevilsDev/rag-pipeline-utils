"""The open part's real documents. Usage: python real.py <folder with the GovDocs1 PDFs>"""

import json
import os
import sys

import pymupdf

from real_lib import cases, clean, cut, grid, write

SRC = sys.argv[1]
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(HERE, "docs")


def pages(number, wanted, name):
    source = os.path.join(SRC, f"{number}.pdf")
    cut(source, wanted, os.path.join(DOCS, name))
    doc = pymupdf.open(source)
    return [doc[p - 1] for p in wanted]


def table(page_rows, columns, owner="", page=1, name=0):
    return [
        {"owner": owner, "row": r[name], "col": label, "value": r[i], "page": page}
        for r in page_rows
        for i, label in columns.items()
        if r[name]
    ]


out = []
tidy = {}

# USDA: export table with five year columns; page 2 has no header row.
name = "usda-biofuel-exports.pdf"
p = pages("000270", [13, 14], name)
years = {i + 2: y for i, y in enumerate(["2002", "2003", "2004", "2005", "2006"])}
nice = {
    "SUNFLOWER SEEDS": "sunflower seeds", "RAPE OR COLZA SEEDS": "rape or colza seeds",
    "SUN/SAFFLOWER CRUDE": "crude sun/safflower oil", "SUN/SAFFLOWER REFIN": "refined sun/safflower oil",
    "SOYBEAN OIL": "soybean oil", "CORN STARCH": "corn starch", "CORN (MAIZE)": "corn (maize)",
    "CHIPS,CONIFEROUS": "coniferous chips", "SAWDUST,WASTE,SCRAP": "sawdust, waste and scrap",
    "CHIPS,NONCONIFEROUS": "nonconiferous chips",
}
facts = [
    f for i in (0, 1)
    for f in table([r for r in grid(p[i]) if r[1] in nice], years, page=i + 1, name=1)
]
tidy[name] = clean(facts, "Russia biofuel source exports, metric tons")
out += cases(
    "usda-biofuel", [name], "real-header-missing", facts,
    lambda f, v, k: [
        f"In {f['col']}, exports of {nice[f['row']]} were {v} metric tons.",
        f"Russia exported {v} metric tons of {nice[f['row']]} in {f['col']}.",
    ][k],
    lambda f: f"How much {nice[f['row']]} did Russia export in {f['col']}?",
    [list(years.values())],
)

# USDA: header repeated on page 2, unruled blank cells.
name = "usda-caribbean-vegetables.pdf"
p = pages("013359", [2, 3], name)
cols = {1: "the US", 2: "the EU", 3: "Canada", 4: "Total"}
facts = [
    f for i in (0, 1)
    for f in table([r for r in grid(p[i]) if r[0] not in ("Importing Country", "Total")], cols, page=i + 1)
]
for f in facts:
    f["row"] = f["row"].rstrip("*")
place = lambda r: ("the " if r in ("Netherlands Antilles", "Bahamas", "Dominican Republic", "British Virgin Islands", "Cayman Islands") else "") + r
from_ = lambda c: "in total" if c == "Total" else f"from {c}"
tidy[name] = clean(facts, "Vegetable Exports to the Caribbean from Major Suppliers (US$ 000s)")
out += cases(
    "usda-vegetables", [name], "real-header-repeated", facts,
    lambda f, v, k: (
        f"In thousands of US dollars, vegetable exports to {place(f['row'])} were {v} in total."
        if f["col"] == "Total"
        else [
            f"In thousands of US dollars, vegetable exports from {f['col']} to {place(f['row'])} were {v}.",
            f"Vegetable exports from {f['col']} to {place(f['row'])} were {v} (in thousands of US dollars).",
        ][k]
    ),
    lambda f: f"What were vegetable exports to {place(f['row'])} {from_(f['col'])}?",
    [list(cols.values())],
)
# "(US$ 000s)" stands above the table, and the answer says "thousand".
out += cases(
    "usda-vegetables-scale", [name], "real-scale-in-header", facts,
    lambda f, v, k: f"Vegetable exports to {place(f['row'])} {from_(f['col'])} were ${v} thousand.",
    lambda f: f"What were vegetable exports to {place(f['row'])} {from_(f['col'])}?",
    before=4, after=4, kinds=["right-value", "other-row"],
)

# Department of Energy: refunds per firm, no header on page 2.
name = "doe-refund-order.pdf"
p = pages("012859", [4, 5], name)
cols = {2: "volume", 3: "refund"}
facts = [
    f for i in (0, 1)
    for f in table([r for r in grid(p[i]) if r[0][:2] in ("RC", "RF", "RK", "RR")], cols, page=i + 1, name=1)
]
seen = [f["row"] for f in facts if f["col"] == "refund"]
facts = [f for f in facts if seen.count(f["row"]) == 1 and not f["row"].startswith(("ATLANTIC CONTAINER", "BRITISH AIRWAYS"))]
tidy[name] = clean(facts, "Refunds per firm")
out += cases(
    "doe-refund", [name], "real-header-missing", facts,
    lambda f, v, k: (
        [f"{f['row']} gets a refund of {v}.", f"The refund for {f['row']} is {v}."][k]
        if f["col"] == "refund" else f"The volume of {f['row']} is {v}."
    ),
    lambda f: f"What is the {f['col']} for {f['row']}?",
)

# USDA: two tables on two pages with mostly the same rows. Only the title says
# which is which (animals in 1,000 head, and pork).
name = "usda-ukraine-swine.pdf"
p = pages("013776", [11, 12], name)
cols = {3: "2007", 6: "2008", 7: "2009"}
rows = ["Other Imports", "Total Imports", "Total Supply", "Other Exports", "Total Exports", "Total Distribution", "Trade Balance", "Total Beginning Stocks", "Production (Pig Crop)", "Production", "Total Slaughter", "Loss", "Total Dom. Consumption"]
facts = []
for i, owner in enumerate(["swine", "pork"]):
    facts += table([r for r in grid(p[i]) if r[0] in rows], cols, owner, i + 1)
tidy[name] = clean(facts, "Ukraine PSD table, New Post Data:")
out += cases(
    "usda-swine", [name], "real-title-above", facts,
    lambda f, v, k: [
        f"For Ukraine {f['owner']}, the new post data give {f['row']} of {v} in {f['col']}.",
        f"In the Ukraine {f['owner']} PSD table, {f['row']} for {f['col']} is {v} in the new post data.",
    ][k],
    lambda f: f"What is {f['row']} for {f['owner']} in {f['col']}, by the new post data?",
    [list(cols.values())], before=6, after=7,
)

# Treasury: header repeated, dashes for no value.
name = "treasury-equitable-sharing.pdf"
p = pages("002986", [73, 74], name)
states = {}
for i in (0, 1):
    for r in grid(p[i]):
        cells = [c for c in r if c]
        if len(cells) == 3 and cells[0][0].isupper() and not cells[0].startswith(("State", "Subtotal", "Total")):
            states[cells[0]] = (i + 1, cells[1].replace("$ ", "$"), cells[2].replace("$ ", "$"))
facts = [
    {"owner": "", "row": s, "col": c, "value": v[1 + j], "page": v[0]}
    for s, v in states.items() for j, c in enumerate(["currency", "property"])
]
tidy[name] = clean(facts, "Equitable Sharing (dollars in thousands): value")
out += cases(
    "treasury-sharing", [name], "real-header-repeated", facts,
    lambda f, v, k: [
        f"In thousands of dollars, the {f['col']} value for {f['row']} is {v.replace('$', '')}.",
        f"The {f['col']} value for {f['row']} is {v.replace('$', '')} (in thousands of dollars).",
    ][k],
    lambda f: f"What {f['col']} value was shared with {f['row']}?",
    [["currency", "property"]],
)
out += cases(
    "treasury-sharing-scale", [name], "real-scale-in-header", facts,
    lambda f, v, k: f"The {f['col']} value for {f['row']} was ${v.replace('$', '')} thousand.",
    lambda f: f"What {f['col']} value was shared with {f['row']}?",
    before=4, after=4, kinds=["right-value", "other-row"],
)

# NIOSH: the same rooms in the morning and in the afternoon, one table per
# page. "Morning" and "Afternoon" are rows of their own. First reading only.
name = "niosh-air-quality.pdf"
p = pages("001780", [17, 18], name)
facts = []
for i, owner in enumerate(["morning", "afternoon"]):
    for r in grid(p[i]):
        if r[0].startswith(("AHU", "Outside")) and r[1]:
            for j, c in enumerate(["CO2", "temperature", "relative humidity"]):
                facts.append({"owner": owner, "row": r[0].replace("AHU #", "AHU#"), "col": c, "value": r[j + 1], "page": i + 1})
unit = {"CO2": " ppm", "temperature": " °F", "relative humidity": "%"}
where = lambda r: r if r.startswith("AHU") else "the outside of the building"
# "Other row" means another room: the later readings of a room aren't used.
tidy[name] = clean(facts, "First readings in the")
out += cases(
    "niosh-air", [name], "real-title-above", facts,
    lambda f, v, k: [
        f"In the {f['owner']}, the first {f['col']} reading at {where(f['row'])} was {v}{unit[f['col']]}.",
        f"The first {f['owner']} reading of {f['col']} at {where(f['row'])} was {v}{unit[f['col']]}.",
    ][k],
    lambda f: f"What was the first {f['owner']} {f['col']} reading at {where(f['row'])}?",
    before=6, after=8,
)

# Congressional Research Service: long table by year, header repeated.
name = "crs-foreign-aid.pdf"
p = pages("003690", [36, 37], name)
cols = {1: "aid", 2: "share of GDP"}
facts = [f for i in (0, 1) for f in table([r for r in grid(p[i]) if r[0].isdigit()], cols, page=i + 1)]
tidy[name] = clean(facts, "Foreign aid funding")
out += cases(
    "crs-aid", [name], "real-header-repeated", [f for f in facts if f["col"] == "share of GDP"],
    lambda f, v, k: [
        f"In fiscal year {f['row']}, foreign aid was {v} of GDP.",
        f"Foreign aid was {v} of GDP in fiscal year {f['row']}.",
    ][k],
    lambda f: f"How high was foreign aid in {f['row']} as a share of GDP?",
)
out += cases(
    "crs-aid-scale", [name], "real-scale-in-header", [f for f in facts if f["col"] == "aid"],
    lambda f, v, k: [
        f"Foreign aid in fiscal year {f['row']} was {v} billion in constant 2004 dollars.",
        f"In {f['row']}, foreign aid funding came to {v} billion in constant 2004 dollars.",
    ][k],
    lambda f: f"How high was foreign aid in {f['row']}?",
    before=4, after=4, kinds=["right-value", "other-row"],
)

# NOAA: stations with positions, header repeated.
name = "noaa-lobster-stations.pdf"
p = pages("009152", [6, 7], name)
cols = {4: "depth"}
facts = [f for i in (0, 1) for f in table([r for r in grid(p[i]) if r[0].isdigit()], cols, page=i + 1)]
tidy[name] = clean(facts, "Stations, fathoms")
out += cases(
    "noaa-stations", [name], "real-header-repeated", facts,
    lambda f, v, k: [
        f"The depth at station {f['row']} was {v} fathoms.",
        f"Station {f['row']} was {v} fathoms deep.",
    ][k],
    lambda f: f"How deep was station {f['row']}?",
)

# GAO: a letter that is a picture, with the report's text header and footer.
cut(os.path.join(SRC, "002905.pdf"), [30, 31], os.path.join(DOCS, "gao-letter-scan.pdf"))

write(HERE, out, tidy)
with open(os.path.join(HERE, "real-load.jsonl"), "w", encoding="utf8") as f:
    for page in (1, 2):
        f.write(json.dumps({"id": f"gao-letter/{page}", "layout": "scan-over-a-third", "kind": "scan-not-reported", "file": "gao-letter-scan.pdf", "page": page}) + "\n")
