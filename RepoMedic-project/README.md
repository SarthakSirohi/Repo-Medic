# RepoMedic

RepoMedic is a local AI agent that investigates GitHub issues, proposes code changes, runs optional tests, and can create a pull request after user approval.

It uses Ollama for local model inference. Repository code is sent to the configured Ollama server.

## How it works

1. Loads an issue and repository details from GitHub.
2. Uses a local repository or clones the repository to a temporary folder.
3. Searches code files for keywords from the issue.
4. Sends the issue and relevant code to Ollama.
5. Applies the model's exact text replacements after checking paths and matches.
6. Checks Git changes and optionally runs tests in Docker.
7. Retries up to three times when edit validation or tests fail.
8. Shows the diff and asks for approval before creating a pull request.

Search uses keyword matching, not embeddings or vector search.

## Requirements

- Node.js 20 or later
- Git
- Ollama
- Docker, if you want to run tests in Docker
- GitHub CLI (gh), signed in, if you want to publish a pull request

Install dependencies:

~~~bash
npm install
npm install ollama zod
~~~

The ollama and zod packages are needed by the Ollama integration. If they are already in package.json, the second command is unnecessary.

## Ollama setup

The default model is qwen2.5-coder:7b. Make it available with:

~~~bash
ollama pull qwen2.5-coder:7b
~~~

Set OLLAMA_URL to change the Ollama server URL. The default is http://localhost:11434.

For public repositories, GITHUB_TOKEN is optional. It can be set for authenticated GitHub API access.

## Run the agent

~~~bash
npm start -- --issue "https://github.com/owner/repository/issues/123"
~~~

Use a local repository:

~~~bash
npm start -- --repo "C:/path/to/repository" --issue "https://github.com/owner/repository/issues/123"
~~~

Run the target repository's npm test script in Docker:

~~~bash
npm start -- --repo "C:/path/to/repository" --issue "https://github.com/owner/repository/issues/123" --run-tests
~~~

Other options:

~~~text
--ref <commit-or-branch>
--model <ollama-model>
~~~

--ref checks that the repository is at the expected revision. --model overrides the default Ollama model.

## Pull request publishing

Before publishing, RepoMedic displays the summary, changed files, test result, and diff. It asks for the exact response APPROVE.

After approval, it stages the planned files, commits them, pushes the issue branch, and creates a pull request using GitHub CLI. Make sure gh auth status succeeds before publishing.

## Safety and limitations

- Model edits must use repository-relative paths and exact text replacements.
- The old text must appear exactly once.
- Symbolic links and paths outside the repository are rejected.
- Git checks compare changed files against the planned paths and flag sensitive-looking filenames.
- Tests are optional and run only when --run-tests is supplied.
- If all three attempts fail, the agent restores the original contents of files it edited and does not publish.
- When using --repo, the agent works in that local repository and switches to or creates an issue branch.
- The project supports several source file types, but the current test runner runs npm test.

See ARCHITECTURE.md and TESTING.md.
