import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";

import { cloneRepo } from "./cloneRepo.js";
import { askOllama, InvalidModelOutputError } from "./askOllama.js";
import { applyEdits } from "./applyEdits.js";
import { checkChangedFiles } from "./checkChangedFiles.js";
import { publishPullRequest } from "./publishPullRequest.js";

const ignoredFolders = [
  ".git",
  "node_modules",
  "vendor",
  "dist",
  "build",
  "coverage",
  ".next"
];

const codeExtensions = [
  ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx",
  ".py", ".go", ".rs", ".java", ".kt", ".rb",
  ".php", ".cs", ".cpp", ".c", ".h", ".json"
];

const stopWords = [
  "the", "and", "for", "with", "from", "that", "this",
  "when", "what", "where", "which", "have", "has",
  "does", "into", "after", "before", "issue", "error",
  "not", "but", "are", "was", "were", "you", "your"
];

const sensitiveWords = ["secret", "credential", ".env", "private_key"];

const lockFiles = [
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml"
];

function getIssueDetails(issueUrl) {
  const match = issueUrl.match(
    /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/issues\/(\d+)/
  );

  if (!match) {
    throw new Error("--issue must be a GitHub issue URL.");
  }

  return {
    owner: match[1],
    repository: match[2],
    number: Number(match[3])
  };
}

async function fetchIssue(issueUrl) {
  const details = getIssueDetails(issueUrl);
  const headers = { Accept: "application/vnd.github+json" };

  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const issueResponse = await fetch(
    `https://api.github.com/repos/${details.owner}/${details.repository}/issues/${details.number}`,
    {
      headers,
      signal: AbortSignal.timeout(20_000)
    }
  );

  if (!issueResponse.ok) {
    throw new Error(
      `GitHub could not load the issue (${issueResponse.status}).`
    );
  }

  const issueData = await issueResponse.json();

  if (issueData.pull_request) {
    throw new Error("That URL is a pull request, not an issue.");
  }

  const repoResponse = await fetch(
    `https://api.github.com/repos/${details.owner}/${details.repository}`,
    {
      headers,
      signal: AbortSignal.timeout(20_000)
    }
  );

  if (!repoResponse.ok) {
    throw new Error(
      `GitHub could not load the repository (${repoResponse.status}).`
    );
  }

  const repoData = await repoResponse.json();

  return {
    ...details,
    title: issueData.title,
    body: issueData.body || "(No issue description.)",
    defaultBranch: repoData.default_branch
  };
}

function getIssueWords(text) {
  const matches = text.toLowerCase().match(/[a-z][a-z0-9_]{2,}/g) || [];
  const usefulWords = [];

  for (const word of matches) {
    if (!stopWords.includes(word) && !usefulWords.includes(word)) {
      usefulWords.push(word);
    }
  }

  return usefulWords;
}

async function listCodeFiles(folder, root, foundFiles = []) {
  if (foundFiles.length >= 1500) {
    return foundFiles;
  }

  const entries = await readdir(folder, { withFileTypes: true });

  for (const entry of entries) {
    if (foundFiles.length >= 1500) {
      break;
    }

    const fullPath = path.join(folder, entry.name);

    if (entry.isDirectory()) {
      if (!ignoredFolders.includes(entry.name)) {
        await listCodeFiles(fullPath, root, foundFiles);
      }
    } else if (entry.isFile()) {
      const extension = path.extname(entry.name);

      if (codeExtensions.includes(extension)) {
        foundFiles.push(path.relative(root, fullPath));
      }
    }
  }

  return foundFiles;
}

async function findEvidence(repo, issue) {
  const issueText = `${issue.title} ${issue.body}`;
  const issueWords = getIssueWords(issueText).slice(0, 50);
  const files = await listCodeFiles(repo, repo);
  const matches = [];

  for (const file of files) {
    const filePath = path.join(repo, file);
    const fileText = await readFile(filePath, "utf8");
    const lines = fileText.split(/\r?\n/);

    let score = 0;
    const evidence = [];

    for (const word of issueWords) {
      if (file.toLowerCase().includes(word)) {
        score += 3;
      }
    }

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];

      for (const word of issueWords) {
        if (line.toLowerCase().includes(word)) {
          score += 1;

          if (evidence.length < 6) {
            evidence.push({
              number: i + 1,
              text: line.trim().slice(0, 220)
            });
          }

          break;
        }
      }
    }

    if (score > 0) {
      matches.push({ file, score, evidence });
    }
  }

  matches.sort((first, second) => second.score - first.score);
  return matches.slice(0, 10);
}

