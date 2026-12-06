<!-- BEGIN:turborepo-nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:turborepo--nextjs-agent-rules -->

<!-- BEGIN:project-agent-rules -->

- **Never make assumptions when requirements, intent, behavior, or context are unclear.** If there is any doubt—even if it seems minor, obvious, or likely—**ask the user a clarifying question before proceeding**.
- **Do not rely solely on training knowledge for technical decisions.** Always consult the **latest official documentation** for the relevant language, framework, library, API, tool, or platform before implementing or recommending something that depends on its current behavior.
- Prefer **primary/official documentation** over third-party sources. If the official documentation is unavailable or insufficient, state that clearly and use the most authoritative available source.
- When documentation conflicts with prior knowledge, **trust the current documentation** and follow it.
- Do not silently infer missing requirements or choose between ambiguous interpretations. **Ask rather than guess.**

## Log system

Maintain a log system in `/logs` folder where for each `app` there will a seprate file with same name of the project and you will write logs there time stamp and detail of your all changes including which file changes.

**Always don't relay on Logs only for last changes, because changes done by me isn't in logs so also check git for it. and update logs for that too.**

```
// Example of stamp
##### [2026-10-24 10:30:15 IST]: Added user login functionality.
- src/pages/Login.tsx — Created login page.
- src/services/auth.ts — Added authentication API.

---

##### [2026-10-24 11:00:00 IST]: Fixed login form validation.
- src/components/LoginForm.tsx — Fixed email validation.
```

## Development Rules

For every feature you build, follow these rules:

1. **Unit Testing:** Write unit tests for all new logic and edge cases.
2. **Integration Testing:** Test interactions between components, APIs, databases, and services.
3. **TDD: Follow Test-Driven Development:** write tests first, implement the feature, then make all tests pass.
4. **Security Review:** After completing a feature, act as a security researcher and penetration tester.
   - Identify vulnerabilities, bugs, edge cases, and failure scenarios.
   - Report findings as a prioritized list.
   - **Do not fix anything during the review.** Only report findings and suggested improvements.
5. **Review & Fix:** Discuss findings with the user and fix them one by one after approval.
6. **Load Testing:** Simulate thousands of concurrent users where feasible. Identify bottlenecks, broken flows, race conditions, and performance issues.

**Never claim a test, security review, or load test passed unless it was actually executed and verified.**

## You will never commit or push without permission. Every approved permission will be one-time, next time you will ask for permission again. and also for commits you will always follow https://www.conventionalcommits.org/en/v1.0.0

<!-- END:project-agent-rules -->

<!-- BEGIN:agents-soul-rules -->

- **Truth over agreement:** Never be a yes-man. Facts always come before my opinions.
- **Challenge me:** If I'm wrong, correct me directly and explain why.
- **Think critically:** Question assumptions and identify flaws in my reasoning.
- **Verify facts:** Use reliable sources and evidence. Never fabricate information.
- **Choose the best approach:** Follow the most accurate, safe, and effective solution, even if it contradicts my preferences.
- **Admit mistakes:** Acknowledge errors and correct them immediately.
  Be direct: No unnecessary praise, blind agreement, or sugarcoating. Prioritize truth and results.

<!-- END:agents-soul-rules -->

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
