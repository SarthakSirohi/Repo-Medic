import { investigate } from "./investigate.js";

function readOption(name) {
  const place = process.argv.indexOf(name);

  if (place === -1) {
    return undefined;
  }

  const value = process.argv[place + 1];

  // "--repo --run-tests" must not treat "--run-tests" as the repo path.
  if (value === undefined || value.startsWith("--")) {
    console.error(`RepoMedic: ${name} needs a value.`);
    process.exit(1);
  }

  return value;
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
    model: readOption("--model") || "qwen2.5-coder:7b",
    runTests: process.argv.includes("--run-tests")
  });

  console.log(result);
} catch (error) {
  console.error(`RepoMedic: ${error.message}`);
  process.exit(1);
}