async function buildCodeContext(repo, evidence) {
  const sections = [];

  for (const item of evidence) {
    const lowerPath = item.file.toLowerCase();
    const fileName = path.basename(lowerPath);

    if (lockFiles.includes(fileName)) {
      continue;
    }

    let isSensitive = false;

    for (const word of sensitiveWords) {
      if (lowerPath.includes(word)) {
        isSensitive = true;
        break;
      }
    }

    if (isSensitive) {
      continue;
    }

    const fullPath = path.join(repo, item.file);
    const contents = await readFile(fullPath, "utf8");
    const displayPath = item.file.replaceAll("\\", "/");

    sections.push(
      `\n--- ${displayPath} ---\n${contents.slice(0, 5000)}\n`
    );

    if (sections.length === 5) {
      break;
    }
  }

  if (sections.length === 0) {
    return "(No relevant code files matched the issue.)";
  }

  return sections.join("");
}

function checkRepositoryVersion(repo, expectedRef) {
  const commit = execFileSync(
    "git",
    ["-C", repo, "rev-parse", "HEAD"],
    { encoding: "utf8" }
  ).trim();

  if (!expectedRef) {
    return commit;
  }

  const expectedCommit = execFileSync(
    "git",
    ["-C", repo, "rev-parse", `${expectedRef}^{commit}`],
    { encoding: "utf8" }
  ).trim();

  if (commit !== expectedCommit) {
    throw new Error(
      `Repository is at ${commit}, but --ref resolves to ${expectedCommit}. ` +
      "Check out the matching version first."
    );
  }

  return commit;
}

async function runTestsInDocker(repo) {
  const packageFile = path.join(repo, "package.json");
  let packageData;

  try {
    packageData = JSON.parse(await readFile(packageFile, "utf8"));
  } catch {
    return "Skipped: no readable package.json in the repository.";
  }

  if (!packageData.scripts || !packageData.scripts.test) {
    return "Skipped: package.json has no test script.";
  }

  const docker = spawnSync("docker", ["--version"], { encoding: "utf8" });

  if (docker.error || docker.status !== 0) {
    return "Skipped: install Docker to run tests in an isolated container.";
  }

  const mountPath = repo.replaceAll("\\", "/");
  const containerName = `repomedic-test-${Date.now()}`;

  const result = spawnSync(
    "docker",
    [
      "run",
      "--rm",
      "--name", containerName,
      // npm writes its cache and logs under HOME; the root filesystem is read-only.
      "-e", "HOME=/workspace",
      "--network", "none",
      "--memory=1g",
      "--cpus=2",
      "--read-only",
      "--tmpfs", "/workspace:rw,exec,size=1g",
      "-v", `${mountPath}:/source:ro`,
      "node:22-alpine",
      "sh", "-lc",
      "cp -R /source /workspace/repo && cd /workspace/repo && npm test"
    ],
    {
      encoding: "utf8",
      timeout: 120000,
      maxBuffer: 10 * 1024 * 1024
    }
  );

  if (result.error && result.error.code === "ETIMEDOUT") {
    // Killing the docker client does not stop the container itself.
    spawnSync("docker", ["rm", "-f", containerName], { stdio: "ignore" });
    return "Timed out after 2 minutes.";
  }

  if (result.error) {
    // Docker is installed (checked above), so this is a failed run, not a skip.
    return `Failed\nCould not complete the Docker test run: ${result.error.message}`;
  }

  if (result.status === 0) {
    return `Passed\n${result.stdout}${result.stderr}`;
  }

  return `Failed\n${result.stdout}${result.stderr}`;
}

async function restoreFiles(originalFiles) {
  for (const [filePath, originalText] of originalFiles) {
    await writeFile(filePath, originalText, "utf8");
  }
}

