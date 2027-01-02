# Part 1: Your first change

From no GitHub account to a pull request. Nothing you do here can break the project: you work in your own copy, and nothing reaches ours until someone has read it.

[1. The words](#1-the-words) · [2. Help without code](#2-help-without-code) · [3. Set up](#3-set-up-once) · [4. Pick something small](#4-pick-something-small) · [5. Make the change](#5-make-the-change) · [6. Test it](#6-test-it) · [7. Send it](#7-send-it) · [8. What happens next](#8-what-happens-next) · [9. When it goes wrong](#9-when-it-goes-wrong)

## 1. The words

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

## 2. Help without code

These need a GitHub account and a browser, nothing else. They are worth as much as code.

- **Report what breaks.** [Open a bug report](https://github.com/bgorzelic/openplanrf/issues/new?template=bug_report.yml).
- **Try it where we haven't.** [What is tested, and what is not](../TESTED.md) lists browsers and devices nobody has tried. Try one and tell us, also when it works.
- **Send the facts for a real access point.** [Add a real access point](../../CONTRIBUTING.md#add-a-real-access-point).
- **Send survey readings.** [Share survey readings](../../CONTRIBUTING.md#share-survey-readings).

To fix a typo in a page, open the file on GitHub and press the pencil. GitHub makes the fork and the branch for you and walks you to a pull request.

**Before you post anything:** issues and pull requests are public for good. No customer floor plans, captures, survey files, addresses or network names.

## 3. Set up, once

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

Look at the [starter tasks](https://github.com/bgorzelic/openplanrf/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22). Each one names the file, says when it is done and says how to check it. Write "I'd like to take this" on the issue, so two people don't do the same work. You don't have to wait for an answer.

For anything bigger, open an issue first and say how you would do it. Ten minutes of talk can save you a weekend.

A good first change is one you can explain in a sentence. If you need the word "and", it may be two changes.

## 5. Make the change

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

Run the area you touched while you work, and everything once before you send it:

```sh
node regression/run.mjs importer
node regression/run.mjs
```

If a **pinned result** changed, the test prints the old and the new number. Those are numbers users will see change. If you didn't mean it, you found a bug in your change. If you did, [the suite's page](../../regression/README.md#pinned-results) says how to record the new ones, and your pull request has to say why.

## 7. Send it

```sh
git push -u origin fix-room-area-units
gh pr create --web
```

The second command opens the pull request page, filled in with our checklist. Say what changed and why, link the issue ("Fixes #12"), and add a before and after picture if it can be seen. Tick only what is true. "I didn't run the browser tests" is a fine thing to write. A box ticked without doing it is not.

Read the [contribution terms](../../CONTRIBUTING.md#contribution-terms) before you tick the last box. They let the project's owner also license your work under other terms, including commercial ones.

Not finished, but you want an opinion? Open it as a **draft** pull request.

## 8. What happens next

1. **The checks run.** On your first pull request a maintainer has to [allow them](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks) first, so they may sit still for a while.
2. **Someone reads it.** Comments are about the code, not about you. Being asked for changes is the normal case, for us too.
3. **You answer.** Commit to the same branch and push. The pull request updates itself. If you disagree, say so and give the reason.
4. **It goes in.** We work in a private repository and copy it to this one, so an accepted change is first tested there. Then your pull request is merged here. The commit carries your name.

Step 4 is on hold at the moment: [the contribution terms](../../CONTRIBUTING.md#contribution-terms) say why. Until that is settled we read, answer and review, but don't merge.

If your pull request is turned down, you will get the reason. It is usually the fit, not the quality, which is why bigger things start as an issue.

Afterwards, clean up and start the next one from a fresh `main`:

```sh
git switch main
git pull upstream main
git branch -D fix-room-area-units
```

## 9. When it goes wrong

Almost nothing is lost in Git once it is committed.

| What happened | What to do |
|---|---|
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

**Next:** [Part 2, from a workflow to a software factory](2-workflow-and-factory.md).
