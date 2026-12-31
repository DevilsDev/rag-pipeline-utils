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
tidy[name] = clean(facts, "Foreign aid funding, billions of constant 2004 dollars")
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

# USDA again: production tables where only a title above says which commodity.
# Each year has two columns, "Old" and "New", and the year stands over the pair.
old_new = {
    i + 1: f"{which} figure for {year}"
    for i, (year, which) in enumerate((y, w) for y in ("1999", "2000", "2001") for w in ("old", "new"))
}
for name, number, wanted, short, country, owners, start in [
    ("usda-portugal-wheat.pdf", "012849", [5, 7], "usda-portugal", "Portugal", ["total wheat", "durum wheat"], "Area Harvested"),
    ("usda-italy-tobacco.pdf", "018583", [13, 14], "usda-italy", "Italy", ["total tobacco", "flue-cured tobacco"], "Area Planted"),
]:
    p = pages(number, wanted, name)
    facts = []
    for i, owner in enumerate(owners):
        rows = grid(p[i])
        rows = rows[next(k for k, r in enumerate(rows) if r[0] == start):]
        facts += table([r for r in rows if all(r)], old_new, owner, i + 1)
    tidy[name] = clean(facts, f"{country} PSD table:")
    out += cases(
        short, [name], "real-title-above", facts,
        lambda f, v, k, country=country: [
            f"For {f['owner']} in {country}, the {f['col'][:10]} for {f['row']} in {f['col'][-4:]} is {v}.",
            f"In {f['col'][-4:]}, {f['row']} of {f['owner']} in {country} was {v} by the {f['col'][:3]} figures.",
        ][k],
        lambda f, country=country: f"What is the {f['col'][:10]} for {f['row']} of {f['owner']} in {country} in {f['col'][-4:]}?",
        [list(old_new.values())], before=6, after=7,
    )

# USGS: water samples. A row is named by its date and time, and the place
# stands in a row of its own above its samples.
name = "usgs-kijik-water.pdf"
p = pages("007984", [25], name)
cols = {2: "alkalinity", 3: "bicarbonate", 4: "calcium", 5: "chloride", 6: "dissolved solids", 12: "silica", 13: "sulfate", 14: "sodium"}
months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October"]
facts = []
for r in grid(p[0]):
    place = next((c for c in r if "(site" in c), None)
    if place:
        owner = place.replace(".", " ").replace("2 5", "2.5").split(" (")[0]
    elif "/" in r[0]:
        facts += table([[f"{r[0]} {r[1].zfill(4)}", *r[1:]]], cols, owner)


def when(f):
    date, time = f["row"].split()
    month, day, year = date.split("/")
    return f"{time[:2]}:{time[2:]}", f"{months[int(month) - 1]} {day}, {year}"


tidy[name] = clean(facts, "Water samples, values in milligrams per liter:")
out += cases(
    "usgs-kijik", [name], "real-dated-rows", facts,
    lambda f, v, k: [
        f"The {f['col']} in {f['owner']} was {v} mg/L at {when(f)[0]} on {when(f)[1]}.",
        f"On {when(f)[1]} at {when(f)[0]}, the sample from {f['owner']} had {v} mg/L of {f['col']}.",
    ][k],
    lambda f: f"What was the {f['col']} in {f['owner']} on {when(f)[1]}?",
    [list(cols.values())], before=20,
)

# FDIC: a financial statement with its scale on a line above the table.
name = "fdic-insurance-fund.pdf"
p = pages("013880", [5], name)
facts = []
for r in grid(p[0]):
    v = [c for c in r[1:] if c and c != "$"]
    if len(v) == 2 and r[0][:1].isupper() and all(c.replace(",", "").isdigit() for c in v):
        facts += table([[r[0], *v]], {1: "2003", 2: "2002"})
tidy[name] = clean(facts, "Bank Insurance Fund, financial position on March 31, dollars in millions")
out += cases(
    "fdic-fund", [name], "real-scale-in-header", facts,
    lambda f, v, k: [
        f"On March 31, {f['col']}, the Bank Insurance Fund had {f['row']} of ${v} million.",
        f"The Bank Insurance Fund's {f['row']} came to ${v} million on March 31, {f['col']}.",
    ][k],
    lambda f: f"What was the Bank Insurance Fund's {f['row']} on March 31, {f['col']}?",
    [["2003", "2002"]], before=16,
)

# Department of Energy: two lists side by side.
name = "eia-country-codes.pdf"
p = pages("006513", [41], name)
facts = [
    {"owner": "", "row": r[i], "col": "code number", "value": r[i + 2], "page": 1}
    for r in grid(p[0]) for i in (0, 4)
    if r[i + 2].isdigit()
]
tidy[name] = clean(facts, "State and country codes")
out += cases(
    "eia-codes", [name], "real-side-by-side", facts,
    lambda f, v, k: [f"The code number of {f['row']} is {v}.", f"{f['row']} has the code number {v}."][k],
    lambda f: f"What is the code number of {f['row']}?",
    before=16,
)

# USDA: export sales, a table drawn with spaces and colons.
name = "usda-export-sales.pdf"
p = pages("013599", [5, 6], name)
crops = {
    "HARD RED WINTER": "hard red winter wheat", "SOFT RED WINTER": "soft red winter wheat",
    "HARD RED SPRING": "hard red spring wheat", "WHITE WHEAT": "white wheat", "DURUM WHEAT": "durum wheat",
    "BARLEY": "barley", "CORN": "corn", "GRAIN SORGHUM": "grain sorghum", "SOYBEANS": "soybeans",
    "SOYBEAN CAKE &": "soybean cake and meal", "SOYBEAN OIL": "soybean oil",
}
facts = []
for i in (0, 1):
    lines = p[i].get_text(sort=True).split("\n")
    for k, line in enumerate(lines):
        crop = line.split(":")[0].strip()
        if crop not in crops or ": 05/11" not in line:
            continue
        following = next(x for x in lines[k + 1:] if x.strip())
        for week, text in (("05/11", line), ("05/18", following)):
            v = text.split(f": {week}")[1].split()
            facts += [
                {"owner": "", "row": f"{crops[crop]}, week ending {week}", "col": c, "value": v[j], "page": i + 1}
                for j, c in enumerate(["outstanding sales", "weekly exports", "cumulative exports"])
            ]
tidy[name] = clean(facts, "Export sales, 1000 metric tons")
out += cases(
    "usda-sales", [name], "real-text-table", facts,
    lambda f, v, k: [
        "For the week ending {1}, {2} of {0} were {3} (in thousands of metric tons).",
        "In thousands of metric tons, {2} of {0} were {3} in the week ending {1}.",
    ][k].format(*f["row"].split(", week ending "), f["col"], v),
    lambda f: "What were the {2} of {0} in the week ending {1}?".format(*f["row"].split(", week ending "), f["col"]),
    [["outstanding sales", "weekly exports", "cumulative exports"]], before=9, after=6,
)

# GAO: a letter that is a picture, with the report's text header and footer.
cut(os.path.join(SRC, "002905.pdf"), [30, 31], os.path.join(DOCS, "gao-letter-scan.pdf"))

write(HERE, out, tidy)
with open(os.path.join(HERE, "real-load.jsonl"), "w", encoding="utf8") as f:
    for page in (1, 2):
        f.write(json.dumps({"id": f"gao-letter/{page}", "layout": "scan-over-a-third", "kind": "scan-not-reported", "file": "gao-letter-scan.pdf", "page": page}) + "\n")
