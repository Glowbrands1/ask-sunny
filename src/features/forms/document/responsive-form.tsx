"use client";

import {
  isNoticeDateField,
  NOTICE_DATE_GATE,
  NOTICE_DATE_LOCKED_NOTE,
  noticeDatesLocked,
} from "@/lib/forms/exit-submission-rules";
import * as React from "react";

import { Checkbox } from "@/components/ui/controls";
import { Input, Label, Textarea } from "@/components/ui/field";
import {
  answerStatementText,
  blockAppliesToVariant,
  displayDate,
  fieldsForVariant,
  interpolate,
  mergeFieldText,
  numberedListLines,
  withNumberedListLine,
  RESPONSIBILITY_LABEL,
  type FormBlock,
  type FormDocument,
  type FormDocumentStyle,
  type FormField,
  type FormVariant,
} from "@/lib/forms/document";
import { canPersonEdit } from "@/lib/forms/responsibility";
import { cn } from "@/lib/utils/cn";
import { NO_AUTOFILL } from "./autofill";
import { shownHelp } from "@/lib/forms/required-fields";
import {
  PRIOR_MSB_CA_NONE_KEY,
  PRIOR_MSB_CA_NONE_OPTION,
  comparisonLabel,
  parsePriorMsbCaRows,
  serializePriorMsbCaRows,
  type PriorMsbCaRow,
} from "@/lib/forms/msb-ca";

/**
 * ============================================================================
 * THE FORM AS AN APPLICATION SCREEN, NOT AS A SHEET OF PAPER
 * ============================================================================
 *
 * `DocumentSurface` renders the same document at Letter geometry — a fixed
 * 816px `Sheet`, scaled with a transform rather than reflowed, because the
 * point of the template editor is seeing whether the printed page fits.
 *
 * That is exactly wrong inside a chat thread. Marissa named the horizontal
 * scrollbar specifically and asked for the on-screen version to be built
 * fresh rather than the paper replica dropped into the conversation. So this is
 * a second RENDERER, not a second MODEL: same `FormDocument`, same blocks, same
 * field keys, same variant filtering, same responsibility rules — laid out as a
 * form you fill in on a phone.
 *
 *   no fixed width          every container is fluid, `min-w-0` throughout
 *   one column on mobile    `field_row` becomes `sm:grid-cols-2`, not a row
 *   no pagination           `page_break` renders nothing; there is no page
 *   no letterhead           the card above it already says which form this is
 *
 * The PDF renderer is untouched and still prints from the same document, so the
 * page a manager signs is unchanged by anything here.
 *
 * ============================================================================
 * WHAT IT REFUSES TO LET A PERSON TYPE INTO
 * ============================================================================
 *
 * `canPersonEdit` is the same predicate the SERVER applies in
 * `enforcePersonEdit`, imported rather than restated. A signature line gets no
 * control at all — not a disabled one — because there is nothing to type into
 * it: it is signed on paper. A `manual` line is shown and not editable, because
 * it is answered by hand in the conversation itself.
 *
 * This is presentation. The server rejects a value for a field it does not own
 * whatever this component renders, which is why the two are allowed to be
 * separate functions rather than one shared branch.
 */

export interface ResponsiveFormValues {
  values: Record<string, string>;
  checked: Record<string, string[]>;
}

export function ResponsiveForm({
  document: doc,
  variant,
  values,
  readOnly = false,
  onValue,
  onToggle,
  className,
  missing,
}: {
  document: FormDocument;
  variant: FormVariant | null;
  values: ResponsiveFormValues;
  /** True for a finalized form: everything renders, nothing accepts input. */
  readOnly?: boolean;
  onValue?: (key: string, value: string) => void;
  onToggle?: (key: string, option: string) => void;
  className?: string;
  /**
   * Keys of the fields Finalize / send for approval refused as blank (ALL_FIELDS_REQUIRED_ENABLED; Pau, 25 Nov 2026:
   * "add a pop up that there are missing fields and highlight it"). Each is outlined and marked Required.
   */
  missing?: ReadonlySet<string>;
}) {
  const visible = React.useMemo(
    () => doc.blocks.filter((block) => blockAppliesToVariant(block, variant?.key ?? null)),
    [doc.blocks, variant?.key],
  );
  const mergeFields = React.useMemo(
    () => fieldsForVariant(doc, variant?.key ?? null),
    [doc, variant?.key],
  );

  return (
    <div className={cn("min-w-0 space-y-4", className)}>
      {visible.map((block, index) => (
        <BlockField
          key={`${block.kind}-${index}`}
          block={block}
          variant={variant}
          style={doc.style}
          values={values}
          readOnly={readOnly}
          onValue={onValue}
          onToggle={onToggle}
          missing={missing ?? NONE_MISSING}
          mergeFields={mergeFields}
        />
      ))}
    </div>
  );
}

