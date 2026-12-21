import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  rm,
  writeFile
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { applyEdits } from "../applyEdits.js";

async function makeFolder() {
  return mkdtemp(path.join(os.tmpdir(), "repomedic-test-"));
}

test("replaces text that appears once", async () => {
  const repo = await makeFolder();

  try {
    const filePath = path.join(repo, "example.js");
    await writeFile(filePath, "const value = 1;\n", "utf8");

    const changedPaths = await applyEdits(repo, {
      files: [
        {
          path: "example.js",
          old_text: "value = 1",
          new_text: "value = 2"
        }
      ]
    });

    assert.equal(
      await readFile(filePath, "utf8"),
      "const value = 2;\n"
    );

    assert.deepEqual([...changedPaths], ["example.js"]);
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

test("rejects text that appears more than once", async () => {
  const repo = await makeFolder();

  try {
    const filePath = path.join(repo, "example.js");
    await writeFile(filePath, "old old\n", "utf8");

    await assert.rejects(
      applyEdits(repo, {
        files: [
          {
            path: "example.js",
            old_text: "old",
            new_text: "new"
          }
        ]
      })
    );

    assert.equal(await readFile(filePath, "utf8"), "old old\n");
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

test("rejects a path outside the repository", async () => {
  const repo = await makeFolder();

  try {
    await assert.rejects(
      applyEdits(repo, {
        files: [
          {
            path: "../outside.js",
            old_text: "old",
            new_text: "new"
          }
        ]
      })
    );
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});
test("matches multi-line text in a CRLF file and keeps CRLF", async () => {
  const repo = await makeFolder();

  try {
    const filePath = path.join(repo, "example.js");
    await writeFile(filePath, "function f() {\r\n  return 1;\r\n}\r\n", "utf8");

    await applyEdits(repo, {
      files: [
        {
          path: "example.js",
          old_text: "function f() {\n  return 1;",
          new_text: "function f() {\n  return 2;"
        }
      ]
    });

    assert.equal(
      await readFile(filePath, "utf8"),
      "function f() {\r\n  return 2;\r\n}\r\n"
    );
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

test("records ./-prefixed paths the way git reports them", async () => {
  const repo = await makeFolder();

  try {
    await writeFile(path.join(repo, "example.js"), "const value = 1;\n", "utf8");

    const changedPaths = await applyEdits(repo, {
      files: [
        { path: "./example.js", old_text: "1", new_text: "2" }
      ]
    });

    assert.deepEqual([...changedPaths], ["example.js"]);
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});
