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
    // Drop "" and "." segments so "./src//a.js" is recorded as "src/a.js",
    // the same spelling git status uses.
    const parts = edit.path
      .split(/[\\/]/)
      .filter((part) => part !== "" && part !== ".");

    if (
      !edit.path ||
      parts.length === 0 ||
      path.isAbsolute(edit.path) ||
      parts.includes("..")
    ) {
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
    let oldText = edit.old_text;
    let newText = edit.new_text;

    // Models write "\n". On Windows (core.autocrlf) files are checked out
    // with "\r\n", so multi-line text would never match. Use the file's style.
    if (currentText.includes("\r\n")) {
      oldText = oldText.replace(/\r?\n/g, "\r\n");
      newText = newText.replace(/\r?\n/g, "\r\n");
    }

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
      newText +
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