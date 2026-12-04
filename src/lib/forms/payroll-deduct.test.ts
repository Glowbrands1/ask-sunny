import { describe, expect, it } from "vitest";

import { parseFormDocument, checkboxGroupsForVariant } from "./document";
import { selectStatedFacts } from "./employment-change";
import { TEMPLATE_SEEDS } from "./library";
import {
  PAYROLL_DEDUCT_KEY,
  PAYROLL_DEDUCT_LABEL,
  PAYROLL_DEDUCT_STATED_KEYS,
  payrollDeductChecked,
  payrollDeductCorrection,
  payrollDeductAmount,
  payrollDeductFromConversation,
  payrollDeductSentence,
  quotedDeductionAmount,
  statedPayrollDeduct,
  payrollDeductUnclear,
} from "./payroll-deduct";
import { enforcePersonEdit, enforceResponsibilities } from "./responsibility";

/**
 * "Is payroll deduct applicable?" — Operations' addition to the Corrective
 * Action Form (29 September 2026). The answer is the manager's; nothing here
 * may invent one, and an unanswered question must stay unanswered.
 */

const corrective = TEMPLATE_SEEDS.find((seed) => seed.key === "dpoa")!;
const document = parseFormDocument(corrective.document);

describe("the template", () => {
  it("asks the question in Maddie's words, as a Yes / No", () => {
    const group = checkboxGroupsForVariant(document, null).find((entry) => entry.key === PAYROLL_DEDUCT_KEY);
    expect(group).toEqual({
      key: "payroll_deduct",
      label: "Is payroll deduct applicable?",
      options: [
        { key: "yes", label: "Yes" },
        { key: "no", label: "No" },
      ],
      responsibility: "manager",
      single: true,
    });
    expect(PAYROLL_DEDUCT_LABEL).toBe("Is payroll deduct applicable?");
  });

  it("is on the Corrective Action Form and the MSB CA — no other template gained it", () => {
    for (const seed of TEMPLATE_SEEDS) {
      const keys = checkboxGroupsForVariant(parseFormDocument(seed.document), seed.variants[0]?.key ?? null).map(
        (group) => group.key,
      );
      // The MSB CA is modeled on the Corrective Action Form, including this question.
      expect(keys.includes(PAYROLL_DEDUCT_KEY), seed.key).toBe(seed.key === "dpoa" || seed.key === "msb-ca");
    }
  });

  it("survives the document parser — the stored version keeps `single`", () => {
    const reparsed = parseFormDocument(JSON.parse(JSON.stringify(corrective.document)));
    const block = reparsed.blocks.find(
      (entry) => entry.kind === "checkbox_group" && entry.key === PAYROLL_DEDUCT_KEY,
    );
    expect(block).toMatchObject({ kind: "checkbox_group", single: true, responsibility: "manager" });
  });

  it("leaves every other checkbox group multi-select, as it was", () => {
    for (const seed of TEMPLATE_SEEDS) {
      for (const group of checkboxGroupsForVariant(parseFormDocument(seed.document), seed.variants[0]?.key ?? null)) {
        if (group.key === PAYROLL_DEDUCT_KEY) continue;
        expect(group.single, `${seed.key}.${group.key}`).toBeUndefined();
      }
    }
  });
});

describe("what the manager may store", () => {
  it("accepts one answer", () => {
    for (const answer of ["yes", "no"]) {
      const result = enforcePersonEdit(document, null, { checked: { payroll_deduct: [answer] } });
      expect(result.checked).toEqual({ payroll_deduct: [answer] });
      expect(result.rejected).toEqual([]);
    }
  });

  it("refuses both boxes at once rather than choosing one", () => {
    const result = enforcePersonEdit(document, null, { checked: { payroll_deduct: ["yes", "no"] } });
    expect(result.checked).toEqual({});
    expect(result.rejected).toEqual([{ key: "payroll_deduct", reason: "only one answer can be ticked" }]);
  });

  it("clears back to unanswered", () => {
    const result = enforcePersonEdit(document, null, { checked: { payroll_deduct: [] } });
    expect(result.checked).toEqual({ payroll_deduct: [] });
  });

  it("is never the model's to tick", () => {
    const result = enforceResponsibilities(document, null, { checked: { payroll_deduct: ["no"] } });
    expect(result.checked).toEqual({});
    expect(result.rejected.map((entry) => entry.key)).toContain("payroll_deduct");
  });

  it("is written from a statement only into an unanswered question, and only this key", () => {
    const stated = { values: { employee_name: "Somebody Else" }, checked: payrollDeductChecked("yes") };
    expect(
      selectStatedFacts({ document, variantKey: null, stated, existing: [], keys: PAYROLL_DEDUCT_STATED_KEYS }),
    ).toEqual({ values: {}, checked: { payroll_deduct: ["yes"] } });

    // Already answered on the form: a statement does not overwrite it.
    expect(
      selectStatedFacts({
        document,
        variantKey: null,
        stated,
        existing: [{ fieldKey: "payroll_deduct", value: null, checked: ["no"] }],
        keys: PAYROLL_DEDUCT_STATED_KEYS,
      }),
    ).toEqual({ values: {}, checked: {} });
  });

  it("stores nothing at all for an unanswered question", () => {
    expect(payrollDeductChecked(null)).toEqual({});
    expect(payrollDeductChecked(undefined)).toEqual({});
  });
});