export async function investigate({
  repo: inputRepo,
  issueUrl,
  expectedRef,
  model,
  runTests
}) {
  const startTime = performance.now();
  const issue = await fetchIssue(issueUrl);

  let repo;
  let branchName;

  if (inputRepo) {
    const temporaryFolder = await mkdtemp(
      path.join(os.tmpdir(), "repomedic-")
    );

    repo = path.join(temporaryFolder, issue.repository);
    branchName = `agent/issue-${issue.number}-${Date.now()}`;

    const originalRepo = path.resolve(inputRepo);

    execFileSync(
      "git",
      ["clone", "--local", originalRepo, repo],
      { stdio: "ignore" }
    );

    const githubUrl =
      `https://github.com/${issue.owner}/${issue.repository}.git`;

    execFileSync(
      "git",
      ["-C", repo, "remote", "set-url", "origin", githubUrl]
    );

    execFileSync(
      "git",
      ["-C", repo, "fetch", "--depth", "1", "origin", issue.defaultBranch],
      { stdio: "ignore" }
    );

    execFileSync(
      "git",
      ["-C", repo, "checkout", "-b", branchName, "FETCH_HEAD"],
      { stdio: "ignore" }
    );
  } else {
    const clone = await cloneRepo(issue);
    repo = clone.repoPath;
    branchName = clone.branchName;
  }

  const commit = checkRepositoryVersion(repo, expectedRef);
  const evidence = await findEvidence(repo, issue);
  let codeContext = await buildCodeContext(repo, evidence);

  let plan;
  let tokensUsed = 0;
  const changedPaths = new Set();
  const originalFiles = new Map();
  let testResult = "";
  let previousError = "";
  let fixPassed = false;

  try {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      console.log(`Attempt ${attempt} of 3`);

      let answer;

      try {
        answer = await askOllama({
          issue,
          codeContext,
          model,
          previousTestError: previousError
        });
      } catch (error) {
        // A malformed reply is worth retrying; a connection error is not.
        if (!(error instanceof InvalidModelOutputError)) {
          throw error;
        }

        previousError = error.message;
        testResult = `Model reply was invalid: ${previousError}`;
        continue;
      }

      plan = answer.plan;
      tokensUsed += answer.tokensUsed;

      try {
        const newPaths = await applyEdits(repo, plan, originalFiles);

        for (const file of newPaths) {
          changedPaths.add(file);
        }

        await checkChangedFiles(repo, changedPaths);
      } catch (error) {
        previousError = error.message;
        testResult = `Edit check failed: ${previousError}`;

        const latestEvidence = await findEvidence(repo, issue);
        codeContext = await buildCodeContext(repo, latestEvidence);

        continue;
      }

      if (runTests) {
        testResult = await runTestsInDocker(repo);

        if (
          testResult.startsWith("Failed") ||
          testResult.startsWith("Timed out")
        ) {
          previousError = testResult;

          const latestEvidence = await findEvidence(repo, issue);
          codeContext = await buildCodeContext(repo, latestEvidence);

          continue;
        }
      } else {
        testResult = "Tests were not run.";
      }

      fixPassed = true;
      break;
    }
  } catch (error) {
    await restoreFiles(originalFiles);
    throw error;
  }

  if (!fixPassed) {
    await restoreFiles(originalFiles);

    console.log("The agent could not make a passing fix after 3 attempts.");
    console.log(testResult);

    return "Fix failed validation or tests. No pull request was created.";
  }

  const duration = ((performance.now() - startTime) / 1000).toFixed(1);

  console.log(`Summary: ${plan.summary}`);
  console.log(`Changed files: ${[...changedPaths].join(", ")}`);
  console.log(`Test result:\n${testResult}`);

  const diff = execFileSync(
    "git",
    ["-C", repo, "diff", "--", ...changedPaths],
    { encoding: "utf8" }
  );

  console.log(`Code diff:\n${diff}`);

  const pullRequestUrl = await publishPullRequest({
    repoPath: repo,
    issue,
    branchName,
    allowedPaths: changedPaths,
    summary: plan.summary,
    testOutput: testResult,
    tokensUsed,
    elapsedSeconds: duration
  });

  const evidenceLines = [];

  for (const item of evidence) {
    evidenceLines.push(`- \`${item.file}\` (search score ${item.score})`);

    for (const line of item.evidence) {
      evidenceLines.push(`  - L${line.number}: \`${line.text}\``);
    }
  }

  if (evidenceLines.length === 0) {
    evidenceLines.push("No matching code lines found.");
  }

  let pullRequestMessage = "Pull request was not created.";

  if (pullRequestUrl) {
    pullRequestMessage = `Pull request created: ${pullRequestUrl}`;
  }

  return [
    `# RepoMedic: ${issue.title}`,
    `Repository path: \`${repo}\``,
    `Working branch: \`${branchName}\``,
    `Repository commit: \`${commit}\``,
    `Ollama model: \`${model}\``,
    `Ollama tokens: ${tokensUsed}`,
    `Time: ${duration} seconds`,
    "",
    "## Likely files and code evidence",
    ...evidenceLines,
    "",
    "## Ollama analysis",
    `Root cause: ${plan.root_cause}`,
    `Summary: ${plan.summary}`,
    `Applied edits (${changedPaths.size} files):`,
    ...[...changedPaths].map((file) => `- \`${file}\``),
    "",
    "## Test run",
    testResult,
    "",
    pullRequestMessage,
    "",
    "Search scores are keyword matches, not confidence. Review the changes before using them."
  ].join("\n");
}