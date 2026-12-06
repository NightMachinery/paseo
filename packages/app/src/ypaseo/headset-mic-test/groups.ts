import type { HeadsetMicTestOutcome, HeadsetMicTestResult } from "@getpaseo/expo-two-way-audio";

const ORDER: HeadsetMicTestOutcome[] = [
  "heard",
  "zeros",
  "no_data",
  "phone_mic",
  "failed",
  "skipped",
];

export interface HeadsetMicTestGroup {
  outcome: HeadsetMicTestOutcome;
  methods: string[];
}

/** Methods grouped by outcome, best first, so the summary reads "heard you: M1; zeros: M0". */
export function groupHeadsetMicTest(
  results: Pick<HeadsetMicTestResult, "method" | "outcome">[],
): HeadsetMicTestGroup[] {
  return ORDER.map((outcome) => ({
    outcome,
    methods: results.filter((result) => result.outcome === outcome).map((result) => result.method),
  })).filter((group) => group.methods.length > 0);
}
