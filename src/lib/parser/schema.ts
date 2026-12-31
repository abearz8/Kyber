/**
 * JSON schema for Claude structured extraction + normalization.
 * Port of sources/syllabus_parser/schema.py
 */

import type { Course, GradeComponent, CourseEvent, Policy, PaletteColor, UnscheduledItem } from "../types";
import { PALETTE } from "../types";
import { shortUnitName } from "../unitName";
import { anchorAndFilterDates, anchorToAcademicYear } from "../academicCalendar";

export { PALETTE };

const COMPONENT_TYPES = ["assignment", "exam", "lab", "quiz"] as const;
const EVENT_TYPES = ["reading", "assignment", "quiz", "exam", "lab"] as const;

// The JSON schema Claude must fill. The tool is strict, so every property is required: an optional one
// can be skipped, and strict mode allows only a few of them.
export const EXTRACT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    code: { type: "string", description: "Course code, e.g. 'PSYC 101'. Empty string if unknown." },
    title: { type: "string", description: "Full course title." },
    term: { type: "string", description: "Term as printed, e.g. 'Fall 2026', 'Fall 2023 / Winter 2024'. Season only when no year is printed. Empty string if unknown." },
    yearStated: { type: "boolean", description: "false when the syllabus never prints the year of its term or dates." },
    targetGrade: { type: "number", description: "Grade goal stated in syllabus, else 85." },
    subjects: {
      type: "array",
      description: "Topics/units the course covers, in schedule order. Each a short name of at most 45 characters, without its list of subtopics or cases.",
      items: { type: "string" },
    },
    tips: {
      type: "array",
      description: "Zero to four course-specific tips the syllabus supports, one short sentence each. Nothing already said in policies or a component's rule.",
      items: { type: "string" },
    },
    studyMethod: {
      type: "object",
      additionalProperties: false,
      properties: {
        name: { type: "string", description: "Two to five words: a study approach that fits how this course is graded." },
        why: { type: "string", description: "One short sentence naming the graded work that makes it fit." },
      },
      required: ["name", "why"],
    },
    gradeComponents: {
      type: "array",
      description: "Every graded component with its weight.",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          weight: { type: "number", description: "Percent of final grade (0-100)." },
          type: { type: "string", enum: [...COMPONENT_TYPES] },
          count: { type: "integer", description: "Number of individual items. 1 if unknown." },
          dropLowest: { type: "integer", description: "How many lowest are dropped. 0 if none." },
          bonus: { type: "boolean", description: "true for bonus / extra credit that is not part of the base 100%." },
          minimum: { type: "number", description: "Least percent needed on this component to pass the course; 0 if none." },
          rule: { type: "string", description: "One short sentence on best-of, options, reweighting or sub-weights; empty if none." },
        },
        required: ["name", "weight", "type", "count", "dropLowest", "bonus", "minimum", "rule"],
      },
    },
    events: {
      type: "array",
      description: "Every dated deadline, exam, quiz, lab, or reading.",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          type: { type: "string", enum: [...EVENT_TYPES] },
          title: { type: "string" },
          date: {
            type: "string",
            description:
              "ISO date YYYY-MM-DD. If no exact date but a period/range is given (e.g. an exam scheduled within an exam period), use the START of that period. Empty string only if there is no date or period at all.",
          },
          endDate: { type: "string", description: "Last day of a window (ISO); empty otherwise." },
          time: { type: "string", description: "Due/start time in 24-hour HH:MM if stated; empty otherwise." },
          dateConfirmed: {
            type: "boolean",
            description: "true if the date is stated exactly; false if inferred from a period/range or week number.",
          },
          dateNote: {
            type: "string",
            description: "When the date is not exact, the human-readable period, e.g. 'Registrar-scheduled; exam period Dec 10–22'. Empty otherwise.",
          },
          weight: { type: "number", description: "Percent of grade; 0 for readings." },
          component: { type: "string", description: "The gradeComponents name this belongs to, or empty string." },
        },
        required: ["type", "title", "date", "endDate", "time", "dateConfirmed", "dateNote", "weight", "component"],
      },
    },
    scheduleFound: {
      type: "boolean",
      description: "true only if at least one event date was read from the document. false when the syllabus lists no dates at all — then events must be empty.",
    },
    scheduleNote: {
      type: "string",
      description: "When scheduleFound is false: one sentence on why (e.g. 'Schedule is posted on the LMS'). Empty otherwise.",
    },
    policies: {
      type: "array",
      description: "Every rule that affects marks or standing, one entry each, with its numbers and exceptions.",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          label: { type: "string", description: "One to four words." },
          value: { type: "string", description: "The rule in one short sentence (two only if it would be wrong otherwise), numbers and exceptions kept." },
        },
        required: ["label", "value"],
      },
    },
    classMeetings: {
      type: "object",
      description: "When the class meets each week.",
      additionalProperties: false,
      properties: {
        days: {
          type: "array",
          description: "Days of the week the class meets, e.g. ['Mon','Wed','Fri'].",
          items: { type: "string", enum: ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"] },
        },
        startTime: { type: "string", description: "Class start time, e.g. '10:30 AM'. Empty if unstated." },
        endTime: { type: "string", description: "Class end time, e.g. '11:50 AM'. Empty if unstated." },
        room: { type: "string", description: "Room or location. Empty if unstated." },
      },
      required: ["days", "startTime", "endTime", "room"],
    },
    prepHoursPerClass: {
      type: "number",
      description: "Your best estimate of the hours a student must prepare BEFORE a normal class, in half hours, 0 to 4. 0 when they can just show up.",
    },
    keyPoints: {
      type: "array",
      description: "The three or four things a student most needs to know, most important first. At most 12 words each, plain everyday words.",
      items: { type: "string" },
    },
    recurringAssignments: {
      type: "array",
      description: "Assignments that recur on the same day every week (e.g. weekly problem sets due every Thursday). Only include if the syllabus explicitly states the weekday AND the dates the series runs between; never guess either.",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          title: { type: "string" },
          type: { type: "string", enum: ["reading","assignment","quiz","lab"] },
          dayOfWeek: { type: "string", enum: ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"] },
          startDate: { type: "string", description: "ISO date of first occurrence." },
          endDate: { type: "string", description: "ISO date of last occurrence." },
          weight: { type: "number", description: "Weight per item; 0 if unknown." },
          component: { type: "string" },
        },
        required: ["title","type","dayOfWeek","startDate","endDate","weight","component"],
      },
    },
  },
  required: [
    "code", "title", "term", "yearStated", "targetGrade",
    "subjects", "tips", "studyMethod", "gradeComponents", "events", "policies",
    "scheduleFound", "scheduleNote", "classMeetings", "prepHoursPerClass", "keyPoints", "recurringAssignments",
  ],
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function slugify(text: string, fallback = "item"): string {
  const s = (text || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  return s || fallback;
}

function toNum(v: unknown, def = 0): number {
  const n = Number(v);
  return isNaN(n) ? def : n;
}

const DOW_MAP: Record<string, number> = {
  Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
};

// Raw extraction shape (what Claude returns)
export interface RawExtraction {
  code?: string;
  title?: string;
  term?: string;
  yearStated?: boolean;
  targetGrade?: number;
  subjects?: string[];
  tips?: string[];
  studyMethod?: { name?: string; why?: string };
  gradeComponents?: Array<{
    name?: string;
    weight?: number;
    type?: string;
    count?: number;
    dropLowest?: number;
    bonus?: boolean;
    minimum?: number;
    rule?: string;
  }>;
  events?: Array<{
    type?: string;
    title?: string;
    date?: string;
    endDate?: string;
    time?: string;
    dateConfirmed?: boolean;
    dateNote?: string;
    weight?: number;
    component?: string;
  }>;
  scheduleFound?: boolean;
  scheduleNote?: string;
  policies?: Array<{ label?: string; value?: string }>;
  prepHoursPerClass?: number;
  keyPoints?: string[];
  classMeetings?: { days?: string[]; startTime?: string; endTime?: string; room?: string };
  recurringAssignments?: Array<{
    title?: string;
    type?: string;
    dayOfWeek?: string;
    startDate?: string;
    endDate?: string;
    weight?: number;
    component?: string;
  }>;
}

/**
 * Normalize raw Claude extraction into the app's Course shape.
 * Port of normalize_and_validate() in schema.py
 */
export interface NormalizeOptions {
  /**
   * Keep every date exactly as the syllabus prints it: no academic-year
   * anchoring and no window filter. The iOS app asks for this (it places a
   * course in its term itself, keeping weekdays); the web app keeps the
   * anchored, filtered view. Either way each event carries `sourceDate`.
   */
  preserveSourceDates?: boolean;
}

/** Event → grade component link: exact name, then slug, then a unique name containment. */
function componentFor(name: string, components: GradeComponent[]): string | undefined {
  const key = name.trim().toLowerCase();
  if (!key) return undefined;
  const exact = components.find((c) => c.name.toLowerCase() === key);
  if (exact) return exact.id;
  const slug = slugify(key, "");
  const bySlug = components.find((c) => c.id === slug || slugify(c.name, "") === slug);
  if (bySlug) return bySlug.id;
  const loose = components.filter((c) => {
    const n = c.name.toLowerCase();
    return n.includes(key) || key.includes(n);
  });
  return loose.length === 1 ? loose[0].id : undefined;
}

/** The words in a sentence that carry meaning, with plurals folded together. */
function keyWords(text: string): Set<string> {
  const skip = new Set(["that", "this", "with", "from", "have", "must", "will", "your", "they", "their", "than", "into", "only", "each", "every", "least", "allowed", "permitted"]);
  return new Set(
    (text.toLowerCase().match(/[a-z]{4,}|\d+/g) || []).filter((w) => !skip.has(w)).map((w) => w.replace(/(zes|es|s)$/, "")),
  );
}

/** True when a tip mostly says what a policy or grade rule already does. The rule is what stays. */
export function restates(tip: string, rule: string): boolean {
  const a = keyWords(tip);
  const b = keyWords(rule);
  const shared = [...a].filter((w) => b.has(w)).length;
  return shared >= 2 && shared / a.size >= 0.5;
}

export function normalize(
  raw: RawExtraction,
  color: string = PALETTE[0],
  today?: string,
  opts: NormalizeOptions = {}
): Course {
  // Reference date for anchoring extracted dates into the current academic
  // year. Defaults to "now" so uploads are always current.
  let ref = new Date();
  if (today && ISO_DATE.test(today)) {
    const [ty, tm, td] = today.split("-").map(Number);
    ref = new Date(ty, tm - 1, td);
  }
  const code = (raw.code || "").trim() || "COURSE";
  const title = (raw.title || "").trim() || code;
  const cid = slugify(code, "course");

  // Grade components
  const seenIds = new Set<string>();
  const components: GradeComponent[] = [];
  const bonusComponents: GradeComponent[] = [];
  for (const c of raw.gradeComponents || []) {
    const name = (c.name || "").trim();
    if (!name) continue;
    let compId = slugify(name, `comp${components.length}`);
    while (seenIds.has(compId)) compId += "x";
    seenIds.add(compId);

    const ctype = COMPONENT_TYPES.includes(c.type as typeof COMPONENT_TYPES[number])
      ? (c.type as GradeComponent["type"])
      : "assignment";
    const count = Math.max(1, Math.round(toNum(c.count, 1)));
    const drop = Math.max(0, Math.round(toNum(c.dropLowest, 0)));

    const comp: GradeComponent = {
      id: compId,
      name,
      weight: Math.round(toNum(c.weight, 0) * 100) / 100,
      type: ctype,
      count,
      scores: Array(count).fill(null),
    };
    if (drop > 0) comp.dropLowest = drop;
    const minimum = toNum(c.minimum, 0);
    if (minimum > 0 && minimum <= 100) comp.minimum = minimum;
    const rule = (c.rule || "").trim();
    if (rule) comp.rule = rule;
    // Bonus marks sit outside the base 100%, so they never inflate a grade
    // total (Queen's PSYC 100's 5% research bonus made the breakdown 105%).
    if (c.bonus === true || (/\bbonus\b|extra credit/i.test(name) && c.bonus !== false)) {
      comp.bonus = true;
      bonusComponents.push(comp);
    } else {
      components.push(comp);
    }
  }
  const linkable = [...components, ...bonusComponents];

  // Events — only keep those with valid ISO dates (count the ones we drop so
  // the UI can be honest about it instead of silently losing them)
  const events: CourseEvent[] = [];
  const unscheduled: UnscheduledItem[] = [];
  let droppedNoDate = 0;
  for (let i = 0; i < (raw.events || []).length; i++) {
    const e = raw.events![i];
    const date = (e.date || "").trim();
    const etype = EVENT_TYPES.includes(e.type as typeof EVENT_TYPES[number])
      ? (e.type as CourseEvent["type"])
      : "assignment";
    if (!ISO_DATE.test(date)) {
      droppedNoDate++;
      // Keep graded work without a date (never guess one); skip undated readings.
      const title = (e.title || "").trim();
      if (title && etype !== "reading") {
        const item: UnscheduledItem = { title, type: etype, weight: Math.round(toNum(e.weight, 0) * 100) / 100 };
        const comp = componentFor(e.component || "", linkable);
        if (comp) item.component = comp;
        const note = (e.dateNote || "").trim();
        if (note) item.dateNote = note;
        unscheduled.push(item);
      }
      continue;
    }

    const ev: CourseEvent = {
      id: `${cid}-e${i}`,
      type: etype,
      title: (e.title || "Untitled").trim(),
      date,
      sourceDate: date,
      weight: Math.round(toNum(e.weight, 0) * 100) / 100,
      courseId: cid,
    };
    const comp = componentFor(e.component || "", linkable);
    if (comp) ev.component = comp;
    const endDate = (e.endDate || "").trim();
    if (ISO_DATE.test(endDate) && endDate > date) ev.endDate = endDate;
    const time = (e.time || "").trim();
    if (/^([01]?\d|2[0-3]):[0-5]\d$/.test(time)) ev.time = time.padStart(5, "0");
    // Tentative date (inferred from an exam period, not stated exactly): flag it
    // so the UI can mark it, and carry the period wording for display.
    if (e.dateConfirmed === false) ev.estimated = true;
    const dateNote = (e.dateNote || "").trim();
    if (dateNote) ev.dateNote = dateNote;
    events.push(ev);
  }
  // Expand recurring assignments into individual dated events
  const rawRecurring = raw.recurringAssignments || [];
  let recurringIndex = events.length;
  for (const r of rawRecurring) {
    const title = (r.title || "").trim();
    const startDate = (r.startDate || "").trim();
    const endDate = (r.endDate || "").trim();
    const dow = typeof r.dayOfWeek === "string" ? (DOW_MAP[r.dayOfWeek] ?? -1) : -1;
    if (!title || !ISO_DATE.test(startDate) || !ISO_DATE.test(endDate) || dow < 0) continue;

    const etype = EVENT_TYPES.includes(r.type as typeof EVENT_TYPES[number])
      ? (r.type as CourseEvent["type"])
      : "assignment";
    const compId = componentFor(r.component || "", linkable);
    const weight = Math.round(toNum(r.weight, 0) * 100) / 100;

    // Walk from startDate to endDate, emitting one event per matching weekday
    const [sy, sm, sd] = startDate.split("-").map(Number);
    const [ey, em, ed] = endDate.split("-").map(Number);
    const start = new Date(sy, sm - 1, sd);
    const end = new Date(ey, em - 1, ed);
    const cur = new Date(start);
    // Advance to first matching weekday
    while (cur.getDay() !== dow && cur <= end) cur.setDate(cur.getDate() + 1);

    while (cur <= end) {
      const iso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-${String(cur.getDate()).padStart(2, "0")}`;
      const ev: CourseEvent = {
        id: `${cid}-r${recurringIndex}`,
        type: etype,
        title,
        date: iso,
        sourceDate: iso,
        weight,
        courseId: cid,
        recurringPattern: { dayOfWeek: dow, endDate },
      };
      if (compId) ev.component = compId;
      events.push(ev);
      recurringIndex++;
      cur.setDate(cur.getDate() + 7);
    }
  }

  // Anchor every extracted date into the current academic year (fixing stale
  // or mis-parsed years) and keep only deadlines within the next 12 months.
  const placed = opts.preserveSourceDates
    ? events
    : anchorAndFilterDates(events, ref).map((e) =>
        e.endDate ? { ...e, endDate: anchorToAcademicYear(e.endDate, ref) } : e
      );
  const normalizedEvents = [...placed].sort((a, b) => a.date.localeCompare(b.date));

  // Honesty notes: what the syllabus did NOT give us.
  const parseNotes: string[] = [];
  if (droppedNoDate > 0) {
    parseNotes.push(
      `${droppedNoDate} item${droppedNoDate > 1 ? "s are" : " is"} listed without a date`
    );
  }
  const scheduleNote = (raw.scheduleNote || "").trim();
  if (normalizedEvents.length === 0) {
    parseNotes.push(scheduleNote || "No dated deadlines found in this syllabus");
  } else if (raw.scheduleFound === false && scheduleNote) {
    parseNotes.push(scheduleNote);
  }

  // Class meetings
  const rawMeetings = raw.classMeetings;
  let classMeetings: Course["classMeetings"] | undefined;
  if (rawMeetings && (rawMeetings.days || []).length > 0) {
    const days = (rawMeetings.days || [])
      .map((d) => DOW_MAP[d])
      .filter((n): n is number => n !== undefined);
    if (days.length > 0) {
      classMeetings = { days };
      if (rawMeetings.startTime) classMeetings.startTime = rawMeetings.startTime;
      if (rawMeetings.endTime) classMeetings.endTime = rawMeetings.endTime;
      if (rawMeetings.room) classMeetings.room = rawMeetings.room;
    }
  }

  const subjects = (raw.subjects || [])
    .map((s) => shortUnitName(s))
    .filter(Boolean);

  const sm = raw.studyMethod || {};
  const studyMethod = {
    name: (sm.name || "Active recall + spaced practice").trim(),
    why: (sm.why || "Short, spaced review sessions beat re-reading.").trim(),
  };

  let target = toNum(raw.targetGrade, 85);
  if (target < 50 || target > 100) target = 85;

  const policies: Policy[] = (raw.policies || [])
    .filter((p) => (p.label || "").trim() && (p.value || "").trim())
    .map((p) => ({ label: p.label!.trim(), value: p.value!.trim() }));
  const said = [
    ...policies.map((p) => `${p.label} ${p.value}`),
    ...components.map((c) => `${c.name} ${c.rule ?? ""}`),
  ];
  const tips = (raw.tips || []).map((t) => t.trim()).filter((t) => t && !said.some((s) => restates(t, s)));

  // Guard against the model literally returning "unknown"/"<UNKNOWN>" for a
  // missing term, which would otherwise show through to the UI.
  const rawTerm = (raw.term || "").trim();
  let term = rawTerm && !/^<?\s*unknown\s*>?$/i.test(rawTerm) ? rawTerm : "This term";
  // No year printed: don't let a guessed year pose as the syllabus's own.
  if (raw.yearStated === false) term = term.replace(/\s*\b(19|20)\d{2}\b/g, "").trim() || "This term";

  const course: Course = {
    id: cid,
    code,
    title,
    term,
    color,
    targetGrade: Math.round(target),
    currentTopic: subjects[0] || title,
    studyMethod,
    gradeComponents: components,
    events: normalizedEvents,
    policies,
    subjects,
    tips,
  };
  const keyPoints = (raw.keyPoints || []).map((k) => k.trim()).filter(Boolean).slice(0, 4);
  if (keyPoints.length) course.keyPoints = keyPoints;
  // Half hours, and never a silly number: a wrong guess is easy to change in the app.
  if (typeof raw.prepHoursPerClass === "number" && Number.isFinite(raw.prepHoursPerClass)) {
    course.prepHoursPerClass = Math.min(4, Math.max(0, Math.round(raw.prepHoursPerClass * 2) / 2));
  }
  if (classMeetings) course.classMeetings = classMeetings;
  if (normalizedEvents.length === 0) course.noDeadlines = true;
  if (unscheduled.length) course.unscheduled = unscheduled;
  if (bonusComponents.length) course.bonusComponents = bonusComponents;
  if (raw.yearStated === false) course.yearStated = false;
  if (parseNotes.length) course.parseNotes = parseNotes;
  return course;
}
