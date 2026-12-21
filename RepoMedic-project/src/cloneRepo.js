import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execa } from "execa";

export async function cloneRepo(issue) {
  const workspaceDir = await mkdtemp(path.join(os.tmpdir(), "repomedic-"));
  const repoPath = path.join(workspaceDir, issue.repository);
  const githubUrl = `https://github.com/${issue.owner}/${issue.repository}.git`;
  // Timestamp so a second run does not collide with an already-pushed branch.
  const branchName = `agent/issue-${issue.number}-${Date.now()}`;

  await execa`git clone --depth 1 --branch ${issue.defaultBranch} ${githubUrl} ${repoPath}`;
  await execa({ cwd: repoPath })`git checkout -b ${branchName}`;

  return { repoPath, branchName };
}