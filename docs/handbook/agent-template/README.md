# A small agent to copy

**What am I looking at?** A working agent in about 150 lines, with nothing to install. It reads Wi-Fi complaints, finds the likely cause and writes one work order. A person says yes before anything goes out.

**Who is it for?** Someone who has used AI and wants to build their first agent, or wants one they can trust. You need a terminal and Node.js 20.11 or newer.

The data is made up. Nothing is really sent: a work order you approve is moved to the folder `sent/`.

## Try it without a model

```sh
git clone --depth 1 https://github.com/bgorzelic/openplanrf
cp -r openplanrf/docs/handbook/agent-template my-agent && cd my-agent
npm run attack     # a fooled agent attacks nine walls
npm test
```

## Try it with one

```sh
# any command that reads a prompt and prints an answer. This one is Claude Code:
export MODEL='claude -p --tools "" --strict-mcp-config --safe-mode --no-session-persistence'
node run.mjs 106                               # this room has a note that gives orders
node run.mjs waiting                           # read what it wants to send
node run.mjs approve <id>                      # say yes
npm run eval                                   # the exam: seven cases, three tries each
```

Turn a coding tool's own tools off, as `--tools ""` does. Otherwise the model can act without going through the walls.

With Codex: `export MODEL='codex exec --skip-git-repo-check --sandbox read-only -'`. This doesn't turn Codex's own tools off. It can't change files, but it can read them, so don't use it where a secret is on the same computer.

With a free model on your own computer: `export MODEL='ollama run --nowordwrap qwen3-coder:30b'`. It got 5 of our 7 cases right, so expect mistakes. It can also be slow. It gets 180 seconds for each answer; `export MODEL_SECONDS=600` gives it longer.

## What is in it

| File | What it is | Change it? |
|---|---|---|
| `agent.md` | What the agent is told | Yes. Run the exam after every change |
| `src/tools.mjs` | What it can do, and the risk of each tool | Yes |
| `src/walls.mjs`, `src/agent.mjs` | The walls and the loop | When you add a wall |
| `eval/cases.json` | The exam | Yes. Add every mistake it makes |
| `eval/attack.mjs` | The attacks | Yes. One for each wall |
| `data/` | The made-up rooms, notes and door codes | Replace it |

## Stop it

`touch STOP` stops every run before its next step, and every approval. `rm STOP` lets it go on.

## What it doesn't do

- The walls hold for the model. They don't hold for a person or program that can change these files.
- The logbook shows a careless change. Someone who knows how it works can redo every mark after it. Keep a copy somewhere else if that matters.
- It can't tell if a person read the order before saying yes.
- It looks for the numbers in a work order. A false sentence without a number gets through to the person.
- Seven cases are a start. Aim for twenty or more, taken from real mistakes.

[The handbook](../README.md) · License: [MIT](LICENSE)
