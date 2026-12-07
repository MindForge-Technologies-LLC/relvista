import { environmentProblems } from "../lib/release-environment";
const problems = environmentProblems(process.env);
if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exitCode = 1;
} else
  console.log(
    "Release environment configuration passed. Provider behavior and operator approvals still require evidence.",
  );
