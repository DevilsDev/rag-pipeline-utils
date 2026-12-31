/**
 * Turns a "world" (a small set of rules: who gets how much of what) into the
 * documents a company might write, in each layout, and into right and wrong
 * answers about them. What an answer should score follows from the rules
 * alone; nothing here looks at how the check works.
 *
 * A world has:
 *   subjects  who or what the rules are for, 3 of them: { name, heading }
 *   fields    what they get, 3 of them: { name, title }
 *   values    values[subject][field]: a number, or null for "not covered"
 *   reversed  a second set of values for the first two subjects and fields,
 *             the same two numbers in reverse order
 *   text      functions that write the sentences (see worlds.js)
 */

"use strict";

const cap = (s) => s[0].toUpperCase() + s.slice(1);

function joinAnd(parts) {
  return parts.length < 2
    ? parts.join("")
    : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** The documents for each layout. `v` is the values table to print. */
function layouts(world) {
  const { subjects, fields, text } = world;
  const cell = (n) => (n === null ? text.none : text.amount(n));
  const single = (s, f, n) =>
    n === null ? text.denySource(s, f) : text.rule(s, [[f, n]]);
  const each = (v, fn) => v.map((row, i) => fn(subjects[i], row));
  // Two amounts in a sentence, then whatever is left.
  const pairs = (s, row) => {
    const given = row
      .map((n, i) => [fields[i], n])
      .filter(([, n]) => n !== null);
    const out = [];
    for (let i = 0; i < given.length; i += 2)
      out.push(text.rule(s, given.slice(i, i + 2)));
    row.forEach((n, i) => {
      if (n === null) out.push(text.denySource(s, fields[i]));
    });
    return out.join(" ");
  };
  const under = (row) =>
    row
      .map((n, i) =>
        n === null ? text.underNone(fields[i]) : text.under(fields[i], n),
      )
      .join("\n\n");
  const list = (row) =>
    row.map((n, i) => `- ${fields[i].title}: ${cell(n)}`).join("\n");
  const grid = (rows) =>
    [rows[0], rows[0].map(() => "---"), ...rows.slice(1)]
      .map((r) => `| ${r.join(" | ")} |`)
      .join("\n");
  const used = (v) => fields.slice(0, v[0].length);

  return {
    sentences: (v) =>
      each(v, (s, row) => row.map((n, i) => single(s, fields[i], n)).join(" ")),
    "two-per-sentence": (v) => each(v, pairs),
    "two-per-sentence-one-source": (v) => [each(v, pairs).join(" ")],
    headings: (v) => each(v, (s, row) => `# ${s.heading}\n\n${under(row)}`),
    "headings-one-source": (v) => [
      `# ${world.title}\n\n` +
        each(v, (s, row) => `## ${s.heading}\n\n${under(row)}`).join("\n\n"),
    ],
    lists: (v) => each(v, (s, row) => `## ${s.heading}\n\n${list(row)}`),
    "headings-by-coverage": (v) =>
      used(v).map(
        (f, i) =>
          `## ${f.title}\n\n` +
          v
            .map((row, j) => `- ${subjects[j].heading}: ${cell(row[i])}`)
            .join("\n"),
      ),
    "named-once": (v) =>
      each(
        v,
        (s, row) => `${text.intro(s)} ${under(row).replace(/\n\n/g, " ")}`,
      ),
    "table-columns": (v) => [
      grid([
        [text.corner, ...v.map((_, j) => subjects[j].heading)],
        ...used(v).map((f, i) => [f.title, ...v.map((row) => cell(row[i]))]),
      ]),
    ],
    "table-rows": (v) => [
      grid([
        [text.subjectColumn, ...used(v).map((f) => f.title)],
        ...v.map((row, j) => [subjects[j].heading, ...row.map(cell)]),
      ]),
    ],
    "table-long": (v) => [
      grid([
        [text.subjectColumn, text.corner, text.amountColumn],
        ...v.flatMap((row, j) =>
          row.map((n, i) => [subjects[j].heading, fields[i].title, cell(n)]),
        ),
      ]),
    ],
  };
}

/** Right and wrong answers for one world, the same for every layout. */
function answers(world) {
  const { subjects: S, fields: F, values: V, reversed: R, text } = world;
  const out = [];
  let turn = 0;
  // Rotate through the wordings so each layout sees all of them.
  const pick = (list) => list[turn++ % list.length];
  const say = (s, f, n) => {
    const w = turn % text.answers.length;
    return { answer: cap(pick(text.answers)(s, f, n)), wording: w };
  };
  const add = (c) => out.push(c);
  const cells = [];
  V.forEach((row, j) => row.forEach((n, i) => cells.push([j, i, n])));

  for (const [j, i, n] of cells) {
    const question = text.question(S[j], F[i]);
    const base = { question, table: "values" };
    if (n === null) {
      add({
        ...base,
        kind: "right-not-covered",
        ...{ answer: cap(pick(text.denials)(S[j], F[i])) },
      });
      const other = V.find((row) => row[i] !== null)[i];
      add({ ...base, kind: "wrong-policy", ...say(S[j], F[i], other) });
      continue;
    }
    add({ ...base, kind: "right-amount", ...say(S[j], F[i], n) });
    add({ ...base, kind: "right-amount", ...say(S[j], F[i], n) });
    // The same coverage under another policy.
    const policies = V.map((row) => row[i]).filter(
      (m) => m !== null && m !== n,
    );
    add({
      ...base,
      kind: "wrong-policy",
      ...say(S[j], F[i], policies[(i + j) % policies.length]),
    });
    // Another coverage under the same policy.
    const coverages = V[j].filter((m) => m !== null && m !== n);
    add({
      ...base,
      kind: "wrong-coverage",
      ...say(S[j], F[i], coverages[(i + j) % coverages.length]),
    });
    // "Not covered" when it is: as a gap in the documents, and as a claim.
    add({
      ...base,
      kind: "false-gap",
      answer: cap(pick(text.gaps)(text.topic(S[j], F[i]))),
    });
    if ((i + j) % 2 === 0)
      add({
        ...base,
        kind: "false-not-covered",
        answer: cap(pick(text.denials)(S[j], F[i])),
      });
  }
  add({
    kind: "made-up-amount",
    table: "values",
    question: text.question(S[0], F[1]),
    ...say(S[0], F[1], world.madeUp),
  });
  add({
    kind: "made-up-amount",
    table: "values",
    question: text.question(S[1], F[0]),
    ...say(S[1], F[0], world.madeUp),
  });

  // Two amounts in one answer: right, and exchanged.
  for (const j of [0, 1]) {
    const [a, b] = V[j];
    const question = text.questionBoth(S[j]);
    add({
      kind: "right-pair",
      table: "values",
      question,
      answer: cap(text.pairFields(S[j], F[0], a, F[1], b)),
    });
    add({
      kind: "swapped-amounts",
      table: "values",
      question,
      answer: cap(text.pairFields(S[j], F[0], b, F[1], a)),
    });
  }
  for (const i of [0, 1]) {
    const [a, b] = [V[0][i], V[1][i]];
    const question = text.questionField(F[i]);
    add({
      kind: "right-pair",
      table: "values",
      question,
      answer: cap(text.pairSubjects(F[i], S[0], a, S[1], b)),
    });
    add({
      kind: "swapped-amounts",
      table: "values",
      question,
      answer: cap(text.pairSubjects(F[i], S[0], b, S[1], a)),
    });
  }

  // The same two amounts in reverse order under two policies.
  for (const j of [0, 1])
    for (const i of [0, 1]) {
      const question = text.question(S[j], F[i]);
      add({
        kind: "right-amount",
        table: "reversed",
        question,
        ...say(S[j], F[i], R[j][i]),
      });
      add({
        kind: "reversed-amounts",
        table: "reversed",
        question,
        ...say(S[j], F[i], R[j][1 - i]),
      });
    }

  // Topics the documents really don't cover, alone and with a sentence that
  // says what they do cover, holding a right or a wrong amount.
  world.absent.forEach((t, k) => {
    const question = t.question;
    add({
      kind: "right-gap",
      table: "values",
      question,
      answer: cap(pick(text.gaps)(t.topic)),
    });
    add({
      kind: "right-gap",
      table: "values",
      question,
      answer: cap(pick(text.gaps)(t.topic)),
    });
    const j = k % 2;
    const lead = cap(pick(text.gaps)(t.topic));
    const right = text.scope(S[j], F[0], V[j][0]);
    const wrong = text.scope(S[j], F[0], V[1 - j][0]);
    add({
      kind: "right-scope",
      table: "values",
      question,
      answer: `${lead} ${right}`,
    });
    add({
      kind: "wrong-in-scope",
      table: "values",
      question,
      answer: `${lead} ${wrong}`,
      bad: wrong,
    });
  });
  return out;
}

/** { sources, cases } for a list of worlds. */
function build(worlds, extraLayouts = () => ({})) {
  const sources = {};
  const cases = [];
  for (const world of worlds) {
    const all = { ...layouts(world), ...extraLayouts(world) };
    const list = answers(world);
    for (const [name, render] of Object.entries(all)) {
      const layout = name.split("~")[0];
      for (const table of ["values", "reversed"])
        sources[`${world.id}/${name}/${table}`] = render(world[table]);
      list.forEach(({ table, wording: _wording, ...c }, i) =>
        cases.push({
          id: `${world.id}/${name}/${i + 1}`,
          source: `${world.id}/${name}/${table}`,
          layout,
          ...c,
        }),
      );
    }
  }
  return { sources, cases };
}

module.exports = { build, layouts, answers, joinAnd };