describe("a stated answer", () => {
  it.each([
    ["no payroll deduction", "no"],
    ["No payroll deduct", "no"],
    ["no deduction", "no"],
    ["no to payroll deduction", "no"],
    ["payroll deduct is not applicable", "no"],
    ["payroll deduction doesn't apply", "no"],
    ["payroll deduct: no", "no"],
    ["payroll deduct n/a", "no"],
    ["Is payroll deduct applicable? No", "no"],
    ["we won't deduct anything from her pay", "no"],
    ["yes payroll deduct applies", "yes"],
    ["Yes, payroll deduction", "yes"],
    ["payroll deduction applies", "yes"],
    ["payroll deduct is applicable", "yes"],
    ["payroll deduct: yes", "yes"],
    ["Is payroll deduct applicable? yes", "yes"],
    ["deduct the $40 shortage from her paycheck", "yes"],
    ["the shortage will be deducted", "yes"],
    ["payroll-deduct applies", "yes"],
    // QA, 22 Oct 2026: the answer last in its clause.
    ["she blew the 10/15/26 woven deadline. payroll deduct no", "no"],
    ["payroll deduction applicable no.", "no"],
    ["payroll deduct yes", "yes"],
    // HR, 21 Oct 2026 (ported from Ask Bubbles)
    ["payroll deduct no", "no"],
    ["Verbal warning, payroll deduct no.", "no"],
    ["payroll deduction applicable no", "no"],
    ["payroll deduct yes", "yes"],
    ["written warning, payroll deduct yes.", "yes"],
    ["$25 will be payroll deducted", "yes"],
    ["payroll deduct $25", "yes"],
    ["$25 payroll deduction applies", "yes"],
    ["deduct $3.25 from her pay", "yes"],
  ])("%s -> %s", (text, expected) => {
    expect(statedPayrollDeduct(text)).toBe(expected);
  });

  it.each([
    "yes",
    "no",
    "is payroll deduct applicable?",
    "should we deduct it?",
    "she was late again today",
    "first time, verbal warning",
    "no prior corrective action",
    "payroll deduct no longer applies to her team",
    "Sarah Test",
    "payroll deduct no longer applies to uniforms?",
  ])("%s states nothing", (text) => {
    expect(statedPayrollDeduct(text)).toBeNull();
  });

  it("takes the last thing said when the manager changes their mind", () => {
    expect(statedPayrollDeduct("payroll deduction applies. actually no, no deduction")).toBe("no");
    expect(statedPayrollDeduct("no payroll deduction. Wait — yes payroll deduct applies")).toBe("yes");
  });
});

