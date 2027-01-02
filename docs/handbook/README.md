# Developer handbook

**What am I looking at?** How to help build OpenplanRF, a free and open source Wi-Fi planner, and how to build software well while you do it.<br>
**Who is it for?** People who know Wi-Fi and have never used GitHub, as much as people who write code every day.

## Start where you are

| You are | Start here | You need |
|---|---|---|
| A Wi-Fi engineer who doesn't code | [Help without code](1-your-first-change.md#2-help-without-code), then [your first access point](1-your-first-change.md#11-add-your-first-access-point) | A GitHub account |
| New to GitHub, and want to learn it | [Part 1](1-your-first-change.md), from the top | An evening |
| A developer | [The code](code.md), then a [starter task](https://github.com/bgorzelic/openplanrf/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) | Git and Node.js 22 |
| Not in software, and unsure about all this AI | [If AI worries you](2-workflow-and-factory.md#12-if-ai-worries-you) | Five minutes |
| Typing questions into AI and getting only advice back | [Hand over a job](4-build-an-agent.md#1-hand-over-a-job) | Five minutes |
| Building your own thing with AI | [Part 2](2-workflow-and-factory.md), then [part 3](3-working-with-other-agents.md) and its template | A project that keeps breaking |

## What is in it

| | Read it when | You end up with |
|---|---|---|
| [Part 1: Your first change](1-your-first-change.md) | You have never used GitHub, or never sent a change to someone else's project | Your own copy of the code, a tested change, and a pull request |
| [Part 2: From a workflow to a software factory](2-workflow-and-factory.md) | You can make a change and want to make the next fifty without dropping quality | A way of working you can repeat, set up on free GitHub, Linear, Slack and Notion accounts, and a small program that runs it with coding agents |
| [Part 3: Working with other agents](3-working-with-other-agents.md) | You use one coding agent and want several to share the work | The whole factory explained through one real job, and [a template to copy](factory-template/README.md) |
| [Part 4: Hand over a job, and build an agent](4-build-an-agent.md) | You type questions into AI and want finished work, or you want to build your first agent | A job you can hand over today, and [a small working agent to copy](agent-template/README.md) |
| [Reference: the code](code.md) | You are about to change something and want to know where it lives and how it is tested | The right file, the right test and the right command |

Part 2 first compares two ways of using an agent: let it handle everything, or put it inside a production release. Then it shows every step twice: how a person does it by hand, and how a factory does the same step. That is on purpose. You can only automate work you can already do and judge yourself.

## Before you start

- **Be decent.** [The code of conduct](../../CODE_OF_CONDUCT.md) is short.
- **Found a security problem?** [Report it privately](https://github.com/bgorzelic/openplanrf/security/advisories/new), not in an issue.
- **License:** the [AGPL, version 3](../../LICENSE). Code you send comes with [an agreement](../../CLA.md): you keep your copyright, and what you gave stays open source.
- **What we turn down:** figures without a source, customer plans and captures, big changes nobody discussed first, and machine-made pull requests their author can't explain.

**Stuck?** [Ask a question](https://github.com/bgorzelic/openplanrf/issues/new?template=question.yml). Say what you ran and paste what it printed. If this handbook sent you wrong, that is a bug in the handbook: tell us, or fix it as your first change.
