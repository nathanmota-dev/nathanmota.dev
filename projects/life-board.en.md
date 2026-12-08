---
gallery:
  - src: /projects/life-board/dashboard-1920.jpg
    alt: "Dashboard with a summary of the day, GitHub contributions, agenda and daily focus"
    caption: "Dashboard: the day's tasks, habits, agenda and GitHub in widgets each person can arrange."
  - src: /projects/life-board/calendar-1920.jpg
    alt: "Weekly calendar with colored events and the current time line"
    caption: "Calendar: the whole week in one place, with optional Google Calendar sync."
  - src: /projects/life-board/tasks-1920.jpg
    alt: "Task board with colored cards, due dates, priorities and tags"
    caption: "Tasks: a board with due dates, priorities, tags, checklists and filters."
  - src: /projects/life-board/goals-1920.jpg
    alt: "Goals with progress, deadline and an at-risk indicator"
    caption: "Goals: progress comes from the milestones, tasks and habits linked to each goal, and the app warns when the pace won't meet the deadline."
  - src: /projects/life-board/habits-1920.jpg
    alt: "Today's habits with daily targets, streaks and weekly tracking"
    caption: "Habits: daily targets, streaks and corrections to past days."
  - src: /projects/life-board/pages-1920.jpg
    alt: "A Markdown page open next to the folder tree"
    caption: "Pages: Markdown notes organized in folders and stored as files on the computer."
  - src: /projects/life-board/github-1920.jpg
    alt: "GitHub screen with contributions, recent repositories and pull requests"
    caption: "GitHub: pull requests and issues that need attention. All screens use sample data."
---

## Context

My routine was scattered: tasks in one app, calendar in another, habits in a third and loose notes everywhere. Life Board brings it all into one desktop app, and the parts work together: a task counts toward a goal, an event shows up on the dashboard and an idea becomes a task.

The data stays on the user's computer, with no account and no server of mine in between. That changes the kind of problem to solve. There is no quick deploy to fix a mistake: every version has to open the database already on the user's machine, work offline and use little memory, because the app may sit in the tray all day.

The app is distributed for Linux as a DEB and an AppImage. The [project site](https://lifeboard.nathanmota.dev) has a video and interactive demos.

## Architecture

![Life Board architecture diagram](/projects/life-board/architecture.en.svg)

*The interface talks over HTTP to an API running on the same machine. The Google Calendar and GitHub integrations are optional.*

| Part | Role |
|---|---|
| React | Interface, with TanStack Router, React Query, Tailwind and shadcn/ui |
| Electron | Window, tray, shortcuts, notifications and updates |
| Rust API | Business rules, validation and sync, with axum |
| SQLite and files | Data in the database, uploads and pages on disk |

Electron starts the API as a separate process on a free `127.0.0.1` port, and the API exits by itself when the app closes. The interface has no direct access to Node: it only sees the functions the preload script exposes.

## Technical decisions

### Moving the back end from Node to Rust without losing data

The first version of the API was written in Node, with Fastify and Drizzle. That process alone took about 80 MB, a lot for an app that stays in the background. I rewrote the API in Rust, and the requirement was that **nobody should notice the switch**.

- **Tests first:** the back end's 175 test cases were translated to Rust before the implementation and enabled as each module was finished.
- **Recorded responses:** the old API produced a sample database and 41 reference responses that the new one has to reproduce.
- **Side-by-side comparison:** both APIs received 5,502 identical requests, valid and malformed, in two time zones. I compared the responses and the final database.
- **Existing data:** migrations keep the same Drizzle hashes, and secrets encrypted by Node still open.

The comparison found differences the tests had missed, such as uploads with accented file names, which failed, and text limits that counted emoji differently. It also exposed an old search bug in the Node version, which returned deleted items.

| API process memory | Node | Rust |
|---|---:|---:|
| Window just opened | 82.9 MB | 13.4 MB |
| After 5 minutes | 76.5 MB | 13.8 MB |

### Why the app still uses Electron

With the API in Rust, replacing Electron with **Tauri** looked like the natural next step. Before migrating everything, I built a prototype with pass criteria set in advance and measured both on my machine, running Linux, Wayland and an NVIDIA card.

| Measure | Electron | Tauri |
|---|---:|---:|
| Memory after 5 minutes | 449 MB | 529 MB |
| Startup to dashboard | 607 ms | 1,025 ms |
| Average smoothness | 178 fps | 61 fps |

On Linux, Tauri uses WebKitGTK, which turns GPU acceleration off in this setup. The table shows Tauri with the GPU forced on; in the default mode, memory dropped to 352 MB, but scrolling got visibly worse. These numbers apply to that machine, not to every case, but they were enough to **stop the migration** and invest in Electron itself.

The gain came from somewhere else: closing the app to the tray now destroys the window instead of just hiding it. In testing, that cut the background total from 327 MB to 224 MB, and reopening takes about 0.2 seconds.

### Two-way Google Calendar sync

Every change is saved to the local database first and responds right away. A background worker sends it to Google afterwards, so the calendar works offline.

- **Grouped edits:** several changes to the same event become a single request with the final values.
- **Conflicts:** each update carries the version the app knew about (`If-Match`). If the event changed on Google in the meantime, Google wins and the user is told.
- **A partial failure deletes nothing:** an event is only removed for no longer existing on Google after every page of the calendar has arrived.
- **Retries:** when offline or rate limited, the change stays pending and is sent again at increasing intervals.

Sign-in uses OAuth 2.0 with PKCE and opens in the default browser, not in an embedded window, which Google blocks.

### Secrets protected by the system

The GitHub token and Google credentials are stored with **AES-256-GCM**. The key is protected by the operating system's keyring, and Electron hands it to the API over standard input, never as an argument or environment variable that other processes could read. Without a real keyring on Linux, the app refuses to open rather than store the key unprotected.

## Quality and delivery

- More than 400 tests in **Rust**, plus interface and Electron tests with **Vitest**.
- 117 E2E tests with **Playwright** on the real app, with a real database, encryption and keyring, and local servers standing in for GitHub and Google.
- A quality gate on every pull request: coverage can't drop, 80% of changed lines need tests and a performance loss above 20% blocks the merge.
- Releases through **GitHub Actions**, with in-app updates: the package is verified, and nothing is downloaded or installed unless the user asks.
