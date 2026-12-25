/**
 * Whether the app's reply offered to start this form for this person ("I can start the **<form>** for <P> now … Want me to
 * put that draft together?", "Want me to draft <P>'s <form>?"). All of: the reply ends by asking; one sentence of it offers
 * (a question, or "I can" / "I could" / "I'll") to start or draft the form by its own name; and that form is for this person
 * alone ("for <P> or <B>" is nobody's in particular). So a form already on file, or one the app cannot start, is no offer.
 *
 * Pure. It reads the app's OWN reply only, never the manager's words.
 */
const STARTS = /\b(?:start|draft|make|create|prepare|build|write|open|set up|put together|pull up|fill out)\b/i;
const OFFERS = /\bI(?: can| could|['’]ll| will)\b(?!['’]t| not)/i;

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function replyOffersFormFor(reply: string, formName: string, names: readonly string[]): boolean {
  const plain = reply.replace(/[*_]/g, "").replace(/\s+/g, " ").trim();
  if (!plain.endsWith("?")) return false;
  const form = escaped(formName);
  return plain.split(/(?<=[.?!])\s+/).some((sentence) =>
    names.some((name) => {
      const who = escaped(name);
      const offer = new RegExp(`(?<![\\p{L}\\p{N}])(?:${form}(?: (?:form|card|draft))? for ${who}|${who}['’]s ${form})(?![\\p{L}\\p{N}'’-])`, "iu").exec(sentence);
      if (!offer || !STARTS.test(sentence.slice(0, offer.index))) return false;
      if (!sentence.endsWith("?") && !OFFERS.test(sentence.slice(0, offer.index))) return false;
      const after = sentence.slice(offer.index + offer[0].length);
      // A first name with a surname after it is part of a longer name: only that whole name decides ("<first>" in "<first> <last> or …").
      if (/^\s+\p{Lu}/u.test(after)) return false;
      // A second person straight after the first (a capitalised word): the offer is not for this person alone.
      return !/^\s*(?:,|&|\/|and\b|or\b)\s*(?:(?:and|or|for)\s+)*\p{Lu}/u.test(after);
    }),
  );
}
