import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execa } from "execa";

export async function cloneRepo(issue) {
  const workspaceDir = await mkdtemp(path.join(os.tmpdir(), "repomedic-"));
  const repoPath = path.join(workspaceDir, issue.repository);
  const githubUrl = `https://github.com/${issue.owner}/${issue.repository}.git`;
  const branchName = `agent/issue-${issue.number}`;

  await execa`git clone --depth 1 --branch ${issue.defaultBranch} ${githubUrl} ${repoPath}`;
  await execa({ cwd: repoPath })`git checkout -b ${branchName}`;

  return { repoPath, branchName };
}