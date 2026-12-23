// Player names for the booth leaderboard: up to 12 characters, A-Z, 0-9 and
// single spaces, shown in capitals. Anything empty or rude becomes FAN, so
// the quick path (skip) always works and the public screen stays clean.

export const NAME_MAX = 12;
export const DEFAULT_NAME = "FAN";
export const NAME_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ";

// Long fragments are checked as substrings of the name with spaces removed;
// short ones only as a whole word or with a plain suffix (so CASSIE, TITAN
// and FUN pass). Look-alike digits are mapped first (0->O, 1->I, 3->E, 4->A,
// 5->S, 7->T, 8->B).
const BLOCKED_LONG = [
  "FUCK", "SHIT", "CUNT", "DICK", "COCK", "PUSSY", "PORN", "BITCH", "SLUT", "WHORE", "NIGG", "NIGA", "NAZI", "HITLER",
  "RAPE", "PENIS", "VAGIN", "WANK", "TWAT", "RETARD", "JIZZ", "CHINK", "KIKE", "DYKE", "PISS", "BOOB", "ASSHOLE", "FAGG",
];
const BLOCKED_SHORT = ["ASS", "SEX", "CUM", "TIT", "FAG", "KKK", "FUK", "FCK", "FUC", "FU", "STFU", "WTF", "POO", "GAY", "JEW", "KYS"];
// Ordinary words that contain a long fragment.
const ALLOWED = ["COCKPIT", "PEACOCK", "HANCOCK", "SCRAPE", "GRAPE", "DRAPE", "PISSARRO", "SHITAKE", "DICKENS"];
const SUFFIXES = ["S", "Y", "ES", "ER", "Z", "IE", "ED", "IN", "KER"];
const LEET = { 0: "O", 1: "I", 3: "E", 4: "A", 5: "S", 7: "T", 8: "B" };

/** Uppercase, keep A-Z/0-9/space, collapse spaces, trim, cut to 12. */
export function cleanName(input) {
  return String(input ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, "")
    .replace(/ +/g, " ")
    .trim()
    .slice(0, NAME_MAX)
    .trim();
}

export function isBlocked(name) {
  const words = String(name).toUpperCase().replace(/[^A-Z0-9 ]/g, "").replace(/[0134578]/g, d => LEET[d]).split(" ").filter(Boolean);
  let joined = words.join("");
  for (const ok of ALLOWED) joined = joined.split(ok).join("_");
  if (BLOCKED_LONG.some(w => joined.includes(w))) return true;
  if (BLOCKED_SHORT.includes(joined)) return true;
  return words.some(w => BLOCKED_SHORT.some(b => w === b || (w.startsWith(b) && SUFFIXES.includes(w.slice(b.length)))));
}

/**
 * Validate a name for the board.
 * @returns {{name:string, ok:boolean, reason:""|"empty"|"blocked"}}
 *   name is always safe to store (FAN when not ok).
 */
export function validateName(input) {
  const name = cleanName(input);
  if (!name) return { name: DEFAULT_NAME, ok: false, reason: "empty" };
  if (isBlocked(name)) return { name: DEFAULT_NAME, ok: false, reason: "blocked" };
  return { name, ok: true, reason: "" };
}

/** Can this key be typed after `current`? (on-screen and hardware keyboard) */
export function canAppend(current, ch) {
  if (typeof ch !== "string" || ch.length !== 1) return false;
  const c = ch.toUpperCase();
  if (!NAME_CHARS.includes(c)) return false;
  if (current.length >= NAME_MAX) return false;
  return !(c === " " && (current.length === 0 || current.endsWith(" ")));
}

/** Apply one key (a character, "DEL" or "CLEAR") to the name being typed. */
export function typeKey(current, key) {
  if (key === "DEL") return current.slice(0, -1);
  if (key === "CLEAR") return "";
  return canAppend(current, key) ? current + key.toUpperCase() : current;
}