describe("the answer across the conversation", () => {
  const user = (content: string) => ({ role: "user", content });
  const sunny = (content: string) => ({ role: "assistant", content });

  it("reads a bare reply to the payroll question", () => {
    expect(
      payrollDeductFromConversation([
        user("CA for Dana Moss, she was 30 minutes late today, verbal warning, first time"),
        sunny("I'll draft a Corrective Action Form for Dana Moss.\n\nOne more question: **Is payroll deduct applicable?** Yes or No?"),
        user("no"),
      ]),
    ).toBe("no");
    expect(
      payrollDeductFromConversation([
        user("CA for Dana Moss"),
        sunny("One more question: **Is payroll deduct applicable?** Yes or No?"),
        user("Yes."),
      ]),
    ).toBe("yes");
  });

  it("reads the numbered line that answers the payroll item, wherever it is numbered", () => {
    const intake = [
      "Great, I can help you create a **Corrective Action Form**. To get started, please provide me with these details:",
      "",
      "1. Employee's full name",
      "2. Date for the form",
      "3. What happened",
      "4. Whether this is a verbal or written warning",
      "5. Whether the employee has previously received corrective action for this same issue, and if yes, when",
      "6. Is payroll deduct applicable? (Yes or No)",
      "7. The employee's job title (e.g. TC, ASD, SD) if you have it",
    ].join("\n");
    const reply = ["1. Dana Moss", "2. today", "3. late 30 minutes", "4. verbal", "5. no", "6. yes", "7. TC"].join("\n");
    expect(payrollDeductFromConversation([user("CA"), sunny(intake), user(reply)])).toBe("yes");

    // Item 5 is a "no" too — it is the prior-action answer and must not be read.
    const skipped = ["1. Dana Moss", "2. today", "3. late", "4. verbal", "5. no"].join("\n");
    expect(payrollDeductFromConversation([user("CA"), sunny(intake), user(skipped)])).toBeNull();
  });

  it("does not read a bare \"no\" that could be answering several questions", () => {
    const intake = "1. Employee's full name\n2. Whether they have previous corrective action\n3. Is payroll deduct applicable? (Yes or No)";
    expect(payrollDeductFromConversation([user("CA"), sunny(intake), user("no")])).toBeNull();
  });

  it("does not read a bare reply to some other question", () => {
    expect(
      payrollDeductFromConversation([
        user("CA for Dana"),
        sunny("Who is this Corrective Action Form for?"),
        user("no"),
      ]),
    ).toBeNull();
  });

  it("never lets an assistant turn answer", () => {
    expect(
      payrollDeductFromConversation([user("CA for Dana"), sunny("Is payroll deduct applicable? No payroll deduction.")]),
    ).toBeNull();
  });

  it("takes the latest answer, so a correction before creation wins", () => {
    expect(
      payrollDeductFromConversation([
        user("CA for Dana Moss, no payroll deduction"),
        sunny("Is payroll deduct applicable? **No** — tell me if that should change."),
        user("actually yes payroll deduct applies"),
      ]),
    ).toBe("yes");
  });

  it("does not carry an answer from an earlier form request in the same conversation", () => {
    expect(
      payrollDeductFromConversation([
        user("CA for Sarah Test, she was short at the register, yes payroll deduct applies"),
        sunny("I'll draft a Corrective Action Form for Sarah Test."),
        user("coaching form for Jane Doe, dress code"),
        sunny("Here is what I would put on a Coaching Form."),
        user("CA for Dana Moss, late today"),
      ]),
    ).toBeNull();
  });

  it("keeps the answer across a repeated request when the turns are already this form's", () => {
    const turns = [
      user("create ca form for tess varga for violating attendance policy on 10-20-26. no payroll deduct"),
      sunny("Is payroll deduct applicable? **No** — tell me if that should change."),
      user("create ca form for tess varga"),
    ];
    expect(payrollDeductFromConversation(turns, { fromThisForm: true })).toBe("no");
    // Unscoped, the second request still cuts the look-back, as before.
    expect(payrollDeductFromConversation(turns)).toBeNull();
  });

  it("is null when the question was never answered — never a default", () => {
    expect(payrollDeductFromConversation([user("CA for Dana Moss, she was late today")])).toBeNull();
    expect(payrollDeductFromConversation([])).toBeNull();
  });
});

describe("a correction after the form exists", () => {
  it.each([
    ["change payroll deduct to yes", "yes"],
    ["set payroll deduction to no", "no"],
    ["mark payroll deduct as yes", "yes"],
    ["actually, no payroll deduction", "no"],
    ["payroll deduct applies", "yes"],
  ])("%s -> %s", (text, expected) => {
    expect(payrollDeductCorrection(text)).toBe(expected);
  });

  it.each(["no", "yes", "is payroll deduct applicable?", "change her new location to salon 24"])(
    "%s is not a payroll correction",
    (text) => {
      expect(payrollDeductCorrection(text)).toBeNull();
    },
  );
});

/*
 * District Manager feedback, 21 Oct 2026: "payroll deduct of $3.25 is
 * applicable" was asked "Yes or No?", and the Action Plan did not say what
 * would be deducted.
 */
describe("an amount between the question and its answer", () => {
  it.each([
    ["create ca form for tess varga. tess had a register shortage of $3.25 on 10-20-26. payroll deduct of $3.25 is applicable", "yes"],
    ["payroll deduct applies and $3.25 will be deducted from check.", "yes"],
    ["payroll deduction for the shortage applies", "yes"],
    ["payroll deduct of $3.25 is not applicable", "no"],
    ["register short $3.25. no payroll deduct", "no"],
  ])("%s → %s", (text, answer) => {
    expect(statedPayrollDeduct(text)).toBe(answer);
  });
});

