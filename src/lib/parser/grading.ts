/**
 * A second, focused read of a syllabus for its grading scheme only: pass rules, one breakdown per
 * section or code, weights in points. Same prompt and schema as the iOS app's ClaudeGrading.swift,
 * which merges the answer into the parsed course; keep the two in step.
 */

import type Anthropic from "@anthropic-ai/sdk";

const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";

const SYSTEM = `You read university syllabi and extract exactly how the final grade is calculated, so a student's grade calculator gives the right answer. A student will rely on this to decide how much to study for an exam, so a missed pass rule is the worst mistake you can make: it tells them they can score 0 on a final they actually need to pass.

For each course in the document:
- schemes: the grade breakdown. Usually there is one; give it the label "". When the syllabus lists separate breakdowns for different sections, cross-listed course codes (e.g. an undergraduate and a graduate code), delivery modes, or options the student chooses between, give one scheme per breakdown, labelled with the code, section or option name exactly as the syllabus writes it. Never merge two breakdowns into one list.
- items: every graded component with its weight as a percent of the final grade. If the syllabus uses points ("out of 500"), convert to percent so each scheme adds up to 100. Keep sub-items grouped under the heading the syllabus weights (e.g. one "Assignments" item at 20%, not each assignment) unless each sub-item has its own stated weight in the breakdown. Use the syllabus's names, without section or code tokens.
- kind: "single" for one deliverable or exam on one day, "several" for a group of graded pieces (weekly quizzes, labs, assignments), "ongoing" for things earned across the term (participation, attendance).
- minimum and minimum_quote: the least the student must score on that one item to pass the course ("must achieve at least 50% on the final exam", "must pass the final to pass the course" means 50). 0 and "" when there is none. minimum_quote is the syllabus's sentence, verbatim.
- note: a rule about the item that changes how it's counted but isn't a minimum, in one short sentence: "Best 4 of 5 quizzes count", "If the final is higher, it replaces the midterm", "Missed midterm weight moves to the final". "" when there is none.
- pass_groups: requirements that a set of items be passed on their own, apart from the overall grade: "students must pass both the lecture component (midterm and final) and the lab component", "a weighted average of at least 50% on the exams is required". One group per part that must be passed, with items naming exactly the items (as in your items list) that make up that part, the minimum average (50 if the syllabus says "pass" without a number), and the sentence it comes from, verbatim, in quote. When the syllabus says two parts must each be passed, list both parts as groups. If the scheme differs by section, use the item names of the scheme each group belongs to.

Only report rules the syllabus states. Late penalties, bonus marks and the overall passing grade for the course are not pass rules. If there is no grade breakdown, return the course with an empty schemes list.`;

const str = { type: "string" } as const;
const num = { type: "number" } as const;
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const SCHEMA = obj({
  courses: {
    type: "array",
    items: obj({
      code: str,
      title: str,
      schemes: {
        type: "array",
        items: obj({
          label: str,
          items: {
            type: "array",
            items: obj({
              name: str,
              weight: { ...num, description: "Percent of the final grade." },
              kind: { ...str, enum: ["single", "several", "ongoing"] },
              minimum: { ...num, description: "Least percent needed on this item to pass the course; 0 if none." },
              minimum_quote: str,
              note: str,
            }),
          },
        }),
      },
      pass_groups: {
        type: "array",
        items: obj({
          label: { ...str, description: 'Short name of the part, e.g. "Lecture part", "Lab part", "Exams".' },
          items: { type: "array", items: str },
          minimum: num,
          quote: str,
        }),
      },
    }),
  },
});

/** The grading scheme, or null for a file type Claude can't read directly. Throws when the call fails. */
export async function extractGrading(data: Buffer, mimeType: string, client: Anthropic): Promise<unknown | null> {
  let source: Record<string, string>;
  if (mimeType === "application/pdf") {
    source = { type: "base64", media_type: mimeType, data: data.toString("base64") };
  } else if (mimeType === "text/plain") {
    source = { type: "text", media_type: mimeType, data: data.toString("utf8") };
  } else {
    return null;
  }
  const params = {
    model: MODEL,
    max_tokens: 16_000,
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: [
          { type: "document", source },
          { type: "text", text: "Extract the grading scheme of every course in this syllabus." },
        ],
      },
    ],
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
  };
  // output_config is newer than some SDK typings.
  const reply = await client.messages.create(params as unknown as Anthropic.MessageCreateParamsNonStreaming);
  return readJson(reply);
}

/** The structured answer out of a reply; throws on a refusal or a cut-off one. */
export function readJson(reply: Anthropic.Message): unknown {
  if ((reply.stop_reason as string) === "refusal") throw new Error("Claude declined the request");
  if (reply.stop_reason === "max_tokens") throw new Error("Claude's reply was cut off");
  const text = reply.content.find((b) => b.type === "text");
  if (!text || text.type !== "text") throw new Error("Claude's reply was empty");
  return JSON.parse(text.text);
}
