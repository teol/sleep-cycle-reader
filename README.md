<div align="center">

<img src="resources/icon.png" width="112" height="112" alt="">

# Sleep Cycle Reader

**Your Sleep Cycle history, on your own computer.**

Every night on one clock, your sleep over the months, and what your notes have to do with it.<br>
No account, no cloud: your nights never leave your machine.

[**Download for macOS, Windows or Linux**](https://github.com/teol/sleep-cycle-reader/releases/latest)

[![Latest release](https://img.shields.io/github/v/release/teol/sleep-cycle-reader?label=latest&color=252c73)](https://github.com/teol/sleep-cycle-reader/releases/latest)
[![MIT license](https://img.shields.io/badge/license-MIT-4650ae)](LICENSE)
![macOS, Windows, Linux](https://img.shields.io/badge/macOS%20·%20Windows%20·%20Linux-6f79c6)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.webp">
  <img src="docs/images/overview-light.webp" alt="The Overview: each of 240 nights drawn as a bar from bedtime to wake time, under the sentence “You sleep 7h 30m a night, usually from 11:25 PM to 7:14 AM.”">
</picture>

<p align="center"><sub>Every screenshot shows invented nights, not anyone's real sleep.</sub></p>

## Why you might like it

[Sleep Cycle](https://sleepcycle.com) records a lot about your nights, but its app shows them a few at a
time. Sleep Cycle Reader takes the export of your **whole history** and lets you look at all of it at
once:

- **See every night at a glance.** Each night is a bar on the clock, from bedtime to wake time, colored
  by sleep quality.
- **Follow your sleep over months.** Time asleep, quality, snoring, time to fall asleep, noise and the
  other measurements, by day, week or month.
- **Find what goes with better nights.** If you tag your nights with notes in Sleep Cycle (coffee,
  workout, stress…), see how the nights with each note differ from the others.
- **Keep it private.** Everything stays on your computer, and you can lock it with a password.

## Get started

### 1. Install the application

Download the file for your computer from the
[latest release](https://github.com/teol/sleep-cycle-reader/releases/latest):

| Your computer               | File to download                                                  |
| --------------------------- | ----------------------------------------------------------------- |
| Mac with Apple silicon (M…) | `…-mac-arm64.dmg`                                                 |
| Mac with an Intel processor | `…-mac-x64.dmg`                                                   |
| Windows                     | `…-win-x64.exe`                                                   |
| Linux                       | `…-linux-amd64.deb` (Debian, Ubuntu) or `…-linux-x86_64.AppImage` |

Not sure which Mac you have? Open the Apple menu → **About This Mac**: “Chip: Apple M…” means Apple
silicon.

**The first time, your computer will warn you** that the application comes from an unknown developer.
That is because it is not signed with a paid developer certificate, not because something is wrong.

<details>
<summary><strong>macOS</strong>: open it anyway</summary>

Open the application once and close the warning. Then go to **System Settings → Privacy & Security**,
scroll down and choose **Open Anyway**. macOS remembers your choice.

</details>

<details>
<summary><strong>Windows</strong>: run it anyway</summary>

In the blue SmartScreen window, choose **More info**, then **Run anyway**.

</details>

<details>
<summary><strong>Linux</strong>: <code>.deb</code> or AppImage</summary>

Prefer the `.deb` on Ubuntu 24.04 and later, whose security restrictions can prevent AppImages from
starting. Install it with `sudo apt install ./sleep-cycle-reader-….deb`. To use the AppImage, make it
executable first (`chmod +x`, or **Properties → Allow executing as program**).

</details>

<details>
<summary>Check that your download is intact (optional)</summary>

Each release lists a `SHA256SUMS` file. Compare it with the checksum of your file: `shasum -a 256 <file>`
on macOS or Linux, `Get-FileHash <file>` in Windows PowerShell.

</details>

### 2. Export your nights from Sleep Cycle

In the Sleep Cycle app on your phone:

- **iPhone:** **Profile → More → Account → Export Database to CSV**.
- **Android:** **Profile → More → Database → Export Database to CSV**.

Menus can move between versions of Sleep Cycle: if you cannot find the option, see
[Sleep Cycle's help page](https://support.sleepcycle.com/hc/en-us/articles/12221835792796-I-d-like-to-export-my-data-from-Sleep-Cycle).
Then send the file to your computer, by AirDrop, by email to yourself or through a cloud drive. It is
usually called `My complete sleep data.csv`.

### 3. Open it

Drag the file into the Sleep Cycle Reader window, or choose **Import**. That's it.

To add your latest nights later, export again and import the new file: the nights already there are
recognized and skipped.

## A tour

### Overview: all your nights on the clock

The first view draws every night as one bar, from bedtime to wake time, over a sky that follows the
hours. Each bar is shaded by sleep quality, as the legend under the chart shows. A sentence sums up how long and when you usually sleep;
the figures below give your average quality, the share of your time in bed spent asleep, the nights that
reached 8 hours and your regularity. Naps and other rare sessions at unusual hours are cut at the edge
of the chart and counted below it.

### Journal and night details

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/night-dark.webp">
  <img src="docs/images/night-light.webp" alt="The Journal lists nights with their quality, time asleep and notes; the details of one night are open on the right.">
</picture>

The **Journal** lists your nights, which you can sort by date, quality, time asleep and more. Choose
any night, here or in a chart, to see **everything Sleep Cycle measured** that night: bedtime and wake
time, snoring, coughing, breathing disruptions, noise, light, weather, steps, alertness… Use the ← and
→ keys to move to the previous or next night, and Escape to close.

### Trends: your sleep over the months

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/trends-dark.webp">
  <img src="docs/images/trends-light.webp" alt="Trends: time asleep and sleep quality over eight months, with a 14-day average, and averages by day of the week.">
</picture>

Time asleep and quality on the same dates, with a 14-day average, and which day of the week you sleep
longest. Below, **All measurements** draws the charts of Sleep Cycle's statistics tab: regularity,
bedtime, wake time, quality, time in bed, time asleep, time to fall asleep, snoring, breathing
disruptions, coughing, noise, steps and light. Group them by day, week or month. Pointing at one chart
shows the same date in all the others.

### Effects: what your notes go with

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/effects-dark.webp">
  <img src="docs/images/effects-light.webp" alt="Note effects: one row per note (Coffee, Glass of wine, Late dinner, Reading, Stress, Workout), one column per measurement, with differences marked Better, Worse or No clear effect.">
</picture>

If you add notes to your nights in Sleep Cycle, **Effects** compares the nights with each note to all
your other nights: one row per note, one column for quality, time asleep, time to fall asleep,
regularity and snoring. It shows the notes recorded on at least five nights; you can change that
minimum.

A difference is marked **Better** or **Worse** when its 95% confidence interval leaves out zero, and
faded as **No clear effect** otherwise. Some differences can still look clear by chance. Falling asleep
sooner and snoring less count as better. Choose any difference to open it in **Compare**, or choose a
note in a night's details to find its row, if that note is on enough nights.

### Compare: any two groups of nights

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/compare-dark.webp">
  <img src="docs/images/compare-light.webp" alt="Compare: snoring time by note, with nights tagged Glass of wine set against all other nights.">
</picture>

Rank your notes, cities, weather or days of the week by one of seven outcomes (sleep quality, time
asleep, time in bed, time to fall asleep, regularity, snoring time or sleep efficiency), then put two
groups of nights side by side: with and without a note, or any two sets of conditions you define.

<details>
<summary>More about Compare</summary>

- Each group is compared with **the other nights** in view, not with an overall average that includes
  the group itself. A night with several notes counts in each of them.
- **Define A and B** combines separate conditions and dates for each side. Both sides stay within the
  filters already set for the whole window; nights in both groups are counted as overlap. An empty side
  means all nights in view.
- Nights where a measurement was not recorded are left out of its averages. Groups with fewer than five
  measured nights on either side are marked **Low sample**.
- Differences in percentages are in percentage points (`pp`); differences in durations are in
  minutes. Arrows show a higher or lower number, not better or worse health.

</details>

### Filters and search

The bar at the top applies to every view: the last 30 days, 90 days or year, any dates you choose, a
minimum quality, and a search through notes and cities. **Filters** adds everything else: notes to
include or exclude, cities, weather, days of the week, snoring, bedtime and wake time windows (even
across midnight), and ranges for any measurement. Changes take effect when you choose **Apply
filters**. Next to each choice is the number of its nights among those your other rules leave, next to
each exclusion the number of nights it removes, and below the editor the number of nights that match
everything.

### Shortcuts

| Action                  | Keys                                      |
| ----------------------- | ----------------------------------------- |
| Search notes and cities | `/`, or `Ctrl`/`Cmd` + `F` on the desktop |
| Previous or next night  | `←` `→` while a night is open             |
| Close a panel           | `Escape`                                  |
| Import a file           | `Ctrl`/`Cmd` + `O` on the desktop         |
| Overview … Effects      | `Ctrl`/`Cmd` + `1` to `5` on the desktop  |
| Settings                | `Ctrl`/`Cmd` + `,` on the desktop         |

The sun and moon buttons choose a light or dark theme; until you choose, it follows your system.

## Reading the numbers

- **None of this is medical advice.** Sleep Cycle's measurements are estimates from a phone, and the
  8-hour target is a general guideline, not a recommendation for you.
- **A note that goes with a difference does not cause it.** Notes often come together (a late dinner
  with a glass of wine), and season, schedule or travel can explain a difference too. Look at many
  nights rather than one.
- **With many notes, a few differences will look clear by chance.** Consecutive nights also resemble
  each other, which makes differences look surer than they are. And a night without a note does not
  prove that the thing did not happen.
- **A missing measurement is not a zero.** Nights where something was not recorded are simply left out.
- **Times are those of the clock where you slept.** The export has no time zone, so travel and daylight
  saving changes can look odd.

## Your data stays yours

- **Nothing is sent anywhere.** No account, no analytics, no tracking, no cloud sync. Fonts and icons
  are part of the application.
- The only connection the application makes is to GitHub, to check for updates, and only when you ask
  or turn on the check at startup. GitHub then sees your IP address, as for any download, but no sleep
  data and nothing that identifies your installation.
- Your nights are kept in one file, `sleep.sqlite`, in the folder below. Uninstalling the application
  does not delete it.

| System  | Data folder                                         |
| ------- | --------------------------------------------------- |
| macOS   | `~/Library/Application Support/Sleep Cycle Reader/` |
| Windows | `%APPDATA%\Sleep Cycle Reader\`                     |
| Linux   | `~/.config/Sleep Cycle Reader/`                     |

### Password

Open **Settings** (the gear button) and choose **Set a password…** to encrypt all your nights. The
application then asks for the password each time it opens, and nothing can be read before. You can also
choose **Lock now**, or lock after 5, 15 or 60 minutes without use. On macOS, where the application keeps
running without a window, closing the window locks it too.

> [!IMPORTANT]
> **Nobody can recover a forgotten password**, not even the author. You can then start again with an
> empty database and import your export again.

<details>
<summary>Forgot your password? How to try again later</summary>

When you start again, the encrypted database stays in the data folder as `sleep-locked-<date>.sqlite`,
sometimes with a `sleep-locked-<date>.sqlite-wal` file that holds its latest nights. To try it again:

1. Quit the application completely (on macOS, **Quit** from the menu, not only the window).
2. Move `sleep.sqlite` and any `sleep.sqlite-wal` and `sleep.sqlite-shm` out of the folder, and keep
   them: they hold the nights imported since.
3. Copy `sleep-locked-<date>.sqlite` as `sleep.sqlite` and, if it exists,
   `sleep-locked-<date>.sqlite-wal` as `sleep.sqlite-wal`. Never mix in a `-wal` file from another
   database, and leave out the `-shm` file: SQLite rebuilds it.

</details>

<details>
<summary>What a password protects, and what it does not</summary>

- **Only the database is encrypted.** Your CSV exports and any earlier backups stay readable: delete
  them, or keep them somewhere safe. Traces of the previous database may also remain in the free space of
  the disk, which only full-disk encryption (FileVault, BitLocker, LUKS) covers.
- A password protects the files, not a running session: a malicious program on your computer can read
  what an unlocked application shows.
- The database is encrypted with AEGIS-256, which also detects modifications. Its key is derived from
  the password with Argon2id (256 MiB, 3 passes), so each guess is slow and expensive; this is also why
  unlocking takes a moment. Versions older than this feature cannot open an encrypted database.

</details>

### Backups

The application does not make backups for you. To keep a copy, **quit it completely first**, then copy
the whole data folder (not only `sleep.sqlite`: the files next to it can hold your latest nights)
somewhere safe. Restore it the same way, with the application closed. Keeping your Sleep Cycle export
is a good backup too: you can always import it again.

### Updates

Open **Settings** and choose **Check for updates**. Nothing is downloaded or installed until you ask,
and your nights are kept.

| System                    | What happens                                                             |
| ------------------------- | ------------------------------------------------------------------------ |
| Windows, Linux (AppImage) | The application downloads the new version, then restarts into it.        |
| Linux (`.deb`)            | The same, after your system asks for an administrator password.          |
| macOS                     | The release page opens in your browser: replace the application by hand. |

macOS only lets an application replace itself when it is signed with an Apple developer certificate,
which this project does not have. **Check when the application opens** is off by default; when it is on
and a new version exists, the gear button shows a dot. Versions 0.1.5 and earlier have no update check:
install a newer release over them once.

An AppImage whose file name contains a version, as in the releases, is replaced by a file named after
the new version, so a shortcut to the old file stops working. Rename it without a version number, for
example `Sleep-Cycle-Reader.AppImage`, to keep the same name after each update.

## Questions

<details>
<summary><strong>Is this an official Sleep Cycle app?</strong></summary>

No. It is an independent, free and open-source project, not affiliated with or endorsed by Sleep Cycle
AB. It only reads the file that Sleep Cycle lets you export.

</details>

<details>
<summary><strong>Does it cost anything?</strong></summary>

No. It is free, under the [MIT license](LICENSE).

</details>

<details>
<summary><strong>The import was refused. What now?</strong></summary>

The message says what was wrong, and nothing is imported until the whole file is valid, so you never end
up with half a file. Sleep Cycle Reader reads the CSV export with its current columns; an older or newer
layout may not be supported yet. You can [open an issue](https://github.com/teol/sleep-cycle-reader/issues)
with the error message, but **never attach your export**: it contains your sleep history, notes and
cities.

</details>

<details>
<summary><strong>I edited my export and imported it again, but nothing changed.</strong></summary>

A night already imported is recognized by its bedtime and wake time, and skipped rather than replaced.
Only new nights are added.

</details>

<details>
<summary><strong>Why is one of my notes split into several?</strong></summary>

Sleep Cycle separates the notes of a night with colons, so a colon inside a note also splits it. Commas,
semicolons, `|` and line breaks split notes too. Upper and lower case and extra spaces are ignored, so
“Coffee” and “coffee ” are the same note.

</details>

<details>
<summary><strong>Can I use it on my phone, or in a browser?</strong></summary>

It is a desktop application. People comfortable with a terminal can also run it as a local web server
and use it in a browser on the same computer: see [the development guide](docs/development.md).

</details>

## Contributing

Bug reports and ideas are welcome in the [issues](https://github.com/teol/sleep-cycle-reader/issues).
To run the application from source, build it or change it, see
[the development guide](docs/development.md); the API is described in
[`server/README.md`](server/README.md). Please use invented data only, never your own export.

## License

[MIT](LICENSE). Sleep Cycle is a trademark of Sleep Cycle AB, used here only to say which exports this
application reads.
