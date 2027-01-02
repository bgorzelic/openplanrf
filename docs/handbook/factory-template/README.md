# Factory template

**What am I looking at?** An empty software factory with one small job in it. It has a setup stage, three agents with one role each, a shared notebook so they don't get in each other's way, and a checker. Copy the folder, run the example once, then put your own project in it.

**Who is it for?** Someone who has used one coding agent and wants several to work on the same project without losing track. You need a terminal and Git. You don't need to have built an agent.

**What will I have at the end?** A repository where a ticket goes in and a tested, reviewed change comes out, and where a person still says yes.

**What is it not?** It isn't a product and nothing runs by itself. It is files you can read in half an hour. A single agent and a good test are enough for most small jobs.

[Part 3 of the handbook](../3-working-with-other-agents.md) explains every piece and shows this example being done.

## Start

You need Node.js 20.11 or newer, Git and one coding agent, such as Claude Code or Codex. [uv](https://docs.astral.sh/uv/) is needed for RepoHunter and the A2A example.

```sh
git clone --depth 1 https://github.com/bgorzelic/openplanrf
cp -r openplanrf/docs/handbook/factory-template my-factory
cd my-factory
git init -b main && git add . && git commit -m "Start from the template"
npm run setup
```

`npm run setup` says what is missing. When it says `Ready`, give `tickets/001-weak-rooms.md` to your agent.

## What is in it

| File | What it is | Change it? |
|---|---|---|
| `PROJECT.md` | The brief: what this is, who it is for, and seven more questions | Yes, first |
| `tickets/` | One file for each job | Yes, every time |
| `AGENTS.md` | The rules every agent reads. `CLAUDE.md` only points to it | When a rule is missing |
| `.claude/agents/` | Three roles for Claude Code: scout, builder, reviewer | When a role does two jobs |
| `.mcp.json` | The tools your agents may use | Yes. Take out what you don't use |
| `factory/setup.mjs` | The setup stage | Rarely |
| `factory/switchboard.mjs` | The shared notebook | Rarely |
| `factory/ringer.mjs` | Turns tickets into a job for Ringer | Rarely |
| `factory/a2a/` | A checker that other agents can ask, and a program that asks it | When you need one |
| `.github/workflows/checks.yml` | Runs the tests on every pull request | For another language |
| `src/`, `test/` | The example | Replace them |

## Make it yours

1. Answer the nine questions in `PROJECT.md` for your own project.
2. Replace `src/` and `test/`. Keep at least one test that passes. Without one, nothing can tell a good change from a bad one.
3. Delete the example ticket and write your own with the same four lines.
4. Open `.mcp.json` and take out the servers you don't use.
5. Run `npm run setup` again.

## Stop everything

```sh
touch .factory/HALT     # every write to the notebook now fails, and agents are told to stop
rm .factory/HALT        # go on
```

This stops agents that follow the rules. To stop one that doesn't, close its window.

The license of this folder is [MIT](LICENSE), so you can use it in any project. The rest of this repository has its own license.
