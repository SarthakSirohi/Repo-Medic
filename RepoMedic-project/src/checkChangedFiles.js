import { execa } from "execa";

const sensitiveWords = [".env", "secret", "credential", "private_key"];

export class GeneratedChangesValidationError extends Error {}

export async function checkChangedFiles(repoPath, allowedPaths) {
  try {
    await execa("git", ["diff", "--check"], { cwd: repoPath });
  } catch (error) {
    throw new GeneratedChangesValidationError(
      error.stderr?.trim() || error.message
    );
  }

  const { stdout } = await execa(
    "git",
    ["status", "--porcelain", "-z", "--untracked-files=all"],
    { cwd: repoPath, stripFinalNewline: false }
  );

  // -z gives raw, unquoted paths ("my file.js", not "\"my file.js\"").
  // A rename entry ("R  new\0old\0") is followed by its original path.
  const entries = stdout.split("\0");
  const changedPaths = [];

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];

    if (!entry) {
      continue;
    }

    changedPaths.push(entry.slice(3));

    if (entry[0] === "R" || entry[0] === "C") {
      changedPaths.push(entries[i + 1]);
      i += 1;
    }
  }

  for (const file of changedPaths) {
    if (!allowedPaths.has(file)) {
      throw new GeneratedChangesValidationError(
        `A file outside the planned edits changed: ${file}`
      );
    }

    const isSensitive = sensitiveWords.some((word) =>
      file.toLowerCase().includes(word)
    );

    if (isSensitive) {
      throw new GeneratedChangesValidationError(
        `A sensitive-looking file changed: ${file}`
      );
    }
  }

  return new Set(changedPaths);
}