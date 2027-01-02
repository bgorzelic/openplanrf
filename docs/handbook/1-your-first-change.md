# Part 1: Your first change

**What am I looking at?** A walk from no GitHub account to a change of yours in a real product.<br>
**Who is it for?** Anyone who has never sent a change to someone else's project. You don't need to know how to code for the first two sections, or for section 11.

Nothing you do here can break the project: you work in your own copy, and nothing reaches ours until someone has read it.

[1. The words](#1-the-words) · [2. Help without code](#2-help-without-code) · [3. Set up](#3-set-up-once) · [4. Pick something small](#4-pick-something-small) · [5. Make the change](#5-make-the-change) · [6. Test it](#6-test-it) · [7. Send it](#7-send-it) · [8. What happens next](#8-what-happens-next) · [9. When it goes wrong](#9-when-it-goes-wrong) · [10. Find a bug](#10-find-a-bug) · [11. Add your first access point](#11-add-your-first-access-point) · [12. After the first one](#12-after-the-first-one)

## 1. The words

**What am I looking at?** The twelve words people on GitHub use all day, and a map of where your change is at any moment.<br>
**Who is it for?** Anyone new to GitHub. If you can explain what a fork is, skip it.

Git keeps the history of a folder. GitHub is a website that holds such folders and the talk around them.

| Word | What it is |
|---|---|
| Repository, "repo" | The project folder with its whole history |
| Commit | One saved step, with a message saying why |
| Branch | A separate line of commits, so that unfinished work stays out of the way |
| `main` | The branch everyone starts from |
| Fork | Your own copy of the repo on GitHub |
| Clone | A copy on your computer |
| Push, pull | Send your commits to GitHub, fetch other people's |
| Issue | A report, a question or a task |
| Pull request, "PR" | "Here is my change, please look at it and take it in" |
| Review | Someone reads the change and comments on it |
| CI, "checks" | Tests that GitHub runs by itself on every pull request |
| Merge | The change becomes part of `main` |

The whole trip:

```mermaid
flowchart LR
  A[Our repo] -->|fork| B[Your copy on GitHub]
  B -->|clone| C[Your computer]
  C -->|branch, change, test, commit| C
  C -->|push| B
  B -->|pull request| D{Checks and review}
  D -->|changes asked for| C
  D -->|approved| A
```

### What is confusing, honestly

- **There are two of everything.** Two copies on GitHub (ours and yours), and a third on your computer. They only change when you tell them to.
- **Your change seems to disappear.** It is on a branch. Switch branches and your files change under you. Nothing is lost.
- **"Pull request" sounds backward.** You are asking us to pull your change in.
- **Silence isn't a no.** See [section 8](#8-what-happens-next) for how long to wait.

Want to play with it first? The guide on our site has a practice terminal. [Learn Git Branching](https://learngitbranching.js.org/) is a game about branches, and [First Contributions](https://github.com/firstcontributions/first-contributions) is a real repo made for a first pull request that doesn't matter.

## 2. Help without code

**What am I looking at?** Five ways to help with a browser and what you already know.<br>
**Who is it for?** Wi-Fi engineers, surveyors and testers who don't want to write code.

Each needs a GitHub account and a browser. They are worth as much as code. Some of them are worth more, because no program can do them for us.

| You can | You need | Start here |
|---|---|---|
| **Report what breaks** | A planner that did something wrong | [Bug report](https://github.com/bgorzelic/openplanrf/issues/new?template=bug_report.yml) |
| **Try it where we haven't** | 20 minutes and a device on [the untested list](../TESTED.md) | [The browser task](https://github.com/bgorzelic/openplanrf/issues/4). "It all worked" is a useful answer |
| **Send the facts for an access point** | Its datasheet or radio filing | [The form](https://github.com/bgorzelic/openplanrf/issues/new?template=vendor_profile.yml), or [section 11](#11-add-your-first-access-point) if you want to make the file |
| **Share survey readings** | Readings from a building you may share | [How, and what to remove first](../../CONTRIBUTING.md#share-survey-readings) |
| **Tell us this page lost you** | Nothing | [Say where](https://github.com/bgorzelic/openplanrf/issues/new?template=question.yml) |

To fix a typo in a page, open the file on GitHub and press the pencil. GitHub makes the fork and the branch for you and walks you to a pull request.

**Before you post anything:** issues and pull requests are public for good. No customer floor plans, captures, survey files, addresses or network names.

## 3. Set up, once

**What am I looking at?** A one-time setup of about half an hour. At the end the whole project runs and passes its tests on your computer.<br>
**Who is it for?** Anyone who will change code or add files. You don't need it for section 2.

1. Make an account at [github.com](https://github.com/signup) and turn on two-factor sign-in.
2. Install [Git](https://git-scm.com/downloads), [Node.js 22](https://nodejs.org/en/download) and [Python 3](https://www.python.org/downloads/). On Windows, use the **Git Bash** window that comes with Git for the commands below.
3. Install the [GitHub CLI](https://cli.github.com) and sign in. It saves you from setting up keys by hand.

   ```sh
   gh auth login
   ```

4. Tell Git who you are. Every commit carries this name and email, and in a public repo everyone can read them. To keep your address private, use the one GitHub gives you under Settings, Emails.

   ```sh
   git config --global user.name "Your Name"
   git config --global user.email "12345678+yourname@users.noreply.github.com"
   ```

5. Fork the repo and clone your fork, in one step:

   ```sh
   gh repo fork bgorzelic/openplanrf --clone
   cd openplanrf
   ```

   Your fork is now called `origin`, and ours is called `upstream`. `git remote -v` shows both.

6. Install what the code needs and check that everything passes **before** you change anything. Then a failure later is yours, and not something that was there already.

   ```sh
   for d in . engine explorer importer; do (cd "$d" && npm ci); done
   node regression/run.mjs
   ```

   That takes a few minutes. On a slow or busy computer put `CI=1` in front of the second command: it leaves room in the one test that measures speed.

Prefer buttons to commands? [GitHub Desktop](https://desktop.github.com) does the fork, clone, branch, commit and push. You still need Node.js and a terminal for the tests.

## 4. Pick something small

**What am I looking at?** How to choose a first task you will finish.<br>
**Who is it for?** Anyone with the setup done and no idea where to start.

Look at the [starter tasks](https://github.com/bgorzelic/openplanrf/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22). Each one names the file, says when it is done and says how to check it. Write "I'd like to take this" on the issue, so two people don't do the same work. You don't have to wait for an answer.

For anything bigger, open an issue first and say how you would do it. Ten minutes of talk can save you a weekend.

A good first change is one you can explain in a sentence. If you need the word "and", it may be two changes.

## 5. Make the change

**What am I looking at?** One real change from start to end: see the problem, write the test, fix it, save it.<br>
**Who is it for?** Anyone making their first code change. If you use Git every day, read the test and skip the rest.

Start from the newest `main`, on a new branch:

```sh
git switch main
git pull upstream main
git switch -c fix-room-area-units
```

Run the planner while you work:

```sh
cd explorer
python3 spec.py                                      # makes the demo campus, once
node build.mjs model.json openplan-explorer.html     # again after each change
node serve.mjs                                       # http://localhost:4173
```

[The reference](code.md) says which folder does what.

Then, in small steps:

1. **See the problem yourself.** If you can't make it happen, you can't know you fixed it.
2. **Write a test that fails because of it.** Run it and watch it fail.
3. **Change the code until the test passes.** Change nothing else. Leave the tidying you are tempted to do for another pull request.

### What that looks like

The task: with the scale set in feet, the importer still shows room areas in m². The test comes first, in `importer/tests/units.test.mjs`. 20 m² is 215.3 ft², which you can check with a calculator.

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaText } from '../src/units.mjs';

test('20 m² reads 215.3 ft² when the scale is in feet', () => {
  assert.equal(areaText(20, 'm'), '20.0 m²');
  assert.equal(areaText(20, 'ft'), '215.3 ft²');
});
```

A first try that only changes the label looks finished on the screen. The test says otherwise:

```text
not ok 1 - 20 m² reads 215.3 ft² when the scale is in feet
    + actual - expected

    + '20.0 ft²'
    - '215.3 ft²'
```

Read it as: I got the line with the plus, I wanted the line with the minus. The number was never converted. That is the kind of mistake you only see if something checks it. This one is a [real open task](https://github.com/bgorzelic/openplanrf/issues/5), so the fix is left to you.

### Look, then save

Look at what you changed, line by line. This one habit catches more mistakes than any tool:

```sh
git diff
```

Save the step. Name the files instead of adding everything, so nothing slips in by accident:

```sh
git add importer/src/app.js importer/tests/units.test.mjs
git commit -m "Show room areas in square feet when the scale is in feet"
```

Write the message as what the change does. If the reason isn't obvious, leave an empty line and say why.

## 6. Test it

**What am I looking at?** The two commands that tell you whether you broke something.<br>
**Who is it for?** Everyone who changed a file.

Run the area you touched while you work, and everything once before you send it:

```sh
node regression/run.mjs importer
node regression/run.mjs
```

If a **pinned result** changed, the test prints the old and the new number. Those are numbers users will see change. If you didn't mean it, you found a bug in your change. If you did, [the suite's page](../../regression/README.md#pinned-results) says how to record the new ones, and your pull request has to say why.

## 7. Send it

**What am I looking at?** How your change gets from your computer to us.<br>
**Who is it for?** Anyone with a tested change on a branch.

```sh
git push -u origin fix-room-area-units
gh pr create --web
```

The second command opens the pull request page, filled in with our checklist. Say what changed and why, link the issue ("Fixes #12"), and add a before and after picture if it can be seen. Use one of the built-in buildings for the picture, never a customer's. Tick only what is true. "I didn't run the browser tests" is a fine thing to write. A box ticked without doing it is not.

On your first pull request, read the [contributor agreement](../../CLA.md) and post the sentence from its point 11 as a comment. You keep your copyright. The project's owner may also license your work under other terms, including commercial ones.

Not finished, but you want an opinion? Open it as a **draft** pull request.

## 8. What happens next

**What am I looking at?** What we do with your pull request, how long it takes and who decides.<br>
**Who is it for?** Anyone who has sent one, or wants to know what they are getting into first.

1. **The checks run.** On your first pull request a maintainer has to [allow them](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks) first, so they may sit still for a while.
2. **Someone reads it.** We aim to answer within two days, even if the answer is only "seen, I'll read it this week". If a week goes by, write on the pull request again. That is help, not nagging. Comments are about the code, not about you. Being asked for changes is the normal case, for us too.
3. **You answer.** Commit to the same branch and push. The pull request updates itself. If you disagree, say so and give the reason.
4. **It goes in.** We work in a private repository and copy it to this one, so an accepted change is first tested there. Then your pull request is merged here. The commit carries your name.

**Who decides:** the maintainer, [@bgorzelic](https://github.com/bgorzelic). It is one person, with agents doing much of the legwork, so small pull requests move faster than big ones. The list of tasks is [GitHub issues](https://github.com/bgorzelic/openplanrf/issues). We keep our own notes elsewhere, and you never need them.

If your pull request is turned down, you will get the reason. It is usually the fit, not the quality, which is why bigger things start as an issue.

Afterwards, clean up and start the next one from a fresh `main`:

```sh
git switch main
git pull upstream main
git branch -D fix-room-area-units
```

## 9. When it goes wrong

**What am I looking at?** What people get stuck on most, and the way out of each.<br>
**Who is it for?** You, on the day it happens. Don't read it through.

Almost nothing is lost in Git once it is committed.

| What happened | What to do |
|---|---|
| `npm ci` fails | Look at `node --version`: it has to be 22 or newer. Delete the `node_modules` folder in the place that failed and run it again |
| `python3` isn't found | On Windows it is often called `python` or `py`. Any Python 3 will do |
| The tests fail before I changed anything | Run them again with `CI=1` in front. If they still fail, it is ours: [tell us](https://github.com/bgorzelic/openplanrf/issues/new?template=bug_report.yml), with the first error |
| `localhost:4173` shows nothing | Build the planner first, then `node serve.mjs`, and leave that window open |
| I changed files on `main` and haven't committed | `git switch -c my-change` takes the changes along to a new branch |
| I want to throw away my edits to one file | `git restore path/to/file`. This can't be undone |
| My last commit message is wrong, and I haven't pushed | `git commit --amend` |
| I committed the wrong thing, and I haven't pushed | `git reset --soft HEAD~1` takes the commit back and keeps the edits |
| My branch is behind `main` | `git fetch upstream`, then `git merge upstream/main` |
| "CONFLICT" | Two people changed the same lines. Open the file, keep the right lines between `<<<<<<<` and `>>>>>>>`, delete the markers, `git add` the file, `git commit`. To back out: `git merge --abort` |
| Checks fail on GitHub and pass here | Open the failed check and read the first error, not the last. Often a file wasn't added: look at `git status` |
| I lost a commit | `git reflog` lists where you have been. `git switch -c rescue <number>` brings it back |
| I pushed a password or key | Cancel it where it was issued, now. Deleting the commit is not enough: others may already have it |
| I pushed a customer's plan | Delete the branch and your fork, then [tell us privately](https://github.com/bgorzelic/openplanrf/security/advisories/new) |

GitHub's own pages go further: [forks](https://docs.github.com/en/pull-requests/how-tos/work-with-forks), [pull requests](https://docs.github.com/en/pull-requests/get-started), [keeping a fork up to date](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/syncing-a-fork).

## 10. Find a bug

**What am I looking at?** How to stop guessing and see what the code does, in the browser and in a test.<br>
**Who is it for?** Anyone whose change doesn't do what they expected.

### In the browser

The normal build is squeezed into lines nobody can read. Make a readable one:

```sh
cd explorer
node build.mjs model.json openplan-explorer.html --debug
node serve.mjs                                       # http://localhost:4173
```

Open the browser's developer tools (F12, or Option-Command-I on a Mac).

1. **Console.** Read the first red line, not the last. The name on its right is the file and line in our source. Click it.
2. **Sources** (called Debugger in Firefox). Open a file by name with Ctrl-P, or Command-P, and click a line number. The page stops there the next time it runs that line, and you can see what every value is.
3. Can't find the place? Write `debugger;` in the code, build again, and it stops there by itself. Take it out before you commit.

For the importer it is `cd importer && node build.mjs --debug`, then open `plan-import.html`.

### In a test

Run only the test you care about, by a few words of its name:

```sh
node --test --test-name-pattern="peak gain" explorer/tests/ap-models.test.mjs
```

To stop inside it, start it with `--inspect-brk`, open `chrome://inspect` in Chrome and press **inspect**:

```sh
node --inspect-brk explorer/tests/ap-models.test.mjs
```

### When the number is wrong

Nothing crashes and the planner shows 54 where you expect 61. Walk from the screen inward: what the page shows, then what the function gave it, then what went into that function. Do the sum by hand at each step. The first place where your number and the code's number differ is the bug, or you found out that yours was wrong.

### When it used to work

Git can find the change that broke it. Give it one version where it worked and one test that shows the problem:

```sh
git bisect start
git bisect bad
git bisect good v0.3.0
git bisect run node --test importer/tests/units.test.mjs
git bisect reset
```

It jumps back and forth, runs the test each time and names the first bad commit. In this repo one commit can hold several days of our work, so it may only narrow it down.

## 11. Add your first access point

**What am I looking at?** A real contribution in about an hour. The planner gets a model it didn't have, with your name on the commit.<br>
**Who is it for?** People who know access points and can read a datasheet. You need the [setup](#3-set-up-once), and no JavaScript beyond two lines you copy.

Only want to send the facts? [Fill in the form](https://github.com/bgorzelic/openplanrf/issues/new?template=vendor_profile.yml) and we make the file.

1. **Pick a model** that isn't in [the list](../../engine/profiles). It has to be an indoor one with a published peak antenna gain for 2.4, 5 and 6 GHz. Say on [the task](https://github.com/bgorzelic/openplanrf/issues/8) which one you are taking.
2. **Find two documents:** the maker's datasheet, and the radio filing. In the US, look up the FCC ID from the label. Antenna gain is often only in the filing.
3. **Make an empty record.** Don't copy another model's file: a figure you forget to change looks as real as the rest.

   ```sh
   node engine/tools/new-profile.mjs "Maker" "Model"
   ```

4. **List your documents** under `sources`, with the link and the date you read them. `checkedBy` is `eye`, because you read it yourself.

   ```json
   { "id": "ds", "title": "Model datasheet", "url": "https://...", "accessed": "2027-01-02", "checkedBy": "eye" }
   ```

5. **Fill in what you read,** each figure with its source and the exact words it came from. From a table, give the place with `where` instead of `quote`.

   ```json
   "antennaGainDbi": { "value": 5.3, "source": "ds", "quote": "Peak antenna gain 5 GHz: 5.3 dBi" }
   ```

   Leave the rest `null`, and say in `note` why. A gap is honest. A guess is a wrong plan in somebody's building. [SCHEMA.md](../../engine/profiles/SCHEMA.md) explains every field.
6. **Put it in the planner's list.** Two lines in `explorer/src/ap-models.js`: an `import` like the ones above it, and its name in `PROFILES`.
7. **Check it.**

   ```sh
   node --test explorer/tests/ap-models.test.mjs
   ```

   It fails if a figure has no source, if a number isn't in its own quote, or if a peak gain is missing. It can't tell whether the quote is really in the document. That is on you, and on whoever reviews it.
8. **See it.** Build the planner, select an access point and pick your model. The panel shows your figures, and the coverage moves with the gain.
9. **[Send it](#7-send-it).** Attach the documents if they are public, or the links if not.

If an AI read the datasheet for you, open the document and find every number yourself. They invent figures that look right.

## 12. After the first one

**What am I looking at?** How a first change turns into a say in the project.<br>
**Who is it for?** Anyone who sent one change and is wondering whether to stay.

There is no ladder with titles. It is a small project with one maintainer, and it grows by people taking care of a piece of it.

1. **Do a second one.** It takes half the time of the first.
2. **Become the person for something.** If you added three access points from one maker, we ask you when that maker's models change. If you tested on Android, you are who we ask about Android.
3. **Review.** Read someone else's pull request and say what you would ask. You don't need permission, and it is the fastest way to learn the code.
4. **Shape what comes next.** [The roadmap](../../ROADMAP.md) is open. Pick something on it, open an issue and say how you would do it.
5. **Get the keys.** Nobody but the maintainer can merge yet. When someone has done good work and good reviews for a while, that is the next thing to change.

**Credit.** A merged change carries your name for good. Facts, readings and test reports aren't commits, so we name the people behind them in [the release notes](../../CHANGELOG.md), unless you would rather not be named.

**Next:** [Part 2, from a workflow to a software factory](2-workflow-and-factory.md).
