# Guitauri

Guitauri listens to a guitar through a microphone or an audio interface and
judges whether the notes of a score were played.

*   **Wait mode**: the score moves on once a step is played right. Time does not
    matter.
*   **Tempo mode**: play along with a metronome. Every note is judged on whether
    it was right, and on how early or late it came. A range of bars can be
    looped, and sped up automatically when a pass goes well.
*   **Chord changes**: strum two chords in turn and see how many changes fit
    into a minute.
*   **Chord check**: pick the strings of a chord one by one to hear that each
    rings, then strum it.
*   **Chord progression**: chords written bar by bar, such as a twelve-bar
    blues, to play in turn while the score waits or in time.
*   **Strumming**: a pattern of strums down and up, played along with the
    metronome and judged by its rhythm.
*   **Tuning**: the six strings tuned one by one, each ticked off once it is
    in tune.
*   **Today**: a short plan for the day made from what was practised before,
    the minutes practised this week, and the bars that go wrong most often.
*   **Courses**: routines that follow each other, the way the modules of a
    course of lessons do, with how far you are in each.
*   **Routines**: a plan of your own instead, put together from scores, chord
    changes and timed practice, each item with a note and links to the lesson
    it belongs to.
*   **Library**: built-in exercises and imported Guitar Pro or MusicXML scores,
    each with the best speed reached.
*   A tuner, a metronome and a measurement of the audio latency.