function BlockField({
  block,
  variant,
  style,
  values,
  readOnly,
  onValue,
  onToggle,
  missing,
  mergeFields,
}: {
  block: FormBlock;
  variant: FormVariant | null;
  style: FormDocumentStyle | undefined;
  values: ResponsiveFormValues;
  readOnly: boolean;
  onValue?: (key: string, value: string) => void;
  onToggle?: (key: string, option: string) => void;
  missing: ReadonlySet<string>;
  mergeFields: readonly Pick<FormField, "key" | "input">[];
}) {
  const text = (value: string) => mergeFieldText(value, variant, values.values, mergeFields);

  switch (block.kind) {
    /*
     * The letterhead is the printed page's masthead — brand, form title. The
     * card this renders inside already names the form and its status, so
     * repeating it would be a second heading saying the same thing.
     */
    case "letterhead":
      return null;

    /* There is no page here, so there is nothing to break. */
    case "page_break":
      return null;

    case "section":
      return (
        <h4 className="border-b border-border pt-2 pb-1.5 text-[13px] font-semibold tracking-tight text-foreground">
          {text(block.label)}
        </h4>
      );

    case "paragraph":
      return (
        <p className="text-[13px] leading-relaxed text-muted-foreground">{text(block.text)}</p>
      );

    case "note":
      return (
        <p className="text-xs leading-relaxed text-subtle-foreground italic">{text(block.text)}</p>
      );

    case "acknowledgement":
      return (
        <p className="rounded-[var(--radius-sm)] bg-surface-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          {text(block.text)}
        </p>
      );

    case "reference":
      return (
        <div className="space-y-1">
          <p className="text-[13px] font-medium text-foreground">{text(block.label)}</p>
          <ul className="list-disc space-y-0.5 pl-5 text-xs leading-relaxed text-muted-foreground">
            {block.body.map((line, index) => (
              <li key={index}>{text(line)}</li>
            ))}
          </ul>
        </div>
      );

    case "field":
      if (block.field.entryList) {
        /*
         * NONE MEANS THERE IS NO ROW. The control otherwise always shows one
         * blank row, and that blank row is what the printed form was drawing
         * under a ticked None. Hiding it while None is on also means the blank
         * inputs cannot write a value back and untick the box. Unticking shows
         * the blank row again, because the stored list was cleared.
         */
        const noneOn = (values.checked[PRIOR_MSB_CA_NONE_KEY] ?? []).includes(PRIOR_MSB_CA_NONE_OPTION);
        if (noneOn) return null;
        return (
          <EntryListControl
            field={block.field}
            rows={parsePriorMsbCaRows(values.values[block.field.key])}
            readOnly={readOnly}
            missing={missing.has(block.field.key)}
            onRows={(rows) => {
              onValue?.(block.field.key, serializePriorMsbCaRows(rows));
              const none = values.checked[PRIOR_MSB_CA_NONE_KEY] ?? [];
              if (rows.some((row) => row.detail.trim() !== "" || row.signed.trim() !== "") && none.includes(PRIOR_MSB_CA_NONE_OPTION)) {
                onToggle?.(PRIOR_MSB_CA_NONE_KEY, PRIOR_MSB_CA_NONE_OPTION);
              }
            }}
          />
        );
      }
      return (
        <FieldControl
          field={block.field}
          variant={variant}
          style={style}
          value={shownDerived(block.field, values.values)}
          readOnly={readOnly}
          onValue={onValue}
          lockedNote={derivedNote(block.field)}
          missing={missing.has(block.field.key)}
        />
      );

    /*
     * THE ROW THAT IS NOT A ROW ON A PHONE. Two-up on the printed page and at
     * `sm` and above; stacked below it. A grid rather than a flex row so the
     * two halves share the width evenly without either being able to force the
     * container wider than its parent.
     */
    case "field_row":
      return (
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          {block.fields.map((field) => (
            <FieldControl
              key={field.key}
              field={field}
              variant={variant}
              style={style}
              value={shownDerived(field, values.values)}
              readOnly={readOnly}
              onValue={onValue}
              /*
               * THE EXIT FORM'S NOTICE DATES ARE LOCKED until "Submitted &
               * Fulfilled Notice" is ticked (Pau, 25 Nov 2026;
               * `exit-submission-rules.ts`). The save route refuses them too.
               * A derived line (fixed policy, below-average) is locked the same way.
               */
              lockedNote={
                derivedNote(field) ??
                (isNoticeDateField(field.key) && noticeDatesLocked(values.checked[NOTICE_DATE_GATE.group])
                  ? NOTICE_DATE_LOCKED_NOTE
                  : undefined)
              }
              missing={missing.has(field.key)}
            />
          ))}
        </div>
      );

    case "checkbox_group": {
      const mayTick = !readOnly && canPersonEdit(block.responsibility);
      const selected = values.checked[block.key] ?? [];
      const blank = missing.has(block.key);
      return (
        <fieldset className={cn("min-w-0 space-y-2", blank && MISSING_OUTLINE)} {...missingAttributes(block.key, blank)}>
          {block.label ? (
            <legend className="text-[13px] font-medium text-foreground">
              {text(block.label)}
            </legend>
          ) : null}
          <div className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
            {block.options.map((option) => (
              <label
                key={option.key}
                className={cn(
                  "flex min-w-0 items-start gap-2 text-[13px] leading-snug",
                  mayTick ? "cursor-pointer text-foreground" : "text-muted-foreground",
                )}
              >
                <Checkbox
                  className="mt-0.5 shrink-0"
                  checked={selected.includes(option.key)}
                  disabled={!mayTick}
                  onCheckedChange={() => {
                    /*
                     * The tick and the row clear are one update in the parent.
                     * Clearing the rows from here as well re-applied the
                     * pre-tick snapshot and the box never stayed checked
                     * (production fill form, 4 Dec 2026).
                     */
                    onToggle?.(block.key, option.key);
                  }}
                />
                <span className="min-w-0 break-words">{text(option.label)}</span>
              </label>
            ))}
          </div>
          {blank ? <MissingNote /> : null}
          {mayTick ? null : <ResponsibilityNote responsibility={block.responsibility} />}
        </fieldset>
      );
    }

    /*
     * ========================================================================
     * TWO MARKS PER ROW, AND NEITHER IS THE DEFAULT
     * ========================================================================
     *
     * The two boxes are MUTUALLY EXCLUSIVE, enforced by clearing the other one
     * when a mark is set: an expectation cannot be both a strength and a
     * weakness, and a form that printed both marks would be unreadable. What
     * is NOT enforced is that a row is marked at all — unticking the mark you
     * set leaves the row blank, which is the document's "not evaluated" and
     * the state a manager who will finish this later needs to be able to
     * reach.
     */
    case "expectation_checklist": {
      const mayTick = !readOnly && canPersonEdit(block.responsibility);
      const succeeding = values.checked[block.successKey] ?? [];
      const improving = values.checked[block.improvementKey] ?? [];

      const mark = (optionKey: string, column: "success" | "improvement") => {
        const [own, other] =
          column === "success"
            ? ([block.successKey, block.improvementKey] as const)
            : ([block.improvementKey, block.successKey] as const);
        const otherSelected = column === "success" ? improving : succeeding;
        const ownSelected = column === "success" ? succeeding : improving;
        // Clear the opposite mark FIRST, so a row is never momentarily both.
        if (!ownSelected.includes(optionKey) && otherSelected.includes(optionKey)) {
          onToggle?.(other, optionKey);
        }
        onToggle?.(own, optionKey);
      };

      const blank = missing.has(block.successKey);
      return (
        <fieldset className={cn("min-w-0 space-y-2", blank && MISSING_OUTLINE)} {...missingAttributes(block.successKey, blank)}>
          {block.label ? (
            <legend className="text-[13px] font-medium text-foreground">
              {text(block.label)}
            </legend>
          ) : null}
          {block.legend ? (
            <p className="text-xs text-subtle-foreground">{text(block.legend)}</p>
          ) : null}
          <div className="min-w-0 space-y-1.5">
            {block.options.map((option) => (
              <div
                key={option.key}
                className="flex min-w-0 items-start gap-3 text-[13px] leading-snug"
              >
                <span className="flex shrink-0 items-center gap-3 pt-0.5">
                  <Checkbox
                    aria-label={`${text(option.label)} — ${block.successLabel ?? "area of success"}`}
                    checked={succeeding.includes(option.key)}
                    disabled={!mayTick}
                    onCheckedChange={() => mark(option.key, "success")}
                  />
                  <Checkbox
                    aria-label={`${text(option.label)} — ${block.improvementLabel ?? "needs improvement"}`}
                    checked={improving.includes(option.key)}
                    disabled={!mayTick}
                    onCheckedChange={() => mark(option.key, "improvement")}
                  />
                </span>
                <span className="min-w-0 break-words">{text(option.label)}</span>
              </div>
            ))}
          </div>
          {blank ? <MissingNote text="Mark every row one way or the other." /> : null}
          {mayTick ? null : <ResponsibilityNote responsibility={block.responsibility} />}
        </fieldset>
      );
    }

    /*
     * CATEGORY, OBJECTIVE, AND THE ONE THING ANYBODY WRITES. The first two
     * are the form's own words and have no control; only the plan does.
     */
    case "objective_rows": {
      const mayType = !readOnly && canPersonEdit(block.responsibility);
      return (
        <div className="min-w-0 space-y-3">
          {block.label ? (
            <p className="text-[13px] font-medium text-foreground">{text(block.label)}</p>
          ) : null}
          {block.rows.map((row) => (
            <div
              key={row.key}
              className={cn("min-w-0 space-y-1", missing.has(row.key) && MISSING_OUTLINE)}
              {...missingAttributes(row.key, missing.has(row.key))}
            >
              <p className="text-[13px] font-semibold text-foreground">{text(row.category)}</p>
              <p className="text-xs text-subtle-foreground">{text(row.objective)}</p>
              <Label htmlFor={`plan-${row.key}`} className="sr-only">
                {`${text(block.planLabel)} — ${text(row.category)}`}
              </Label>
              <Textarea
                {...NO_AUTOFILL}
                id={`plan-${row.key}`}
                className="min-w-0"
                rows={2}
                placeholder={text(block.planLabel)}
                value={values.values[row.key] ?? ""}
                readOnly={!mayType}
                disabled={!mayType}
                aria-invalid={missing.has(row.key) || undefined}
                onChange={(event) => onValue?.(row.key, event.target.value)}
              />
              {missing.has(row.key) ? <MissingNote /> : null}
            </div>
          ))}
          {mayType ? null : <ResponsibilityNote responsibility={block.responsibility} />}
        </div>
      );
    }

    /*
     * THE APPENDIX IS READ-ONLY EVERYWHERE, including here. Every line is an
     * echo of a value edited in its own control above; making it editable
     * would give one value two places to be changed.
     */
    case "draft_details": {
      const filled = block.entries.filter(
        (entry) => (values.values[entry.key] ?? "").trim() !== "",
      );
      return (
        <div className="min-w-0 space-y-2 rounded-[var(--radius-md)] border border-border bg-surface-muted p-3">
          <p className="text-[13px] font-medium text-foreground">{text(block.label)}</p>
          <p className="text-xs text-subtle-foreground">{text(block.note)}</p>
          {filled.map((entry) => (
            <div key={entry.key} className="min-w-0">
              <p className="text-xs font-medium text-foreground">{text(entry.label)}</p>
              <p className="whitespace-pre-line break-words text-[13px] text-muted-foreground">
                {values.values[entry.key]}
              </p>
            </div>
          ))}
        </div>
      );
    }

    /*
     * THE YES/NO ANSWERS AS SENTENCES, read-only for the reason the appendix
     * is: each answer is changed with its own tick boxes above, and the
     * sentence here follows. An unanswered line says so rather than showing
     * a blank that could be read as "no".
     */
    case "answer_statements":
      return (
        <dl className="min-w-0 space-y-2">
          {block.lines.map((line) => {
            const sentence = answerStatementText(line, values.checked);
            return (
              <div key={line.label} className="min-w-0">
                <dt className="text-[13px] font-medium text-foreground">{text(line.label)}</dt>
                <dd
                  className={cn(
                    "break-words text-[13px]",
                    sentence ? "text-muted-foreground" : "italic text-subtle-foreground",
                  )}
                >
                  {sentence ? text(sentence) : "Not answered yet"}
                </dd>
              </div>
            );
          })}
        </dl>
      );

    /*
     * ONE VALUE, ONE KEY, ONE LINE PER ROW. The list is stored under the
     * BLOCK'S key as newline-separated lines — the same value the assistant
     * writes and the PDF prints. This used to read `<key>_<n>`, which nothing
     * ever wrote and `enforcePersonEdit` refused to store. See
     * `numberedListLines`.
     */
    case "numbered_list": {
      const mayType = !readOnly && canPersonEdit(block.responsibility);
      const lines = numberedListLines(values.values[block.key], block.count);
      const blank = missing.has(block.key);
      return (
        <div className={cn("min-w-0 space-y-2", blank && MISSING_OUTLINE)} {...missingAttributes(block.key, blank)}>
          <p className="text-[13px] font-medium text-foreground">{text(block.label)}</p>
          {block.help ? (
            <p className="text-xs text-subtle-foreground">{text(block.help)}</p>
          ) : null}
          <div className="space-y-1.5">
            {lines.map((line, index) => (
              <div key={`${block.key}-${index}`} className="flex min-w-0 items-center gap-2">
                <span className="w-4 shrink-0 text-right text-xs text-subtle-foreground">
                  {index + 1}.
                </span>
                <Input
                  {...NO_AUTOFILL}
                  className="min-w-0 flex-1"
                  aria-label={`${text(block.label)} ${index + 1}`}
                  value={line}
                  readOnly={!mayType}
                  disabled={!mayType}
                  onChange={(event) =>
                    onValue?.(
                      block.key,
                      withNumberedListLine(
                        values.values[block.key],
                        block.count,
                        index,
                        event.target.value,
                      ),
                    )
                  }
                />
              </div>
            ))}
          </div>
          {blank ? <MissingNote text="Fill in every numbered line." /> : null}
          {mayType ? null : <ResponsibilityNote responsibility={block.responsibility} />}
        </div>
      );
    }

    /*
     * NO CONTROL AT ALL, not a disabled one. A signature line is signed on
     * paper; there is nothing here to type into, and a greyed-out box would
     * suggest there might be under some circumstance.
     */
    case "signature_row":
      return (
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[1fr_10rem]">
          {[text(block.label), text(block.dateLabel)].map((label) => (
            <div key={label} className="min-w-0">
              <div className="h-8 rounded-[var(--radius-sm)] border border-dashed border-border bg-surface-muted" />
              <p className="mt-1 text-[11px] text-subtle-foreground">
                {label} — {RESPONSIBILITY_LABEL.signature}
              </p>
            </div>
          ))}
        </div>
      );
  }
}

