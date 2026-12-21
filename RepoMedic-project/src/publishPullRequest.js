import { execa } from "execa";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

// Keep the PR body well under GitHub's and Windows' command-line limits.
const maxTestOutput = 4000;

export async function publishPullRequest({
  repoPath,
  issue,
  branchName,
  allowedPaths,
  summary,
  testOutput,
  tokensUsed,
  elapsedSeconds
}) {
  if (allowedPaths.size === 0) {
    throw new Error("There are no changed files to publish.");
  }

  await execa("gh", ["auth", "status"]);

  console.log(`Summary: ${summary}`);
  console.log(`Files: ${[...allowedPaths].join(", ")}`);

  const prompt = createInterface({ input: stdin, output: stdout });
  let approval;

  try {
    approval = await prompt.question(
      "Type APPROVE to publish the pull request: "
    );
  } finally {
    prompt.close();
  }

  if (approval.trim() !== "APPROVE") {
    console.log("Stopped. Nothing was pushed.");
    return null;
  }

  await execa(
    "git",
    ["add", "--", ...allowedPaths],
    { cwd: repoPath }
  );

  await execa(
    "git",
    ["config", "user.name", "Issue-to-PR Agent"],
    { cwd: repoPath }
  );

  await execa(
    "git",
    ["config", "user.email", "issue-agent@example.invalid"],
    { cwd: repoPath }
  );

  await execa(
    "git",
    ["commit", "-m", `Fix issue #${issue.number}`],
    { cwd: repoPath }
  );

  await execa(
    "git",
    ["push", "--set-upstream", "origin", branchName],
    { cwd: repoPath }
  );

  const testSummary =
    testOutput.length > maxTestOutput
      ? `(Output shortened to the last ${maxTestOutput} characters.)\n` +
        testOutput.slice(-maxTestOutput)
      : testOutput;

  const body = `## Summary

${summary}

Closes #${issue.number}.

## Tests

~~~
${testSummary}
~~~

Ollama tokens: ${tokensUsed}
Elapsed seconds: ${elapsedSeconds}
`;

  const result = await execa("gh", [
    "pr",
    "create",
    "--repo", `${issue.owner}/${issue.repository}`,
    "--base", issue.defaultBranch,
    "--head", branchName,
    "--title", `Fix #${issue.number}: ${summary.slice(0, 80)}`,
    "--body", body
  ]);

  return result.stdout.trim();
}