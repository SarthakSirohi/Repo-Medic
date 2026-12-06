# Testing RepoMedic

There are two different things to test:

1. The target repository's tests, which RepoMedic can run.
2. RepoMedic itself, which needs its own tests to check its behavior.

## Run target repository tests through RepoMedic

The target repository must have a package.json with a test script.

Run RepoMedic with --run-tests:

~~~bash
npm start -- --repo "C:/path/to/repository" --issue "https://github.com/owner/repository/issues/123" --run-tests
~~~

RepoMedic checks Docker, mounts the repository read-only, copies it into an executable workspace, then runs npm test from the copy. Docker networking is disabled and memory and CPU limits are set.

Dependencies need to be present in the copied repository because the test container cannot use the network to install them.

Without --run-tests, target repository tests are not run.

## Test outcomes

- Passed: the test command exited successfully.
- Failed: the test command returned a non-zero exit code. RepoMedic sends the output to Ollama and retries.
- Timed out: the test exceeded its time limit. RepoMedic sends this result to Ollama and retries.
- Skipped: Docker is unavailable or the target repository has no npm test script.

Skipped tests are not treated as failures by the current retry logic, so the workflow may continue to approval without a passing test run.

## Tests for RepoMedic itself

Useful automated cases include:

- Rejecting absolute paths and paths containing ..
- Rejecting symbolic links.
- Requiring old text to appear exactly once.
- Applying multiple edits to one file.
- Confirming validation errors do not write partial changes.
- Confirming errors are sent to Ollama on retries.
- Confirming original file contents are restored after all attempts fail.
- Confirming only allowed files can change.
- Confirming publishing stops unless the user types APPROVE.

These are separate from the target repository's npm test command. RepoMedic's own test script should be added to its package.json.