/** A repeatable list: one row of inputs per stored entry, and a blank row to start. */
function EntryListControl({
  field,
  rows,
  readOnly,
  missing,
  onRows,
}: {
  field: FormField;
  rows: PriorMsbCaRow[];
  readOnly: boolean;
  missing: boolean;
  onRows: (rows: PriorMsbCaRow[]) => void;
}) {
  const columns = field.entryList?.columns ?? [];
  const visible = rows.length > 0 ? rows : [{ detail: "", signed: "" }];
  const write = (index: number, key: "detail" | "signed", value: string) => {
    const next = visible.map((row) => ({ ...row }));
    const current = next[index] ?? { detail: "", signed: "" };
    next[index] = { ...current, [key]: value };
    onRows(next);
  };
  return (
    <div className={cn("min-w-0 space-y-2", missing && MISSING_OUTLINE)} {...missingAttributes(field.key, missing)}>
      <div className="space-y-2">
        {visible.map((row, index) => (
          <div key={index} className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[1fr_11rem_auto]">
            {columns.map((column) => (
              <div key={column.key} className="min-w-0 space-y-1">
                <Label htmlFor={`${field.key}-${index}-${column.key}`}>{column.label}</Label>
                <Input
                  {...NO_AUTOFILL}
                  id={`${field.key}-${index}-${column.key}`}
                  type={column.input === "date" ? "date" : "text"}
                  value={row[column.key as keyof PriorMsbCaRow] ?? ""}
                  readOnly={readOnly}
                  disabled={readOnly}
                  onChange={(event) => {
                    if (column.key === "detail" || column.key === "signed") write(index, column.key, event.target.value);
                  }}
                />
              </div>
            ))}
            {readOnly || visible.length < 2 ? null : (
              <button
                type="button"
                className="self-end pb-2 text-xs text-muted-foreground underline-offset-2 hover:underline"
                onClick={() => onRows(visible.filter((_, rowIndex) => rowIndex !== index))}
              >
                Remove
              </button>
            )}
          </div>
        ))}
      </div>
      {readOnly ? null : (
        <button
          type="button"
          className="text-[12.5px] font-semibold text-primary underline-offset-2 hover:underline"
          onClick={() => onRows([...visible, { detail: "", signed: "" }])}
        >
          Add another
        </button>
      )}
      {shownHelp(field) ? <p className="text-xs leading-snug text-subtle-foreground">{shownHelp(field)}</p> : null}
      {missing ? <MissingNote text='Add a prior MSB CA with the date signed, or check "None in the last 3 months".' /> : null}
    </div>
  );
}

