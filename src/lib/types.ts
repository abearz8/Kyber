// Per-course dot/calendar-tint palette (Process Flow appendix A).
// Amber (#e9a319) is reserved for the single action per screen, so it is
// intentionally NOT a course colour.
export const PALETTE = [
  "#e8784a", // terracotta
  "#5aa6e6", // blue
  "#3faf76", // green
  "#987be8", // purple
  "#d3a608", // gold
] as const;

export type PaletteColor = (typeof PALETTE)[number];

export type ComponentType = "assignment" | "exam" | "lab" | "quiz";
export type EventType = "reading" | "assignment" | "quiz" | "exam" | "lab";

export interface GradeComponent {
  id: string;
  name: string;
  weight: number;
  type: ComponentType;
  count: number;
  scores: (number | null)[];
  dropLowest?: number;
  /** Least percent needed on this component to pass the course. */
  minimum?: number;
  /** Best-of, option, reweighting or sub-weight rule, as one sentence. */
  rule?: string;
  /** Bonus / extra credit, outside the base 100% (only in Course.bonusComponents). */
  bonus?: boolean;
}

export interface CourseEvent {
  id: string;
  type: EventType;
  title: string;
  date: string; // ISO YYYY-MM-DD
  weight: number;
  component?: string; // GradeComponent.id
  courseId: string;
  recurringPattern?: { dayOfWeek: number; endDate: string };
  estimated?: boolean; // date inferred (week number, or start of a stated exam period) — not exact
  dateNote?: string; // human-readable note when the date is tentative, e.g. "Registrar-scheduled; exam period Dec 10–22"
  manual?: boolean; // entered by the user (not parsed from the syllabus)
  sourceDate?: string; // the date exactly as printed in the syllabus, before academic-year anchoring
  endDate?: string; // last day of a window (online midterm, lab week), same year handling as `date`
  time?: string; // due/start time, 24-hour HH:MM, when the syllabus states one
}

/** A graded item the syllabus lists without any date or period ("final exam: TBA"). */
export interface UnscheduledItem {
  title: string;
  type: EventType;
  weight: number;
  component?: string;
  dateNote?: string;
}

export interface Policy {
  label: string;
  value: string;
}

export type Semester = 1 | 2;

export interface Course {
  id: string;
  code: string;
  title: string;
  term: string;
  instructor: string;
  color: string;
  targetGrade: number;
  currentTopic: string;
  studyMethod: { name: string; why: string };
  gradeComponents: GradeComponent[];
  events: CourseEvent[];
  policies: Policy[];
  subjects: string[];
  tips: string[];
  /** The few things worth knowing, picked from the policies and tips, in plain words. */
  keyPoints?: string[];
  /** Hours a student needs to prepare before a normal class; 0 when they can just show up. */
  prepHoursPerClass?: number;
  semester?: Semester;
  classMeetings?: { days: number[]; startTime?: string; endTime?: string; room?: string };
  /** Parser found no dated deadlines in the syllabus (the honest "No deadlines found" state). */
  noDeadlines?: boolean;
  /** Human-readable notes from the parser (e.g. "3 items listed without a date were skipped"). */
  parseNotes?: string[];
  /** Graded items with no date yet; kept so they aren't lost (never turned into a guessed date). */
  unscheduled?: UnscheduledItem[];
  /** Bonus / extra-credit items, kept out of gradeComponents so they never inflate the base 100%. */
  bonusComponents?: GradeComponent[];
  /** false when the syllabus never prints its year (so `term` holds only the season). */
  yearStated?: boolean;
}

export type Tab = "courses" | "now" | "plan";
export type PlanView = "month" | "week";

// Personal (user-added) plan items
export type PersonalEventKind =
  | "class"
  | "deadline"
  | "study_block"
  | "fun"
  // legacy kinds kept for backwards compatibility with stored data
  | "personal"
  | "work"
  | "sport"
  | "social"
  | "appointment"
  | "study"
  | "other";

export interface PersonalEvent {
  id: string;
  kind: PersonalEventKind;
  title: string;
  date: string; // ISO YYYY-MM-DD
  start?: string; // "HH:MM"
  end?: string; // "HH:MM"
}

// How a week feels — Process Flow p.22 check-in
export type Mood = "light" | "good" | "busy" | "overwhelmed";

export interface CommitmentEntry {
  type: string;
  title: string;
  days: number[]; // 0=Mon … 6=Sun
  period: string | null;
  startTime: string | null;
  duration: string | null;
  fixed: boolean;
}

export interface UserProfile {
  university: string;
  year: string;
  program: string;
  goals: string[];
  studyTimes: string[];
  studyBlock: string;
  themeMode: "school" | "kyber" | "own";
  palette: string[];
  commitments: CommitmentEntry[];
}

