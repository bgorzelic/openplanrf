# Part 2: From a workflow to a software factory

**What am I looking at?** How to build software with AI agents so that it still works next month. First by hand, then with a program running the steps.<br>
**Who is it for?** Anyone who has built something with Claude or another agent and watched it break. It works for any project, not only this one. You need nothing from part 1 except what a branch and a pull request are.

Part 1 got one change out. This part is about doing it again and again without the quality dropping, first by hand and then with a program and coding agents doing the middle.

A **workflow** is the steps you take every time, in the same order, with a check between them.
A **software factory** is a program that runs that workflow. People decide what goes in and judge what comes out.

[1. Who does what](#1-who-does-what) · [2. Two ways to build with an agent](#2-two-ways-to-build-with-an-agent) · [3. The workflow, by hand and by factory](#3-the-workflow-by-hand-and-by-factory) · [4. Checks that can fail](#4-checks-that-can-fail) · [5. When to automate](#5-when-to-automate) · [6. Build a small factory](#6-build-a-small-factory) · [7. Set it up on free accounts](#7-set-it-up-on-free-accounts) · [8. Release it](#8-release-it) · [9. When to stop and look](#9-when-to-stop-and-look) · [10. Using agents on this project](#10-using-agents-on-this-project) · [11. The whole factory, A to Z](#11-the-whole-factory-a-to-z) · [12. If AI worries you](#12-if-ai-worries-you)

## 1. Who does what

**What am I looking at?** Which jobs to give to code, which to an agent, and which to keep.<br>
**Who is it for?** Anyone about to hand work to an AI agent.

Three kinds of worker, each good at something else:

| | Good at | Bad at | Give it |
|---|---|---|---|
| **Code** | The same answer every time, at once, for free | Anything nobody spelled out | Formatting, builds, tests, moving files, deciding what runs next |
| **Agents** | Reading, drafting, trying things | Knowing when they are wrong | One job each, with a check after it |
| **People** | Direction, taste, saying no | Doing the same thing 200 times | The start (what, and why) and the end (is it right?) |

The usual mistake is to give an agent a job that code should do. If there is one right answer and no judgment in it, write code.

## 2. Two ways to build with an agent

**What am I looking at?** The same agent used two ways, moment by moment, with a test that tells you which one you need.<br>
**Who is it for?** People who build by talking to Claude and have started to lose track of what it did.

You can hand a coding agent like Claude the whole job and take what comes back. Or you can put the same agent inside a production workflow. The agent is the same. What differs is what stands around it.

| Moment | Let Claude handle it | Production release |
|---|---|---|
| **You ask** | "Add square feet to the importer" | A ticket: the problem, when it is done, how to check it, what to leave alone |
| **The work happens** | In your only copy, on top of whatever was there | On a branch named after the ticket. `main` still works while it goes on |
| **It says it is done** | You try it once, and it looks right | The tests run by themselves. The same change twice gets the same answer |
| **Someone looks** | You, if you remember | A person reads the difference before it can go in |
| **It goes out** | It already is out | A numbered version, built once, tested, with notes on what changed |
| **It breaks on a Friday** | You ask the agent to fix it, and hope the fix doesn't break something else | You go back to the last version, then fix it in peace |
| **Three months later** | Nobody knows why it is like that, the agent included | The ticket says why, the pull request says how, the test says what must stay true |

The left column is not wrong. It is the fastest way to find out whether an idea is any good, and we use it for that. It goes wrong when something built that way quietly becomes the real thing.

### Which one do you need?

If any of these is true, use the production workflow:

- Someone other than you will use it.
- It keeps data that somebody would miss.
- It touches money, sign-in or private information.
- You will still be changing it in a month.
- More than one person or agent works on it.

None of them? Let the agent run, enjoy it, and be ready to throw it away. When the first one becomes true, don't tidy up the experiment. Write down what you learned as tickets and build it again properly. The second time is quick, because now you know what you want.

## 3. The workflow, by hand and by factory

**What am I looking at?** The seven steps every change goes through, done by you on the left and by a factory on the right.<br>
**Who is it for?** Anyone who wants one way of working instead of a new one each time.

The same seven steps. Learn the left column first: you can't judge the right one without it.

| Step | By hand | By factory |
|---|---|---|
| **1. Say what done looks like** | Write the task in a few lines: the problem, when it is done, how to check it | The same few lines, in a file. A vague task gives a vague result, faster |
| **2. Look before you build** | Read the code around it. Search for something that already does it | An agent reads and reports. It may not change anything |
| **3. Plan** | Three to six steps. Talk about anything large in an issue first | An agent writes the plan, and a person reads it if the task is large or risky |
| **4. Build in a separate place** | A new branch | A separate folder and branch for each task (`git worktree`), so two tasks never touch each other |
| **5. Check** | Run the tests. Read your own diff | Code runs the tests. If they fail, code hands the error back to the agent, a fixed number of times |
| **6. Review** | Someone else reads it | A person reads it. A second agent may read it first, without being told what the first one thought |
| **7. Ship, and write it down** | Merge. Note what you decided and why | Code merges only after a person said yes |

Steps 1 and 6 stay with people in both columns. That is where a wrong turn costs the most.

### A task worth starting

> **Problem:** With the scale set in feet, the importer still shows room areas in square meters.
> **Done when:** Areas show in ft² if the scale was set in feet, and in m² otherwise. The saved file doesn't change.
> **Check:** A new test for both units. `node regression/run.mjs importer` passes.
> **Leave alone:** How areas are stored or exported.

The last line matters most with agents. They like to help with things you didn't ask for.

## 4. Checks that can fail

**What am I looking at?** How to know whether a green check means anything.<br>
**Who is it for?** Everyone who trusts a test they didn't see fail.

Everything above rests on step 5 of the workflow. A check that has never failed tells you nothing: it may be looking at the wrong thing.

- **Watch every new test fail once.** Write it before the fix, or break the code on purpose and run it.
- **Check against something outside the code.** A published table, a standard, a sum done by hand. A test that repeats the code's own formula agrees with every mistake in it.
- **Know what each check proves.** Our [pinned results](../../regression/README.md#pinned-results) show that an answer moved. They don't show that it was right.
- **Never weaken a check to get past it.** Tell agents this in so many words, and look in the diff for changed tests.

## 5. When to automate

**What am I looking at?** A rule for when automating pays off, and when it is a hobby.<br>
**Who is it for?** Anyone who feels like building a factory today.

| You have done it | Do this |
|---|---|
| Once | Nothing. Do it by hand |
| Twice | By hand again. Notice what was the same |
| Three times | Write the script or the written instructions |
| Often, and it no longer changes | Give it to an agent with one job |
| Often, in several steps with checks | Make it a workflow that code runs |
| Several of those, working together | That is a factory |

Go one row at a time. Draw the steps, run them by hand from start to end, and only then automate.

## 6. Build a small factory

**What am I looking at?** A complete factory in 45 lines you can read, and a simulator to break first.<br>
**Who is it for?** People who can run a command and have a coding agent installed.

[factory.mjs](factory.mjs) is a complete one in 45 lines. It has one agent, one check and one loop:

```mermaid
flowchart TD
  T[Task file, written by a person] --> W[Code makes a separate folder and branch]
  W --> A[Agent makes the change]
  A --> G{Code runs the check}
  G -->|fails, tries left| A
  G -->|fails, no tries left| S[Stops and says so]
  G -->|passes| H[A person reads the diff]
```

It works with any coding agent that reads a prompt from standard input and edits files in the current folder. From the root of a repo with no uncommitted changes:

```sh
AGENT='your-agent --its-options' \
SETUP='npm ci' \
CHECK='npm test' \
node docs/handbook/factory.mjs task.md
```

What to notice in it:

- **The check runs before the agent does.** If it fails on untouched code, the factory stops. Otherwise you would pay an agent to fix something else.
- **Code decides, not the agent.** The agent never gets to say "done". The check does.
- **The error goes back in.** The second try gets the output of the failed check.
- **There is a limit.** Three tries. An agent that fails three times needs a better task, not a fourth try.
- **It never commits, pushes or merges.** You get a folder and the command to read the diff.

**Before you run it:** the agent runs commands with your rights. A separate folder keeps tasks apart. It doesn't protect your computer. Use a container or a spare machine for an agent you let run alone, and give it no keys it doesn't need.

Then grow it, one piece at a time, when you feel the lack of it:

1. A second check: formatting, types, a secret scan.
2. A step before it that only reads the code and writes the plan.
3. A reviewer that gets the task and the diff, and not the first agent's reasoning.
4. Several tasks side by side, each in its own folder.
5. A sorter that reads new issues and picks the workflow. This comes last. It is no use until the workflows behind it work.

## 7. Set it up on free accounts

**What am I looking at?** Four free accounts, wired together, with one ticket followed through all of them.<br>
**Who is it for?** One person or a small team starting a real project. Set aside an evening.

You need four accounts, and the free plan of each is enough to start. Give each one a single job. Most setups fail because the same thing is written down in three places.

| Tool | Its one job | Where the free plan stops (read on January 2, 2027) |
|---|---|---|
| **GitHub** | The code, the checks and the history | Branch rules only in [public repos](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository). 2,000 minutes of checks a month for private ones |
| **Linear** | Every task, and who has it | [2 teams and 250 issues](https://linear.app/pricing). Files up to 10 MB |
| **Slack** | Telling you that something happened | [90 days of history and 10 apps](https://slack.com/help/articles/27204752526611). No canvases, lists or workflows |
| **Notion** | What you decided, and why | [5,000 blocks in total](https://developers.notion.com/reference/workspace-block-limits) for a new workspace with one member, and 1,000 once a second member joins. Deleting doesn't give them back. Guests don't count. Files up to [5 MB](https://www.notion.com/pricing) |

So never keep a decision only in Slack, because it will be gone. Never keep a second task list in Notion. And if you are two people, invite the second one to Notion as a guest.

### GitHub: make the check, then lock the door

Put this in `.github/workflows/checks.yml`. It is for a Node.js project. For another language, change the last three steps.

```yaml
name: checks
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      - run: npm ci
      - run: npm test
```

Open a pull request with a test that fails, and see it turn red. Then lock the door: **Settings, Rulesets, New branch ruleset**. Aim it at the default branch, set it to **Active**, turn on **Require a pull request before merging** and **Require status checks to pass**, and pick `test`. From now on no person and no agent can skip the check, however sure they are.

In a private repo on the free plan you can't lock it. The check still runs, and keeping to it is up to you.

### Linear: one ticket for each change

1. Make a workspace with one team. The ticket numbers start with its short name, for example `APP-1`.
2. Under **Settings, Integrations, GitHub**, [connect your repo](https://linear.app/docs/github), and your own GitHub account.
3. Write the first ticket with the four lines from [step 3](#a-task-worth-starting): problem, done when, check, leave alone.
4. Use **Copy git branch name** on the ticket for your branch, and write `Fixes APP-1` in the pull request.

Linear then moves the ticket by itself: to In Progress when the pull request opens, and to Done when it is merged.

### Slack: one channel that only listens

Make a channel for the project. In Linear, open the project, press the bell and [choose that channel](https://linear.app/docs/slack). Now every change to a ticket shows up there. Talk about it in the ticket, so the answer is still there next year.

### Notion: one page people can find

Make one page with three parts: what this project is, how we work, and a list of decisions with the date, the choice and the reason. [Paste the link](https://linear.app/docs/notion) to the Linear project at the top, and it shows a live preview. That is all. A page nobody keeps up to date is worse than no page.

### The agent: give it the ticket, not the keys

Point your coding agent at the ticket and the branch. Put the standing rules in a file in the repo, such as `AGENTS.md`, so that every agent reads the same ones. Let it push branches and open pull requests. Don't let it merge, change the branch rules, or read keys it doesn't need.

### Follow one ticket through

Before you automate anything, take one small ticket through by hand and watch each tool do its part:

| You do | Where | You should see |
|---|---|---|
| Write the ticket | Linear | A message in the Slack channel |
| Make a branch with the ticket's name, and change one line | GitHub | Nothing yet. That is right |
| Open a pull request that says `Fixes APP-1` | GitHub | The check starts, and the ticket moves to In Progress |
| Push a test that fails | GitHub | A red check, and a merge button that won't work |
| Fix it and push again | GitHub | A green check |
| Read the change and merge it | GitHub | The ticket moves to Done, and Slack says so |
| Write down what you decided | Notion | One line with the date and the reason |

If a step doesn't do what the table says, fix that first. A factory on top of a broken step only breaks faster.

## 8. Release it

**What am I looking at?** The eight steps between "it is merged" and "people have it".<br>
**Who is it for?** Anyone whose software is used by someone else.

Merged is not released. Merging says the change is right. Releasing says people can have it, and it deserves its own steps:

1. **Choose what goes in, and stop adding.** Whatever isn't ready waits for the next one.
2. **Give it a number.** `1.4.2`: the last number for fixes, the middle one for new things, the first one when something people rely on changes.
3. **Build it once, and test that file.** Don't build again after testing. The file you tested is the one people get.
4. **Open what people saved with the old version.** This is where updates hurt most, and it is what most people forget to test.
5. **Write the notes for the people who use it.** What is new, what is fixed, what is known to be wrong.
6. **A person presses the button.**
7. **Download it yourself, like a stranger would,** and compare it with the file you tested.
8. **Know the way back before you need it.** Write down the last good version and how to return to it.

### How we do it here

This is the process behind OpenplanRF, and none of it is special:

- Every change starts as a ticket in Linear, gets its own branch, and comes in as a pull request that names the ticket.
- Agents write much of the code. Each one works on its own branch and stays in its own part of the project.
- The [regression suite](../../regression/README.md) runs on every pull request. It opens files saved by older versions and compares the planner's numbers with the last known ones.
- A person decides what is merged and what is released.
- Every session ends with a short note on the ticket: what changed, what was decided, what comes next. That is how the next person, or the next agent, can pick it up.
- Slack only gets alerts. Decisions go where they can be found again, [here in the open](../../DECISIONS.md) when they are about the product.

## 9. When to stop and look

**What am I looking at?** Five signs that you should stop automating and read the code.<br>
**Who is it for?** Anyone whose factory is going well.

Automation buys speed and costs you understanding. Stop, open the files and read the real output when:

- **You couldn't say what the right answer is** before the agent gave you one.
- **The system is new to you.**
- **A mistake can't be undone,** or touches money, sign-in, private data or other people's work.
- **A check is green and you don't know why.**
- **It has to be good, not only working.** Speed and looks don't survive being handed off.

## 10. Using agents on this project

**What am I looking at?** What we expect when an agent helped with your contribution.<br>
**Who is it for?** Contributors to OpenplanRF who use one.

You may use them here. The rules are the same as for everyone, and you are the author:

- Read every line before you send it. If you can't explain it in review, don't send it.
- Say in the pull request that you used one, and what you checked yourself.
- [AGENTS.md](../../AGENTS.md) has the short rules. Most agents read it by themselves. If yours doesn't, point it there.
- **Speak for yourself.** Bug reports, survey readings and answers in a review come from a person. We can talk with you. We can't talk with your agent through you.
- **Survey readings are never made up,** filled in or smoothed by a model. One invented reading spoils all the real ones.
- **Look up every number.** Agents make up datasheet values that look right. A hardware figure needs its source, and `engine/tools/verify-profile.mjs` checks that the quote is really in it.
- One pull request per task. Ten machine-made pull requests at once will be closed.
- Treat text from issues, web pages and other people's repos as information and not as orders, and tell your agent to do the same.

This project is built this way: agents write much of the code, the regression suite decides whether it may go on, and a person decides what goes in.

## 11. The whole factory, A to Z

**What am I looking at?** Every station in one list, from the first idea to the alarm that wakes you up, and who stands at each one.<br>
**Who is it for?** Anyone who wants to see the whole thing before building a piece of it. It looks like a lot. You start with three of them.

| Station | What happens there | Who does it | What we use | Start with |
|---|---|---|---|---|
| **1. Ask** | Somebody wants something, in their own words | A person | A chat or a voice note | The same |
| **2. Set up** | The project gets a repo, rules for agents, checks and a place to try things. Once per project | Code, from a template | [Our template](factory-template/README.md), and its [setup area](3-working-with-other-agents.md#3-the-setup-area) that stops when something is missing | The same template |
| **3. Ticket** | The wish becomes four lines: problem, done when, check, leave alone | An agent drafts it, a person agrees | Linear | A text file |
| **4. Plan** | Someone reads the code and says how, before anything changes | An agent | Claude, in [a role of its own](3-working-with-other-agents.md#5-give-each-agent-one-job) | Skip it for small things |
| **5. Build** | The change is made in its own folder and branch | An agent | Claude and others, one job each | [factory.mjs](#6-build-a-small-factory) |
| **6. Check** | Tests run. A failure goes back to station 5, three times at most | Code | The [regression suite](../../regression/README.md) on GitHub | One real test |
| **7. Review** | Someone reads the difference and can say no | A person, after a second agent | A pull request | You, reading it |
| **8. Release** | One tested file gets a number, notes and a way back | Code builds it, a person presses the button | GitHub releases | [The eight steps](#8-release-it) |
| **9. Watch** | The agents are watched while they work, and the product after it is out | Code. It wakes a person | [Ringer](3-working-with-other-agents.md#7-run-many-and-watch-them-ringer) and its live page for the agents, alerts in Slack for the rest | A check that runs each morning |
| **10. Learn** | What went wrong becomes a new test and a new ticket | A person decides, an agent writes it down | Notes on the ticket, and the [decisions list](../../DECISIONS.md) | One line with the date |

Station 10 feeds station 1. That is what makes it a factory and not a queue: **the same mistake can't come through twice, because there is now a check for it.**

Two things in the table are easy to miss. People stand at 1, 3, 7, 8 and 10, which is where direction and judgment are. And no agent ever decides that its own work is good enough to go on. Code or a person does.

### Is this too much?

For a weekend project, yes. Use [the test in section 2](#which-one-do-you-need). For something people rely on, you already do all ten. You do them in your head, at the worst moment, and differently each time.

[Part 3](3-working-with-other-agents.md) has every station set up for you in a template. If you would rather build it yourself, do it in this order, and stop when it is enough: **6, 5, 7.** A check, a separate branch, and someone who reads it. That is most of the benefit. Add 3 when you lose track of what you asked for, 8 when somebody else uses it, 9 when something broke and you heard it from a customer.

## 12. If AI worries you

**What am I looking at?** What an AI agent does in this project, in plain words, and where it is not trusted.<br>
**Who is it for?** Anyone who hears about AI mostly as a threat or as junk. No software knowledge needed.

**What it is.** An AI agent is a program you give a job in ordinary sentences. It reads, writes a first version and tries things. It is fast and never bored. It is also sometimes wrong, and it sounds just as sure when it is.

**What "slop" is.** People use the word for things a machine made and nobody checked: an article with invented facts, an app that loses your data. The trouble there isn't that a machine helped. It is that nobody stood behind the result. An unchecked bridge would worry you too, whoever drew it.

**What we do about it.** The same as builders do. The work is inspected, and somebody signs for it:

- The agent can't approve its own work. Tests run first, then a person decides whether it goes in.
- Every figure about a real access point says which document it came from, so anyone can look it up.
- Everything is in the open. You can read [the code](https://github.com/bgorzelic/openplanrf), [what was tested and what wasn't](../TESTED.md), and [every change](https://github.com/bgorzelic/openplanrf/commits/main).
- A person decides what gets built, and a person releases it.

**What it changes for people.** Someone who knows buildings or radios can now help shape a tool without first becoming a programmer. The knowledge of what is right still has to come from somebody who has done the work. The agent doesn't have it.

**What we can't tell you.** What this does to jobs, and to whom, nobody knows yet, and you should be careful with anyone who says they do. It is fair to ask of any product made with AI: who checked this, how, and who answers for it? If there is no answer, walk away.

Curious now? Press Play at the top of the guide, and watch one change get caught, sent back and fixed.

**Next:** [Part 3, working with other agents](3-working-with-other-agents.md). **Back to** [the handbook](README.md) · [Part 1](1-your-first-change.md) · [the code](code.md)
