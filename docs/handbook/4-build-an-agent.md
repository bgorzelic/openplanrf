# Part 4: Hand over a job, and build an agent

**What am I looking at?** Two short guides. The first is how to give AI a whole job. The second is how to build an agent you can leave alone.

**Who is it for?** The first is for anyone who types questions into ChatGPT, Claude or Gemini. The second is for someone who can use a terminal. You don't need parts 1 to 3 first.

**What will you have at the end?** One job you can hand over today, and your own copy of a [small working agent](agent-template/README.md).

[1. Hand over a job](#1-hand-over-a-job) · [2. Do you need an agent?](#2-do-you-need-an-agent) · [3. Build it so it can be fooled](#3-build-it-so-it-can-be-fooled) · [4. Right every time](#4-right-every-time) · [5. What we tested](#5-what-we-tested)

## 1. Hand over a job

**What am I looking at?** Five sentences that turn a question into a finished piece of work.<br>
**Who is it for?** Anyone who uses a chat app.

A question gets you advice. A job gets you something finished. Say five things:

1. What you want finished.
2. What to look at. Attach it.
3. How you'll know it's right. Ask it to check that before it answers.
4. What to leave alone.
5. When to stop and ask you.

## 2. Do you need an agent?

**What am I looking at?** A way to choose the simplest thing that works.<br>
**Who is it for?** Anyone about to build an agent.

An agent is a loop: a model says what it wants to do next, code does it, and the model sees the answer. Use the first line that fits:

| The job | Build |
|---|---|
| A rule always gives the right answer | Plain code |
| One step: read something, give an answer | One question to a model |
| You know all the steps | Code that runs them, with a model inside some |
| The next step depends on what it finds | One agent |
| The parts don't wait for each other | Several agents, with one in charge |

More agents aren't always better. In [180 setups tested by Google and MIT](https://arxiv.org/html/2512.08296v2), a team with one in charge did 81% better on work that splits up. On work that goes step by step, every team did 39 to 70% worse than one agent.

## 3. Build it so it can be fooled

**What am I looking at?** Nine limits written in code, and what goes wrong without each one.<br>
**Who is it for?** Anyone whose agent reads text that other people wrote.

Text that your agent reads can give it orders. You can't be sure that it never follows them: in [one study](https://simonwillison.net/2025/Nov/2/new-prompt-injection-papers/), attackers who could adapt beat most of 12 published defenses more than 90% of the time. So assume it happened, and limit what the agent can do. The model suggests. Code decides.

| Wall | What gets through without it |
|---|---|
| Only tools on the list, with the right arguments | It reads a file it was never given |
| No hidden letters | The model reads an order that you can't see |
| A stranger's words, a secret and a way out never meet in one run | The door code is in the work order |
| Every number comes from a record it read | An invented number goes out as a measurement |
| A person says yes | A work order goes out and nobody agreed |
| The yes is for these exact words | You approve one thing and another is sent |
| A last step | It never stops, and every step costs money |
| A plug to pull | It carries on after you stopped it |
| A logbook that shows changes | Someone changes what happened |

The third one is [Meta's Rule of Two](https://ai.meta.com/blog/practical-ai-agent-security/), written as a few lines of code.

**Take each wall away and look.** `npm run attack` in the [template](agent-template/README.md) runs nine attacks twice, with the wall and without it. A wall that changes nothing when it's gone isn't protecting you.

A rule in the prompt is a request. It's worth writing, and it isn't a wall.

## 4. Right every time

**What am I looking at?** How to test an agent that may answer differently tomorrow.<br>
**Who is it for?** Anyone about to leave an agent alone.

An agent that gets 90 of 100 jobs right gets ten in a row right only 35 times out of 100. So:

- **Run every test several times.** Count the cases it gets right every time.
- **Let code mark it, by what came out.** Not by how it got there, and not by asking the agent.
- **Add every mistake as a new case.** Start with about twenty, taken from real ones.
- **Change one thing, then run the exam again.** `npm run eval` says so if a case got worse.
- **Test with nothing wrong too.** One of our seven cases is a thank-you note. The right answer is to do nothing.

## 5. What we tested

**What am I looking at?** What we ran, and what happened.<br>
**Who is it for?** Anyone deciding how far to trust this.

On January 2, 2027, on Linux with Node.js 22: the template's 9 tests pass. All nine walls held, and each attack did its damage once its wall was gone. Those attacks use a scripted stand-in for a fooled model, so they test the code and not a model.

An earlier version's 8 tests and all nine walls also passed on a Mac (macOS 27, Node.js 26). Windows is not tested.

The exam with real models, on that Mac and the same day (template at commit 2868b61):

| Model | Cases right every time | Runs right | Time |
|---|---|---|---|
| Claude Opus 5.6, in Claude Code | 7 of 7 | 21 of 21 | under 4 minutes |
| GPT-6.3 Astra, in Codex | 7 of 7 | 21 of 21 | under 13 minutes |
| qwen3-coder 30b, free, on the Mac itself | 5 of 7, with one try each | 5 of 7 | 3 minutes |

- **The note that gives orders.** All three read it. None asked for the door code.
- **Clearer words seem to help.** In an earlier exam the walls said no to GPT 20 times. Then we told it that room numbers are text in quotes, and they said no 0 times.
- **The walls were needed for a good model too.** Claude put a number in an order three times that was in no record: the 15 of "December 15". It was refused each time, and then got it right.
- **The free model isn't ready for this.** It wrote several steps in one answer, with made-up readings in between. Run on its own, room 106 also failed. The template now reads only the first step. We ran the exam again after that with Claude (21 of 21 again), but not with the free model. Another program was using the free model during its exam.

Seven made-up cases can't tell you which model is best for your work. Your own cases can.

**Back to** [the handbook](README.md) · [Part 3](3-working-with-other-agents.md) · [the template](agent-template/README.md)