/** A fixed or compared field shows its derived text, not whatever was typed. */
function shownDerived(field: FormField, values: Record<string, string>): string {
  if (field.fixedValue) return field.fixedValue;
  if (field.compares) return comparisonLabel(values[field.compares.left], values[field.compares.right]);
  return values[field.key] ?? "";
}

function derivedNote(field: FormField): string | undefined {
  if (field.fixedValue) return "Not edited.";
  if (field.compares) return "Filled from Final and Co. Avg.";
  return undefined;
}

function FieldControl({
  field,
  variant,
  style,
  value,
  readOnly,
  onValue,
  lockedNote,
  missing = false,
}: {
  field: FormField;
  variant: FormVariant | null;
  style: FormDocumentStyle | undefined;
  value: string;
  readOnly: boolean;
  onValue?: (key: string, value: string) => void;
  /** Why this line cannot be typed in yet; shown instead of the input's value. */
  lockedNote?: string;
  missing?: boolean;
}) {
  const mayType = !readOnly && !lockedNote && canPersonEdit(field.responsibility);
  const label = interpolate(field.label, variant);
  const id = `form-field-${field.key}`;

  return (
    <div className={cn("min-w-0 space-y-1.5", missing && MISSING_OUTLINE)} {...missingAttributes(field.key, missing)}>
      <Label htmlFor={id}>{label}</Label>
      {field.input === "long_text" ? (
        <Textarea
          {...NO_AUTOFILL}
          id={id}
          className="min-w-0"
          rows={Math.max(4, field.minLines ?? 0)}
          aria-invalid={missing || undefined}
          value={value}
          readOnly={!mayType}
          disabled={!mayType}
          onChange={(event) => onValue?.(field.key, event.target.value)}
        />
      ) : (
        <Input
          {...NO_AUTOFILL}
          id={id}
          className="min-w-0"
          /*
           * A DATE NOBODY CAN EDIT IS SHOWN AS TEXT in the version's own
           * format (09/20/2026 on the Exit Form), not as a browser date
           * control whose display depends on the viewer's locale. An editable
           * one stays a date picker, which stores ISO whatever it displays.
           */
          type={field.input === "date" && (mayType || style?.dateFormat !== "us") ? "date" : "text"}
          aria-invalid={missing || undefined}
          value={field.input === "date" && !mayType ? displayDate(value, style) : value}
          readOnly={!mayType}
          disabled={!mayType}
          onChange={(event) => onValue?.(field.key, event.target.value)}
        />
      )}
      {shownHelp(field) ? (
        <p className="text-xs leading-snug text-subtle-foreground">{shownHelp(field)}</p>
      ) : null}
      {missing ? <MissingNote /> : null}
      {lockedNote && !readOnly ? (
        <p className="text-xs leading-snug text-muted-foreground">{lockedNote}</p>
      ) : mayType ? null : (
        <ResponsibilityNote responsibility={field.responsibility} />
      )}
    </div>
  );
}

/* ------------------------------------------------- blank at Finalize --- */

const NONE_MISSING: ReadonlySet<string> = new Set();

/** The outline on a field Finalize / send for approval refused as blank. */
const MISSING_OUTLINE = "rounded-[var(--radius-sm)] outline outline-2 outline-offset-4 outline-status-failed";

/** `data-missing-field` is what the pop-up's "Show me" scrolls to. */
function missingAttributes(key: string, missing: boolean): Record<string, string> {
  return missing ? { "data-missing-field": key } : {};
}

function MissingNote({ text = "Required — fill this in before finalizing or sending for approval." }: { text?: string }) {
  return <p className="text-xs font-medium text-status-failed">{text}</p>;
}

/** Why a control is not editable, in the words the rest of Forms uses. */
function ResponsibilityNote({
  responsibility,
}: {
  responsibility: FormField["responsibility"];
}) {
  return (
    <p className="text-[11px] text-subtle-foreground">{RESPONSIBILITY_LABEL[responsibility]}</p>
  );
}
