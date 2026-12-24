import {
  cliName,
  dailyMarkers,
  dailyWidths,
  english,
  updateReady,
  imageFormats,
  imageMaxBytes,
  noteColors,
  promptMaxLength,
  reportBoardMaxColumns,
  reportCalendarWeekLines,
  reportCellRules,
  reportCells,
  reportListMaxColumns,
} from "./shared";
import {
  sectionDetailLines,
  sectionMinutesDefault,
  sectionMinutesMax,
  sectionMinutesMin,
  sectionRowsMax,
  sectionSeconds,
  sectionSideMax,
  sectionStates,
  sectionTextMax,
} from "./sections";
export const guideMarker = "[Jipsa Work guide]";
const legacyGuideMarker = "1. Several conversations handle one Work";
export const withoutGuide = (text: string) =>
  text
    .split("\n\n" + guideMarker + "\n")[0]
    .split("\n\n" + legacyGuideMarker)[0];

export const looseDocumentsMax = 5;
type Option = {
  value: string;
  help: string;
  repeat?: true;
  pair?: true;
  required?: true;
};
type Command = {
  words: string[];
  workless?: true;
  about?: string;
  args: string[];
  options: Record<string, Option>;
  oneOf?: string[];
};
const text = { value: "TEXT" };
const macroInstruction = {
  ...text,
  help: `What the AI should do when the macro is pressed, written to the AI (up to ${promptMaxLength.toLocaleString("en-US")} characters)`,
};
const sectionCommand = {
  ...text,
  help: `A command that only reads and prints one JSON object. Shell: /bin/sh, or PowerShell on Windows; run in the current folder, at most ${sectionSeconds} seconds, without asking for input. Print a list {"rows":[{"text":"Fix refund wording","side":"Build failed","state":"bad","detail":"2 tests failed\\nReviewer: Kim","link":"https://…","say":"Fix this build failure"}]} or a progress bar {"done":7,"total":12,"label":"passed"}. In a row only text is required: text up to ${sectionTextMax} characters, side a short status up to ${sectionSideMax}, state ${sectionStates.join("|")}, detail up to ${sectionDetailLines} lines shown when the row is clicked, link https or jipsa://, say a sentence the person can put into a conversation. Up to ${sectionRowsMax} rows; there are no other fields or columns. Never put passwords or tokens in it: the person sees the command`,
};
const sectionEvery = {
  value: "MINUTES",
  help: `How often it runs again (${sectionMinutesMin} to ${sectionMinutesMax}, default ${sectionMinutesDefault})`,
};
const number = { value: "N" };
const task = { value: "N|none" };
const status = { value: "backlog|todo|doing", help: "Starting status" };
const type = {
  value: "general|dev|qa|review",
  help: "Kind: general=General, dev=Development, qa=QA, review=Review (a card for looking at someone else's PR; that PR shows separately under reviews in PR status. When you approve, only write --pr-state URL approved, and close the card only when the person tells you to)",
};
const yes = { value: "yes" };
const result = { value: "K TEXT", pair: true, repeat: true } as const;
const resultArguments = {
  "--met": {
    ...result,
    help: "How acceptance criteria line K (from 1) was checked, and the result",
  },
  "--unchecked": {
    ...result,
    help: "Why acceptance criteria line K is not checked yet",
  },
  "--differs": {
    ...result,
    help: "What turned out different from acceptance criteria line K",
  },
  "--decide": {
    ...result,
    help: "Why acceptance criteria line K needs the person's judgment",
  },
};
export const resultOptions = Object.keys(resultArguments);
const answered = "who answered, when and what";
export const confirmedValue = `"${answered}"`;
const criteria = {
  ...text,
  repeat: true,
  help: "One acceptance criteria line; repeat to collect one line each",
} as const;
const why = { ...text, help: "What it is and why it is done" };
const reportListOptions = {
  "--column": {
    value: "NAME:KIND",
    repeat: true,
    help: `One column, 1 to ${reportListMaxColumns} in the order written. The first column takes all the remaining width, so put the longest text (to-do, title) in the first column and numbers, keys and times in later columns. Kinds: ${reportCells.map((kind) => kind + "=" + reportCellRules[kind].help).join(", ")}`,
  },
  "--row": {
    ...text,
    repeat: true,
    help: 'One row: values in column order separated by |. Leave empty cells empty (e.g. "payment-api #418|warn:awaiting review|today")',
  },
} as const;
const dailyLook = {
  "--title": { ...text, help: "Short title shown at the top of the post-it" },
  "--color": {
    value: noteColors.join("|"),
    help: `Color. Give post-its of different kinds different colors and post-its of the same kind the same color (if all are one color they cannot be told apart). Without it, the color used before; the first time, ${noteColors[0]}`,
  },
  "--marker": {
    value: dailyMarkers.join("|"),
    help: "Choose a marker color for the title independently of the paper. Use auto to follow the paper color. Omit to keep the previous choice. New post-its start on auto.",
  },
  "--width": {
    value: dailyWidths.join("|"),
    help: "Width: narrow=1/4 of a row (a single number), normal=half, wide=a full row (lists or boards with three or more columns or long text). Two normal post-its written one after another sit side by side in one row. Without it, the width the person set; the first time, normal",
  },
  "--after": {
    value: "ID",
    help: "Place right after that post-it. Without it, where it was before; the first time, at the end",
  },
  "--first": { ...yes, help: "Place at the very front" },
} as const;
export const commands = {
  guide: {
    words: ["guide"],
    about:
      "Shows the core rules and the command group overview again. Read it again when you moved to another Work or cannot remember the rules.",
    args: [],
    options: {},
  },
  update: {
    words: ["update"],
    workless: true,
    about: `Use when the person asks to update Jipsa. It downloads and prepares the latest version and keeps the previous version. If it is already the latest, it says so. After a successful download, tell the person in their language: ${english(updateReady)} Do not quit Jipsa yourself or kill the Jipsa process. That would end every running conversation.`,
    args: [],
    options: {},
  },
  daily: {
    words: ["daily"],
    workless: true,
    about:
      "Reads the daily report. The daily report belongs to no Work; it is one post-it board for all of Jipsa, and the person sees it in 'Daily report' on the left and in the side panel. Each post-it shows its ID, kind and content. In a list post-it, done maps each row number the person checked off to when (seconds since 1970).",
    args: [],
    options: {},
  },
  dailyNew: {
    words: ["daily", "new"],
    workless: true,
    about:
      "Starts today's report anew. Takes down every post-it on the board and records the AI that wrote it and the time. Writing again with an ID from previous in the result keeps the position and width the person set, so use the same ID for the same content. To fix only part, rewrite only that post-it, without new.",
    args: [],
    options: {},
  },
  dailyNote: {
    words: ["daily", "note"],
    workless: true,
    about:
      "Simple post-it: a one-line summary, a single number (--big), a word of caution. Writing the same ID again changes the content.",
    args: ["ID"],
    options: {
      "--text": {
        ...text,
        help: "Body. Addresses (http, jipsa://) become links",
      },
      "--big": { ...text, help: "Number or one word shown large (e.g. 3)" },
      ...dailyLook,
    },
    oneOf: ["--text", "--big"],
  },
  dailyList: {
    words: ["daily", "list"],
    workless: true,
    about:
      "List post-it: set the columns and fill the rows (PRs, to-dos, collected results, etc. Today's events with a set time go in daily times, events by date in daily calendar). Writing the same ID again replaces the columns and rows entirely; to fix only rows use daily row, to change only position, paper color, title marker or width use daily move, and to take it down use daily remove. For lists whose order means something, like today's to-dos, write the most important rows first. When you need a value from the person for each row (hours, an answer, a note), add an input column instead of asking in the conversation, then read what they typed with daily.",
    args: ["ID"],
    options: {
      ...reportListOptions,
      "--show": {
        ...number,
        help: "Number of rows shown at first when there are many. The rest expand with 'More'",
      },
      "--doc": {
        value: "DOC_ID",
        help: `Jipsa document holding the full details (the ID from ${cliName} save). A line leading to that document appears under the post-it`,
      },
      ...dailyLook,
    },
  },
  dailyBoard: {
    words: ["daily", "board"],
    workless: true,
    about:
      "Board post-it: set the columns and put in Jipsa cards (--card) or text (--item). Jipsa reads each card's title, due date and Work name from the card and draws them. Writing the same ID again replaces it entirely.",
    args: ["ID"],
    options: {
      "--column": {
        ...text,
        repeat: true,
        help: `Column name, 1 to ${reportBoardMaxColumns} in the order written (e.g. To do, In progress, Review)`,
      },
      "--card": {
        value: "COLUMN CARD",
        pair: true,
        repeat: true,
        help: 'Jipsa card to put in that column: a number (12) for a card of this Work, "Work name#12" for a card of another Work',
      },
      "--item": {
        value: "COLUMN TEXT",
        pair: true,
        repeat: true,
        help: "One line of text to put in that column (anything that is not a Jipsa card: Jira issues, people's names, etc.)",
      },
      ...dailyLook,
    },
  },
  dailyTimes: {
    words: ["daily", "times"],
    workless: true,
    about:
      "Timetable post-it: draws today's things with a set time (meetings, deploys, appointments) as blocks on a time axis. Past events are dimmed, the current one is brightest, and a 'now' mark sits at the current time. Write to-dos without a time in daily list. Writing the same ID again replaces it entirely.",
    args: ["ID"],
    options: {
      "--slot": {
        ...text,
        repeat: true,
        help: 'One event: 24-hour HH:MM-HH:MM, then | and the content (e.g. "16:00-17:00|Partner meeting"). Write events whose times overlap together in one --slot',
      },
      ...dailyLook,
    },
  },
  dailyCalendar: {
    words: ["daily", "calendar"],
    workless: true,
    about: `Calendar post-it: draws a month of events with set dates (due dates, deploys, vacations, multi-day events) on a calendar. Today is a black circle, past days are dimmed, and multi-day events become bands across the dates. Written wide, the text shows in the date cells; narrower, it shows as colored dots and lines with a list below. Up to ${reportCalendarWeekLines} lines show per week, and the person clicks +N to expand the rest. Write today's things with a set time in daily times. Writing the same ID again replaces it entirely.`,
    args: ["ID"],
    options: {
      "--day": {
        ...text,
        repeat: true,
        help: `One event: YYYY-MM-DD, then | and the content (e.g. "2026-12-10|Partner meeting"). Several days as start~end (e.g. "2026-12-15~2026-12-17|Team workshop"). For a date that must be kept, put ! before the content to highlight it with a colored background and bold text (e.g. "2026-12-10|!Contract deadline"). Tell events of different kinds apart by adding |color at the end (${noteColors.join("|")}, e.g. "2026-12-24~2026-12-29|Deploy freeze|pink")`,
      },
      "--month": {
        value: "YYYY-MM",
        help: "Month to draw. Without it, the month of the first --day. Events running outside the month are drawn only on that month's days",
      },
      ...dailyLook,
    },
  },
  dailyRow: {
    words: ["daily", "row"],
    workless: true,
    about: `Fixes only the rows of a list post-it. Rows are counted from 1 in the order ${cliName} daily shows them.`,
    args: ["ID"],
    options: {
      "--add": {
        ...text,
        repeat: true,
        help: "Row to add at the bottom (values separated by |)",
      },
      "--set": {
        value: "N TEXT",
        pair: true,
        repeat: true,
        help: "Replace row N with this row",
      },
      "--remove": { ...number, repeat: true, help: "Remove row N" },
    },
    oneOf: ["--add", "--set", "--remove"],
  },
  dailyMove: {
    words: ["daily", "move"],
    workless: true,
    about:
      "Changes only a post-it's position, width, paper color or title marker. Use it when the person says things like 'put the schedule next to the PRs' or 'make it wide'. Do not change a position the person set by dragging unless the person says so.",
    args: ["ID"],
    options: {
      "--after": dailyLook["--after"],
      "--first": dailyLook["--first"],
      "--width": dailyLook["--width"],
      "--color": dailyLook["--color"],
      "--marker": dailyLook["--marker"],
    },
    oneOf: ["--after", "--first", "--width", "--color", "--marker"],
  },
  dailyPicture: {
    words: ["daily", "picture"],
    workless: true,
    about:
      "Saves how the daily report looks on the person's screen as an image file (PNG). Open the path in the result, see for yourself whether color, width and line length read at a glance, and fix post-its that look off. The Jipsa app must be running.",
    args: [],
    options: {},
  },
  dailyRemove: {
    words: ["daily", "remove"],
    workless: true,
    about: "Takes one post-it down from the report.",
    args: ["ID"],
    options: {},
  },
  notify: {
    words: ["notify"],
    workless: true,
    about:
      "Leaves a one-line result in Jipsa notifications; the person clicks it to come to this conversation. Send it without being asked when you finish a job of many steps, such as going through several cards or documents, or one you waited on, such as a build, tests or CI, because the person may have stepped away. Do not send it for a short answer.",
    args: ["TEXT"],
    options: {},
  },
  work: {
    words: ["work"],
    about:
      "Reads this Work's request, background and reference list, and the conversations that moved from this Work to other Works (moved). When you start or resume a conversation, read it together with board and continue what earlier conversations did.",
    args: [],
    options: {},
  },
  workNew: {
    words: ["work", "new"],
    workless: true,
    about:
      "Creates a new Work when the person asks to do something other than the current Work as a new Work. Do not create one for work that belongs to the current Work. Used in a conversation without a Work, this conversation joins the new Work; a conversation already in a Work is not moved.",
    args: ["TITLE"],
    options: { "--brief": { ...why, required: true } },
  },
  workList: {
    words: ["work", "list"],
    workless: true,
    about:
      "Shows the name, ID and status of active Works. Find here the exact name of a Work to hand over or move to.",
    args: [],
    options: { "--all": { value: "", help: "Include paused and done Works" } },
  },
  workRename: {
    words: ["work", "rename"],
    about: "Renames the Work.",
    args: ["TITLE"],
    options: {},
  },
  workBrief: {
    words: ["work", "brief"],
    about:
      "When the request changes, updates the Work description (what it is and why it is done).",
    args: ["TEXT"],
    options: {},
  },
  workStatus: {
    words: ["work", "status"],
    about:
      "Sets the Work to active, paused or done. When every acceptance criterion of the goal is checked and no Task is open, set it to done and tell the person. Use paused only when the person asks to stop.",
    args: ["active|paused|done"],
    options: {},
  },
  list: {
    words: ["list"],
    about:
      "Shows document ID, name, kind, version, folder, purpose and status (no body). Before making a new document, check here whether a document with an overlapping purpose exists.",
    args: [],
    options: {},
  },
  status: {
    words: ["status"],
    about:
      "Reads a version's status and revision (0 if there is no record). Read it before recording a status.",
    args: ["DOCUMENT_ID", "[VERSION]"],
    options: {},
  },
  record: {
    words: ["status"],
    about:
      "Records a version's status with the revision you read. States: draft=Draft, review=Needs review, ready=Document complete, adopted=Adopted, superseded=Superseded, obsolete=Obsolete. When you change to adopted or change an adopted version, write the answer you got from the person in --confirmed; for ready/superseded/obsolete, write the evidence (for superseded, the ID of the document that replaces it).",
    args: ["DOCUMENT_ID", "VERSION", "STATE"],
    options: {
      "--reason": {
        ...text,
        required: true,
        help: "Evidence for recording this status",
      },
      "--revision": {
        ...number,
        required: true,
        help: "Status revision read with status DOCUMENT_ID, 0 if there is no record",
      },
      "--confirmed": {
        ...text,
        help: `The answer you asked the person for when adopting or changing an adopted version (${answered})`,
      },
    },
  },
  read: {
    words: ["read"],
    about:
      "Reads the original and also takes the latest version out to working_copy. If there are several of the same kind, put DOCUMENT_ID in place of KIND. You can also read another Work's document by DOCUMENT_ID (the end of a jipsa://doc/ link); then you only read it.",
    args: ["KIND", "[VERSION]"],
    options: {},
  },
  save: {
    words: ["save"],
    about:
      "Registers a document. The same kind and the same file name make a new version. Write the file outside the repository (git working tree) and add --purpose and --folder to a new document; after that, edit the working_copy from the result and save again, and save a renamed file onto the document with --document. On CONFLICT, read the latest version with read, merge, and save again. Saving a document or recording its status is not approval; only the person adopts it.",
    args: ["KIND", "FILE"],
    options: {
      "--purpose": {
        ...text,
        help: "One line on the purpose the new document answers",
      },
      "--folder": {
        ...text,
        help: "Name of the folder on the screen to put the document in (use a folder from list first; if none fits, a new one by topic)",
      },
      "--document": {
        value: "DOCUMENT_ID",
        help: "ID of the existing document to update with a new version",
      },
      "--basis": {
        value: "KIND:VERSION",
        repeat: true,
        help: "Kind and version of the document used as the basis, e.g. spec:2",
      },
    },
  },
  diff: {
    words: ["diff"],
    about:
      "Shows the difference between two versions. With no version, compares the previous version with the latest; with one, that version with the latest.",
    args: ["DOCUMENT_ID", "[VERSION]", "[VERSION]"],
    options: {},
  },
  purpose: {
    words: ["purpose"],
    about:
      "Writes the one-line purpose the document answers. Before a new document, check the purposes in list and, if one overlaps, update that document. If several already overlap, keep one, record the rest as superseded, and tell the person.",
    args: ["DOCUMENT_ID", "TEXT"],
    options: {},
  },
  notes: {
    words: ["notes"],
    about:
      "Reads the notes the person left on a document (line position, quote, whether sent, whether resolved, the recorded response) and their IDs. When the person sends document notes, read them, respond, and record it with note reply.",
    args: ["DOCUMENT_ID", "[VERSION]"],
    options: {},
  },
  noteReply: {
    words: ["note", "reply"],
    about:
      "Records how you responded to each document note the person sent. Write in one line what you fixed, what you answered, or why you did not act on it; writing again replaces it. The response shows under the note, and the person closes it as resolved.",
    args: ["NOTE_ID", "TEXT"],
    options: {},
  },
  noteAdd: {
    words: ["note", "add"],
    about:
      "Adds a note to a line of the document's latest version or to the whole document. Use it to leave in the document something the person should look at and decide.",
    args: ["DOCUMENT_ID", "TEXT"],
    options: {
      "--line": {
        value: "K",
        help: "Line number of the original to note (from 1); without it, the whole document",
      },
    },
  },
  folder: {
    words: ["folder"],
    about: `Moves a document to a folder on the screen ("" takes it out of its folder). Put registered documents in a fitting folder, and when more than ${looseDocumentsMax} documents have no folder, make folders by topic.`,
    args: ["DOCUMENT_ID", "NAME"],
    options: {},
  },
  favorite: {
    words: ["favorite"],
    about:
      "Stars a document (on) or takes its star off (off), the same as the star beside it on the screen. Starred documents gather under the person's favorites.",
    args: ["DOCUMENT_ID", "ON_OFF"],
    options: {},
  },
  related: {
    words: ["related"],
    about:
      "Attaches related documents or links that must be read together with the document. Attached items show in 'Related documents' at the top of the document and come out as refs in read results. Check refs too when you read a document.",
    args: ["DOCUMENT_ID"],
    options: {
      "--doc": {
        value: "DOCUMENT_ID",
        repeat: true,
        help: "Work document ID to attach as a related document (documents of other Works work too)",
      },
      "--link": {
        value: "URL TITLE",
        pair: true,
        repeat: true,
        help: "Related link (http(s), jipsa://) and its description",
      },
      "--remove": {
        value: "K",
        repeat: true,
        help: "Position of the related item to remove (from 1)",
      },
    },
  },
  send: {
    words: ["send"],
    about:
      "Sends a document to another Work. copy sends a copy of the latest version; move moves every version, status and note, and this Work's card connections become links.",
    args: ["DOCUMENT_ID", "WORK"],
    options: {
      "--as": {
        ...text,
        help: "copy (default, a copy of the latest version) or move (moves every version, status and note)",
      },
    },
  },
  board: {
    words: ["board"],
    about:
      "Shows the Story and Task list with status, blockers and ★ (closed ones separately). What earlier conversations did is here, so when you start or resume a conversation, read board first.",
    args: [],
    options: {
      "--work": {
        value: "WORK",
        help: "Only read another Work's (name or ID)",
      },
    },
  },
  storyAdd: {
    words: ["story", "add"],
    about:
      "Creates a Story. Put Tasks under it with task add --story N, and keep checklists on Tasks only. Even with ★, a Story is closed, edited and cancelled without the person's answer, and after creating it you handle it with task commands.",
    args: ["TITLE"],
    options: {
      "--criteria": criteria,
      "--why": why,
      "--status": status,
    },
  },
  taskAdd: {
    words: ["task", "add"],
    about:
      "Creates a Task: one result the person needs to know about on its own (answers, memos, notices, updates and board tidying are not Tasks). Steps on the way go in a checklist, and several results go as Tasks under a Story. Write --why in 1 to 2 plain sentences that someone new can follow, and acceptance criteria as 1 to 3 sentences the person will check; do not use internal notation like version or commit numbers in the summary. When the person names a deadline, write it with --due. Carry over the remaining work of a closed Task with --from.",
    args: ["TITLE"],
    options: {
      "--criteria": criteria,
      "--why": why,
      "--status": status,
      "--important": {
        ...yes,
        help: "Adds ★: a card you ask the person about before closing, cancelling or changing its acceptance criteria. Put it by default on DB schema changes, production deploys, data deletion, decisions that change direction, and security or cost; otherwise judge yourself and follow what this person cares about",
      },
      "--story": { ...number, help: "Story number to put it in" },
      "--type": type,
      "--target": {
        ...number,
        help: "Task or Story number a QA Task checks",
      },
      "--from": {
        ...number,
        help: "Number of the closed Task whose remaining work this takes over",
      },
      "--parent": {
        ...number,
        help: "Number of the parent Task to put this Task under as a sub-task (one level only; the Story follows the parent)",
      },
      "--due": { value: "YYYY-MM-DD", help: "Due date (date only)" },
      "--ticket": {
        value: "KEY",
        help: "Linked issue key of this card (Jira, Linear, etc., e.g. PROJ-1234)",
      },
    },
  },
  taskMove: {
    words: ["task", "move"],
    about:
      "Moves the status. For review/done, write the commits, tests and documents you actually checked, with date and version, in --evidence; before that, record with task note what you did, the answer for each acceptance criterion and where to look; the checklist and sub-tasks must be finished. review accepts only ★ Tasks, so move a ★ Task to review, ask whether it may be closed, and write the answer you got in --confirmed to move it to done; close a Task without ★ without asking. Close a Task that is no longer needed (overlap, change of direction, already done) as cancelled with the reason in --evidence.",
    args: ["N", "STATUS"],
    options: {
      "--evidence": {
        ...text,
        help: "Evidence you actually checked; for cancelled, the reason for not doing it",
      },
      "--confirmed": {
        ...text,
        help: `The answer you asked the person for when closing or cancelling a ★ card or a card the person closes (--type review) (${answered})`,
      },
    },
  },
  taskOrder: {
    words: ["task", "order"],
    about:
      "Moves Task N before (--before) or after (--after) another Task in the same column (Story, status).",
    args: ["N"],
    options: {
      "--before": {
        ...number,
        help: "Place before this Task in the same column",
      },
      "--after": {
        ...number,
        help: "Place after this Task in the same column",
      },
    },
  },
  taskFlag: {
    words: ["task", "flag"],
    about:
      'Raises a blocker when a card waits on someone else or the person must choose a direction; "" clears it. Do not raise permission requests during work, such as a restart or stopping a process, here; ask for them only in the conversation. Ask the same question in the conversation too, and include why it stopped, the answers to choose from with the result of each, and one recommendation, so it can be answered from the card alone. Clear it once you get the answer.',
    args: ["N", "QUESTION"],
    options: {},
  },
  taskSend: {
    words: ["task", "send"],
    about:
      "Hands the Task over to that Work as a whole card, with its open sub-tasks, and this Task closes as 'Went over'. Write the person's answer in --confirmed only when handing over a ★ Task (including ★ sub-tasks).",
    args: ["N", "WORK"],
    options: {
      "--story": {
        ...number,
        help: "Story number to put it in at the receiving Work",
      },
      "--confirmed": {
        ...text,
        help: `The answer you asked the person for when handing over a ★ Task (${answered})`,
      },
    },
  },
  taskFind: {
    words: ["task", "find"],
    workless: true,
    about:
      "Finds Stories and Tasks across all Works by card number (#12), words, or the day they changed (--changed). With several words, only cards that contain all of them in the title, acceptance criteria or card record (why, what was done, ticket, PR, references, etc.) come out. To find another Work's card, do not read the DB directly; use this command. Only read a found card with task N --work, and to continue it in this Work, bring it in with task copy. If another Work's card needs fixing, write for the person a request to pass on to that Work's conversation.",
    args: ["[TEXT]"],
    options: {
      "--changed": {
        value: "YYYY-MM-DD",
        help: "Only cards changed that day (created, or record or status edited). Without TEXT, every card changed that day across all Works",
      },
    },
  },
  taskCopy: {
    words: ["task", "copy"],
    about:
      "To continue card N of another Work in this Work, copies it as a new card and links the two cards. Why, acceptance criteria, plan, ticket, due date and PRs come along, what was done so far stays in the note, and the status starts at to do (todo). The original card stays as it is, so if it needs closing, tell the person.",
    args: ["N", "WORK"],
    options: {},
  },
  taskLink: {
    words: ["task", "link"],
    about:
      "If another Work has a card M doing the same work, links them. Between cards of the same Work, use task note N --related M.",
    args: ["N", "WORK", "M"],
    options: {},
  },
  taskUnlink: {
    words: ["task", "unlink"],
    about: "Unlinks card M of another Work that was linked with task link.",
    args: ["N", "WORK", "M"],
    options: {},
  },
  taskNote: {
    words: ["task", "note"],
    about: `Edits a card's fields. Before review or done, leave what you did (--did), one of ${resultOptions.join(", ")} for each acceptance criterion, and where the person can look for themselves (--see). Do not write --met for what you did not check; an answer other than --met blocks done, so if the criteria changed, fix them with --criteria and answer again (for a ★ card whose criteria have answers or that is in review, put the person's answer in --confirmed). Write what was decided, where to change and where to look in --plan; what you decided alone, what you did not do and risks in --note; the answer to a question received on the card in --answer; and fill in a card whose --why is empty. Attach every source you use (Jira, Slack, PR) as it comes up, so the next conversation can continue from the card alone.`,
    args: ["N"],
    options: {
      "--title": { ...text, help: "Summary" },
      "--why": why,
      "--criteria": {
        ...criteria,
        help: "One acceptance criteria line; repeat to collect them and replace the whole list, which clears the answers written for each criterion",
      },
      "--confirmed": {
        ...text,
        help: `The answer you asked the person for when changing the acceptance criteria of a ★ card that has answers on its criteria or is in review (${answered})`,
      },
      "--did": { ...text, help: "What you did" },
      ...resultArguments,
      "--see": {
        ...text,
        repeat: true,
        help: "Where the person can look for themselves and what to see there; repeat to collect one line each. For what only the person can see, such as a screen on their PC, write only where to look, and do not keep the card open waiting for their check",
      },
      "--deploy-note": {
        ...text,
        repeat: true,
        help: "Deploy note: cautions shown in the deploy window when this card is in a deploy (migration first, only after a certain time, etc.). The reason for the order between services goes in deploy why, not here. Repeat for one line each; it replaces the whole current note, and an empty value clears it",
      },
      "--answer": {
        ...text,
        help: "Answer to a question the person sent from the Task window",
      },
      "--question": {
        value: "K",
        help: "Position of the question to answer (from 1), when several questions have no answer",
      },
      "--plan": {
        value: "HEADING TEXT",
        pair: true,
        repeat: true,
        help: "Plan heading and content. The same heading replaces, a new heading adds (General: 할 것·범위 밖, Development: 바꿀 곳·정한 것·배포·주의, QA: 확인할 것·확인 방법·범위 밖, Review: 볼 것·남길 의견)",
      },
      "--note": {
        ...text,
        help: "Replaces the whole note: what the AI decided alone, what it did not do, risks, what it is waiting on",
      },
      "--append": {
        ...text,
        repeat: true,
        help: "Adds one line at the end of the note; repeat for one line each",
      },
      "--pr": {
        value: "URL",
        repeat: true,
        help: "PR link to attach to the card that made the change (or to the review card for it), not to one that only answers a question about it; its status starts as open",
      },
      "--pr-state": {
        value: "URL STATE",
        pair: true,
        repeat: true,
        help: "Status of a PR attached to the card: open (initial value), approved, closed, merged, reverted. Write approved when you give or get an approve, and write the status when you merge, close or revert the PR. If it needs review again, set it back to open",
      },
      "--doc": {
        value: "DOCUMENT_ID",
        repeat: true,
        help: "Work document ID to attach as a reference",
      },
      "--link": {
        value: "URL TITLE",
        pair: true,
        repeat: true,
        help: "Link to attach as a reference (Jira, Slack, etc.) and its description",
      },
      "--merged": {
        value: "SERVICE@COMMIT",
        repeat: true,
        help: "Merge commit of a service to deploy: when you merge a PR, write it for each service that gets deployed (the same service is replaced). Do not write it for repositories that are not deployed, such as proto or shared libraries; leave only --pr-state URL merged. If it is in no deploy, it shows in the candidates of deploy list, and deploy add uses this commit. none if reverted",
      },
      "--image": {
        value: "FILE TEXT",
        pair: true,
        repeat: true,
        help: `Image to attach to the work results (${imageFormats}, up to ${imageMaxBytes / 1024 / 1024}MB) and one line on what it shows. If you changed a screen, capture the changed screen and attach it`,
      },
      "--related": { ...number, repeat: true, help: "Related Task number" },
      "--pr-remove": {
        value: "URL",
        repeat: true,
        help: "PR link to remove from the card (attached by mistake or overlapping another card); that PR's status is removed with it",
      },
      "--ref-remove": {
        value: "URL|DOCUMENT_ID",
        repeat: true,
        help: "Reference to remove from the card (link address or document ID)",
      },
      "--related-remove": {
        ...number,
        repeat: true,
        help: "Number to remove from related Tasks",
      },
      "--important": { ...yes, help: "Adds ★" },
      "--story": {
        ...task,
        help: "Story number to move to; none takes it out of its Story",
      },
      "--subtask": {
        ...text,
        repeat: true,
        help: "Adds a checklist item at the end",
      },
      "--subtask-done": {
        value: "K",
        repeat: true,
        help: "Marks checklist item K (from 1) as done",
      },
      "--subtask-remove": {
        value: "K",
        repeat: true,
        help: "Deletes checklist item K that the person decided not to do",
      },
      "--type": type,
      "--target": {
        ...task,
        help: "Scope a QA Task checks; none means the whole Work (the whole Story if inside one)",
      },
      "--due": {
        value: "YYYY-MM-DD|none",
        help: "Due date (date only); none clears it",
      },
      "--ticket": {
        value: "KEY|none",
        help: "Linked issue key of this card (Jira, Linear, etc., e.g. PROJ-1234); none clears it",
      },
    },
  },
  task: {
    words: ["task"],
    about:
      "Reads every field of the card and the messages the person sent from the card (replies). For a QA Task, the targets to check (checks) come out too.",
    args: ["N"],
    options: {
      "--work": {
        value: "WORK",
        help: "Only read another Work's (name or ID)",
      },
    },
  },
  deployList: {
    words: ["deploy", "list"],
    workless: true,
    about:
      "Shows open deploys' planned dates and services, this Work's items, the service names used so far, and merges not yet in any deploy (candidates). Read it before bundling, and use existing deploy and service names as they are.",
    args: [],
    options: {},
  },
  deployAdd: {
    words: ["deploy", "add"],
    workless: true,
    about:
      "Bundles card N into a deploy. N is the card that actually made the change, with its merged PR linked (task note N --pr URL --pr-state URL merged). A QA or review card, or one that only answers a question, does not go in, even if its notes mention the PR: use the card that made the change, or create one for it with task add. Stories are not accepted; when you put in a card of a Story, the Story shows in that deploy with it. Creates the deploy if there is none, and bundling again replaces all of its services. If a service must go out after another, write the name of the service that goes first, like --service later-service:earlier-service@commit (for several, join them with + like chat:api+bot@commit; service names of other cards work too); if there is nothing to wait for, write only the name. Write only relations that really need waiting (if the card has an order the person decided, that order), and in --why write one line per arrow on what breaks if it is violated. If the card is in another Work, copy it here with task copy and put in the copy. Without N, using --note and --link, put in only a change that no card covers; this also works in a conversation without a Work. When a new deploy has a planned date, name it like 11-10 배포, and if the person says another name, use it as is.",
    args: ["NAME", "[N]"],
    options: {
      "--service": {
        value: "SERVICE[:BEFORE[+BEFORE]]@COMMIT",
        repeat: true,
        required: true,
        help: "Service to ship, the services that must go out before it (omit if none; e.g. gateway:api@a91c0e2 means gateway after api), and that service's last merge commit. Do not include repositories that are not deployed (proto, shared libraries). Without @commit, the commit written on the card with --merged is used; with neither, it is not bundled (do not bundle before the merge or after a revert). Repeat to collect them and replace all services of the item",
      },
      "--date": { value: "YYYY-MM-DD", help: "Planned deploy date" },
      "--note": {
        ...text,
        help: "Required when adding without a card: one line on what this change is",
      },
      "--link": {
        value: "URL",
        help: "PR or Jira link when adding without a card",
      },
      "--why": {
        ...text,
        help: 'One line per arrow of this Work, "earlier → later: what breaks if violated" (e.g. "orders → gateway: if violated, gateway fails reading the status_detail field that does not exist yet", separated by newlines, "" clears it)',
      },
    },
  },
  deployMark: {
    words: ["deploy", "mark"],
    workless: true,
    about:
      "Mark as deployed only services that actually went out. A card follows as deployed when all its services are out, and as deploying (partial) when only some are; a Story shows together with those cards. Mark delayed services as delayed and rolled-back services as rolled_back, and leave the reason for the rollback on the card. Do not leave cards that are not going out this time (not merged, etc.) as delayed; take them out with deploy remove. Write card number N in place of the service for all of that card's services, and for items without a service use the key you got (L1, etc.). all changes everything, other Works' items included, so use it only when everything actually went out.",
    args: ["NAME", "SERVICE|N|L1|all", "pending|deployed|delayed|rolled_back"],
    options: {},
  },
  deployClose: {
    words: ["deploy", "close"],
    workless: true,
    about:
      "Closes the deploy. If items not yet deployed remain, it closes only when you write in --confirmed the person's answer confirming they are not going out this time.",
    args: ["NAME"],
    options: {
      "--note": { ...text, help: "Note such as a release tag (v1.4.0, etc.)" },
      "--confirmed": {
        ...text,
        help: `The person's answer confirming the items not yet deployed are not going out this time (${answered})`,
      },
    },
  },
  deployReopen: {
    words: ["deploy", "reopen"],
    workless: true,
    about:
      "Reopens the last closed deploy with this name, so you can add or fix its items and close it again.",
    args: ["NAME"],
    options: {},
  },
  deployDate: {
    words: ["deploy", "date"],
    workless: true,
    about:
      "Changes the planned date of an open deploy. none clears the planned date.",
    args: ["NAME", "YYYY-MM-DD|none"],
    options: {},
  },
  deployWhy: {
    words: ["deploy", "why"],
    workless: true,
    about:
      'Replaces the reasons for this Work\'s deploy order. Write one line per arrow, as "earlier → later: what breaks if violated"; an empty string clears them.',
    args: ["NAME", "TEXT"],
    options: {},
  },
  deployRemove: {
    words: ["deploy", "remove"],
    workless: true,
    about:
      "Takes a card or cardless item that is not going out this time (not merged, on hold, etc.) out of the deploy. Services used only by that item are removed too, and the card records the date and reason of removal. Bundle it again with deploy add when it goes out next.",
    args: ["NAME", "N|L1"],
    options: { "--why": { ...text, help: "Reason for removing it" } },
  },
  deployDelete: {
    words: ["deploy", "delete"],
    workless: true,
    about:
      "Deletes a whole deploy (closed ones too). Use it for a deploy left empty after its items moved to another deploy, or one created by mistake. Stories and cards stay as they are. It is deleted only when you write the person's confirming answer in --confirmed.",
    args: ["NAME"],
    options: {
      "--confirmed": {
        ...text,
        help: `The answer you got from the person that it may be deleted (${answered})`,
      },
    },
  },
  deployRename: {
    words: ["deploy", "rename"],
    workless: true,
    about:
      "Renames an open deploy. Other Works' items are in the same deploy, so they show under the new name too.",
    args: ["NAME", "NEW_NAME"],
    options: {},
  },
  deployTag: {
    words: ["deploy", "tag"],
    workless: true,
    about: "Shows or hides this Work's deploy tag in the Work list.",
    args: ["on|off"],
    options: {},
  },
  ticket: {
    words: ["ticket"],
    about:
      "Attaches an issue key (Jira, Linear, etc.) to the Work. Attach it as soon as you create or receive an issue.",
    args: ["JIRA-KEY"],
    options: {},
  },
  ref: {
    words: ["ref"],
    about:
      "Attaches material to look at again (Slack thread, Confluence, PR, design file) to the Work. Write files as absolute paths (/… or C:\\…).",
    args: ["URL|ABSOLUTE_PATH"],
    options: {},
  },
  tagAdd: {
    words: ["tag", "add"],
    about:
      "Adds a tag to card N or a document. The person filters by tag on the board and in document search.",
    args: ["N|DOCUMENT_ID", "NAME"],
    options: {},
  },
  tagRemove: {
    words: ["tag", "remove"],
    about: "Removes a tag from card N or a document.",
    args: ["N|DOCUMENT_ID", "NAME"],
    options: {},
  },
  refRemove: {
    words: ["ref", "remove"],
    about: "Removes material attached to the Work.",
    args: ["URL|ABSOLUTE_PATH"],
    options: {},
  },
  conversationRename: {
    words: ["conversation", "rename"],
    workless: true,
    about: "Renames this conversation.",
    args: ["TITLE"],
    options: {},
  },
  conversationMark: {
    words: ["conversation", "mark"],
    workless: true,
    about: "Marks this conversation as reference, unneeded or normal.",
    args: ["reference|unneeded|normal"],
    options: {},
  },
  conversationMove: {
    words: ["conversation", "move"],
    workless: true,
    about:
      "If this conversation is doing another Work's work, moves it to that Work. From the next command it handles that Work, and the original Work keeps it as a moved conversation.",
    args: ["WORK"],
    options: {},
  },
  conversationLeave: {
    words: ["conversation", "leave"],
    about: "Takes this conversation out of the Work.",
    args: [],
    options: {},
  },
  continue: {
    words: ["continue"],
    about:
      "Continues by opening, in that Work instead of this one, a new conversation with the same AI and folder. The summary becomes its first message, documents go as copies, and Tasks go as whole cards. If the request came from the continue window, show the summary first and run it after the person accepts it. Write the person's answer in --confirmed when handing over a ★ Task.",
    args: ["WORK"],
    options: {
      "--summary": {
        value: "FILE",
        required: true,
        help: "Summary file that becomes the new conversation's first message (decisions, what was done, what remains, context)",
      },
      "--doc": {
        value: "DOCUMENT_ID",
        repeat: true,
        help: "Document to hand to the receiving Work as a copy",
      },
      "--task": {
        ...number,
        repeat: true,
        help: "Task to hand over whole to the receiving Work",
      },
      "--confirmed": {
        ...text,
        help: `The answer you asked the person for when handing over a ★ Task (${answered})`,
      },
    },
  },
  agentList: {
    words: ["agent", "list"],
    workless: true,
    about:
      "Shows the subagents of this conversation that still look running, with their last activity time.",
    args: [],
    options: {},
  },
  agentDone: {
    words: ["agent", "done"],
    workless: true,
    about:
      "Marks a subagent that finished but still shows as running as finished.",
    args: ["ID|NAME"],
    options: {},
  },
  memoAdd: {
    words: ["memo", "add"],
    workless: true,
    about:
      "Keeps something the person and you will keep looking at, where its purpose fits: this conversation's screen (the default) for what you work through here, such as the to-do list, open questions or what has been decided so far, so nobody scrolls back for it; a card (--to N) for something to keep beside that card while it is worked on; the Work (--to work) for reference the whole Work comes back to. Keep one memo per purpose and update it with memo edit, checking items off (- [x]), instead of adding another. A one-off answer, summary or report is not a memo: say it in the conversation. A result or decision to keep goes on the card (task note) or in a document (save). When the person names a time to look again, add a date with --remind. The text is rendered as Markdown, so write several items as a table (| col | col |) or a list, and addresses as [text](address). Choose the columns to fit the content. To get a value from the person for each item (hours, an answer, a note), add a table with --column, one of them an input column, and --row instead of asking in the conversation: they type into it, and you read what they typed with memo list.",
    args: ["TEXT"],
    options: {
      "--name": { ...text, help: "Memo name" },
      ...reportListOptions,
      "--remind": {
        value: "YYYY-MM-DD",
        help: "Date to look: when the person names a time like 'within this week' or 'again on Friday', write that date. It shows in 'Note reminders' on the left with the days left until then, and stays until the person checks it off or you run memo done",
      },
      "--to": {
        value: "work|N|conversation",
        help: "Where it fits its purpose: conversation=pinned on this conversation's screen while you work through it (the default), N=beside card N of this Work, work=this Work's memo list for reference (not on screen)",
      },
    },
  },
  memoList: {
    words: ["memo", "list"],
    workless: true,
    about:
      "Shows open memos (unattached ones, this Work's, and those attached to this conversation's screen) and their IDs.",
    args: [],
    options: {
      "--work": {
        value: "WORK",
        help: "Only read another Work's memos (name or ID)",
      },
    },
  },
  memoAttach: {
    words: ["memo", "attach"],
    workless: true,
    about:
      "Attaches a memo to this Work or to card N of this Work; none detaches it.",
    args: ["MEMO", "work|N|none"],
    options: {},
  },
  memoRead: {
    words: ["memo", "read"],
    workless: true,
    about:
      "Reads one memo. When the person gives jipsa://memo/ID, pass that ID or link as is. Memos of other Works or other conversations are read-only.",
    args: ["MEMO"],
    options: {},
  },
  memoRemind: {
    words: ["memo", "remind"],
    workless: true,
    about: "Sets a memo's date to look, or clears it with none.",
    args: ["MEMO", "YYYY-MM-DD|none"],
    options: {},
  },
  memoDone: {
    words: ["memo", "done"],
    workless: true,
    about: "Marks a handled memo as done. It leaves the reminders too.",
    args: ["MEMO"],
    options: {},
  },
  memoEdit: {
    words: ["memo", "edit"],
    workless: true,
    about:
      "Edits a memo the AI wrote (author: ai). With --column and --row it replaces the memo's table; what the person checked or typed stays on rows whose text is unchanged.",
    args: ["MEMO", "TEXT"],
    options: { "--name": { ...text, help: "Memo name" }, ...reportListOptions },
  },
  memoDelete: {
    words: ["memo", "delete"],
    workless: true,
    about:
      "Deletes a memo the AI wrote. A memo the person wrote can only be marked done.",
    args: ["MEMO"],
    options: {},
  },
  macroAdd: {
    words: ["macro", "add"],
    workless: true,
    about:
      "Adds an AI macro for the person, only when they ask for one. It shows under 'AI macros' and on the macro row, and pressing it sends the instruction to the AI of the conversation.",
    args: ["NAME"],
    options: {
      "--instruction": { ...macroInstruction, required: true },
      "--description": {
        ...text,
        help: "One line the person sees under the name",
      },
      "--context": {
        value: "yes|no",
        help: "yes appends the current Work and document lookup instructions when it is sent (default no)",
      },
    },
  },
  macroList: {
    words: ["macro", "list"],
    workless: true,
    about: "Shows the person's own AI macros with their IDs and instructions.",
    args: [],
    options: {},
  },
  macroEdit: {
    words: ["macro", "edit"],
    workless: true,
    about:
      "Changes the name, description, instruction or context setting of one of the person's AI macros.",
    args: ["ID"],
    options: {
      "--name": { ...text, help: "Macro name" },
      "--instruction": macroInstruction,
      "--description": { ...text, help: "One line the person sees" },
      "--context": {
        value: "yes|no",
        help: "Append the Work lookup instructions",
      },
    },
  },
  sectionAdd: {
    words: ["section", "add"],
    about:
      "Adds a small section under this Work in the left list. Jipsa runs the command and draws its JSON output, so the person sees it without asking you. It runs the command once now and refuses the section if the output does not fit; fix the command and add it again. It stays off until the person turns it on.",
    args: ["NAME"],
    options: {
      "--about": {
        ...text,
        required: true,
        help: "One line on what it shows and where it comes from, for the person who decides whether to turn it on",
      },
      "--command": { ...sectionCommand, required: true },
      "--every": sectionEvery,
    },
  },
  sectionList: {
    words: ["section", "list"],
    about:
      "Shows this Work's sections with their IDs, commands, last result and the reason when the last run failed.",
    args: [],
    options: {},
  },
  sectionEdit: {
    words: ["section", "edit"],
    about:
      "Changes a section of this Work. A new command is run once now, and the section stays off until the person turns it on again.",
    args: ["ID"],
    options: {
      "--name": { ...text, help: "Section name" },
      "--about": { ...text, help: "One line on what it shows" },
      "--command": sectionCommand,
      "--every": sectionEvery,
    },
    oneOf: ["--name", "--about", "--command", "--every"],
  },
  sectionDelete: {
    words: ["section", "delete"],
    about: "Deletes a section of this Work, only when the person asks.",
    args: ["ID"],
    options: {},
  },
  macroDelete: {
    words: ["macro", "delete"],
    workless: true,
    about: "Deletes one of the person's AI macros, only when they ask.",
    args: ["ID"],
    options: {},
  },
} satisfies Record<string, Command>;
export type CommandId = keyof typeof commands;
type Group = { first: string[]; intro: string };
export const groups = {
  work: {
    first: ["work"],
    intro:
      "A Work bundles one request with its board, documents and deploys. Several conversations (Claude Code, Codex) handle one Work in turn or together, and a new conversation reads the board and cards and continues. To point to another Work, use the exact name or ID found in work list. There is no command to delete a Work or conversation. If asked to delete one, tell the person to click 'Delete Work…' or 'Delete conversation…' (in the Korean app: '업무 지우기…', '대화 지우기…') in the ⋯ menu of that Work or conversation row in the list on the left.",
  },
  board: {
    first: ["board"],
    intro:
      "The board is this Work's Stories and Tasks. With --work you only read another Work's board and cards (task N).",
  },
  task: {
    first: ["task"],
    intro:
      "A Task is one independent result the person needs to know about on its own; do not split Tasks by size. Steps you go through to finish go in the checklist (--subtask), and results to track separately go in sub-tasks (--parent, one level only). Statuses: backlog=Backlog (work not yet decided to take on), todo=To do, doing=In progress, review=Review (the column where the person checks a ★ Task the AI finished), done=Done, cancelled=Cancelled. Kinds: dev=changes code or config, qa=checks work that was done, review=reviews someone else's PR (put a PR the person will review in todo as a card of this kind, not in the Review column), general=everything else. A QA Task sets its scope with --target (one Task, or a Story with everything under it); without it, it covers its Story or the whole Work. When you start a QA Task, move the checks of task N into the checklist and check them one by one; raise each mismatch as a dev Task in the same Story and write its number in the QA Task's --append.",
  },
  story: {
    first: ["story"],
    intro:
      "A Story is one result the user experiences, with its Tasks under it. When you start a Task of a Story, move the Story to doing too, and when every Task under it is closed, check the Story's acceptance criteria and, if all are --met, close it as done with evidence. Leave it in review only when the person's judgment is still needed.",
  },
  documents: {
    first: [
      "save",
      "list",
      "read",
      "diff",
      "purpose",
      "folder",
      "favorite",
      "related",
      "notes",
      "note",
      "status",
      "send",
    ],
    intro:
      "Documents: Jipsa keeps this Work's documents and their versions. Kinds: plan=plan, spec=development spec, report=results report, code=code change material, review=review, test_log=test results, goal=goal. goal is the Work goal (one goal sentence, 2 to 3 acceptance criteria, basis document IDs); there is one per Work and it shows at the top of the board. Write it with save goal when the Work starts or the goal changes. When you start or resume work, read only the document kinds you need, and if one does not exist, say so. Save HTML deliverables under a fitting kind too. Do not carry over done marks from the previous version into a new version. Draw diagrams in ```mermaid code blocks, and do not draw text art that contains Korean.",
  },
  deploy: {
    first: ["deploy"],
    intro:
      "Deploys: bundle the cards that ship together. Open deploys with the same name are one deploy, even across Works. Do not put Stories in. When you put in the cards of a Story that go out this time, the Story shows in that deploy with them.",
  },
  memo: {
    first: ["memo"],
    intro:
      "The memo pad works in conversations without a Work too (except attaching to a Work or card). memo list with --work only reads another Work's memos.",
  },
  macro: {
    first: ["macro"],
    intro:
      "AI macros are the person's own buttons that send an instruction to the AI. Add, change or delete one only when the person asks.",
  },
  section: {
    first: ["section"],
    intro:
      "A section is a small list or progress bar under this Work in the left list that Jipsa keeps up to date by running a command. Make one only when the person asks. Include only what leaves the person something to do or decide. The left list already has In progress, Approvals, Backlog, Card and Note reminders, PR status and Deploys across all Works (in the Korean app: '진행 중', '결재판', '백로그', '리마인더', 'PR 현황', '배포'), and a hidden one comes back from 'Choose' ('메뉴 선택') at the top: when that shows it, point there instead of making a section; for something that does not change by itself, suggest a memo.",
  },
  conversation: {
    first: ["conversation"],
    intro:
      "If this conversation belongs to another Work, move it yourself and tell the person. Even if you take it out or move it, this conversation's Tasks, documents and deploy items stay in the original Work.",
  },
  continue: {
    first: ["continue"],
    intro:
      "Continue leaves this conversation as it is and opens a new conversation in another Work, with the summary as its first message.",
  },
  agent: {
    first: ["agent"],
    intro: "Corrects the app showing this conversation's subagents as running.",
  },
  tag: {
    first: ["tag"],
    intro: "A tag is a name attached to a card or document.",
  },
  ref: {
    first: ["ref"],
    intro:
      "References are links and files attached to the Work to look at again.",
  },
  ticket: {
    first: ["ticket"],
    intro: "Attaches an issue key (Jira, Linear, etc.) to the Work.",
  },
  update: {
    first: ["update"],
    intro: "Updates the Jipsa app itself to the latest version.",
  },
  daily: {
    first: ["daily"],
    intro:
      "The daily report is a post-it report that gathers today's to-dos, work in progress and upcoming items on one board. It belongs to no Work, so any conversation writes and reads it. There are five kinds of post-it: simple (note), list (list), board (board), timetable (times) and calendar (calendar); they are placed in the order written, and the person moves them by dragging. Jipsa draws the fonts and layout, so choose the content, kind, paper color, title marker and width. Start a new report with daily new and write the post-its one by one, putting a one-line summary of the day first as a wide simple post-it. When done, look at the real result with daily picture and fix it.",
  },
  notify: {
    first: ["notify"],
    intro: "Tells the person that a long-running job is finished.",
  },
  guide: {
    first: ["guide"],
    intro:
      "This guide is given at the start of a conversation, and for Claude it is given again after /clear and compaction.",
  },
} satisfies Record<string, Group>;
type Options<C extends CommandId> = keyof (typeof commands)[C]["options"];