It is a web app, packaged for the desktop with [Tauri](https://tauri.app/).
Scores are rendered and read with [alphaTab](https://alphatab.net/). The
interface comes in English and Traditional Chinese, and follows the language of
the system unless another is set. It is laid out for a desktop or a tablet; a
phone is too small to practise from.

## Running

```sh
pnpm install
pnpm dev        # This machine: http://localhost:5173
pnpm dev:lan    # Other devices on the network: HTTPS, self-signed certificate
pnpm test       # Tests of the detection core
```

Browsers only let pages on `localhost` or HTTPS use the microphone. Other
devices therefore need the `https://` address that `pnpm dev:lan` prints, and
have to accept the certificate warning. The microphone that is used is the one
of the device showing the page.

## Desktop app

Tauri wraps the same web app as a desktop app, which needs neither a server nor
HTTPS.

```sh
pnpm app:dev                     # A window that reloads as the code changes
pnpm app:build --bundles nsis    # The Windows installer
```

The installer is written to `src-tauri/target/release/bundle/nsis/`, the bare
executable to `src-tauri/target/release/guitauri.exe`. The Rust side in
`src-tauri/` only opens the window and updates the app; everything else lives in
the web front end.

The window has no title bar of the system's. The page draws one: the name,
room to drag the window by, and the buttons that minimize, maximize and close
it. `pnpm tauri build --debug --no-bundle` builds the app without an installer
and without the key, to try such things out.

The icon is drawn three times, in `src-tauri/icons/icon.svg`, with fewer and
heavier lines for 32 pixels and below in `icon-small.svg` next to it, and as
the front layer of the icon on Android in `icon-android.svg`: smaller around
the centre and without its frame, as a launcher cuts it to a shape of its
own. The other files there, and the icons in the Android project, are made
from those three.

A build signs the installer, so the private key has to be in the environment, or
the build fails:

```sh
export TAURI_SIGNING_PRIVATE_KEY="$(cat ~/.tauri/guitauri.key)"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""
```

### Updates

On startup the desktop app asks GitHub Releases for a newer version. When there
is one, the button on the setup screen turns into *Update to x.y.z and
restart*. Pressing it downloads the installer, verifies its signature, installs
it and starts the new version. *Check for updates* asks again at any time. The
browser version has no such button: reloading the page is the update.

To release a version:

1.  Set the new version in `src-tauri/tauri.conf.json`, `package.json` and
    `src-tauri/Cargo.toml`, and commit. The first of them is what the app goes
    by.
1.  Tag the commit with the same version and push both:
    `git tag v0.2.0 && git push origin main v0.2.0`.
1.  GitHub Actions (`.github/workflows/release.yml`) runs the tests, builds and
    signs the Windows installer, and publishes it as a release, together with
    the `latest.json` that the updater reads. Then it builds the Android
    package and adds it to the release.

The signing key lies in `~/.tauri/guitauri.key` and in the repository secret
`TAURI_SIGNING_PRIVATE_KEY`, never in the repository itself. Installed copies
only accept updates signed with this key. If it is lost they can never be
updated again, so keep a backup.

## Android

The same app is built for Android, as a package (`.apk`) for phones and
tablets with a 64-bit ARM processor, which is nearly all of them. Each release
has one, `Guitauri_x.y.z_android_arm64.apk`. To install it, Android has to be
allowed to install apps from where the file is opened, the browser or the
file manager. The app asks for the microphone when it first listens.

It does not update itself: a newer package is installed over the one that is
there, and what is stored in it stays. The setup screen has a link to the
releases.

The screens are laid out for a window as wide as a tablet's. On a phone
everything is there, but much of it is cramped. In a window narrower than 640
pixels, as a phone held upright has, the navigation lies along the bottom.

To build it, the Android SDK with an NDK and a JDK of version 17 or 21 have
to be installed, and the build told where they are:

```sh
export ANDROID_HOME=~/AppData/Local/Android/Sdk
export NDK_HOME="$ANDROID_HOME/ndk/<version>"
export JAVA_HOME="<a JDK 17 or 21>"
pnpm tauri android build --apk --target aarch64
```

The package is written to
`src-tauri/gen/android/app/build/outputs/apk/universal/release/`. The Android
project in `src-tauri/gen/android/` was made by `pnpm tauri android init` and
is part of the repository, with these changes: it asks for the microphone, it
keeps the page clear of the bars of the system, it has the icon of the app,
and it signs a release with the key that `keystore.properties` next to it
names:

```properties
storeFile=<path to the keystore>
password=<its password, which is also that of the key>
keyAlias=guitauri
```

That file and the keystore are not part of the repository. Without them a
release is built unsigned, and Android does not install an unsigned package.
The keystore lies in `~/.tauri/guitauri-android.jks`, with its password next
to it. For GitHub Actions to build the package, the repository needs two
secrets: `ANDROID_KEYSTORE`, the keystore in Base64, and
`ANDROID_KEYSTORE_PASSWORD`. Until they are set, a release gets no package by
itself; once they are, running the workflow by hand with the tag of a release
adds one to it. As with the key for Windows: a package is only installed over
one signed with the same key, so keep a backup.

## Electric guitar

Plug the guitar into a USB audio interface with an instrument (Hi-Z) input and
choose that interface under *Input device*. Nothing else needs setting up:

*   When the interface has several inputs, the app listens to the loudest
    channel and shows which one next to the name of the device.
*   When the level meter turns red and says *Overload*, turn down the input
    gain on the interface.
*   The app has to hear the dry signal. Distortion and heavy effects blur what
    it judges chords by. To hear an amplifier sound while playing, apply it to
    the monitoring only, not to what is recorded.

Judging an electric guitar has so far only been tested on synthesized signals,
including mains hum at 50 and 60 Hz and notes up to the 24th fret. There are no
real recordings yet.

## Using it

The app has four screens, reached from the rail on the left.

1.  **Setup**, once, and again after changing microphone, interface or
    headphones:
    *   Choose the input under *Input device* and press *Start listening*.
        Strum hard once: the level should stay in the range marked *Just
        right*.
    *   Tune the six strings with the *Tuner*. Play one open string at a time.
        *Auto* works out which string it is; a string can also be chosen by
        hand.
    *   Measure the latency before using tempo mode. See the section on tempo
        mode.
    *   *Strictness* has four settings. *Game* is for playing along: a
        chord counts although some of its strings do not sound. The single
        thresholds behind them can be changed under *Advanced*.
    *   The *Metronome* has several sounds. All but *High* are for
        headphones; see the section on tempo mode.
    *   *Language* sets the language of the interface.
1.  **Library**: choose a built-in exercise, or import scores under *My
    scores*: drop the files onto the box there, or press *Choose files*.
    Several can be taken at once, and each that cannot be read is named
    with the reason. Imported scores are kept on the device, in the
    browser's storage. *Chord changes* is opened from here as well.
1.  **Practice**: choose the mode and, if only a passage is wanted, the bars,
    then press *Start*.
    *   Wait mode: play what the score marks. It moves on to the next note once
        the current one is judged right.
    *   Tempo mode: after a bar of count-in, play in time. *Play along*
        opens what can go with it: *Backing* lets the other tracks of the
        score play, *Guide* the track that is practised, and under
        *Recording* audio of your own can be added to the piece.

    The screen fills the window. At the top are the controls, a strip with
    every bar of the piece, and what is due now with how it is going. Below,
    the score scrolls in a pane of its own and follows the playing. Dragging
    across the strip of bars chooses which to play; the strip also shows
    where the playing is and how each bar went.

    Under each note the score shows how it went. When the session ends, the
    results open beside the score: every pass, how early or late the notes
    came, and which bars went wrong.
1.  **Today** lists what to practise today and starts each item set up as it
    should be. The plan is a warm-up, the first built-in exercise not yet
    mastered at full speed, the one after it, and chord changes with the first
    pair of chords that does not yet reach 40 changes a minute. With *New
    routine* the plan becomes one of your own; see the section on routines.

### Reporting a misjudgement

Every session is recorded from the moment it starts. When something was judged
wrongly, write what into the field under the results and press *Export sample
(WAV + JSON)*. The two files share a name, made of what was practised and the
starting time, such as `open-strings_20261127-090544.wav` and `.json`.

In the JSON, `acceptedAtSeconds` and `onsetsSeconds` count from the beginning
of the recording, so they can be laid directly over the audio. For tempo mode
it also holds, for every pass, the speed, the time at which each note was
expected to be detected (`expectedSeconds`) and the outcome, and which tracks
played along (`playedAlong`, counted from one) or which stems of a recording
(`recording`, with its tempo and where its first bar begins). For chord changes
it holds every strum that was told to be one of the two chords, with the time
it began and whether it counted. A recording is kept for ten minutes at most.

## Chord changes

Choose two chords, how long to count for, and press *Start*. The chords to
choose from are open chords, sevenths, suspended and added chords, chords over
another bass note, power chords and a few barre chords; the list is for the
first or the second chord, whichever is marked above it. After a countdown
of three clicks, strum the two chords in turn, once each. Every time the chord
that is due is heard, the count goes up and the other chord is due. Either
chord may come first, and strumming a chord again changes nothing. Two clicks
mark the end. The result is given in changes a minute, next to the best so far
with the same two chords.

*Judging* decides what counts as the chord:

*   **Loose**, the default: it is enough that the strum can be told from the
    other chord of the pair. Each chord is known by its marks: those of its
    notes that the other chord lacks, and that none of the other chord's notes
    has as an overtone. E major against E minor comes down to one note, the
    G sharp against the G. A strum is the chord whose marks sound at least
    twice as strongly as the other's. A string that is dead or buzzes does not
    matter. Nor is a third chord caught: it is taken for whichever of the two
    it shares more notes with.
*   **Strict**: every string of the chord has to sound, as in the other modes.

A chord is known by its notes, not by where the fingers are. A fingering that
doubles a note an octave up, or leaves such a double out, is the same chord:
C add 9 with the first string open or on its third fret, A as a barre on the
fifth fret. So is a power chord anywhere on the neck. Where another common
fingering sounds other notes, it counts as well: G without its fifth string
or as a barre, C as a barre.

A chord over another bass note differs from the plain chord in that note
alone, and a lower string that sounds a note of the chord is otherwise let
pass. Between two such chords the bass note decides, also when every string
is asked for.

A strum is judged 0.2 s after it begins. It begins with an attack or, since
a strum over strings that still ring often shows none, with a rise of the
level by 4 dB. The clicks are pitched above what the detector listens to, so
through speakers they are not taken for strums.

## Chord check

Choose a chord under *Chord check* in the library and press *Open*. What
opens is a piece like any other, made from the fingering of the chord: hold
the chord and pick its strings one at a time, from the lowest, then strum
it, four times over. In wait mode each string has to be heard before the
next is asked for, so a string that a finger mutes holds the check up until
the finger is moved. The chord is shown as a diagram above the score.

Every chord that changes can be counted between can be checked. The card
above the score changes to another chord, and for a chord that is listed
with more than one fingering, such as G without its fifth string, to
another fingering.

As a piece, a check has an id by which a routine asks for it: `chord-check:`
and the name of the chord. For another fingering than the usual one, a colon
and the fingering follow, a character for each string from the sixth to the
first, the fret or an `x` for a string that is not played:
`chord-check:G:3x0003`, or `chord-check:A:x0222x` for A without its first
string. Any fingering can be asked for that sounds notes of the chord and no
others, on two strings at least, up to the ninth fret.

## Chord progression

Under *Chord progression* in the library, write chords bar by bar and press
*Open*: `G7*4, C7*2, G7*2, D7, C7, G7, D7` is a blues in G.

*   Bars are set apart by commas or spaces.
*   A bar holds one chord, or two or four joined by hyphens, which share it
    evenly: `G-D, Em-C`.
*   An asterisk and a number have a bar so many times: `G7*4`.
*   A chord can come in another fingering, written as for a chord check:
    `G:3x0003`.

What opens is a piece like any other, in four-four at 60 beats a minute:
every chord is strummed once where it begins and left to ring. In wait mode
the score waits for each chord; in tempo mode the chord has to come on its
beat, at up to twice the speed. The chords are shown as diagrams above the
score. Each chord is judged as in the other modes: every string of it has to
sound.

As a piece, a progression has an id by which a routine asks for it,
`chord-progression:` and the bars with commas between them and no spaces:
`chord-progression:G7*4,C7*2,G7*2,D7,C7,G7,D7`. It can have 64 bars, and
the id 200 characters.

## Strumming

Under *Strumming* in the library, set a pattern, a tempo and a number of
bars, and press *Start*. After a bar of count-in, strum the pattern along
with the clicks. Each place of the bar shows what the hand does there: a
strum down, a strum up, a strum on muted strings, or nothing while the hand
passes over the strings. Pressing a place changes it. A bar has as many
beats as are set, each with one to four places, so that four beats of two
places are eighth notes.

Only the time of each strum is judged. A strum counts for the stroke whose
time it falls near, within 0.12 s or half the way to the next stroke; of two
strums near one stroke the nearer is the stroke. A stroke without a strum is
missed, and a strum where the pattern has none is one too many. Which way
the hand went is not heard, nor which chord is held: any chord will do, or
muted strings. A run went well when nine strokes in ten came on time and no
more than one strum in ten was one too many.

While a run goes, each place shows how it went the last time round, until
it comes up again in the next bar. Once the run is over the pattern can be
changed at once; the result below stays that of the run.

A strum is heard as an attack is, by the spectrum rising, only that less of
a rise is asked for: a chord strummed again over itself brings less that is
new than a single note does. A soft strum that crosses the strings slowly
is heard by the rise of a few hundredths of a second taken together. What
is much quieter than the strums before it, a hand that lands on the strings
or slides along them, is none. As long as a strum keeps rising it is one
strum, so two cannot follow each other within a tenth of a second. Its time
is where it rose most in its first 45 ms: a slow strum touches a first
string faintly before the hand comes down on the rest.

Written down, a pattern is one character to a place: `D` down, `U` up, `X`
on muted strings, `-` none. `D-DU-UDU` in four beats is eight eighth notes;
`D--DUD` in six beats is a bar of six eight, counted in eighths.

## Tuning

*Tuning* in the library follows the guitar being tuned. Pluck one string at
a time and let it ring: the string that sounds shows how far it is from its
pitch, and is ticked off once it stays within 5 cents of it for 0.6 s. The
strings can be tuned in any order, and a string that was in tune stays
ticked off. A routine can set another distance than 5 cents.

## Routines

A routine is a list of things to practise, in order, that takes the place of
the plan the app makes. It is meant for following a course or a teacher: the
routine says what to practise this week, and points to the lessons without
holding any of them.

*New routine* on the Today screen opens an empty one. An item is one of five
kinds:

*   **Score or exercise**: a piece of the library in wait mode or in tempo
    mode, with the speed to begin at. The check of a chord is such a piece,
    and so is a chord progression.
*   **Chord changes**: two chords, the time to count for, and loose or strict
    judging.
*   **Strumming**: a pattern, the beats of its bar, a tempo and the bars of
    a run. The tempo can be left to the player: the item then opens at the
    tempo the pattern was strummed at last, and before it ever was, at the
    one the strumming screen is set to.
*   **Tuning**: the six strings, each to within so many cents.
*   **Timed practice**: anything the app cannot judge, such as strumming along
    with a song or an exercise for the fretting hand. A timer runs for the
    minutes the item is given, with a metronome if wanted, which marks the
    first beat of a bar of as many beats as are set, and three clicks mark
    the end. The app does not listen; the time counts towards the day.
    Time that is stopped within 15 s is not kept.

Every item has the minutes it is given, an optional title and note, and up to
eight references. A reference is a label with an address on the web, or
without one for what is not on the web, such as a page of a book; it can name
a place in it, such as a time in a video. The routine itself has references
too, up to 24, for the lessons it goes with. A link opens in the browser of
the system. Only addresses beginning with `http://` or `https://` are kept,
and nothing behind a link is fetched or stored.

The chords of an item can be left to the player: the two chords to change
between, or the chord to check. What the item names is then where it begins,
and whatever is chosen on the day counts as the item practised. That is for
what a course leaves open, such as the chord that goes worst.

Items are told apart by an id that stays when they are renamed or moved, so
the record of a timed item survives both. An item for a score that was
removed from the library stays in the routine and cannot be started until
another score is chosen for it.

*Planned from* on the Today screen switches between the routines and the plan
the app makes. An item is ticked off once it was practised that day.

### Goals

A routine can have goals, which are shown under its plan with how far the
player is:

*   **Changes a minute** between two chords. It is reached once a run that
    was counted to the end came to as many, whenever that was.
*   **A speed to reach** with a piece in tempo mode, in percent of the tempo
    it is written in. It is reached by a pass at that speed or above in which
    nine notes in ten were hit.
*   **A strumming tempo**: a pattern at so many beats a minute. It is reached
    by a run at that tempo or faster that went well.
*   **Something to tick off**, for what only the player can tell: knowing a
    chord by heart, having played a song to someone.

For a routine that is a part of a course, the way on to the next part is
below the goals. It is open whether the goals are reached or not: they are
there to show progress, not to hold anyone back.

### Courses

A course is a row of routines that follow each other, the way the weeks or
modules of a course of lessons do. It is a thing of its own: a routine
knows nothing of the course it is a part of, and is a part of one at most.
The *Courses* screen lists the courses, each with how many of its parts have
their goals reached and where the player is, and opens one:

*   Its parts stand in the order they are taken up, and can be moved up and
    down. Each shows its goals and whether the day is planned from it.
*   *Practise* plans the day from a part. *Edit* opens the routine, where its
    items and goals are.
*   *Take out* makes a part a routine on its own again, and a routine that
    is on its own can be taken in. *New part* adds an empty one.
*   *Export as a file* saves the course with all its parts.
*   *Delete the course* deletes it together with its parts. What was
    practised stays in the record.

*Import a course* reads a file. When a course of the same name is there
already, the app asks whether to bring it up to date or to keep both. Brought
up to date, the parts of the file take the place of the old ones, and what
the player made of the course is kept as far as it can be told: a goal that
was ticked off stays ticked off where the part at the same place has a goal
of the same words, and a day that was planned from one of its parts is
planned from the part at the same place. The records of practice are not
touched; only timed items, which are known by their item, begin anew.

### Routines as files

*Export as a file* in a routine saves it as `<name>.guitauri.json`, and
*Import routine* on the Today screen reads such a file. That is how a routine
gets from the desktop app to a browser, to another device or to another
player.

A course is exported on its own screen, into one file with all its parts.

The file is plain data, marked `"format": "guitauri-routines/8"`:

```json
{
  "format": "guitauri-routines/8",
  "course": "First steps",
  "routines": [
    {
      "name": "Week one",
      "references": [
        { "label": "Lesson 3", "url": "https://example.com/lessons/3" }
      ],
      "goals": [
        { "kind": "changes", "chords": ["A", "D"], "perMinute": 30 },
        { "kind": "speed", "piece": "c-major-scale", "speed": 120 },
        { "kind": "strum", "pattern": "D-DU-UDU", "bpm": 100 },
        { "kind": "check", "label": "A and D by heart" }
      ],
      "items": [
        { "kind": "tuning", "minutes": 2 },
        { "kind": "piece", "piece": "chord-check:A", "minutes": 2 },
        {
          "kind": "strum",
          "pattern": "D-DU-UDU",
          "beats": 4,
          "bpm": 80,
          "bars": 8,
          "minutes": 3
        },
        {
          "kind": "changes",
          "chords": ["A", "D"],
          "seconds": 60,
          "strict": false,
          "minutes": 2
        },
        {
          "kind": "changes",
          "chords": ["D", "E"],
          "choose": true,
          "minutes": 2,
          "note": "The two that go slowest."
        },
        {
          "kind": "piece",
          "piece": "c-major-scale",
          "mode": "tempo",
          "speed": 70,
          "loop": true,
          "minutes": 5
        },
        {
          "kind": "timed",
          "title": "Strum along with a song",
          "minutes": 10,
          "bpm": 80,
          "note": "Down strums only.",
          "references": [
            { "label": "The book", "at": "p. 42" },
            { "label": "Video", "url": "https://example.com/v", "at": "1:20" }
          ]
        }
      ]
    }
  ]
}
```

The fields, all optional but those marked:

| Where | Field | What it holds |
| --- | --- | --- |
| File | `format` | Required: `guitauri-routines/8`. |
| | `course` | The course of every routine that names none. |
| | `routines` | Required: 1 to 50 routines. |
| Routine | `name`, `course` | Up to 120 characters each. |
| | `references` | Up to 24, for the lessons it goes with. |
| | `goals` | Up to 40. |
| | `items` | Up to 40, in the order to practise them. |
| Reference | `label` | Up to 120 characters. |
| | `url` | An address beginning with `http://` or `https://`. |
| | `at` | A place in it, up to 40 characters. Only shown. |
| Goal | `kind` | Required: `changes`, `speed`, `strum` or `check`. |
| | `chords`, `perMinute` | For `changes`: two chords, and 1 to 200. |
| | `piece`, `pieceName` | For `speed`: as for an item, one required. |
| | `speed` | For `speed`: 20 to 200, in percent. |
| | `pattern`, `beats`, `bpm` | For `strum`: as for an item. |
| | `label` | For `check`, required: what to tick off. |
| Item | `kind` | Required: one of the kinds below. |
| | `title`, `note` | Up to 120 and 2000 characters. |
| | `minutes` | 1 to 120. |
| | `references` | Up to 8. |
| | `piece`, `pieceName` | For `piece`: an id or a file name, one required. |
| | `mode`, `speed`, `loop` | For `piece`: `wait` or `tempo`, 20 to 200. |
| | `chords` | For `changes`, required: two different chords. |
| | `seconds`, `strict` | For `changes`: 10 to 600, and the judging. |
| | `choose` | For `changes` and chord checks: the player chooses. |
| | `bpm` | For `timed`: a metronome at 30 to 300, or none. |
| | `beats` | For `timed`: beats to a bar of it, 1 to 12; 4 if not given. |
| | `pattern` | For `strum`, required: a character to a place. |
| | `beats`, `bpm`, `bars` | For `strum`: 1 to 12, 40 to 200, 1 to 64. |
| | `bpm` | For `strum`, `null`: the player chooses the tempo. |
| | `cents` | For `tuning`: 2 to 25; 5 if not given. |

The kinds of items are `piece`, `changes`, `strum`, `tuning` and `timed`. A
pattern has to share its places evenly among its beats, four to a beat at
most, and to hold a strum.

A reference needs a label or an address. The chords are those of
`src/chords.ts`, named as here:

*   Open: A, D, E, Am, Em, Dm, G, C, F.
*   Sevenths: A7, D7, E7, G7, C7, B7, Fmaj7, Em7.
*   Suspended and added: Asus2, Asus4, Dsus2, Dsus4, Esus4, A7sus4, Cadd9.
*   Over another bass note: D/F#, G/B, C/G, Fmaj7/C.
*   Power chords: E5, F5, F#5, G5, G#5, A5, Bb5, B5, C5, C#5, D5, Eb5.
*   Barre: F#m, Bm, Cm, C#m.

The built-in exercises are those of `src/exercises.ts`: `open-strings`,
`c-major-scale`, `low-chromatic`, `repeated-notes`, `legato`, `open-chords`,
`chord-changes`, `similar-chords`, `e-minor-pentatonic`, `a-minor-pentatonic`,
`a-minor-pentatonic-legato` and `c-major-open`. The check of a chord is the
piece `chord-check:` and the name of the chord, such as `chord-check:Cadd9`,
or with a fingering after it as the section on chord checks has it. A chord
progression is the piece `chord-progression:` and its bars, as the section
on progressions has it. A score of the player's own is asked for by its file
name, in `pieceName`.

To check a file written by hand or by a program, have the app's own reader
go through it:

```sh
ROUTINES=<path> pnpm vitest run test/routines-file.test.ts --silent=false
```

It lists what was read and fails when anything the file states was left out,
cut or brought into range.

A file may come from anyone, so reading one is strict:

*   Only the fields above are taken, each checked: text is cut to a bounded
    length, numbers are brought into range, and an item of an unknown kind or
    with a chord the app does not know is left out.
*   A reference whose address does not begin with `http://` or `https://` is
    dropped.
*   Text is shown as text. Markup in a name stays the characters it is.
*   A file of more than a million characters is not read, and a file marked
    with a later format is turned away with the advice to update. Files of
    the earlier formats are still read: the first had neither courses nor
    goals, the second fewer chords, the third neither checks of chords nor
    goals for a speed, the fourth neither checks in other fingerings nor
    chords left to the player, the fifth neither a metre for a metronome
    nor progressions of chords, the sixth neither strumming nor tuning, the
    seventh no strumming at a tempo left to the player.
*   Nothing in a file comes ticked off: a file is a plan to follow, and what
    someone made of it stays with them.
*   Everything read gets new ids, so an imported routine never replaces one
    that is there, and reading the same file twice gives two routines. Only
    a course is replaced, by one of its name, when the player says so.

A file carries no scores. An item for an imported score is written with the
score's file name (`pieceName`); where the file is read, the item stays
without its score until a score of that name is in the library, and finds it
then. A file written by hand can name a score that way without any id: "the
score you will import as `riff.gp`". Built-in exercises are named by their
ids (`piece`), which are the same everywhere.

The app comes without routines. One that follows a course points to its
lessons and holds none of them, and is for the player to put together.

## Tempo mode

Every note has its time. The right note within the tolerance around that time
(150 ms at the standard strictness) is a hit, shown with how many milliseconds
early or late it came. Between notes that are closer together than twice the
tolerance, the boundary lies halfway. The outcome is drawn into the score under
each note: green for on time (within 50 ms), yellow for early or late, red for
a miss. There are two kinds of miss: *Wrong* when there was an attack in the
window but not of the expected notes, and *Not played* when there was no attack
at all.

*   **Speed** is a percentage of the tempo the score gives. It holds for a
    whole pass; tempo changes inside the score are not followed.
*   **Scrolling** shows the notes of the pass moving from the right towards
    a line, above the score: each on the line of its string, marked with
    its fret, and as long as it sounds. A note is due when it reaches the
    line, and takes the colour of how it went as it passes. A note that
    begins without a pluck has a broken outline. Where a score names no
    strings, each note is put on the string that takes the lowest fret for
    it in standard tuning, and marked with its name.
*   The screen counts the steps hit **in a row**, and each pass keeps the
    most it had.
*   **Notes** sets which of the notes are asked for: all of them, only
    those on the beats, or those on the half beats as well. What is left
    out is shown faint among the scrolling notes and is not judged. It
    holds in wait mode too. In a bar of six, nine or twelve beats, the
    beats that count are every third. Bars that would be left with nothing
    to play are played in full. A pass that left notes out is not counted
    as a speed reached.
*   **Loop** starts the next pass after the last bar, with a bar of count-in in
    between. With *Step up*, a pass that hits nine notes in ten makes the
    next one ask for more: first for more of the notes, until they are all
    there, then for 5 % more speed, up to 100 %.
*   With the **metronome** off, only the count-in clicks. Its sound is
    chosen on the setup screen. Five of the six sounds lie where a guitar
    does, which is easier on the ear, and where the app listens: from
    speakers, a microphone hears each click as an attack and as a strum, so
    they are for headphones or a guitar plugged in. *High* is pitched above
    5 kHz, where the attack detector does not listen, and may come from
    speakers. In a bar of six, nine or twelve beats, every third beat has a
    click of its own, between that of the first beat and the others.
*   **Backing** plays the other tracks of the score along, and **Guide** the
    track that is practised, both by alphaTab's synthesizer. They begin with
    the first bar, after the count-in, and follow the speed of the pass.
    Before a session they are rendered to audio, which takes a moment for a
    long score, and then played on the clock the clicks run on: a note of
    the backing falls where the click of its beat does. Like the pass, they
    hold one tempo and play every bar once.

    With a microphone, wear headphones. From speakers the microphone hears
    what plays along, and it is taken for playing: its notes are notes like
    any other. A guitar plugged straight into an interface has no such
    trouble.
*   **Recording** is audio of the piece that you add yourself, in place of
    the synthesizer: one file, several, or a ZIP archive of them, as the
    stems of a song come. Whatever the browser can decode is taken. Guitauri
    comes with no recordings and passes none on: the audio is kept in the
    browser's storage on the device, and a routine file carries none.

    When audio is added, the score is looked for in it: at which tempo the
    recording runs, and where in it the first bar begins. Both are shown,
    and the place of the first bar can be set by hand. *Check by ear* plays
    four bars from the first bar chosen with a click on every beat: if the
    clicks fall on the beat of the music, the recording is in its place.

    Each stem can be switched off. Without the guitar, what is left is the
    band to play with; the guitar alone is a guide.

    With a recording, full speed is the tempo of the recording, also where
    the score gives another. At any other speed the bars that are played
    are stretched in time, which keeps their pitch. The recording has to
    keep its tempo, as one played to a click does. Where it does not, or
    where the score was not clearly found in it, the screen says so.
*   **Latency** (*Latency calibration* on the setup screen) is the time from a
    click being scheduled to a note played exactly on it being detected. It
    covers the speakers or headphones, the microphone and the detection itself.
    Without a measurement, it is estimated from what the browser reports, which
    can be far off, most of all with Bluetooth headphones. So press *Start
    calibration* before the first use:
    *   Through speakers: stay quiet and let the microphone hear the eight
        beeps.
    *   With headphones: pluck one string along with every beep. The result
        then includes your own habits. If you tend to rush, rushing will count
        as on time afterwards.

    Measure again after changing the output device. The value is stored in the
    browser and can also be typed in.

## How notes are judged

*   A single note can be accepted in three ways; an exported sample says which
    under `via`. Each asks for a sign that the note has *just begun*: open
    strings ring for seconds, so hearing the right pitch does not mean it was
    played.
    *   `pitch`: after an attack, the monophonic pitch is right and its
        fundamental is louder than before the attack.
    *   `spectrum`: after an attack, the expected fundamental is there, several
        of its harmonics stand out of the noise and have grown together, and no
        lower note explains them. This covers notes played while other strings
        ring.
    *   `legato`: without an attack, several harmonics of the expected note at
        least double. Only for notes that the score marks as a hammer-on,
        pull-off or slide.
*   An ordinary note needs an attack, and about the loudness of the notes
    before it. A fretting finger that lands on a ringing string is a hammer-on
    in itself and sounds the note before the pluck. Without this rule, a scale
    would be accepted ahead of the picking hand.
*   A chord is checked for three things within half a second of the strum:
    *   The fundamental of every expected note is strong enough. Strength is
        measured against the strongest partial since the strum, so a string
        that hardly sounds does not pass once the others have faded.
    *   The share of energy that no expected note explains is low.
    *   No single partial of another note stands out. Only partials that the
        strum brought count; strings still ringing from the chord before and
        the hum of a pickup do not.

    Some notes of a chord cannot be confirmed on their own: they coincide with
    an overtone of a lower expected note, such as an octave double. One
    microphone cannot tell them apart. When such a string is silent, that goes
    unnoticed, but a different note in its place is caught by the third check:
    the open first string in a G chord, or the open second string in a C
    chord.
*   An extra bass string is let pass when it is a note of the chord: the open
    A under a D chord, or the open low E under a C chord. Any other extra bass
    string still fails the chord, such as the low E under a D chord.
*   At the strictness *Game*, a chord that fails the first of the three
    checks may still pass: strings that do not sound are let off. It then
    takes the lowest note of the chord, in whichever octave, and half of its
    other notes. The other two checks hold as ever, and one is added: from a
    third of a second after the strum, nothing may sound within a semitone
    and a half of a note of the chord that no note of the chord explains.
    That is a string on the wrong fret, or the third that makes D major of D
    minor. It waits that long because a string that is stopped thuds, at
    whatever pitch, and the thud has to be over before it can be told from a
    wrong note. A chord that is whole passes as soon as at the other
    strictnesses. Without its third, a chord is as much major as minor, and
    passes for either.

The thresholds can be changed under *Advanced* on the setup screen. The noise
floor shown there is the quietest level since listening began. It should lie
at least 6 dB below the level gate, or room noise is taken for sound.

## Layout

*   `src/dsp/`: the detection core. It does not depend on the browser, so it
    can be ported to Rust as it is.
    *   `yin.ts`: monophonic pitch (YIN).
    *   `tuner.ts`: the tuner, which takes the median pitch over a short time.
    *   `chroma.ts`: spectral peaks and pitch class energy.
    *   `onset.ts`: attack detection.
    *   `verifier.ts`: whether a frame shows the expected notes, and when a
        step is accepted.
    *   `session.ts`: wait mode.
    *   `tempo.ts`: tempo mode. Every note has a verifier of its own, which
        listens from shortly before its time until the note is decided.
    *   `changes.ts`: tells two chords apart and counts the changes between
        them.
    *   `align.ts`: finds a score in a recording of it: the tempo, and where
        the first bar begins.
    *   `stretch.ts`: makes audio slower or faster without changing its
        pitch.
    *   `strum.ts`: hears strums, and lays them against the strokes of a
        pattern.
*   `src/chords.ts`: the chords that changes can be counted between, each
    with the ways to finger it that sound different notes.
*   `src/score.ts`: turns an alphaTab score into the steps to play, in order,
    and the timing of each bar.
*   `src/plan.ts`: lays a range of bars out as a pass, with the time of every
    note and click, says which notes are asked for when it is not all of
    them, and holds the rule by which a loop steps up.
*   `src/lane.ts`: the notes of a pass as they scroll by, each with its
    string, time and length, and the count of hits in a row.
*   `src/metronome.ts`: the sounds of the metronome, made of sines and
    filtered noise, and the latency worked out from the times of clicks and
    attacks.
*   `src/click-sounds.ts`: the table of the sounds that come from StemDeck,
    under a licence of its own.
*   `src/backing.ts`: tracks of a score rendered to audio by alphaTab's
    synthesizer, straightened to one tempo and without repeats, as a pass
    is.
*   `src/zip.ts`: reads the files of a ZIP archive one at a time.
*   `src/audio.ts`, `public/capture-worklet.js`: audio capture. Every block
    carries its time on the clock of the audio context. The metronome plays on
    the same clock, which is what lets the two be compared.
*   `src/update.ts`: updates of the desktop app.
*   `src/app/`: the app itself, built with [Preact](https://preactjs.com/).
    *   `engine.ts`: everything behind the screens: listening, running a
        session in either mode, counting chord changes, timing practice that
        is not judged, measuring latency, the metronome, exporting a sample.
        It publishes its state as signals and never touches the page.
    *   `settings.ts`: what the user has set up, and the thresholds each
        strictness stands for.
    *   `history.ts`: the record of what was practised, whether on a score,
        between two chords or only timed, and what is read from it: minutes
        per day, the streak, the best speed of a piece, weak bars, the most
        changes a minute between two chords.
    *   `routine.ts`: routines, and the check that everything read back
        into one goes through: text of bounded length, numbers in range,
        links to the web only.
    *   `pack.ts`: routines and courses as files.
    *   `today.ts`: the plan for the day, made from the history or taken from
        a routine.
    *   `library.ts`: the pieces, and imported scores and the audio of
        recordings in IndexedDB.
    *   `recording.ts`: what is kept of a recording besides its audio, what
        its stems are called, and which part of it a stretch of the score
        plays.
    *   `store.ts`: which screen is open and how each is set up.
    *   `i18n.ts`, `locales/`: the words of the interface. `locales/en.ts` is
        the catalogue that the others are checked against when the code is
        compiled; to add a language, add a catalogue with the same keys and
        list it in `i18n.ts`. The rest of the code holds no interface text:
        what lies behind the screens hands them message keys.
    *   `views/`: the screens.
*   `public/`: what is served as it is: the audio worklet, the icon of the
    page, and the fonts and sounds that alphaTab's plugin copies there.
*   `src-tauri/`: the shell of the desktop app (Rust). It opens the window,
    updates the app, and hands links to the browser of the system.
*   `test/`: tests of the detection core.
    *   `dsp.test.ts`, `verify.test.ts`, `tempo.test.ts`, `changes.test.ts`:
        synthesized plucks and strums.
    *   `chords.test.ts`: every chord of `src/chords.ts`, strummed likewise:
        that it is accepted as itself and as no other.
    *   `chord-changes.test.ts`: changes to and from those chords, counted
        loosely and strictly.
    *   `chord-check.test.ts`: the check of every chord, string by string.
    *   `progression.test.ts`: chords written bar by bar, and played in turn.
    *   `backing.test.ts`: a backing rendered from a score, listened to by
        the detection core: that every note falls where a pass expects it.
    *   `lane.test.ts`: where and when the notes of a pass scroll by.
    *   `align.test.ts`: a score found in recordings of it, here played by
        the synthesizer: shifted, at another tempo, and changing tempo on
        the way.
    *   `align-file.test.ts`: lays recordings of your own against a score
        the way the app does, and prints what it finds.
    *   `stretch.test.ts`: audio stretched in time: that a tone stays one
        tone, and that a piece is found at as much slower a tempo.
    *   `zip.test.ts`, `recording.test.ts`: archives read back, and what is
        kept of a recording.
    *   `strum.test.ts`: strumming patterns, heard and judged, on
        synthesized strums and on recorded ones.
    *   `app.test.ts`: settings, history, routines, the plan for the day,
        and that the catalogues fill in the same things.
    *   `electric.test.ts`: an electric guitar plugged straight in, likewise
        synthesized.
    *   `recordings.test.ts`: replays recordings of a real guitar from
        `test/fixtures/`, each labelled with what sounds when. When something
        is misjudged, adding the exported WAV and JSON and labelling them pins
        the fix down. The recordings are not part of the repository; without
        them these tests are skipped.
    *   `routines-file.test.ts`: checks a file of routines the way the app
        reads it.
    *   `inspect.test.ts`: prints, for a recording, the pitch and spectrum
        after every attack and when each step is accepted. It is for labelling
        new recordings and chasing misjudgements; the file explains its use.

## Known limits

*   Real playing has only been verified on fourteen recordings of one acoustic
    guitar. Twelve through a USB microphone on a desk: open strings, a scale,
    a chromatic run, repeated notes, hammer-ons and pull-offs, open chords,
    three takes of chord changes and two of chords a finger apart. Two through
    the built-in microphone of a phone: open strings and open chords.
*   The limit on a single foreign partial (0.1) sits in a narrow range. At
    0.07 it begins to reject chords that were played right; at 0.14 it lets a
    G chord with an open first string pass.
*   A hand knocking on the guitar while strumming delays a chord's acceptance
    to about 0.3 s, until the knock has left the spectrum.
*   While other strings ring, the attack of a pluck clears the detector's
    threshold only narrowly (0.55 to 0.7 against a threshold of 0.5). This is
    the weakest link. Tempo mode suffers most, because nothing can be played
    again: a note whose attack is lost counts as not played.
*   Tempo mode has no recordings yet of someone playing in time. Real
    recordings only confirm that every note is a hit when the beat is laid
    where the notes were played. Latency measurement and the early or late
    judgement have only been tested on synthesized signals and a simulated
    microphone.
*   Tempo mode resolves time to one analysis hop, about 11 ms.
*   The scrolling notes go by the time the browser says sound takes to come
    out. Where it says nothing, or too little, as with some wireless
    headphones, a note reaches the line before it is heard to be due.
    Judging does not go by the picture, only by the latency that was
    measured.
*   The sound the metronome has unless another is chosen is heard by the
    app. Whoever plays to a microphone with the clicks coming from speakers
    has to choose *High*, or clicks are judged as playing: in the tests each
    is an attack and a strum even at a thirtieth of its loudness. The app
    does not know where its sound comes out, so it cannot choose for them.
*   What plays along has been checked in two halves, not as a whole: the
    rendered audio by listening to it with the detection core, where every
    note lies within 25 ms of its place in the pass, and its start in a
    browser, where it is scheduled at the very time of the first click.
    Nobody has yet played along to it with the app listening.
*   What plays along is not kept out of the microphone. Through speakers it
    is judged as playing, so it needs headphones or a guitar plugged in.
*   What plays along is held in memory as audio, about 23 MB a minute, for
    the speed of the pass and for the next one of a loop that speeds up. A
    change of bars or speed renders it anew. It sounds as the synthesizer
    of alphaTab does, not as a recording of the song.
*   A recording that is slowed down is cut into pieces of 40 ms that are
    laid down further apart. Its pitch stays, and its beats stay where
    they belong, each piece being taken from within 12 ms of its place. A
    hard attack is heard a little before its time and smeared, the more
    the slower: by some 12 ms at four fifths of the speed and 22 ms at
    half, measured on the one song that recordings were tried with. How
    it sounds nobody has judged yet.
*   Bends are not judged. A note that is bent counts by the fret it is
    played at, as vibrato does.
*   A recording has to keep one tempo. One that was not played to a click
    is shown as unsteady, and playing to it is judged early or late where
    it strays. Like a pass, the score is taken to play every bar once: a
    recording that plays the repeats of a score is not found in it rightly.
*   Finding a score in a recording has been tried on one song, a studio
    recording at a steady 130 with six stems, besides the synthesizer of the
    tests. There the score is placed within a few milliseconds of the same
    spot from the guitar stem alone, from all six mixed, and from the five
    without the guitar. From the drums alone or the voice alone it is
    placed wrongly, and marked as unsure and unsteady. How sure a place is
    was set by that one song. Nobody has yet played along to a recording
    with the app listening, and where the first bar lies was checked by
    measuring, not by ear: *Check by ear* is there for that.
*   A recording is held in memory as audio while it plays along, about 23 MB
    a minute, and its files are kept in the browser's storage as they came,
    which for the stems of a song as WAV is some hundreds of megabytes.
    Archives beyond 4 GB are not read.
*   Lenient chords, at the strictness *Game*, were set on the 98 strums of
    the chord recordings of one acoustic guitar. Of those, each of the 70
    clean ones still passes as its own chord and no other, and the eight
    whose only fault is a string that hardly sounds now pass. Of the twenty
    others two pass: a G with an open first string that hardly shows, and an
    A whose second string, left open, was ringing before the strum. The
    margin is thin: the weakest wrong third stands at 0.07 of the loudest
    partial and the strongest thud that is let off at 0.05, around a limit
    of 0.06.
*   A lenient chord is only told a third of a second after its strum, and a
    strum in between starts the wait again. Chords with a missing string
    that follow each other faster than that are not let off.
*   Counting chord changes has no recordings yet of someone doing the drill.
    Telling two chords apart was checked on the 85 strums of the chord
    recordings, each against the seven other shapes: every clean strum was
    told right, and none of those with a dead or wrong string was taken for
    the other chord. The counting itself has only run on synthesized strums.
    There it follows 100 changes a minute; at 120, strums over the ringing
    chord before begin to go unnoticed.
*   With loose judging a strum that is neither of the two chords can count.
*   Of the chords that changes can be counted between, only the eight open
    ones of the recordings have been played to the app on a real guitar. The
    others, among them all power chords, barre chords and chords over another
    bass note, have only been strummed by the synthesizer of the tests, which
    damps the strings a chord leaves out. Strings that ring on from the chord
    before make a chord fail when every string is asked for, and hide a chord
    that differs from the one before only in lacking some of its notes, such
    as A5 after A.
*   The scales added last, the pentatonic ones and the long C major scale,
    have likewise only been played by the synthesizer. So have the checks of
    chords.
*   A chord check catches a string that gives no note. A string that buzzes
    still gives its note and passes.
*   Chord progressions have only been played by the synthesizer. There a
    strum every 1.2 s is followed, also over strings that ring on. At one
    every 0.8 s, a strum of the same chord over itself begins to go
    unnoticed, which holds the score up in wait mode and is a miss in tempo
    mode. A progression is four-four throughout, and a chord is strummed
    once: a strumming pattern is not what it listens for.
*   Counting strictly needs the attack of every strum. On synthesized strums
    it follows a change every second; at one every 0.8 s it begins to lose
    strums over the chord before.
*   Hearing strums was set by three recordings of a real guitar, strummed
    down once a beat at 80, in one of them every third strum on muted
    strings: every strum in them is heard but one too soft to tell, and
    nothing else is. Two more recordings have strums up between those
    down, again one to a beat at 80: all 32 strums up are heard, though
    they bring less that is new than strums down, some of them little
    more than is asked for. Strums closer together than 0.7 s, such as
    eighth notes at 80, have only been strummed by the synthesizer of the
    tests, with a pick made as loud as the real one was. There every
    strum is heard up to 90 beats a minute in eighth notes; at 120, over
    the strings of the strum before, up to one in five goes unheard. The
    exported sample of a run holds when every stroke was due and when
    every strum was heard, to find out more by.
*   A hand that stops the strings where the pattern has no strum can be
    taken for a strum too many, if it lands hard enough: it sounds as a
    strum on muted strings does.
*   A run cannot tell a player who is late from a sound that comes late:
    what is strummed on the click is taken to be heard as much later as the
    latency says that is set or guessed. With headphones the clicks are not
    in the recording, so it cannot be measured there either.
*   The direction of a strum is not heard, so a pattern played with the
    hand going the wrong way passes if its rhythm is right.
*   Tuning as an item has only been tried with synthesized plucks, like the
    tuner it reads.
*   Timed practice is not listened to: the app takes the player's word for
    the time.
*   A routine file carries no scores; they have to be imported on their own.
*   Fast passages, eighth notes from about 120 beats a minute, lose notes
    while other strings ring.
*   A pluck drowned by louder ringing strings, with no attack to be heard, is
    missed and has to be played again.
*   What is judged is the pitch, not the position: the same note on another
    string counts as right.
*   Octave doubles within a chord cannot be confirmed one by one: a chord
    still passes when such a string does not sound at all.
*   A microphone that cuts the bass may hide an extra bass string in a chord.
*   The spectrum path waits about 0.15 s after an attack, which fast passages
    outrun.
*   Hammer-ons and pull-offs are only accepted where the score marks them.
    Everywhere else a note has to be plucked.
*   Repeats are not unrolled: every bar is played once.
*   The screens themselves have no automated tests. They were checked by
    driving the app in a browser with a synthesized recording as the
    microphone.
*   The record of past sessions, the routines and the settings live in the
    browser's storage on one device. They are not synchronized or backed up,
    and the desktop app and a browser do not share them.

## Licence

Guitauri is free software. Its source is under the
[Mozilla Public License 2.0](LICENSE), all but one file:

*   `src/click-sounds.ts`, the table of five of the metronome's sounds, is
    taken from [StemDeck](https://github.com/stemdeckapp/stemdeck) and is
    under the
    [GNU Affero General Public License, version 3 only](LICENSES/AGPL-3.0-only.txt).
    The file says where in StemDeck it comes from and what was changed.

The Mozilla Public License lets its files be combined with work under that
licence, and the whole be passed on under it. So Guitauri as a whole, and
the app built from it, is under the GNU Affero General Public License,
version 3 only: whoever passes the app on, changed or not, or lets others
use a changed one over a network, owes them its source under that licence.
Every file other than the one named can still be used on its own under the
Mozilla Public License.

The source of a release is this repository at the tag of its version.
