"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  CalendarCheck,
  FilePlus2,
  LineChart,
  MessageCircle,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

import { DASHBOARD_QUICK_ACTIONS, type QuickAction } from "@/data/quick-actions";
import { demoRuntime } from "@/lib/demo/runtime";
import { useSession } from "@/lib/session/session-context";

export const QUICK_ACTION_ICONS: Record<string, LucideIcon> = {
  "message-circle": MessageCircle,
  "file-plus": FilePlus2,
  "line-chart": LineChart,
  "calendar-check": CalendarCheck,
};

/**
 * THE SHORTCUT ROW, IN THE CHROME.
 *
 * They used to be white elevated cards on the canvas, directly above the Ask
 * Sunny card — which made the quietest content on the page the loudest object
 * on it. The direction's argument is that they are NAVIGATION: every one
 * of them already exists in the left rail, so they belong in the dark chrome as
 * one uniform row, out of the hero's way.
 *
 * ONE TREATMENT FOR THE WHOLE ROW. No single highlighted chip: the row is a set
 * of equal shortcuts, and if one needs to lead it leads by being first.
 *
 * THE OUTLINE AND THE ICONS ARE YELLOW, asked for directly after seeing the
 * hovered chip and preferring it to the resting one. So the hover treatment is
 * now the resting treatment, and hover keeps somewhere to go: the LABEL turns
 * yellow on hover, which lands the hovered chip exactly where the requested
 * screenshot had it.
 *
 * THE LABEL STAYS LIGHT AT REST for the same reason the row is in the chrome at
 * all. A row of solid yellow text is the whole row shouting, and it would
 * out-weigh the band's yellow send button directly beneath it. An outline and a
 * 12px glyph are enough to carry the colour.
 *
 * OVERVIEW ONLY. The direction places this row structurally in the chrome but
 * only ever demonstrates it above the band, and a permanent row on every screen
 * would duplicate the rail over dense report tables the artifact never shows.
 * If the click data justifies it later, widening the condition is a one-line
 * change; the row can also come out entirely, which the direction anticipates.
 */
export function JumpToRow() {
  const pathname = usePathname();
  const { can } = useSession();
  const [openChoice, setOpenChoice] = useState<string | null>(null);
  if (pathname !== "/") return null;

  return (
    <nav
      aria-label="Shortcuts"
      className="hidden shrink-0 flex-wrap items-center gap-2 px-4 pt-1 pb-1 lg:flex"
    >
      {/*
        THE PRODUCTION TILES, PLUS ANY THE DEMO BUILD ADDS.
        `demoRuntime.quickActions` is empty in a production build — the one
        unverified destination is not filtered out at render, it is not
        compiled in. See `lib/demo/runtime.ts`.
      */}
      {[...DASHBOARD_QUICK_ACTIONS, ...demoRuntime.quickActions]
        /*
          A SHORTCUT THAT NEEDS A PERMISSION IS NOT SHOWN WITHOUT IT — today the
          L10 meeting link, at the client's request. This is presentation and is
          not the boundary: the shortcut's `href` is an authorized route that
          re-checks the same permission server-side against a verified identity,
          so pasting the path gets a 403 rather than the meeting app. See
          `lib/config/l10-link.ts`.
        */
        .filter((action) => !action.permission || can(action.permission))
        .map((action) => {
        const Icon = QUICK_ACTION_ICONS[action.iconKey] ?? Sparkles;
        const className =
          "inline-flex items-center gap-2 rounded-full bg-surface px-3.5 py-1.5 text-[11.5px] font-bold text-foreground shadow-soft transition-[transform,box-shadow] hover:-translate-y-px hover:shadow-raised";

        if (action.choices && action.choices.length > 0) {
          return (
            <OfferLetterChoices
              key={action.id}
              action={action}
              className={className}
              open={openChoice === action.id}
              onToggle={() => setOpenChoice(openChoice === action.id ? null : action.id)}
            />
          );
        }

        const content = (
          <>
            <Icon className="size-3.5 shrink-0 text-gold-deep" aria-hidden />
            {action.label}
          </>
        );

        if (!action.href) return null;

        return action.external ? (
          <a
            key={action.id}
            href={action.href}
            target="_blank"
            rel="noopener noreferrer"
            className={className}
          >
            {content}
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : (
          <Link key={action.id} href={action.href} className={className}>
            {content}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * A shortcut that asks which role before it opens a letter.
 *
 * The first pill matches the rest of the row: cream, gold file icon, bold
 * label. Pressing it does not leave the page. The two roles appear beside it
 * as the same kind of pill, without an icon, and each one opens Ask Sunny
 * with that role's letter already requested.
 */
function OfferLetterChoices({
  action,
  className,
  open,
  onToggle,
}: {
  action: QuickAction;
  className: string;
  open: boolean;
  onToggle: () => void;
}) {
  const Icon = QUICK_ACTION_ICONS[action.iconKey] ?? Sparkles;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={className}
        aria-expanded={open}
        aria-controls={`${action.id}-roles`}
        onClick={onToggle}
      >
        <Icon className="size-3.5 shrink-0 text-gold-deep" aria-hidden />
        {action.label}
      </button>
      {open ? (
        <span id={`${action.id}-roles`} role="group" aria-label="Offer letter role" className="inline-flex flex-wrap gap-2">
          {action.choices!.map((choice) => (
            <a
              key={choice.label}
              href={choice.href}
              className={className}
              /*
               * One press opens the letter. A link that appears under the
               * pointer as the menu opens used to take the first click as a
               * mouse-up and do nothing until the second press.
               */
              onMouseDown={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                window.location.assign(choice.href);
              }}
            >
              {choice.label}
            </a>
          ))}
        </span>
      ) : null}
    </span>
  );
}