/** A persisted per-study-task override produced by "Reschedule this week". */
export interface PlanAdjustment {
  date?: string; // ISO — pinned date
  durationMin?: number; // shortened length
}

export type RescheduleMode = "lighter" | "push";

export interface AppState {
  courses: Course[];
  activeTab: Tab;
  activeSemester: Semester;
  planView: PlanView;
  completedTaskIds: string[];
  gradeSims: Record<string, Record<string, (number | null)[]>>;
  selectedCourseId: string | null;
  selectedDate: string | null;
  personalEvents: PersonalEvent[];
  aiTasks: AiTask[];
  weekMood: Mood | null;
  weekNotes: string;
  hasOnboarded: boolean;
  userProfile: UserProfile | null;
  settings: AppSettings;
  planAdjustments: Record<string, PlanAdjustment>;
  /** ISO date each task was checked off (for "You finished N blocks yesterday"). */
  completedAt: Record<string, string>;
}

export type WeekLayout = "grid" | "list";

export interface AppSettings {
  defaultTab: Tab;
  defaultPlanView: PlanView;
  weekLayout: WeekLayout;
  weekStartsOn: 0 | 1;
  showCompletedTasks: boolean;
  // Visual placeholders (persisted, nothing acts on them yet)
  colourByType: boolean;
  remindToday: boolean;
  remindDeadlines: boolean;
}

export type AppAction =
  | { type: "LOAD_COURSES"; courses: Course[] }
  | { type: "ADD_COURSES"; courses: Course[] }
  | { type: "DELETE_COURSE"; courseId: string }
  | { type: "UPDATE_COURSE_COLOR"; courseId: string; color: string }
  | { type: "SET_TAB"; tab: Tab }
  | { type: "SET_SEMESTER"; semester: Semester }
  | { type: "SET_PLAN_VIEW"; view: PlanView }
  | { type: "SET_SELECTED_COURSE"; courseId: string | null }
  | { type: "SET_SELECTED_DATE"; date: string | null }
  | { type: "COMPLETE_TASK"; taskId: string }
  | { type: "UNCOMPLETE_TASK"; taskId: string }
  | { type: "ADD_PERSONAL_EVENT"; event: PersonalEvent }
  | { type: "DELETE_PERSONAL_EVENT"; id: string }
  | { type: "SET_AI_TASKS"; tasks: AiTask[] }
  | { type: "SET_MOOD"; mood: Mood }
  | { type: "SET_WEEK_NOTES"; notes: string }
  | { type: "SET_ONBOARDED"; value: boolean }
  | { type: "SET_USER_PROFILE"; profile: UserProfile }
  | { type: "UPDATE_SETTINGS"; settings: Partial<AppSettings> }
  | { type: "HYDRATE"; state: AppState }
  | {
      type: "SET_GRADE_SIM";
      courseId: string;
      componentId: string;
      scores: (number | null)[];
    }
  | { type: "APPLY_RESCHEDULE"; mode: RescheduleMode; fromDate: string; windowDays?: number }
  | { type: "CLEAR_ADJUSTMENTS" }
  | { type: "SET_COMPONENT_MARK"; courseId: string; componentId: string; mark: number | null }
  | { type: "ADD_COURSE_EVENT"; courseId: string; event: CourseEvent }
  | { type: "DELETE_COURSE_EVENT"; courseId: string; eventId: string }
  | { type: "RESET" };

// AI-generated weekly prep task (simulates output of a weekly AI scheduling script)
export interface AiTask {
  id: string;
  courseId?: string;
  courseCode?: string;
  courseColor: string;
  title: string;
  kind: "reading" | "review" | "lab" | "practice" | "fun";
  date: string; // ISO YYYY-MM-DD, within next 14 days
  durationMin: number;
  description: string;
  generatedAt: string; // ISO date AI script last ran
}

// A generated study-prep step for an upcoming exam/deadline (Process Flow p.12/18)
export interface StudyTask {
  id: string; // stable, used in completedTaskIds
  courseId: string;
  courseCode: string;
  courseColor: string;
  label: string; // e.g. "Review lectures 1–6"
  minutes: number;
  targetEventId: string; // the exam/deadline this prepares for
  targetTitle: string;
  targetDate: string; // ISO date of the target event
  date: string; // ISO date this step is scheduled for
}

export interface NowTask {
  id: string;
  eventId: string;
  courseId: string;
  courseCode: string;
  courseColor: string;
  title: string;
  date: string;
  type: EventType;
  weight: number;
  daysUntil: number;
  priority: number;
  bucket: "today" | "tomorrow" | "upcoming";
}
