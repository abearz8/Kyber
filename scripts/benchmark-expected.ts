/**
 * Structured expectations for the 12-syllabus regression suite
 * (Syllabus_Parser_Test_Cases.xlsx, confirmed against the source PDFs).
 *
 * Keyed by PDF basename. Weights are base course percentages; bonus items are
 * listed separately and must NOT appear as base components. Dates are the true
 * dates printed in the syllabus: "YYYY-MM-DD", or "--MM-DD" when the syllabus
 * never states the year (Queen's PSYC 251).
 *
 * Name patterns are case-insensitive regexes matched against the parsed
 * component/event title. A component may also be satisfied by several parsed
 * components that match the pattern and sum to the weight (e.g. "Test 1" +
 * "Test 2" listed separately vs. one "Tests" line is NOT allowed — each
 * expectation below is one line of the syllabus's grade table).
 */

export interface BenchComponent { re: RegExp; weight: number; label: string }
export interface BenchDate { re: RegExp; date: string; label: string; tentative?: boolean }
export interface BenchCase {
  code: RegExp;
  term: "fall" | "winter" | "full-year";
  /** Source year the term should resolve to (null when the syllabus never says). */
  year: number | null;
  components: BenchComponent[];
  bonus: number[];
  dates: BenchDate[];
  /** Graded-event titles that must NOT show up as dated deadlines. */
  forbiddenEvents?: RegExp[];
  /** Pass / minimum rules that should surface somewhere (component minimum or policy text). */
  rules?: RegExp[];
  /** Must have no class meetings invented (asynchronous / unstated). */
  noMeetings?: boolean;
}

const c = (re: RegExp, weight: number, label: string): BenchComponent => ({ re, weight, label });
const d = (re: RegExp, date: string, label: string, tentative = false): BenchDate => ({ re, date, label, tentative });