describe("the amount, and the Action Plan sentence that states it", () => {
  it.each([
    ["payroll deduct of $3.25 is applicable", "$3.25"],
    ["payroll deduct applies and $3.25 will be deducted from check.", "$3.25"],
    ["deduct $12 from her pay", "$12"],
    /* District Manager feedback, 21 Oct 2026. */
    ["payroll deduct DOES apply and state $25 will be payroll deducted", "$25"],
    ["$25 will be payroll-deducted", "$25"],
    ["$25 will be payroll deducted from her check", "$25"],
    ["a $25 payroll deduction applies", "$25"],
    ["register shortage of $3.25. payroll deduct applies", null],
    ["register short $25. payroll deduct applies", null],
    ["$25 in tips. payroll deduction applies", null],
  ])("%s → %s", (text, amount) => {
    expect(payrollDeductAmount(text)).toBe(amount);
  });

  it("states the manager's amount, exactly", () => {
    expect(payrollDeductSentence({ answer: "yes", amount: "$3.25", firstName: "Tess" })).toBe(
      "$3.25 will be deducted from Tess's pay.",
    );
    expect(payrollDeductSentence({ answer: "yes", amount: "$3.25", firstName: null })).toBe(
      "$3.25 will be deducted from the employee's pay.",
    );
  });

  it("says a deduction applies, with no figure, when none was given", () => {
    expect(payrollDeductSentence({ answer: "yes", amount: null, firstName: "Tess" })).toBe("A payroll deduction applies.");
  });

  it("says nothing on No or no answer", () => {
    expect(payrollDeductSentence({ answer: "no", amount: "$3.25", firstName: "Tess" })).toBeNull();
    expect(payrollDeductSentence({ answer: null, amount: "$3.25", firstName: "Tess" })).toBeNull();
  });
});

describe("quotedDeductionAmount — the one amount the quoted section states for a payroll deduction", () => {
  const LATE_OPENING =
    "When an employee assigned to open a location is unable to open the location at the proper\ntime, the employee must notify the manager as soon as possible. The employee will reimburse The\nCompany $25.00 via payroll deduction.\n\nSource: JBA Policy Manual — Late Opening, p. 15";

  it("reads it in the manual's own figure", () => {
    expect(quotedDeductionAmount(LATE_OPENING)).toBe("$25.00");
    expect(quotedDeductionAmount("The amount will be deducted from the employee's paycheck: $12.")).toBe("$12");
  });

  it("reads nothing from a sentence that is not about a payroll deduction, or from no text", () => {
    expect(quotedDeductionAmount("Register shortages over $5.00 may result in disciplinary action.")).toBeNull();
    expect(quotedDeductionAmount("Payroll deductions are listed on each pay stub.")).toBeNull();
    expect(quotedDeductionAmount("Attendance\n\nSource: JBA Policy Manual — $25.00 payroll deduction, p. 14")).toBeNull();
    expect(quotedDeductionAmount(null)).toBeNull();
  });

  it("reads nothing where the section states two amounts", () => {
    expect(
      quotedDeductionAmount(
        "A first late opening is reimbursed at $25.00 via payroll deduction. A second is reimbursed at $50.00 via payroll deduction.",
      ),
    ).toBeNull();
    /* The same amount twice is one amount. */
    expect(
      quotedDeductionAmount("The employee reimburses $25.00 via payroll deduction. The $25 payroll deduction is taken next pay period."),
    ).toBe("$25.00");
  });
});

/*
 * QA audit, 22 Oct 2026 (ported from Ask Bubbles): amounts a manager writes
 * without a dollar sign, a new amount for a form already filed, and the comma
 * that ends a clause. Ask Sunny reads a Yes only when it is stated; an amount
 * is what the Action Plan states once it is.
 */
