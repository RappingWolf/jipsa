# Jipsa

**Your AI manages the work. You make the decisions.**

![Jipsa with a Work open: the left list of Works, conversations and documents, and the Task board](.github/screenshot.png)

Jipsa is a desktop app for Claude Code and Codex on macOS and Windows. It brings agile to working with AI: each job is a _Work_ with Stories and Tasks on a board, and the AI keeps that board up to date with the `jipsa` command while you make the decisions.

## Install

You need macOS 13 or later on Apple Silicon, or Windows 10 or 11 on x64. Claude Code or Codex CLI must be installed and logged in.

macOS:

```sh
curl -fsSL https://raw.githubusercontent.com/RappingWolf/jipsa/main/install.sh | sh
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/RappingWolf/jipsa/main/install.ps1 | iex
```

The install command checks the download against the Release's `SHA256SUMS`, installs Jipsa and opens it. On macOS it goes to `~/Applications`, and the previous version stays next to it for rollback. On Windows each build goes to its own folder under `%LOCALAPPDATA%\Programs\Jipsa\versions`, and the small `Jipsa.exe` in front of them opens the newest one; once the new build has started, older builds are removed. To update, press **Check for updates** in Settings › Getting started, or quit Jipsa and run the command again. Settings and `jipsa update` only queue a release newer than both the installed build and any waiting update. After you quit Jipsa, it reopens on the new build automatically. You can also reopen it yourself.

To start, press **＋ New work**, give it a title and a request, and start a conversation in it.

## What it does

- **Works**: one job's conversations, documents and notes together, ready to pick up again.
- **Boards**: Stories and Tasks as a board, a map or a list. In **Approvals**, expand one Work and click **Ask together** to draft a question about all its pending cards in a conversation for that Work. Review the text and press Enter to send it.
- **Step boards**: what the AI read, changed and ran while it answered, step by step.
- **Schedules**: due dates, reminders, and weekly and daily reports. Jipsa notifies you at 9 AM on the day and, by default, the day before; change the default under the bell, or set it on one card or note.
- **Deploys**: the changes and PRs that ship together, and the order the services ship in.
- **Sections**: a small list or progress bar under a Work that keeps itself up to date, like the builds of its PRs or how much QA has passed. Ask the AI for one (**Ask the AI for a section** in the Work's ⋯ menu); it writes a command, and Jipsa runs that command only after you check it and click **Turn on**. Click a row for details, click the name to fold, and × deletes it.
- **Macros**: instructions you use often, one button away. Ask the AI to add one and it does it with `jipsa macro add`. **Commands** in the macro window keep shell lines you run often (like `!git status`) as dark keys; a key puts the line in the conversation input and you press Enter.

## Good to know

- **Keeping the board is your AI's job and yours.** Jipsa does not force the AI to keep it current. If it slips, tell the AI, or press the **Re-enter the Jipsa guide** macro.
- **Jipsa keeps its data on your computer**, in `~/.jipsa` (`%USERPROFILE%\.jipsa` on Windows) and goes online only to download from GitHub Releases. A section you turned on runs its own command, which can go online too. Conversations go to Claude Code's and Codex's own services as usual.
- **Step boards are kept as plain files on your computer**, in `~/.jipsa/activity`: what you asked, the AI's answers, and the commands, files and results it touched, which can include secrets you pasted. They are kept for the period set in **Settings › Step board**; turn off **Record step boards live** there to stop recording.
- **The app is not signed.** The install commands clear the warning. If you download a zip by hand, macOS may need **Open Anyway** in System Settings, and Windows SmartScreen may ask first.
- **Claude Code deletes conversations untouched for 30 days**, and Jipsa can no longer search them. To keep them longer, raise `cleanupPeriodDays` in `~/.claude/settings.json`.
- **No WSL.** On Windows, install Claude Code or Codex on Windows itself.

## Build from source

Requires Node 22.12 or later.

```sh
npm install
npm run check         # types and package boundaries
npm test
npm run verify        # screen checks on throwaway data; the import check reads your work.db read-only (macOS only)
npm run build && npm start  # run from source, with data in ~/.jipsa-dev
npm run package       # app bundle in build/.electron-stage/
```

Send one change per pull request; `npm run check`, `npm run format:check` and `npm test` must pass, and `npm run verify` when the change touches a screen.