export const BENCH: Record<string, BenchCase> = {
  "Dalhousie_ECON2326_Economics.pdf": {
    code: /ECON\s*2326/i, term: "fall", year: 2025,
    components: [
      c(/game|crisis/i, 10, "Financial crisis game"),
      c(/group|project/i, 20, "Group project"),
      c(/reflect/i, 4, "Self-reflections"),
      c(/assign/i, 10, "Assignments (best of 2)"),
      c(/mid/i, 18, "Midterm"),
      c(/final/i, 38, "Final exam"),
    ],
    bonus: [],
    dates: [
      d(/reflect/i, "2025-09-30", "Self-reflection 1"),
      d(/mid/i, "2025-11-04", "Midterm (tentative)", true),
      d(/report|present|project/i, "2025-12-06", "Report & presentation"),
      d(/reflect/i, "2025-12-10", "Self-reflection 2"),
    ],
    forbiddenEvents: [/add|drop|withdraw/i],
    rules: [/45/],
  },
  "Dalhousie_HISTECON2064_EconomicHistory.pdf": {
    code: /2064/, term: "fall", year: 2022,
    components: [
      c(/short|paper/i, 20, "Short paper"),
      c(/essay/i, 30, "Main essay"),
      c(/final|exam/i, 20, "Final exam"),
      c(/particip/i, 30, "Participation"),
    ],
    bonus: [],
    dates: [],
  },
  "Guelph_HIST3820_History.pdf": {
    code: /3820/, term: "winter", year: 2024,
    components: [
      c(/particip/i, 25, "Participation"),
      c(/primary|source/i, 25, "Primary source analysis"),
      c(/proposal/i, 10, "Final paper proposal"),
      c(/final\s*paper|research\s*paper|paper/i, 40, "Final paper"),
    ],
    bonus: [],
    dates: [
      d(/primary|source/i, "2024-02-07", "Primary source analysis"),
      d(/proposal/i, "2024-03-06", "Final paper proposal"),
      d(/paper/i, "2024-04-03", "Final paper"),
    ],
    forbiddenEvents: [/final\s*exam/i],
  },
  "Guelph_NUTR1010_Nutrition.pdf": {
    code: /1010/, term: "fall", year: 2019,
    components: [
      c(/web|evaluat|assign/i, 10, "Website evaluation (3 stages)"),
      c(/mid.*1|first/i, 25, "Midterm 1"),
      c(/mid.*2|second/i, 25, "Midterm 2"),
      c(/final/i, 40, "Final exam"),
    ],
    bonus: [],
    dates: [
      d(/part\s*1|stage\s*1|web|assign|evaluat/i, "2019-09-18", "Assignment part 1"),
      d(/part\s*2|stage\s*2|web|assign|evaluat/i, "2019-09-23", "Assignment part 2"),
      d(/final|dropbox|part\s*3|stage\s*3|web|assign|evaluat/i, "2019-09-25", "Assignment final submission"),
      d(/mid/i, "2019-09-27", "Midterm 1"),
      d(/mid/i, "2019-10-25", "Midterm 2"),
    ],
  },
  "McMaster_HIST777_History.pdf": {
    code: /777/, term: "winter", year: 2023,
    components: [
      c(/particip|seminar|leader/i, 20, "Participation & seminar leadership"),
      c(/reflect.*1|first/i, 15, "Critical reflection 1"),
      c(/reflect.*2|second/i, 15, "Critical reflection 2"),
      c(/present/i, 20, "Research presentation"),
      c(/essay|podcast/i, 30, "Research essay or podcast"),
    ],
    bonus: [],
    dates: [
      d(/reflect/i, "2023-02-10", "Critical reflection 1"),
      d(/reflect/i, "2023-03-10", "Critical reflection 2"),
      d(/present/i, "2023-03-23", "Research presentation"),
      d(/essay|podcast/i, "2023-04-06", "Research essay or podcast"),
    ],
    forbiddenEvents: [/final\s*exam/i],
    rules: [/all assignments|complete/i],
  },
  "McMaster_MATH1ZA3_Mathematics.pdf": {
    code: /1ZA3|1A03/i, term: "fall", year: 2021,
    components: [
      c(/assign|online/i, 15, "10 online assignments"),
      c(/test\s*1|first/i, 20, "Test 1"),
      c(/test\s*2|second/i, 20, "Test 2"),
      c(/final/i, 45, "Final exam"),
    ],
    bonus: [],
    dates: [
      d(/test\s*1|test/i, "2021-10-19", "Test 1 (tentative)", true),
      d(/test\s*2|test/i, "2021-11-16", "Test 2 (tentative)", true),
    ],
  },
  "Queens_PSYC100_Psychology.pdf": {
    code: /PSYC\s*100/i, term: "full-year", year: 2023,
    components: [
      c(/mid/i, 30, "Mid-course exam"),
      c(/final/i, 40, "Final exam"),
      c(/quiz/i, 20, "Two quizzes"),
      c(/lab/i, 10, "Weekly labs"),
    ],
    bonus: [5],
    dates: [],
  },
  "Queens_PSYC251_Psychology.pdf": {
    code: /251/, term: "fall", year: null,
    components: [
      c(/discuss|forum/i, 20, "Discussion forums"),
      c(/essay/i, 20, "Essay (best of 2)"),
      c(/mid/i, 20, "Midterm"),
      c(/final/i, 40, "Final exam"),
    ],
    bonus: [2],
    dates: [
      d(/discuss|forum|initial|post/i, "--09-13", "Discussion 1 initial"),
      d(/discuss|forum|repl/i, "--09-22", "Discussion 1 reply"),
      d(/essay/i, "--10-04", "Essay 1"),
      d(/mid/i, "--10-09", "Midterm"),
      d(/discuss|forum|initial|post/i, "--11-01", "Discussion 2 initial"),
      d(/discuss|forum|repl/i, "--11-10", "Discussion 2 reply"),
      d(/essay/i, "--11-15", "Essay 2"),
    ],
  },
  "UofT_CSC148_ComputerScience.pdf": {
    code: /148/, term: "winter", year: 2025,
    components: [
      c(/prep/i, 8, "Prep exercises"),
      c(/setup|debug/i, 1, "Setup & debugging"),
      c(/lab/i, 7, "Labs"),
      c(/(assignment|a)\s*0/i, 5, "Assignment 0"),
      c(/mid/i, 15, "Midterm"),
      c(/(assignment|a)\s*1/i, 10, "Assignment 1"),
      c(/(assignment|a)\s*2/i, 10, "Assignment 2"),
      c(/ethic/i, 2, "Embedded ethics"),
      c(/final/i, 42, "Final exam"),
    ],
    bonus: [],
    dates: [
      d(/setup|debug/i, "2025-01-15", "Setup & debugging"),
      d(/0/, "2025-01-27", "A0 initial"),
      d(/0/, "2025-02-03", "A0 final"),
      d(/mid/i, "2025-02-11", "Midterm"),
      d(/1/, "2025-03-03", "A1 initial"),
      d(/1/, "2025-03-10", "A1 final"),
      d(/2/, "2025-03-24", "A2 initial"),
      d(/2/, "2025-03-31", "A2 final"),
    ],
    rules: [/40/],
  },
  "UofT_ECO101_Economics.pdf": {
    code: /ECO\s*101/i, term: "fall", year: 2017,
    components: [
      c(/warm/i, 1, "Warm-up"),
      c(/tutorial/i, 4, "Tutorial participation"),
      c(/quiz/i, 9, "Portal quizzes"),
      c(/test\s*1|term test 1|first/i, 23, "Term test 1"),
      c(/test\s*2|term test 2|second/i, 23, "Term test 2"),
      c(/final/i, 40, "Final exam"),
    ],
    bonus: [],
    dates: [
      d(/warm/i, "2017-09-22", "Warm-up"),
      d(/test/i, "2017-10-13", "Term test 1"),
      d(/test/i, "2017-11-24", "Term test 2"),
    ],
    forbiddenEvents: [],
  },
  "Western_CS1027B_ComputerScience.pdf": {
    code: /1027/, term: "winter", year: 2025,
    components: [
      c(/assign/i, 28, "Assignments (4 × 7%)"),
      c(/lab/i, 8, "Labs"),
      c(/clicker|particip/i, 9, "iClicker"),
      c(/mid/i, 20, "Midterm"),
      c(/final/i, 35, "Final exam"),
    ],
    bonus: [],
    dates: [
      d(/1|assign/i, "2025-02-04", "A1"),
      d(/2|assign/i, "2025-02-24", "A2"),
      d(/mid/i, "2025-03-01", "Midterm (tentative)", true),
      d(/3|assign/i, "2025-03-19", "A3"),
      d(/4|assign/i, "2025-04-04", "A4"),
    ],
    rules: [/45/],
  },
  "Western_PHIL2073_Philosophy.pdf": {
    code: /2073/, term: "winter", year: 2021,
    components: [
      c(/mid/i, 20, "Midterm"),
      c(/essay\s*1|first/i, 25, "Essay 1"),
      c(/essay\s*2|second/i, 25, "Essay 2"),
      c(/final/i, 30, "Final exam"),
    ],
    bonus: [],
    dates: [
      d(/essay/i, "2021-02-12", "Essay 1"),
      d(/mid/i, "2021-02-22", "Midterm window opens"),
      d(/essay/i, "2021-04-01", "Essay 2"),
    ],
    noMeetings: true,
  },
};
