/**
 * A unit's name, short enough to read at a glance: "Module 1: Competing in a Digital World", not the
 * whole list of topics and cases under it. The iOS app has the same rules in UnitName.swift.
 */
export const MAX_UNIT_NAME = 45;

const LABEL = /^((?:module|unit|week|weeks|part|topic|chapter|class|session|lecture|section|theme)\s*[\d.]+[a-z]?(?:\s*[-–&]\s*\d+)?|\d+)\s*[:.)–—-]\s*/i;
const DANGLING = /[\s,;:/&(–—-]+$|\s+(?:and|or|of|the|a|an|in|on|to|for|with|by|from|at|as|vs\.?|its|their|using|into)$/i;

function tidy(text: string): string {
  let s = text.trim();
  for (let prev = ""; prev !== s; ) {
    prev = s;
    s = s.replace(DANGLING, "").trim();
  }
  return s;
}

export function shortUnitName(raw: string): string {
  const full = (raw || "").replace(/\s+/g, " ").trim();
  if (full.length <= MAX_UNIT_NAME) return full;
  const label = LABEL.exec(full)?.[0] ?? "";
  let rest = full.slice(label.length).replace(/\s*\([^)]*\)?/g, "").trim();
  const room = Math.max(20, MAX_UNIT_NAME - label.length);
  // Cut where the name ends and its details begin, trying the strongest break first.
  for (const mark of [/\s+[–—-]\s+/, /;\s*/, /:\s+/, /\.\s+/, /,\s+/]) {
    if (rest.length <= room) break;
    const head = rest.split(mark)[0].trim();
    if (head.length >= 4) rest = head;
  }
  if (rest.length > room) {
    const cut = rest.slice(0, room + 1);
    rest = cut.includes(" ") ? cut.slice(0, cut.lastIndexOf(" ")) : rest.slice(0, room);
  }
  const name = tidy(rest);
  return name ? label + name : tidy(full.slice(0, MAX_UNIT_NAME));
}