describe("an amount written without a dollar sign", () => {
  it.each([
    ["payroll deduct 25 dollars", "$25"],
    ["she will be payroll deducted 3.25", "$3.25"],
    ["deduct 3.25 from her check", "$3.25"],
    ["payroll deduction of 25.00 dollars applies", "$25.00"],
    ["25 bucks will be payroll deducted", "$25"],
  ])('"%s" states %s', (text, amount) => {
    expect(payrollDeductAmount(text)).toBe(amount);
  });

  it("a stated Yes with an unsigned amount is a Yes", () => {
    expect(statedPayrollDeduct("payroll deduction of 25.00 dollars applies")).toBe("yes");
  });

  it.each([
    ["she was 25 minutes late, payroll deduct applies"],
    ["store 25 was opened late, payroll deduct applies"],
    ["deduct 25 from her check"],
  ])('a bare number is not an amount: "%s"', (text) => {
    expect(payrollDeductAmount(text)).toBeNull();
  });

  it.each([["do not payroll deduct 25 dollars"], ["the 3.25 payroll deduction is waived"]])(
    'denied or waived without a dollar sign is never Yes: "%s"',
    (text) => {
      expect(statedPayrollDeduct(text)).not.toBe("yes");
      expect(payrollDeductCorrection(text)).not.toBe("yes");
    },
  );

  it('the comma ending a clause is not part of the amount: "payroll deduct $25, she was late"', () => {
    expect(payrollDeductAmount("payroll deduct $25, she was late")).toBe("$25");
    expect(payrollDeductAmount("deduct $1,250 from her check")).toBe("$1,250");
  });
});

describe("an amount changed after the form exists", () => {
  it.each([
    ["change the payroll deduction to $5.00", "$5.00"],
    ["update the deduction amount to $5", "$5"],
    ["change payroll deduct to 5 dollars", "$5"],
    ["set the payroll deduction to $12.50", "$12.50"],
  ])('"%s" is Yes, %s', (text, amount) => {
    expect(payrollDeductCorrection(text)).toBe("yes");
    expect(payrollDeductAmount(text)).toBe(amount);
  });

  it("a change to No is still No, whatever amount was named", () => {
    expect(payrollDeductCorrection("change the $5.00 payroll deduction to no")).toBe("no");
  });
});

/*
 * QA audit, 22 Oct 2026: on a created form with Yes, "actually cancel the
 * payroll deduction" read as nothing, and the form kept Yes and the plan's
 * deduction sentence (fixed in Ask Bubbles' PR #67, never ported). A
 * withdrawn, waived or cancelled deduction is No; a waiver that is itself
 * denied is not.
 */
describe("a deduction cancelled, waived or denied", () => {
  it.each([
    ["actually cancel the payroll deduction"],
    ["we cancelled the $25 payroll deduction"],
    ["the $25 payroll deduction was waived"],
    ["waive the payroll deduction"],
    ["we will not payroll deduct $25"],
    ["don't payroll deduct the $3.25"],
    ["payroll deduct $25 does not apply"],
  ])('"%s" is No', (text) => {
    expect(statedPayrollDeduct(text)).toBe("no");
    expect(payrollDeductCorrection(text)).toBe("no");
  });

  it.each([["we did not waive the payroll deduction"], ["the payroll deduction was not cancelled"]])(
    'a denied waiver is never No: "%s"',
    (text) => {
      expect(statedPayrollDeduct(text)).not.toBe("no");
    },
  );
});

/* Review, 22 Oct 2026. */
describe("review: zero, a cancelled order, and \"no cancel\"", () => {
  it.each([["change the payroll deduction to $0"], ["change the payroll deduction to $0.00"], ["change payroll deduct to 0 dollars"]])(
    '"%s" is No, and states no amount',
    (text) => {
      expect(payrollDeductCorrection(text)).toBe("no");
      expect(payrollDeductAmount(text)).toBeNull();
    },
  );
  /*
   * A cancelled ORDER or REFUND beside the deduction does not cancel the
   * deduction: the waiver must be said of the deduction itself.
   */
  it.each([
    ["Payroll deduction of $25 for the cancelled order is applicable."],
    ["Payroll deduct of $25 is applicable, the refund she cancelled was never rung."],
  ])('a cancelled thing beside the deduction is never read as No: "%s"', (text) => {
    expect(statedPayrollDeduct(text)).toBe("yes");
  });
  it.each([
    ["the payroll deduction for the cancelled order was waived"],
    ["we cancelled the $25 payroll deduction"],
    ["$25 payroll deduction was waived"],
  ])('a waiver said of the deduction is still No: "%s"', (text) => {
    expect(statedPayrollDeduct(text)).toBe("no");
  });
  /*
   * Changed on purpose at the release merge (22 Oct 2026): the release reader
   * (QA F-01) reads "no" right before "cancel" as possibly denying the
   * cancellation, so it states nothing and the manager is asked — never a
   * guessed Yes or No on a pay record.
   */
  it.each([["no cancel the payroll deduction"], ["Payroll deduct of $25 is applicable. No cancel the payroll deduction"]])(
    '"%s" is asked about, not guessed',
    (text) => {
      expect(statedPayrollDeduct(text)).toBeNull();
      expect(payrollDeductUnclear(text)).toBe(true);
    },
  );
});
