# Agent Studio

A control plane for running a team of AI agents from several vendors as if it were a small company: every agent has a role, a manager and limited authority, runs only after a quota check, and has its work reviewed by a different agent.

One JSON manifest is the source of truth. A generator turns it into the agent definitions, tool lists and instructions that Claude Code loads, one isolated team per workspace. Small Node.js scripts, with no runtime dependencies, decide at each step whether a role may run, on which vendor and model, and log what it cost.

> **About this repository.** This is a public extract of the core of a private system I built and run for my own projects. The full repository stays private. The mechanism here is the real one; the company, environments and roles in `manifesto.json` are fictional, and private history, records and product data were left out, so this repository starts from a single commit.

## The private system, in numbers

Counted in the private repository on 31 December 2026:

| | |
|---|---|
| Isolated environments | 6 |
| Active roles | 80+ |
| AI vendors with a role | 6 |
| Commits on the main branch | 980+, since October 2026 |

The example manifest here has 3 environments and 13 active roles across the same 6 vendors, plus 2 paused roles.

## Why I built it

Once you use more than one AI agent, the hard problems stop being about prompts:

- **Who may do what?** An agent that can write code should not also approve, merge and deploy it.
- **What happens when a quota runs out mid-task?** Each vendor has its own windows (5 hours, a day, a week, a month), and hitting one should trigger a planned fallback, not a stalled job.
- **How do you trust the result?** The agent that did the work is the worst judge of it.
- **How do you keep instructions consistent** across dozens of agents and several command-line tools without editing each by hand?

Agent Studio treats these as configuration, validation and code, with tests.

## Architecture

```mermaid
flowchart TD
    H([Human owner]) <--> M[Maestro<br/>orchestrator, Claude]
    MF[(manifesto.json)] --> V[manifesto.mjs<br/>validate]
    V --> G[gerar.mjs<br/>generate]
    G --> P[Orchestrator plugin<br/>skills and hook]
    G --> E[Per-environment teams<br/>agents, tool lists, rules]
    P --> M
    E --> L
    M <-->|1. may this role run?| C{capacidade.mjs<br/>memory and quota gate}
    M -->|2. task, vendor, model, effort| L[Team lead]
    L <--> W[Members<br/>Claude, Codex, Antigravity,<br/>Copilot, Perplexity, Muse]
    L -->|3. handoff JSON| M
    M <-->|4. review| R[Independent reviewer<br/>read-only]
    M -->|5. log| J[(registro.mjs<br/>delegation ledger)]
```

### Roles

A role declares its manager, vendor, model, effort, skills, connectors, folders and fallbacks, and the generator derives its tool list. Work moves one level at a time: the orchestrator talks to leads and reviewers, and leads talk to their own members. The validator rejects a manifest that breaks these rules, before anything is generated.

### Environments

Each environment is a folder with its own team. A session opened there sees only that team. A Claude Code hook tells the session which environment it is in; outside one, there are no roles and it behaves as an ordinary session.

The generator writes each team's files with a journal, so a run can be previewed and undone, and files the user already had are kept.

### Routing between vendors

| Vendor | Used for |
|---|---|
| Claude | orchestration, team leads, writing, last-resort fallback |
| Codex | scoped coding tasks and a second opinion |
| Antigravity (Gemini) | long documents, media, Google ecosystem work, cross-vendor review |
| GitHub Copilot | repositories, pull requests, Actions |
| Perplexity | web research with sources |
| Muse | social media drafts |

Inside an environment, every vendor is reached through a role, and the validator rejects another vendor's AI in a role's skills or connectors. A thin Claude agent carries the request to the vendor's command line or connector and brings the answer back. Outside an environment there are no roles, so the plugin offers a direct shortcut per vendor, behind the same quota gate. `scripts/ias.mjs` keeps each vendor's command line and restrictions in one place.

### Memory and quota gate

`capacidade.mjs` runs before every delegation. It reads free memory and each vendor's usage windows, then returns a JSON decision: run or not, vendor, model, effort and the reason.

- Below the free-memory floor, nothing is delegated.
- As a vendor's longest window fills up, high-effort roles step down in effort.
- At the vendor's limit, the role moves to its declared fallback, back at base effort.
- At 90% of Claude's weekly quota, the whole studio stops and the human is told.
- If a vendor's main window cannot be read, the role is treated as being in the middle band, never as 0%.

### Authority

[`alcadas.md`](alcadas.md) states who decides what.

| Who | Decides |
|---|---|
| The team | branches, code, tests, reviews |
| The orchestrator | merge, push and deploy, only with passing tests and another agent's review |
| Automatic, once a gatekeeper role clears it | releases and posts that the product type's guide allows |
| The human only | money, accounts and logins, customers' personal data, irreversible deletion, messages and comments in the owner's name |
| No agent, ever | reading or typing credentials, making payments |

A stop button (`parar-tudo.mjs`) creates a file that agents are told to check before any automatic action. While it exists, the generated Copilot command also changes to a read-only one.

### Independent review

Whoever did the work does not approve it. Reviewers are read-only and run on another vendor where possible. Each delivery follows [`handoff.schema.json`](handoff.schema.json), which requires evidence, the state of each check (including `not_run`), risks and the next decision.

## Try it

Requires Node.js 24 or later. There is nothing to install. The test suite targets Windows, where the studio runs, and CI runs it there; Linux and macOS are untested.

```bash
npm test             # test suite
npm run validate     # check the example manifest
npm run generate     # regenerate the plugin from the manifest

# generate the example teams into a scratch folder
node scripts/gerar.mjs ambientes --raiz ../agent-studio-demo

# ask the gate about a Codex role when Codex is almost out of quota
node scripts/capacidade.mjs --papel dev-checkout --ambiente webshop --uso-claude 0.3 --uso-codex 0.97
```

The last command moves the role to its fallback and says why:

```json
{ "rodar": true, "fornecedor": "claude", "modelo": "sonnet", "esforco": "medium", "motivo": "reserva" }
```

The real output also reports free memory and running agents. With less than 1.5 GB free it answers `"rodar": false`, because the gate reads the machine it runs on.

These commands call no AI service. Running the teams for real needs Claude Code and your own accounts with the other vendors.

## Repository map

| Path | What it is |
|---|---|
| `manifesto.json`, `manifesto.schema.json` | example company and the format it follows |
| `scripts/manifesto.mjs` | validator for rules a schema cannot express |
| `scripts/gerar.mjs`, `scripts/ambientes.mjs` | generators for the plugin and the teams |
| `scripts/capacidade.mjs`, `scripts/uso.mjs` | quota gate and usage readers |
| `scripts/registro.mjs`, `scripts/handoff.mjs` | delegation ledger and handoff validator |
| `papeis/` | role profiles |
| `plugin/orquestrador/` | the Claude Code plugin |

Code identifiers, comments and generated prompts are in Portuguese, the language I run the studio in. A short glossary: *papel* is role, *ambiente* environment, *equipe* team, *alçada* authority, *esforço* effort, *cota* quota, *reserva* fallback, *registro* ledger, *sede* headquarters.

## Limits

- Most rules given to an agent are instructions, not a sandbox. Claude Code permissions and each vendor's own restrictions do the enforcing where they exist, and a shell command can still go around a tool list.
- It was built for one person on one Windows machine. Usage readers depend on the vendors' command-line output and can break when that changes.
- The Perplexity and Muse connectors are not included. Bring your own and check the provider's terms.
