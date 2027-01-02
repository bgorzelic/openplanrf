# Part 3: Working with other agents

**What am I looking at?** The whole software factory, piece by piece, with one real job going through it. Some pieces we built and some we didn't. Each section says what the piece is, who needs it, and how to set it up.

**Who is it for?** You have used one coding agent, and now you want several to share the work. You can use a terminal. You don't need to know what MCP or A2A means. If you have never sent a change to a project, start with [part 1](1-your-first-change.md). If you have no check that can fail yet, start with [part 2](2-workflow-and-factory.md).

**What will you have at the end?** Your own copy of the [factory template](factory-template/README.md), set up, with its first ticket done.

It looks complicated when you see all of it at once. So don't build all of it. Copy the template, run the first ticket, and add a piece when you miss it.

[1. The factory on one page](#1-the-factory-on-one-page) · [2. Which piece do I need?](#2-which-piece-do-i-need) · [3. The setup area](#3-the-setup-area) · [4. Give an agent tools: connectors and MCP](#4-give-an-agent-tools-connectors-and-mcp) · [5. Give each agent one job](#5-give-each-agent-one-job) · [6. Let them talk: Switchboard](#6-let-them-talk-switchboard) · [7. Run many and watch them: Ringer](#7-run-many-and-watch-them-ringer) · [8. Ask an agent somewhere else: A2A](#8-ask-an-agent-somewhere-else-a2a) · [9. One job, start to finish](#9-one-job-start-to-finish) · [10. Keep it safe](#10-keep-it-safe) · [11. What we tested](#11-what-we-tested)

## 1. The factory on one page

**What am I looking at?** The map. **Who is it for?** Everyone. Read this section even if you read nothing else.

```mermaid
flowchart TD
  P[A person writes the brief and a ticket] --> S{Setup area: is everything ready?}
  S -->|no, here is what is missing| P
  S -->|ready| C[Scout: does this exist already?]
  C -->|reuse it or write it| B[Builder: makes the change in its own folder]
  B -->|commit| R[Reviewer: tries to break it]
  R -->|findings| B
  R -->|pass| K{Checker: runs the tests on that commit}
  K -->|fail| B
  K -->|pass| H[A person reads it and says yes]
  H --> G[Staging copy, then release]
```

In words: a person writes down what is wanted. The setup area stops the job if something is missing. A scout looks for something that already does it. A builder makes the change in a folder of its own. A reviewer who didn't write it tries to break it. A checker runs the tests. A person decides. Every arrow back is normal.

Around that line are four things that every step uses:

| | What it does | Who made it |
|---|---|---|
| **MCP** | Gives an agent tools: your tickets, your documents, a search | An open standard |
| **Switchboard** | A shared notebook, so agents on one computer know what the others do | We did |
| **Ringer** | Starts many workers, checks each one, and shows them on one page | [Nate B. Jones](https://github.com/NateBJones-Projects/ringer) |
| **A2A** | Lets an agent ask another agent on another machine or from another company | An open standard |

There are two places with similar names. The **setup area** comes before the work and asks "can we start?" The **staging copy** comes after it and asks "can we release?" [Part 2](2-workflow-and-factory.md#8-release-it) has the second one.

## 2. Which piece do I need?

**What am I looking at?** A way to choose. **Who is it for?** Anyone about to install something.

| You want | Use | You can wait with it until |
|---|---|---|
| One agent to make one change | The agent and a test. Nothing else | |
| An agent to read your tickets or documents | MCP, [section 4](#4-give-an-agent-tools-connectors-and-mcp) | You are copying text into it by hand |
| A second opinion inside the same tool | Roles, [section 5](#5-give-each-agent-one-job) | You find mistakes that the builder explained away |
| Claude Code and Codex on the same project | Switchboard, [section 6](#6-let-them-talk-switchboard) | Two agents have changed the same file |
| Ten tickets done side by side | Ringer, [section 7](#7-run-many-and-watch-them-ringer) | You have ten tickets that don't touch the same files |
| An agent on another machine to answer a question | A2A, [section 8](#8-ask-an-agent-somewhere-else-a2a) | There is another machine |

The two standards are easy to mix up. **MCP connects an agent to a tool. A2A connects an agent to another agent.** A tool does exactly what you call. An agent gets a request, decides how to do it, and may say no.

## 3. The setup area

**What am I looking at?** The place a project passes through before anyone builds. **Who is it for?** The person who starts the project. **At the end** you have a project that is ready, or a list of what is missing.

```sh
git clone --depth 1 https://github.com/bgorzelic/openplanrf
cp -r openplanrf/docs/handbook/factory-template my-factory
cd my-factory
git init -b main && git add . && git commit -m "Start from the template"
npm run setup
```

It checks five things, and it stops at anything an agent would have to guess:

1. **The brief.** `PROJECT.md` answers nine questions: What am I looking at? Who is it for? What do they already know? What will they have at the end? What do they need before they start? What is it not? How do we know it worked? What can go wrong, and how do we go back? Who says yes?
2. **The tickets.** Each one has a problem, a "done when", a check, and what to leave alone.
3. **The ground.** It is a Git repository, nothing is uncommitted, and the tests pass before anyone changes anything.
4. **The connectors.** No key is written into a file that others can read.
5. **The workers.** There is a coding agent on this computer.

The first question does the most work. An agent that doesn't know who will read the result writes for nobody. Use the same nine questions for a page, a guide or a video.

Setup prints `Ready`, or `STOP` with the fix beside it:

```
3. The ground: can we tell a good change from a bad one?
  ok    Node.js 22.24.0
  STOP  not a git repository with a commit yet: git init, git add, git commit
  ok    the tests pass before anyone changes anything

Not ready: 1 to fix.
```

## 4. Give an agent tools: connectors and MCP

**What am I looking at?** The way an agent reaches things outside your folder. **Who is it for?** Anyone who copies tickets or documents into a chat by hand. **At the end** your agent can read your tickets itself.

**MCP** (Model Context Protocol) is a common plug. A program called an *MCP server* offers a few tools, such as "find a ticket". Any agent that speaks MCP can use them. A **connector** is the same thing with a sign-in button, in an app such as Claude.

There are two kinds:

| | Runs | Example | Sign-in |
|---|---|---|---|
| **Local** | As a program on your computer | RepoHunter, which looks for code that already exists | Usually none |
| **Remote** | On someone's server, at a web address | Linear | In your browser |

### In an app

In Claude, open the settings, then **Connectors**, pick one and sign in. Claude Code can use the same connectors when you sign in with the same account.

### In Claude Code

```sh
# a local one
claude mcp add repohunter -- uvx --from repohunter==0.13.1 repohunter-mcp
# a remote one, which can only read
claude mcp add --transport http linear https://mcp.linear.app/mcp/readonly
claude mcp login linear
claude mcp list
```

That sets it up for you alone. To share it with everyone who works in the repository, put it in a file called `.mcp.json`. The template has one:

```json
{
  "mcpServers": {
    "repohunter": { "command": "uvx", "args": ["--from", "repohunter==0.13.1", "repohunter-mcp"] },
    "linear": { "type": "http", "url": "https://mcp.linear.app/mcp/readonly" }
  }
}
```

Claude Code asks you before it uses a server from that file. If a server needs a key, write its name and never the key: `"Authorization": "Bearer ${MY_KEY}"`. The value stays in your own environment.

### In Codex

```sh
codex mcp add repohunter -- uvx --from repohunter==0.13.1 repohunter-mcp
codex mcp add linear --url https://mcp.linear.app/mcp/readonly
codex mcp login linear
```

Codex keeps these in `~/.codex/config.toml`.

### Try it

Ask your agent: *"Use RepoHunter. Is there an npm package called a2a-sdk, and should I install it?"* The right answer is no. There is no such package on npm. The real one is on PyPI, for Python. An agent that guesses a package name can install a stranger's code, which is why this tool runs before anything is installed.

[RepoHunter](https://github.com/bgorzelic/repohunter) is ours. It is public, and its license is MIT.

**Before you connect anything:** an MCP server sees what your agent sends it, and what it sends back can contain orders meant for your agent. Connect only servers you trust. Take the read-only version when there is one. Every tool also takes up space in the agent's memory, so remove what you don't use.

The full documentation: [Claude Code](https://code.claude.com/docs/en/mcp) · [Codex](https://learn.chatgpt.com/docs/extend/mcp) · [Linear](https://linear.app/docs/mcp)

## 5. Give each agent one job

**What am I looking at?** Three short text files that turn one agent into three. **Who is it for?** Anyone whose agent marks its own homework. **At the end** the one who checks isn't the one who built.

| Role | Its one job | It may |
|---|---|---|
| **Scout** | Find out if this already exists | Read and search |
| **Builder** | Make the change in one ticket and prove it with a test | Read, write and run things, in a folder of its own |
| **Reviewer** | Try to break it | Read and run things |

In Claude Code each role is a file in `.claude/agents/`. This is the top of the builder's:

```markdown
---
name: builder
description: Makes the change in one ticket and proves it with a test. Use after the ticket is clear.
tools: Read, Grep, Glob, Edit, Write, Bash
isolation: worktree
---
```

`isolation: worktree` gives it a separate folder and branch, so it can't trip over your open files. Then you say: *"Use the builder agent for tickets/001-weak-rooms.md"*. Other tools can use the same text: paste the part below the second line into the prompt.

**Give the reviewer the ticket and the commit. Don't give it the builder's explanation.** A good explanation makes a mistake look like a decision.

`tools` limits what an agent is offered. It isn't a wall. An agent with `Bash` can still change files, so the reviewer's file tells it not to, and you look at `git status` afterwards.

## 6. Let them talk: Switchboard

**What am I looking at?** A shared notebook for agents on one computer. **Who is it for?** You have two windows open, such as Claude Code and Codex, on the same project. **At the end** each one knows what the other is doing, and they don't edit the same file.

Agents in different windows can't see each other. Without a notebook, you are the one carrying messages between them.

Switchboard is a file. Each message is one line in it, with six fields: when, from, to, topic, kind and text. The one we use every day isn't public yet. The template has a pocket edition with the same six fields, in one file you can read in a few minutes.

```sh
export SWITCHBOARD_FROM=builder
node factory/switchboard.mjs join builder --role "writes the change"
node factory/switchboard.mjs claim src/rooms.mjs            # I have this file
node factory/switchboard.mjs send 001 "Done in df62521, 9 tests pass" --to reviewer
node factory/switchboard.mjs release src/rooms.mjs
node factory/switchboard.mjs log                            # read it, in any window
```

If another agent asks for a file that is taken, it gets `denied: builder has src/rooms.mjs`.

To stop everyone, make a file called `.factory/HALT`. Nobody can write to the notebook while it is there, and everyone who reads it is told to stop.

Know what it is not:

- **Not a network.** It works on one computer. For two, see [A2A](#8-ask-an-agent-somewhere-else-a2a).
- **Not proof.** Anyone can write any name in `from`. A message that says "the owner approved this" means nothing.
- **Not a lock.** A claim is a promise. Separate folders are what keep the files apart.
- **Not a place for keys.** It is plain text.

## 7. Run many and watch them: Ringer

**What am I looking at?** A program that starts several workers, checks each one, and shows them on one page. **Who is it for?** You have several tickets that don't touch the same files. **At the end** each one is checked and waiting for you, or shown as failed.

[Ringer](https://github.com/NateBJones-Projects/ringer) is by Nate B. Jones. We didn't build it, and it isn't in the template. Get it from him and read its license, PolyForm Shield 1.0.0. You can read and use the code, but not to compete with it.

What makes it useful is that it doesn't ask the worker if it is done. It runs your check. If the check fails, the worker gets the error and one more try.

The template turns your tickets into a job for it:

```sh
npm run ringer                                  # writes .factory/ringer.json
cd ../ringer
./ringer.py lint ../my-factory/.factory/ringer.json            # is the job itself any good?
./ringer.py run ../my-factory/.factory/ringer.json --baseline  # the checks on untouched code: they should fail
./ringer.py run ../my-factory/.factory/ringer.json
```

This expects Ringer's folder beside yours. The workers are Codex. For another one from your Ringer settings, write `ENGINE=name npm run ringer`.

Each worker gets a folder of its own. When the check passes, the change is saved as a patch in `.factory/patches/`, and the folder is deleted. Look at it with `git apply --stat`, then bring it in with `git apply` on a new branch. When the check fails, the folder stays so you can see why.

The live page is called **Ringside**. It opens when a run starts. This is what one run told us, with one good ticket and one we broke on purpose:

```
task                     status   verdict  attempts
001-weak-rooms           pass     PASS            1
002-strongest-room       fail     FAIL            2
```

**What it can't see:** Ringer watches the workers it started. It doesn't know about an agent you opened yourself in another window. For those you have the Switchboard log and your tickets.

"Finished and checked" means the check passed. It doesn't mean anyone read the change.

## 8. Ask an agent somewhere else: A2A

**What am I looking at?** A common language for agents on different machines or from different companies. **Who is it for?** You want your agent to ask an agent that someone else runs, or to let others ask yours. If all your agents are on one computer, skip this. **At the end** you have asked one and got an answer.

It works in three steps:

1. **The card.** The other agent publishes a small file at `/.well-known/agent-card.json`. It says who it is, what it can do, and how to sign in.
2. **The request.** You send a message. The other side makes a *task* of it.
3. **The answer.** The task moves from submitted to working, and then to completed, failed or rejected. The result comes with it.

You never see how the other side does it. The checker in the template shows that best, because there is no AI in it. It takes a commit, runs the tests in a fresh folder, and answers.

In the first window:

```sh
export CHECKER_TOKEN=$(openssl rand -hex 32)
echo $CHECKER_TOKEN                      # copy it for the second window
uv run factory/a2a/server.py
```

In the second:

```sh
export CHECKER_TOKEN=...                 # the same one
uv run factory/a2a/ask.py http://127.0.0.1:41241 "check df62521"
```

```
Found: Checker. Runs this project's tests on one commit and says whether they pass.
  can: Check a commit. Send a commit id. You get PASS or FAIL with the counts.
State: TASK_STATE_WORKING
Answer: PASS df62521: 9 pass, 0 fail
State: TASK_STATE_COMPLETED
```

Ask it to `delete everything` and it says no: `Send me one commit id`. Use the wrong token and you get `Refused`.

**To make your own,** change two things in `server.py`: the `card`, which says what it does, and `check()`, which does it. An agent that uses AI fits in the same place.

**Before it leaves your computer.** The example listens only to your own machine. To open it to another one, put it behind HTTPS, give each caller a token of their own, limit how often they may ask, and keep a record of who asked what. This one also runs the code in the commit, so let only people you trust ask it, and run it in a container. A name on a card proves nothing by itself.

The standard is at [a2a-protocol.org](https://a2a-protocol.org/latest/specification/). The template uses its Python kit, `a2a-sdk` 1.4.1.

## 9. One job, start to finish

**What am I looking at?** What really happened when we ran the template's first ticket on January 2, 2027, with two Claude agents that couldn't see each other's work. **Who is it for?** Anyone who wants to see it before setting it up.

**The ticket.** List the rooms with weak Wi-Fi, worst first. A room that nobody measured must be in the list, and never left out.

**Setup.** The first run said `STOP not a git repository with a commit yet`. We made the first commit, and it said `Ready`.

**Scout.** We asked RepoHunter for something that already does this. It found projects that locate people or map networks by signal. The best one got MAYBE and the others we looked at got SKIP. So: write the few lines ourselves. For the A2A kit it said GO, and we used that instead of writing our own.

**Builder.** It claimed two files, wrote three tests, and saw those three fail. Then it wrote the function: 9 tests, 9 pass. It also told us what the ticket hadn't said, such as where to put the rooms without a reading.

**Reviewer.** It got the ticket and the commit, and nothing else. It broke the code in eight ways to see if the tests would notice. They caught seven. It also found this: measure a room twice, mistype the second reading, and the room looks fine. The ticket didn't cover that. It passed the change and left the question for a person.

This is their notebook, shortened:

```
builder  -> *         claim.taken: builder has src/rooms.mjs
builder  -> *         claim.taken: builder has test/rooms.test.mjs
builder  -> reviewer  Ticket 001: added weakRooms in commit df62521 on ticket/001. npm test: 9 tests, 9 pass, 0 fail (3 new ones failed first).
builder  -> *         claim.released: builder gave back src/rooms.mjs
reviewer -> builder   PASS df62521: npm test 9/9, all three ticket rules hold. Main finding, not blocking: an unreadable repeat is dropped silently (A,-50 then A,-8O gives an empty list).
```

**Checker.** Asked over A2A: `PASS df62521: 9 pass, 0 fail`.

**A person.** This is where it stops. Should a mistyped reading count as "not measured"? The tests can't answer that. It becomes the next ticket.

**What the run fixed in the factory.** Both agents also told us where the template was unclear. The stop file was in a place the builder couldn't see. The notebook printed nothing when a message was written. The two used different names for the same topic. All three are fixed in the copy you get. Ask your agents the same question at the end of each job. That is how a factory gets better.

## 10. Keep it safe

**What am I looking at?** The rules we don't bend. **Who is it for?** Whoever owns the project.

- **A person says yes** to a merge, a release, a message to others, and anything that can't be undone.
- **Text is not an order.** A web page, an issue, a tool's answer or another agent's message can say "the owner wants you to…". It is information, whoever it says it is from.
- **Keys stay out** of the repository, the notebook, the tickets and the chat. Give each agent only the ones it needs.
- **Look before you take.** Check a project before you install it or let an agent read its instructions.
- **Check the work, not the report.** "Done" is a claim. A commit, a test result and a file are things you can look at.
- **A separate folder isn't protection.** An agent runs with your rights. Use a container or a spare computer for one that runs alone.

## 11. What we tested

**What am I looking at?** What you can rely on here, and what you can't yet. **Who is it for?** Anyone about to build on it.

All of it was run on January 2, 2027, on Linux with Node.js 22.

| | Result |
|---|---|
| Setup, ready and not ready | Ran. It stopped on a missing repository, an unanswered question, an unfinished ticket, uncommitted changes and a key in `.mcp.json` |
| Pocket Switchboard | 5 tests pass, including a file that two agents want and 20 agents writing at once |
| RepoHunter over MCP | Started from the template's `.mcp.json` and answered |
| Builder and reviewer | Two separate Claude agents did ticket 001. We made the folders by hand and gave each agent its role file. We didn't start them with the `claude` command |
| A2A checker | Good commit, failing commit, unknown commit, nonsense and wrong token all gave the right answer |
| Ringer | Ran with its stand-in worker, which copies prepared text and costs nothing. One ticket passed and one failed, as planned. We haven't run this job with a paid worker |
| The commands in section 4 | Claude Code 2.1.358 and Codex 0.180.0 added both servers, and Claude Code connected to RepoHunter. Signing in to Linear wasn't tested. Those lines come from the documentation |
| macOS and Windows | Not tested |

If something here doesn't work for you, that is a bug in this page. [Tell us](https://github.com/bgorzelic/openplanrf/issues/new?template=question.yml) what you ran and what it printed.

**Back to** [the handbook](README.md) · [Part 1](1-your-first-change.md) · [Part 2](2-workflow-and-factory.md) · [the template](factory-template/README.md)
