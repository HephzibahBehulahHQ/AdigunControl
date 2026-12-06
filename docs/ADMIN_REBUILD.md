# Admin Control redesign — implementation checkpoint

6 December 2026. This is implementation and local verification evidence, not a production deployment claim.

## What changed

A shared private shell now spans the root Operations application, Command Room, Tool Lab and Cyber OS. It provides one fixed HB header, five clickable brand scope controls beside the identity, the existing four-language selector, dark/light/system themes, a verified-session account menu, consistent navigation/footer and an accessible phone navigation drawer. Header height follows wrapping rather than covering content. The desktop review panel becomes a normal document section on smaller screens.

The visual language uses the existing HB cyan/gold palette, instrument borders and restrained motion. No stock images, generated product screens, generic videos or fictional security activity were introduced. Existing contextual product/media workspaces remain available, with no background video required to operate administration.

The root Operations application uses its existing authenticated APIs for accounts, account-operation audit, release evidence, Access denials when configured, passive surface/security reports and GitHub repository inventory. New assets/reconnaissance, products/repositories, connections/coverage and content-review views expose those actual contracts. Unavailable, unconfigured and unclassified states are explicit. A repository inventory is not a launched-product or deployment-health inventory. An Owner-only, rate-limited read-only product endpoint observes the fixed canonical public catalogue with bounded body size, strict schema/address checks and no forwarded credentials. Five-brand controls filter those actual declarations. The separate GitHub repository endpoint supplies no verified brand mapping, so repositories remain unclassified rather than being guessed from their names. Product and repository failures are independent.

The implicit sample-Owner/data mode is removed. Sessions are verified before loading private evidence. Session expiry clears evidence; role-restricted views and sources remain restricted. The Command Room uses the same verified session endpoint, labels service failures unknown rather than Access denials, and timestamps actual successful verification instead of a local-clock heartbeat. Existing confirmation text, audit reason, request identity and preview-specific rerun approvals are preserved. No new administrative write, automatic action, rule change or deployment executor was added.

Legacy tools retain IDs, data, original calculators and hash destinations. Mega Tools now distinguishes browser tools, workbenches, simulators and reference-only entries; an unimplemented calculator no longer presents a dummy Calculate form. Actual Power and engineering formula/subnet calculations are covered in checks. Missing optional legacy status/recon controls no longer cause page startup exceptions. Private search indexes actual admin entry pages on demand, and the Cyber OS catalogue loader stops issuing background reads when its page is left. The asset build's entry-reference check now uses actual regex word boundaries rather than backspace characters.

## Inventory retained

- Root Operations: overview, users, releases, incidents, security events and audit; new assets, repositories, connections and content review.
- Command Room: overview, portfolio films, intelligence tree, intelligence inspection, repository knowledge, terminal and existing assistant destinations.
- Tool Lab: workbench, projects, formulas, electronics references, Mega Tools, knowledge library, terminal and existing assistant destinations.
- Cyber OS: all 33 existing section destinations remain, including networking/tools academies, ports/commands, frameworks, OSINT/recon, evidence, SOC simulation, games, calculators, glossary, graph and learning paths.

The old routes/hashes remain compatible, including the account/security shortcuts and moved formula/ebook destinations. The Command Room map now wires only actual operational destinations and opens internal leaves in the same page flow; the duplicate personal biography is removed. No retired engineering site is restored. Content is not moved into public product repositories in this change. CyberSpace/MachineLearning/Oscilloscope are possible destinations for separately reviewed learning material; their existing code and coming-soon status are preserved. New advanced AI implementation remains paused.

## Access and source boundaries

The production/preview host check, Cloudflare Access JWT verification, Owner/Operator/Viewer rules, same-origin write checks, bounded offline Sandbox, secret bindings and account authorization contracts remain in place. The private role asset allowlist adds only the shared shell, its pure presentation model and existing language assets needed to render the console. Legacy tools and owner-only repository/security endpoints remain denied to Viewer/Operator. Private shell/operations assets remain rejected on public hosts. Menu visibility is only presentation; the Worker remains authoritative.

Source repository visibility does not grant application access. Never put credentials, account exports, real evidence or production session fixtures into source or public assets. This implementation changes no repository visibility.

The protection views report connected evidence; they do not supply a WAF, full SIEM, vulnerability scanner, arbitrary network target, unrestricted shell, all-product account database or automatic containment. Additional integrations need a verified provider API, scope, plan/retention availability and individually reviewed operations.

## Verification

- Local Node tests include existing JWT, role, origin, private-host, account, approval, release, incident and Sandbox checks, plus source contract/model and reference-vs-calculator regressions.
- Standalone build verifies four entry documents and their local asset references.
- Browser checks use explicit synthetic API fixtures on a local server. They are not authenticated live-admin acceptance or provider coverage proof.
- Integrated Chromium/WebKit checks cover four entry pages at 320/390/768/1024/1440/1920, one shell/footer, five brands, language/theme control layout, horizontal overflow, drawer behavior, brand scope, deep links, native engineering and subnet calculations, and runtime exceptions.
- Separate mocked role checks cover Owner views/repository search, Viewer request restrictions and rejected-session behavior. No AI or administrative write is invoked by these checks.

Final run results and source commit belong in the PR and private handoff; do not infer production health from these checks.

## Publication boundary

PRs and main retain full validation; duplicate codex branch-push validation is removed except for the existing approval-rehearsal branch, and only superseded PR runs auto-cancel. All validation jobs, steps and permissions remain identical.

The existing repository workflow validates and builds; it is not itself a production publisher. Keep production and preview separate. Before publishing, verify the actual serving Worker, active build identity, Access policies and current bindings/vars/secret names through authorized read-only inspection. Preserve all existing configuration values and routes; an unrouted generated file is not proof of live configuration parity. Do not attach domains, change DNS, expose workers.dev/version previews, or invent a second deployment writer.

Do the private preview and authenticated owner acceptance before any production promotion. Report an unavailable deployment connection as a blocker rather than declaring the UI live. This change contains no deployment, binding, route, budget, billing or secret changes.

## Separate deployment proposals

The generated production proposal keeps the existing Sandbox class and omits the preview-only approval ledger, its migration and audit-account variable. Preview retains these existing capabilities. Both proposals preserve Worker-first private asset handling and disable public Worker/version URLs. Generating either proposal does not deploy it or prove provider parity.

Read-only main workflow run 47654398765 verified distinct existing Sandbox namespaces and matching container application identity, namespace and scheduling policy. Preview migration/binding parity matched. The provider did not return active asset routing metadata; this remains unconfirmed. The raw preview source intentionally differs from production and must not be published there. Authenticated protected-preview acceptance remains required before production.
