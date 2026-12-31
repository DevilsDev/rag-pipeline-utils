"""The open part's made documents. Usage: python made.py"""

import os

from made_lib import build


def rows(cols, *items):
    """label, a phrase for the answer, the amounts of the first policy, and of
    the second. The second has the first's amounts in another order."""
    return [{"label": l, "phrase": p, "values": v} for l, p, v in items]


def world(**w):
    w.setdefault("name", w["short"])
    return w


pets = ["Basic", "Plus"]
P = lambda a, b: {"Basic": a, "Plus": b}
bikes = ["City", "Touring"]
B = lambda a, b: {"City": a, "Touring": b}
halls = ["Members", "Guests"]
H = lambda a, b: {"Members": a, "Guests": b}

WORLDS = [
    world(
        id="pets", title="Pet insurance: what we pay", owners=pets,
        intro="This booklet shows what we pay when your pet is ill or hurt. Keep it with your policy papers.",
        columns_say="The table shows the most we pay in a year under each policy.",
        heading={"Basic": "Basic policy", "Plus": "Plus policy"}, short={"Basic": "Basic policy", "Plus": "Plus policy"},
        name={"Basic": "the Basic policy", "Plus": "the Plus policy"},
        rowhead="Treatment", cols=["Yearly limit", "Excess"], cuts=[5, 3, 6],
        rows=rows(None,
            ("Surgery", "surgery", P(["€4,000", "€250"], ["€6,500", "€100"])),
            ("Hospital stay", "a hospital stay", P(["€6,500", "€100"], ["€4,000", "€250"])),
            ("Dental care", "dental care", P(["€300", "€45"], ["€850", "€20"])),
            ("Vaccinations", "vaccinations", P(["€850", "€20"], ["€300", "€45"])),
            ("X-rays and scans", "X-rays and scans", P(["€1,200", "€60"], ["€1,900", "€35"])),
            ("Medicines", "medicines", P(["€1,900", "€35"], ["€1,200", "€60"])),
            ("Physiotherapy", "physiotherapy", P(["€420", "€15"], ["€560", "€25"])),
            ("Special diet food", "special diet food", P(["€560", "€25"], ["€420", "€15"])),
        ),
        say=lambda o, r, c, v, k: [
            [f"Under {o}, the yearly limit for {r['phrase']} is {v}.", f"With {o}, we pay up to {v} a year for {r['phrase']}."],
            [f"The excess for {r['phrase']} is {v} under {o}.", f"Under {o}, you pay an excess of {v} for {r['phrase']}."],
        ][c][k],
        ask=lambda o, r, c: [f"What is the yearly limit for {r['phrase']} under {o}?", f"What is the excess for {r['phrase']} under {o}?"][c],
        gap=lambda o, r, c, k: [f"The documents don't say what the yearly limit for {r['phrase']} is under {o}.", f"There is no information about the yearly limit for {r['phrase']} under {o}."][k],
        missing=[("What is the yearly limit for hearing aids under the Plus policy?", "The documents don't say what the yearly limit for hearing aids is under the Plus policy.")],
        after="Send us the vet's bill within a month of the visit.",
        notice=["Change of address", "Our office has moved to a new building near the station.", "Letters sent to the old address are passed on until the end of June. Please use the new address from now on, and tell your vet."],
        divider="Part Two: Plus policy", reworded="Part Two: Basic policy", short_page="Notes",
        footer="Pet insurance booklet", scans=[0.2, 0.3, 0.32, 0.35, 0.45, 1.0],
        photo=["A dog waits for its yearly check at one of our partner clinics. The vet looks at its teeth, ears", "and heart, and writes the results in the pet passport, which you can bring to any other clinic."],
    ),
    world(
        id="bikes", title="Bicycle hire: prices and deposits", owners=bikes,
        intro="Prices are the same at all our shops. Helmets and locks are included with every bicycle.",
        columns_say="The table shows the hire price per bicycle type.",
        heading={"City": "City bikes", "Touring": "Touring bikes"}, short={"City": "City bike", "Touring": "Touring bike"},
        name={"City": "a city bike", "Touring": "a touring bike"},
        rowhead="Hire period", cols=["Price", "Deposit"], cuts=[4, 5, 6],
        rows=rows(None,
            ("One hour", "one hour", B(["$6", "$40"], ["$9", "$70"])),
            ("Half a day", "half a day", B(["$14", "$50"], ["$19", "$80"])),
            ("One day", "one day", B(["$22", "$80"], ["$31", "$50"])),
            ("Weekend", "a weekend", B(["$38", "$110"], ["$52", "$95"])),
            ("One week", "one week", B(["$75", "$95"], ["$96", "$110"])),
            ("Two weeks", "two weeks", B(["$128", "$160"], ["$149", "$210"])),
            ("One month", "one month", B(["$205", "$210"], ["$264", "$160"])),
            ("Summer season", "the summer season", B(["$390", "$300"], ["$455", "$350"])),
        ),
        say=lambda o, r, c, v, k: [
            [f"Hiring {o} for {r['phrase']} costs {v}.", f"The price of {o} for {r['phrase']} is {v}."],
            [f"The deposit for {o} hired for {r['phrase']} is {v}.", f"You pay a deposit of {v} when you hire {o} for {r['phrase']}."],
        ][c][k],
        ask=lambda o, r, c: [f"How much does {o} cost for {r['phrase']}?", f"What is the deposit for {o} for {r['phrase']}?"][c],
        gap=lambda o, r, c, k: [f"The documents don't give a price for hiring {o} for {r['phrase']}.", f"The price of {o} for {r['phrase']} is not mentioned."][k],
        missing=[("What does a child seat cost?", "The documents don't say what a child seat costs.")],
        after="Bring the bicycle back to the shop where you hired it.",
        notice=["Path closed for repairs", "The river path between the mill and the old bridge is closed until further notice.", "Please follow the yellow signs through the village. Our shops have a free map with the other route, and staff can mark the steep parts for you."],
        divider="Section 2: Touring bikes", reworded="Section 2: City bikes", short_page="Our shops",
        footer="Price list", scans=[0.25, 0.31, 0.34, 0.4, 0.6],
        photo=["Our shop at the harbour opens early in summer. You can leave your bags there while you ride,", "and the staff will pump up your tyres and check your brakes before you leave, free of charge."],
    ),
    world(
        id="halls", title="Community centre room rates", owners=halls,
        intro="Rooms can be booked by the hour. The centre is run by volunteers, so please leave the rooms tidy.",
        columns_say="The table shows the hourly rate for members and for guests.",
        heading={"Members": "Rates for members", "Guests": "Rates for guests"}, short={"Members": "Members", "Guests": "Guests"},
        name={"Members": "members", "Guests": "guests"},
        rowhead="Room", cols=["Hourly rate", "Cleaning fee"], cuts=[6, 4, 5],
        rows=rows(None,
            ("Main hall", "the main hall", H(["£48", "£65"], ["£72", "£90"])),
            ("Small hall", "the small hall", H(["£31", "£40"], ["£44", "£55"])),
            ("Kitchen", "the kitchen", H(["£17", "£30"], ["£26", "£45"])),
            ("Dance studio", "the dance studio", H(["£26", "£45"], ["£17", "£30"])),
            ("Pottery room", "the pottery room", H(["£23", "£52"], ["£35", "£38"])),
            ("Music room", "the music room", H(["£35", "£38"], ["£23", "£52"])),
            ("Meeting room", "the meeting room", H(["£12", "£18"], ["£19", "£24"])),
            ("Garden terrace", "the garden terrace", H(["£19", "£24"], ["£12", "£18"])),
        ),
        say=lambda o, r, c, v, k: [
            [f"For {o}, {r['phrase']} costs {v} an hour.", f"{o.capitalize()} pay {v} an hour for {r['phrase']}."],
            [f"The cleaning fee for {r['phrase']} is {v} for {o}.", f"{o.capitalize()} pay a cleaning fee of {v} for {r['phrase']}."],
        ][c][k],
        ask=lambda o, r, c: [f"What do {o} pay per hour for {r['phrase']}?", f"What is the cleaning fee for {r['phrase']} for {o}?"][c],
        gap=lambda o, r, c, k: [f"The documents don't say what {o} pay per hour for {r['phrase']}.", f"I couldn't find the hourly rate of {r['phrase']} for {o} in the documents."][k],
        missing=[("What do guests pay for the car park?", "The documents don't say what guests pay for the car park.")],
        after="Pick up the key from the office on the day of your booking.",
        notice=["Volunteers wanted", "We are looking for people who like gardening to help on Saturday mornings.", "No experience is needed, and tools are there for everyone. Tea and cake are served afterwards. Write your name on the list at the front desk."],
        divider="Rates for guests", reworded="Rates for members", short_page="House rules",
        footer="Room rates", scans=[0.28, 0.33, 0.36, 0.5],
        photo=["The main hall was painted last spring by our volunteers. It has a new wooden floor, a stage with", "curtains and lights, and wide doors to the garden, so it is easy to reach with a wheelchair."],
    ),
]

if __name__ == "__main__":
    build(WORLDS, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