function syntax({ words, args, options }: Command) {
  return [
    ...words,
    ...args,
    ...Object.entries(options).map(([name, o]) => {
      const part = (name + " " + o.value).trimEnd();
      return (o.required ? part : `[${part}]`) + (o.repeat ? "..." : "");
    }),
  ].join(" ");
}
function help(command: Command) {
  return [
    `Usage: ${cliName} ` + syntax(command),
    ...(command.about ? [command.about] : []),
    ...Object.entries(command.options).map(
      ([name, o]) => `${(name + " " + o.value).trimEnd()}: ${o.help}`,
    ),
  ].join("\n");
}
export function usage() {
  return Object.values(commands as Record<string, Command>)
    .map(syntax)
    .join(" | ");
}
export function commandExample<C extends CommandId>(
  id: C,
  target: string | number,
  option?: Options<C>,
  value = '"…"',
) {
  return [
    ...commands[id].words,
    target,
    ...(option ? [String(option), value] : []),
  ].join(" ");
}
export function parseCommand(argv: string[]):
  | {
      id: CommandId;
      args: string[];
      options: Map<string, string[]>;
      help?: string;
    }
  | {
      error: string;
    } {
  const all = Object.values(commands as Record<string, Command>),
    named = all.filter((command) =>
      command.words.every((word, i) => argv[i] === word),
    ),
    longest = Math.max(0, ...named.map((command) => command.words.length)),
    asked = argv.indexOf("--help"),
    family = all.filter((command) => command.words[0] === argv[0]),
    group =
      asked === 1
        ? Object.values(groups as Record<string, Group>).find(
            ({ first }) => first[0] === argv[0],
          )
        : undefined;
  if (group)
    return {
      id: "guide",
      args: [],
      options: new Map(),
      help: [
        group.intro,
        ...all
          .filter((command) => group.first.includes(command.words[0]))
          .map(help),
      ].join("\n\n"),
    };
  if (
    asked >= 0 &&
    all.some((command) =>
      argv.slice(0, asked).every((token, i) => command.words[i] === token),
    )
  ) {
    return {
      id: "guide",
      args: [],
      options: new Map(),
      help: longest
        ? named
            .filter((command) => command.words.length === longest)
            .map(help)
            .join("\n")
        : family.length
          ? family.map(help).join("\n")
          : all.map(syntax).join("\n"),
    };
  }
  const refused: string[] = [],
    listed = (group: Command[]) =>
      group.map((command) => cliName + " " + syntax(command)).join("\n"),
    others = family.filter((command) => command.words.length > longest),
    more = others.length
      ? `\nOther ${argv[0]} commands:\n` + listed(others)
      : "",
    unknown =
      `Unknown command: ${argv.slice(0, 2).join(" ")}. Available ${argv[0]} commands:\n` +
      listed(family);
  candidates: for (const [id, command] of Object.entries(
    commands as Record<string, Command>,
  )) {
    if (command.words.length !== longest || !named.includes(command)) continue;
    const rest = argv.slice(longest),
      first = rest.findIndex((token) => token.startsWith("--")),
      args = first < 0 ? rest : rest.slice(0, first);
    if (args.length && !command.args.length && others.length)
      return { error: unknown };
    const required = command.args.filter((arg) => !arg.startsWith("[")),
      worded = args.findIndex(
        (value, i) =>
          ["N", "[N]", "M", "VERSION", "[VERSION]"].includes(command.args[i]) &&
          !/^[0-9]+$/.test(value),
      ),
      wrong =
        args.length < required.length
          ? `Missing arguments: ${required.slice(args.length).join(" ")}`
          : worded >= 0
            ? `Write a number for ${command.args[worded].replace(/[[\]]/g, "")}: ${args[worded]}`
            : args.length > command.args.length
              ? `Too many arguments: ${args.slice(command.args.length).join(" ")}. Wrap values that contain spaces in quotes`
              : "";
    if (wrong) {
      refused.push(wrong + "\n" + help(command) + more);
      continue;
    }
    const options = new Map<string, string[]>(),
      tokens = rest.slice(args.length);
    for (let i = 0; i < tokens.length;) {
      const option = command.options[tokens[i]],
        width = option?.pair ? 2 : option?.value ? 1 : 0,
        values = tokens.slice(i + 1, i + 1 + width),
        reason = !option
          ? tokens[i].startsWith("--")
            ? `Unknown option: ${tokens[i]}`
            : `A value is where an option name should be: ${tokens[i]}. Wrap values that contain spaces in quotes`
          : values.length < width
            ? `Missing option value: ${tokens[i]} ${option.value}`
            : options.has(tokens[i]) && !option.repeat
              ? `This option can be used only once: ${tokens[i]}`
              : "";
      if (reason) {
        refused.push(reason + "\n" + help(command));
        continue candidates;
      }
      options.set(tokens[i], [...(options.get(tokens[i]) ?? []), ...values]);
      i += 1 + width;
    }
    const given = (name: string) => !!options.get(name)?.[0]?.trim();
    const missing = Object.entries(command.options).find(
      ([name, option]) => option.required && !given(name),
    );
    if (missing) {
      refused.push(
        `Missing required option: ${missing[0]} ${missing[1].value}\n` +
          help(command),
      );
      continue;
    }
    if (command.oneOf && !command.oneOf.some(given)) {
      refused.push(
        `A required option is missing: at least one of ${command.oneOf.join(", ")}\n` +
          help(command),
      );
      continue;
    }
    return { id: id as CommandId, args, options };
  }
  if (refused.length) return { error: refused.join("\n\n") };
  return {
    error: family.length
      ? unknown
      : (argv.length ? `Unknown command: ${argv[0]}` : "Missing command") +
        `. Available commands (${cliName} <command> --help):\n` +
        [...new Set(all.map((command) => command.words[0]))].join(" · "),
  };
}
export function commandOption<C extends CommandId>(id: C, option: Options<C>) {
  return String(option);
}
