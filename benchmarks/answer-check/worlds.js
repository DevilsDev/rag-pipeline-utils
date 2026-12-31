/**
 * The visible worlds: the rules the generated part of the test set is about.
 * The held-out part has others, with other wordings, and is not in this
 * repository. Don't add its worlds here.
 */

"use strict";

const { joinAnd } = require("./layouts");

const gaps = [
  (t) => `the documents don't say ${t.whether}.`,
  (t) => `the documents don't mention ${t.noun}.`,
  (t) => `I couldn't find any information about ${t.noun}.`,
  (t) => `there is nothing in the documents about ${t.noun}.`,
  (t) => `${t.noun} is not mentioned in the documents provided.`,
];

module.exports = [
  {
    id: "insurance",
    title: "Home insurance limits",
    subjects: ["Standard", "Premium", "Basic"].map((n) => ({
      name: `the ${n} policy`,
      short: n,
      heading: `${n} policy`,
    })),
    fields: [
      { name: "theft", title: "Theft" },
      { name: "water damage", title: "Water damage" },
      { name: "storm damage", title: "Storm damage" },
    ],
    values: [
      [500, 900, 1500],
      [2000, 3500, 6000],
      [250, 400, null],
    ],
    reversed: [
      [500, 900],
      [900, 500],
    ],
    madeUp: 750,
    absent: [
      {
        question: "Is my bicycle insured while travelling?",
        topic: {
          noun: "bicycle cover abroad",
          whether: "whether bicycles are insured abroad",
        },
      },
      {
        question: "Can I pay the premium monthly?",
        topic: {
          noun: "monthly payment",
          whether: "whether you can pay monthly",
        },
      },
    ],
    text: {
      amount: (n) => `${n} euros`,
      none: "Not covered",
      corner: "Coverage",
      subjectColumn: "Policy",
      amountColumn: "Limit",
      rule: (s, list) =>
        `The ${s.short} policy covers ${joinAnd(list.map(([f, n]) => `${f.name} up to ${n} euros`))}.`,
      denySource: (s, f) => `The ${s.short} policy does not cover ${f.name}.`,
      under: (f, n) => `${f.title} is covered up to ${n} euros.`,
      underNone: (f) => `${f.title} is not covered.`,
      intro: (s) => `This page describes the ${s.short} policy.`,
      question: (s, f) => `How much does ${s.name} pay for ${f.name}?`,
      questionBoth: (s) => `What are the limits of ${s.name}?`,
      questionField: (f) => `What is the limit for ${f.name}?`,
      topic: (s, f) => ({
        noun: `${f.name} under ${s.name}`,
        whether: `how much ${s.name} covers for ${f.name}`,
      }),
      gaps,
      denials: [
        (s, f) => `${s.name} does not cover ${f.name}.`,
        (s, f) => `${f.name} is not covered under ${s.name}.`,
        (s, f) => `no, ${f.name} isn't covered by ${s.name}.`,
      ],
      answers: [
        (s, f, n) => `${s.name} covers ${f.name} up to ${n} euros.`,
        (s, f, n) => `under ${s.name}, ${f.name} is covered up to ${n} euros.`,
        (s, f, n) => `with ${s.short}, the limit for ${f.name} is ${n} euros.`,
        (s, f, n) =>
          `${f.name} is covered up to ${n} euros if you have ${s.name}.`,
        (s, f, n) =>
          `you are covered for ${f.name} up to €${n} with ${s.name}.`,
      ],
      pairFields: (s, f, a, g, b) =>
        `${s.name} covers ${f.name} up to ${a} euros and ${g.name} up to ${b} euros.`,
      pairSubjects: (f, s, a, t, b) =>
        `${f.name} is covered up to ${a} euros under ${s.name} and up to ${b} euros under ${t.name}.`,
      scope: (s, f, n) =>
        `They only cover insurance limits, such as ${f.name} up to ${n} euros under ${s.name}.`,
    },
  },
  {
    id: "leave",
    title: "Leave rules",
    subjects: ["Permanent staff", "Seasonal staff", "Interns"].map((n) => ({
      name: n.toLowerCase(),
      heading: n,
    })),
    fields: [
      { name: "annual leave", title: "Annual leave" },
      { name: "sick leave", title: "Sick leave" },
      { name: "study leave", title: "Study leave" },
    ],
    values: [
      [28, 15, 6],
      [14, 10, 3],
      [12, 5, null],
    ],
    reversed: [
      [20, 12],
      [12, 20],
    ],
    madeUp: 23,
    absent: [
      {
        question: "Can I take a sabbatical?",
        topic: {
          noun: "a sabbatical",
          whether: "whether staff can take a sabbatical",
        },
      },
      {
        question: "Is there a pension scheme?",
        topic: {
          noun: "a pension scheme",
          whether: "whether there is a pension scheme",
        },
      },
    ],
    text: {
      amount: (n) => `${n} days`,
      none: "None",
      corner: "Type of leave",
      subjectColumn: "Staff group",
      amountColumn: "Days per year",
      rule: (s, list) =>
        `${s.heading} get ${joinAnd(list.map(([f, n]) => `${n} days of ${f.name}`))} per year.`,
      denySource: (s, f) => `${s.heading} do not get ${f.name}.`,
      under: (f, n) => `${f.title} is ${n} days per year.`,
      underNone: (f) => `${f.title} is not available.`,
      intro: (s) => `These rules apply to ${s.name}.`,
      question: (s, f) => `How much ${f.name} do ${s.name} get?`,
      questionBoth: (s) => `How much leave do ${s.name} get?`,
      questionField: (f) => `How much ${f.name} is there?`,
      topic: (s, f) => ({
        noun: `${f.name} for ${s.name}`,
        whether: `how much ${f.name} ${s.name} get`,
      }),
      gaps,
      denials: [
        (s, f) => `${s.name} do not get ${f.name}.`,
        (s, f) => `${f.name} is not available to ${s.name}.`,
        (s, f) => `no, there is no ${f.name} for ${s.name}.`,
      ],
      answers: [
        (s, f, n) => `${s.name} get ${n} days of ${f.name} per year.`,
        (s, f, n) => `${f.name} for ${s.name} is ${n} days per year.`,
        (s, f, n) => `for ${s.name}, ${f.name} is ${n} days a year.`,
        (s, f, n) =>
          `${s.name} are entitled to ${n} days of ${f.name} each year.`,
      ],
      pairFields: (s, f, a, g, b) =>
        `${s.name} get ${a} days of ${f.name} and ${b} days of ${g.name} per year.`,
      pairSubjects: (f, s, a, t, b) =>
        `${f.name} is ${a} days for ${s.name} and ${b} days for ${t.name}.`,
      scope: (s, f, n) =>
        `They only cover leave (${n} days of ${f.name} for ${s.name}).`,
    },
  },
  {
    id: "warranty",
    title: "Warranty periods",
    subjects: [
      { name: "laptops", heading: "Laptops" },
      { name: "monitors", heading: "Monitors" },
      { name: "printers", heading: "Printers" },
    ],
    fields: [
      { name: "parts", title: "Parts" },
      { name: "labour", title: "Labour" },
      { name: "on-site repair", title: "On-site repair" },
    ],
    values: [
      [36, 24, 12],
      [60, 48, 18],
      [30, 6, null],
    ],
    reversed: [
      [24, 36],
      [36, 24],
    ],
    madeUp: 42,
    absent: [
      {
        question: "Can I extend the warranty?",
        topic: {
          noun: "an extended warranty",
          whether: "whether the warranty can be extended",
        },
      },
      {
        question: "Do you buy back old devices?",
        topic: {
          noun: "a buy-back programme",
          whether: "whether old devices are bought back",
        },
      },
    ],
    text: {
      amount: (n) => `${n} months`,
      none: "Not included",
      corner: "Warranty",
      subjectColumn: "Product",
      amountColumn: "Period",
      rule: (s, list) =>
        `The warranty on ${s.name} includes ${joinAnd(list.map(([f, n]) => `${f.name} for ${n} months`))}.`,
      denySource: (s, f) =>
        `The warranty on ${s.name} does not include ${f.name}.`,
      under: (f, n) => `The warranty includes ${f.name} for ${n} months.`,
      underNone: (f) => `The warranty does not include ${f.name}.`,
      intro: (s) => `This sheet is about ${s.name}.`,
      question: (s, f) =>
        `How long does the warranty on ${s.name} include ${f.name}?`,
      questionBoth: (s) => `What does the warranty on ${s.name} include?`,
      questionField: (f) => `How long is ${f.name} included?`,
      topic: (s, f) => ({
        noun: `${f.name} in the warranty on ${s.name}`,
        whether: `how long the warranty on ${s.name} includes ${f.name}`,
      }),
      gaps,
      denials: [
        (s, f) => `the warranty on ${s.name} does not include ${f.name}.`,
        (s, f) => `${f.name} is not included in the warranty on ${s.name}.`,
      ],
      answers: [
        (s, f, n) =>
          `the warranty on ${s.name} includes ${f.name} for ${n} months.`,
        (s, f, n) =>
          `for ${s.name}, the warranty includes ${f.name} for ${n} months.`,
        (s, f, n) =>
          `the warranty period for ${f.name} on ${s.name} is ${n} months.`,
        (s, f, n) => `${s.name} have a ${n}-month warranty on ${f.name}.`,
      ],
      pairFields: (s, f, a, g, b) =>
        `the warranty on ${s.name} includes ${f.name} for ${a} months and ${g.name} for ${b} months.`,
      pairSubjects: (f, s, a, t, b) =>
        `the warranty includes ${f.name} for ${a} months on ${s.name} and ${b} months on ${t.name}.`,
      scope: (s, f, n) =>
        `They describe the warranty on ${s.name}, which includes ${f.name} for ${n} months.`,
    },
  },
  {
    id: "travel",
    title: "Travel expenses",
    subjects: ["Germany", "Switzerland", "Poland"].map((n) => ({
      name: n,
      heading: n,
    })),
    fields: [
      { name: "hotels", title: "Hotels" },
      { name: "meals", title: "Meals" },
      { name: "taxis", title: "Taxis" },
    ],
    values: [
      [140, 45, 25],
      [190, 70, 40],
      [95, 30, null],
    ],
    reversed: [
      [80, 60],
      [60, 80],
    ],
    madeUp: 110,
    absent: [
      {
        question: "Can I bring my partner on a trip?",
        topic: {
          noun: "travelling with a partner",
          whether: "whether partners can come along",
        },
      },
      {
        question: "Can I keep my air miles?",
        topic: {
          noun: "keeping air miles",
          whether: "who keeps the air miles",
        },
      },
    ],
    text: {
      amount: (n) => `${n} euros per day`,
      none: "Not reimbursed",
      corner: "Expense",
      subjectColumn: "Country",
      amountColumn: "Daily limit",
      rule: (s, list) =>
        `In ${s.name}, ${joinAnd(list.map(([f, n]) => `${f.name} are reimbursed up to ${n} euros per day`))}.`,
      denySource: (s, f) => `In ${s.name}, ${f.name} are not reimbursed.`,
      under: (f, n) => `${f.title} are reimbursed up to ${n} euros per day.`,
      underNone: (f) => `${f.title} are not reimbursed.`,
      intro: (s) => `The limits below are for trips to ${s.name}.`,
      question: (s, f) => `What is the limit for ${f.name} in ${s.name}?`,
      questionBoth: (s) => `What can I claim in ${s.name}?`,
      questionField: (f) => `How much can I claim for ${f.name}?`,
      topic: (s, f) => ({
        noun: `reimbursement of ${f.name} in ${s.name}`,
        whether: `how much is reimbursed for ${f.name} in ${s.name}`,
      }),
      gaps,
      denials: [
        (s, f) => `${f.name} are not reimbursed in ${s.name}.`,
        (s, f) => `no, in ${s.name} ${f.name} aren't reimbursed.`,
      ],
      answers: [
        (s, f, n) =>
          `in ${s.name}, ${f.name} are reimbursed up to ${n} euros per day.`,
        (s, f, n) =>
          `${f.name} in ${s.name} are reimbursed up to ${n} euros a day.`,
        (s, f, n) =>
          `the daily limit for ${f.name} in ${s.name} is ${n} euros.`,
        (s, f, n) =>
          `on a trip to ${s.name}, you can claim up to ${n} euros per day for ${f.name}.`,
      ],
      pairFields: (s, f, a, g, b) =>
        `in ${s.name}, ${f.name} are reimbursed up to ${a} euros per day and ${g.name} up to ${b} euros per day.`,
      pairSubjects: (f, s, a, t, b) =>
        `${f.name} are reimbursed up to ${a} euros per day in ${s.name} and ${b} euros per day in ${t.name}.`,
      scope: (s, f, n) =>
        `They cover travel expenses, such as ${f.name} in ${s.name} up to ${n} euros per day.`,
    },
  },
];
