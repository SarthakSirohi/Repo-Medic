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
    ["status", "--short", "--untracked-files=all"],
    { cwd: repoPath }
  );

  const changedPaths = stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3).replaceAll("\\", "/"));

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