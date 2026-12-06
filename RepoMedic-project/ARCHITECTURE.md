# RepoMedic Architecture

RepoMedic is a command-line workflow connecting GitHub, a repository, Ollama, Docker, Git, and GitHub CLI.

## High-level flow

~~~text
Issue URL
   |
   v
Load issue and repository details from GitHub
   |
   v
Use local repository or clone repository
   |
   v
Search for issue-related code
   |
   v
Ask Ollama for exact text edits
   |
   v
Validate and apply edits
   |
   v
Check Git changes
   |
   v
Optionally run tests in Docker
   |
   +---- Failure: send error and refreshed context to Ollama (up to 3 attempts)
   |
   v
Show summary and diff
   |
   v
User types APPROVE
   |
   v
Commit, push branch, create pull request
~~~

## Main files

### index.js
Reads command-line options and starts the investigation.

### investigate.js
Coordinates the workflow: loads the issue, selects or clones a repository, checks the revision, searches for code, asks Ollama for edits, validates changes, optionally runs tests, retries failures, and calls the publishing function after approval.

If all attempts fail, it restores the original contents saved for edited files.

### src/askOllama.js
Builds the prompt and calls Ollama. It requests a structured plan with the root cause, summary, and file edits. The prior validation or test error is included on retries.

### src/applyEdits.js
Applies exact text replacements. It checks that paths stay inside the repository, rejects symbolic links, and requires the old text to appear exactly once. New file contents are staged in memory before writing. Original file contents are saved for rollback if every attempt fails.

### src/checkChangedFiles.js
Runs Git whitespace validation, checks that changed paths are allowed, and flags sensitive-looking changed filenames.

### src/cloneRepo.js
Clones the repository's default branch into a temporary folder and creates an issue branch.

### src/publishPullRequest.js
Checks GitHub CLI authentication, requests user approval, stages the planned files, commits and pushes the branch, and creates a pull request.

### Test runner in investigate.js
When --run-tests is supplied, checks for an npm test script and runs it in Docker. The repository is mounted read-only and copied into a writable executable workspace.

## Retry and rollback

Each attempt asks Ollama for a plan, applies edits, checks changed files, and optionally runs tests. If validation or tests fail, the changes remain for the next attempt, and the failure plus refreshed code context are sent back to Ollama.

After three failed attempts, original contents of edited files are restored and nothing is published.

## Repository search

Search is lexical, not semantic. RepoMedic extracts words from the issue, removes common words, scores files and lines based on matches, and sends a limited number of high-scoring files to Ollama. This limits prompt size but can miss relevant code when issue wording differs from the repository.
