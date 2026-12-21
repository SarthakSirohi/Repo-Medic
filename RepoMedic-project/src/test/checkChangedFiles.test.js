import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  rm,
  writeFile
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execa } from "execa";

import { checkChangedFiles } from "../checkChangedFiles.js";

async function makeGitRepo() {
  const repo = await mkdtemp(path.join(os.tmpdir(), "repomedic-git-test-"));

  await execa("git", ["init"], { cwd: repo });
  await execa("git", ["config", "user.name", "Test User"], { cwd: repo });
  await execa(
    "git",
    ["config", "user.email", "test@example.com"],
    { cwd: repo }
  );

  await writeFile(path.join(repo, "example.js"), "const value = 1;\n");
  await execa("git", ["add", "example.js"], { cwd: repo });
  await execa("git", ["commit", "-m", "Add test file"], { cwd: repo });

  return repo;
}

test("accepts changes to an allowed file", async () => {
  const repo = await makeGitRepo();

  try {
    await writeFile(path.join(repo, "example.js"), "const value = 2;\n");

    const changedPaths = await checkChangedFiles(
      repo,
      new Set(["example.js"])
    );

    assert.deepEqual([...changedPaths], ["example.js"]);
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

test("rejects changes to a file outside the allowed paths", async () => {
  const repo = await makeGitRepo();

  try {
    await writeFile(path.join(repo, "other.js"), "const other = true;\n");

    await assert.rejects(
      checkChangedFiles(repo, new Set(["example.js"]))
    );
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

test("rejects whitespace errors", async () => {
  const repo = await makeGitRepo();

  try {
    await writeFile(path.join(repo, "example.js"), "const value = 2;  \n");

    await assert.rejects(
      checkChangedFiles(repo, new Set(["example.js"]))
    );
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});
test("accepts an allowed file whose name contains a space", async () => {
  const repo = await makeGitRepo();

  try {
    await writeFile(path.join(repo, "my file.js"), "const value = 1;\n");
    await execa("git", ["add", "my file.js"], { cwd: repo });
    await execa("git", ["commit", "-m", "Add spaced file"], { cwd: repo });
    await writeFile(path.join(repo, "my file.js"), "const value = 2;\n");

    const changedPaths = await checkChangedFiles(
      repo,
      new Set(["my file.js"])
    );

    assert.deepEqual([...changedPaths], ["my file.js"]);
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});
