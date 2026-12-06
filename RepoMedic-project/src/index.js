import { investigate } from "./investigate.js";

function readOption(name) {
  const place = process.argv.indexOf(name);
  return place === -1 ? undefined : process.argv[place + 1];
}

const repo = readOption("--repo");
const issue = readOption("--issue");

if (!issue) {
  console.log("RepoMedic: investigate one GitHub issue in a local repository");
  console.log(
    'Usage: npm start -- --repo ./my-repo --issue "https://github.com/owner/repo/issues/123"'
  );
  console.log("Options: --ref <commit-or-branch>  --run-tests  --model <ollama-model>");
  process.exit(1);
}

try {
  const result = await investigate({
    repo,
    issueUrl: issue,
    expectedRef: readOption("--ref"),
    model: readOption("--model") || "llama3.2",
    runTests: process.argv.includes("--run-tests")
  });

  console.log(result);
} catch (error) {
  console.error(`RepoMedic: ${error.message}`);
  process.exit(1);
}