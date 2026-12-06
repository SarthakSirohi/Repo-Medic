import { lstat, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export async function applyEdits(
  repoPath,
  plan,
  originalFiles = new Map()
) {
  const repoRoot = path.resolve(repoPath);
  const newContents = new Map();
  const changedPaths = new Set();

  for (const edit of plan.files) {
    const parts = edit.path.split(/[\\/]/);

    if (!edit.path || path.isAbsolute(edit.path) || parts.includes("..")) {
      throw new Error("The edit has an unsafe file path.");
    }

    let filePath = repoRoot;

    for (const part of parts) {
      filePath = path.join(filePath, part);

      const info = await lstat(filePath);

      if (info.isSymbolicLink()) {
        throw new Error("The edit path contains a symbolic link.");
      }
    }

    const relativePath = path.relative(repoRoot, filePath);

    if (
      relativePath === "" ||
      relativePath.startsWith("..") ||
      path.isAbsolute(relativePath)
    ) {
      throw new Error("The edit points outside the repository.");
    }

    if (!newContents.has(filePath)) {
      const originalText = await readFile(filePath, "utf8");

      newContents.set(filePath, originalText);

      // Keep the contents from before the first attempt.
      if (!originalFiles.has(filePath)) {
        originalFiles.set(filePath, originalText);
      }
    }

    const currentText = newContents.get(filePath);
    const oldText = edit.old_text;
    const firstMatch = currentText.indexOf(oldText);

    if (
      oldText === "" ||
      firstMatch === -1 ||
      currentText.indexOf(oldText, firstMatch + oldText.length) !== -1
    ) {
      throw new Error(`The text to replace must appear once in ${edit.path}.`);
    }

    const updatedText =
      currentText.slice(0, firstMatch) +
      edit.new_text +
      currentText.slice(firstMatch + oldText.length);

    newContents.set(filePath, updatedText);
    changedPaths.add(parts.join("/"));
  }

  if (changedPaths.size === 0) {
    throw new Error("Ollama did not suggest any edits.");
  }

  // Write files only after all edits pass validation.
  for (const [filePath, contents] of newContents) {
    await writeFile(filePath, contents, "utf8");
  }

  return changedPaths;
}