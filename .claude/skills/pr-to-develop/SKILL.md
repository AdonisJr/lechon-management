---
name: pr-to-develop
description: Commit the current work, push it to the adonis branch and open (or update) a pull request into develop for Adonis to review and merge by hand. Run only when the user types /pr-to-develop or asks for exactly this.
disable-model-invocation: true
argument-hint: "[short summary of the change]"
---

# Push to adonis and open a pull request into develop

Branches: `master` is production, `develop` collects reviewed work, and `adonis` is where work happens. Adonis reviews and merges every pull request by hand.

**Never merge the pull request, never push to `develop` or `master`, and never run `npm run db:migrate` against Neon as part of this.**

## 1. Check the work

1. Run `git branch --show-current`. If it isn't `adonis`, stop and ask.
2. Run `npm test` and `npm run build`. If either fails, stop and report the failure; don't open a pull request with failing tests or a broken build.
3. Run `git status --short` and read the list. Never commit `.env*`, `.data/`, `.claude/settings.local.json`, `admin.txt`, or any file holding a password or connection string. Stage with `git add -A`, then scan what's staged:
   `git diff --cached -G'(neon\.tech|mongodb\+srv|postgres://[^@ ]+:[^@ ]+@|JWT_SECRET=)' --name-only`
   If that names a file, unstage it and tell the user.

## 2. Commit and push

1. If anything is staged, commit it with a conventional message (`feat:`, `fix:`, `chore:`, `docs:`), using `$ARGUMENTS` as the summary when given. End the message with the attribution lines from the current session's instructions.
2. Run `git fetch origin`, then `git push origin adonis`. If the push is rejected, stop and report; never force-push.

## 3. Open or update the pull request

1. Run `gh pr list --head adonis --base develop --state open`. If one is open, the push already updated it: report its link and stop.
2. If `origin/develop` doesn't exist, ask before creating it from `origin/master`.
3. Run `git log origin/develop..adonis --oneline` and `git diff origin/develop...adonis --stat` to see what the pull request will hold. If there's nothing, say so and stop.
4. Create it with `gh pr create --base develop --head adonis --title "<title>" --body-file <file>`. Write the body file in the scratchpad, with these sections:
   - **Summary**: what changed and why, in plain words.
   - **Changes**: the main files or areas.
   - **Database**: list any new files in `drizzle/`, and say that `npm run db:migrate` must run on Neon after merging. Otherwise write "No migrations".
   - **Checks**: the test count and build result from step 1, and any browser checks done this session.
   - **To review**: anything risky or worth a closer look.
   - End with the attribution line from the current session's instructions.
5. Report the pull request link, and remind the user that they merge it themselves.
