# HM26 agent guidance

## Development roles

- For game design, interface, dialogue or test work, consult `.agents/roles/HM26.md` and the relevant project-local Agency Agents role files. Select only the roles needed for the current task.
- These files are guidance, not independently running agents. Project and user requirements take precedence over generic examples in the role files; do not claim separate verification or automatic role discovery.

## Test ledger

- Before choosing tests, read `TEST-DEFTERI.md` and check the current branch, working-tree changes, relevant test inputs and environment against its recorded evidence.
- After each testing round, append the commands, results (including failures, retries and skips), scope, environment, input identity and any evidence location. Never record credentials or private user data.
- Reuse earlier results only for unchanged relevant inputs and a compatible environment; do not present old results as a fresh run. Preserve existing failures and distinguish emulation from physical-device checks.
- By default, run focused tests only for changed areas and their directly affected integration or compatibility paths. Do not repeat unrelated tests or the full suite on every iteration; documentation-only changes need only checks relevant to the affected instructions or documents.
- Run the full suite only when the user explicitly requests it, or after explaining a concrete integration/release risk and obtaining the user's approval.

## Security review skill

- For security questions or reviews, read `.agents/skills/security-audit/SKILL.md` and the applicable companion files. The skill is project-local reference material; automatic discovery depends on the agent host.
- Follow higher-priority user and platform instructions. Installing or reading the skill is not itself a security audit and does not create new tools, permissions, or agent capabilities.
- The full workflow needs an explicit audit request, independent delegated reviewers, and the skill's OS-enforced execution sandbox. If these are unavailable, do not claim a full or independent audit; use source-first guidance and state the limits.
- Keep credentials and security findings out of the repository. Full-audit output belongs outside the target repository, unless the user explicitly chooses an ignored path as required by the skill.
