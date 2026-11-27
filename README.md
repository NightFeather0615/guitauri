# Guitauri

Guitauri listens to a guitar through a microphone or an audio interface and
judges whether the notes of a score were played.

*   **Wait mode**: the score moves on once a step is played right. Time does not
    matter.
*   **Tempo mode**: play along with a metronome. Every note is judged on whether
    it was right, and on how early or late it came. A range of bars can be
    looped, and sped up automatically when a pass goes well.
*   **Today**: a short plan for the day made from what was practised before,
    the minutes practised this week, and the bars that go wrong most often.
*   **Library**: built-in exercises and imported Guitar Pro or MusicXML scores,
    each with the best speed reached.
*   A tuner, a metronome and a measurement of the audio latency.

It is a web app, packaged for the desktop with [Tauri](https://tauri.app/).
Scores are rendered and read with [alphaTab](https://alphatab.net/). The
interface is in Traditional Chinese for now; this document gives the labels as
they appear on screen, with a translation. It is laid out for a desktop or a
tablet; a phone is too small to practise from.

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
the web front end. There is no Android build yet.

A build signs the installer, so the private key has to be in the environment, or
the build fails:

```sh
export TAURI_SIGNING_PRIVATE_KEY="$(cat ~/.tauri/guitauri.key)"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""
```

### Updates

On startup the desktop app asks GitHub Releases for a newer version. When there
is one, the button next to the title turns into 「更新到 x.y.z 並重新啟動」
(update to x.y.z and restart). Pressing it downloads the installer, verifies its
signature, installs it and starts the new version. 「檢查更新」 (check for
updates) asks again at any time. The browser version has no such button:
reloading the page is the update.

To release a version:

1.  Set the new version in `src-tauri/tauri.conf.json`, `package.json` and
    `src-tauri/Cargo.toml`, and commit. The first of them is what the app goes
    by.
1.  Tag the commit with the same version and push both:
    `git tag v0.2.0 && git push origin main v0.2.0`.
1.  GitHub Actions (`.github/workflows/release.yml`) runs the tests, builds and
    signs the Windows installer, and publishes it as a release, together with
    the `latest.json` that the updater reads.

The signing key lies in `~/.tauri/guitauri.key` and in the repository secret
`TAURI_SIGNING_PRIVATE_KEY`, never in the repository itself. Installed copies
only accept updates signed with this key. If it is lost they can never be
updated again, so keep a backup.

## Electric guitar

Plug the guitar into a USB audio interface with an instrument (Hi-Z) input and
choose that interface under 「輸入裝置」 (input device). Nothing else needs
setting up:

*   When the interface has several inputs, the app listens to the loudest
    channel and shows which one next to the name of the device.
*   When the level meter turns red and says 「過載」 (overload), turn down the
    input gain on the interface.
*   The app has to hear the dry signal. Distortion and heavy effects blur what
    it judges chords by. To hear an amplifier sound while playing, apply it to
    the monitoring only, not to what is recorded.

Judging an electric guitar has so far only been tested on synthesized signals,
including mains hum at 50 and 60 Hz and notes up to the 24th fret. There are no
real recordings yet.

## Using it

The app has four screens, reached from the rail on the left.

1.  **「設定」 (setup)**, once, and again after changing microphone, interface or
    headphones:
    *   Choose the input under 「輸入裝置」 and press 「開始聆聽」 (start
        listening). Strum hard once: the level should stay in the range marked
        「剛好」 (just right).
    *   Tune the six strings with the 「調音器」 (tuner). Play one open string at
        a time. 「自動」 (automatic) works out which string it is; a string can
        also be chosen by hand.
    *   Measure the latency before using tempo mode. See the next section.
    *   「判定的嚴格程度」 (strictness) has three settings. The single thresholds
        behind them can be changed under 「進階」 (advanced).
1.  **「曲庫」 (library)**: choose a built-in exercise, or import a score with
    「匯入樂譜」 or by dropping the file onto the page. Imported scores are kept
    on the device, in the browser's storage.
1.  **「練習」 (practice)**: choose the mode and, if only a passage is wanted, the
    bars, then press 「開始」 (start).
    *   Wait mode: play what the score marks. It moves on to the next note once
        the current one is judged right.
    *   Tempo mode: after a bar of count-in, play in time.

    Under each note the score shows how it went. When the session ends, the
    screen sums it up: every pass, how early or late the notes came, and which
    bars went wrong.
1.  **「今日」 (today)** lists what to practise today and starts each item with
    the right mode and speed. The plan is a warm-up, the first built-in
    exercise not yet mastered at full speed, and the one after it.

### Reporting a misjudgement

Every session is recorded from the moment it starts. When something was judged
wrongly, write what into the field under the results and press 「匯出樣本
（WAV＋JSON）」 (export sample). The two files share a name, made of the piece
and the starting time, such as `open-strings_20261127-090544.wav` and `.json`.

In the JSON, `acceptedAtSeconds` and `onsetsSeconds` count from the beginning
of the recording, so they can be laid directly over the audio. For tempo mode
it also holds, for every pass, the speed, the time at which each note was
expected to be detected (`expectedSeconds`) and the outcome. A recording is
kept for ten minutes at most.

## Tempo mode

Every note has its time. The right note within the tolerance around that time
(150 ms at the standard strictness) is a hit, shown with how many milliseconds early or late it
came. Between notes that are closer together than twice the tolerance, the
boundary lies halfway. The outcome is drawn into the score under each note:
green for on time (within 50 ms), yellow for early or late, red for a miss.
There are two kinds of miss: 「彈錯」 (wrong) when there was an attack in the
window but not of the expected notes, and 「沒彈到」 (not played) when there was
no attack at all.

*   **Speed** (「速度」) is a percentage of the tempo the score gives. It holds
    for a whole pass; tempo changes inside the score are not followed.
*   **Loop** (「循環」) starts the next pass after the last bar, with a bar of
    count-in in between. With 「自動加速」 (automatic speed-up), a pass that hits
    nine notes in ten raises the speed of the next one by 5 %, up to 100 %.
*   With the **metronome** (「節拍器」) off, only the count-in clicks. The clicks are deliberately pitched above 5 kHz, where the attack
    detector does not listen, so through speakers they are not taken for
    playing.
*   **Latency** (「延遲校正」 on the setup screen) is the time from a click being scheduled to a
    note played exactly on it being detected. It covers the speakers or
    headphones, the microphone and the detection itself. Without a
    measurement, it is estimated from what the browser reports, which can be
    far off, most of all with Bluetooth headphones. So press 「開始校正」
    (start measuring) before the first use:
    *   Through speakers: stay quiet and let the microphone hear the eight
        beeps.
    *   With headphones: pluck one string along with every beep. The result
        then includes your own habits. If you tend to rush, rushing will count
        as on time afterwards.

    Measure again after changing the output device. The value is stored in the
    browser and can also be typed in.

## How notes are judged

*   A single note can be accepted in three ways; an exported sample says which
    under `via`. Each asks for a sign that the note has *just
    begun*: open strings ring for seconds, so hearing the right pitch does not
    mean it was played.
    *   `pitch`: after an attack, the monophonic pitch is right and
        its fundamental is louder than before the attack.
    *   `spectrum`: after an attack, the expected fundamental is
        there, several of its harmonics stand out of the noise and have grown
        together, and no lower note explains them. This covers notes played
        while other strings ring.
    *   `legato`: without an attack, several harmonics of the
        expected note at least double. Only for notes that the score marks as
        a hammer-on, pull-off or slide.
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

    Some notes of a chord cannot be confirmed on their own: they coincide
    with an overtone of a lower expected note, such as an octave double. One
    microphone cannot tell them apart. When such a string is silent, that goes
    unnoticed, but a different note in its place is caught by the third check:
    the open first string in a G chord, or the open second string in a C
    chord.
*   An extra bass string is let pass when it is a note of the chord: the open
    A under a D chord, or the open low E under a C chord. Any other extra bass
    string still fails the chord, such as the low E under a D chord.

The thresholds can be changed under 「進階」 on the setup screen. The noise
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
*   `src/score.ts`: turns an alphaTab score into the steps to play, in order,
    and the timing of each bar.
*   `src/plan.ts`: lays a range of bars out as a pass, with the time of every
    note and click, and holds the rule by which a loop speeds up.
*   `src/metronome.ts`: the clicks, and the latency worked out from the times
    of clicks and attacks.
*   `src/audio.ts`, `public/capture-worklet.js`: audio capture. Every block
    carries its time on the clock of the audio context. The metronome plays on
    the same clock, which is what lets the two be compared.
*   `src/update.ts`: updates of the desktop app.
*   `src/app/`: the app itself, built with [Preact](https://preactjs.com/).
    *   `engine.ts`: everything behind the screens: listening, running a
        session in either mode, measuring latency, the metronome, exporting a
        sample. It publishes its state as signals and never touches the page.
    *   `settings.ts`: what the user has set up, and the thresholds each
        strictness stands for.
    *   `history.ts`: the record of past sessions and what is read from it:
        minutes per day, the streak, the best speed of a piece, weak bars.
    *   `today.ts`: the plan for the day.
    *   `library.ts`: the pieces, and imported scores in IndexedDB.
    *   `store.ts`: which screen is open and how the practice screen is set.
    *   `views/`: the four screens.
*   `src-tauri/`: the shell of the desktop app (Rust).
*   `test/`: tests of the detection core.
    *   `dsp.test.ts`, `verify.test.ts`, `tempo.test.ts`: synthesized plucks.
    *   `app.test.ts`: settings, history and the plan for the day.
    *   `electric.test.ts`: an electric guitar plugged straight in, likewise
        synthesized.
    *   `recordings.test.ts`: replays recordings of a real guitar from
        `test/fixtures/`, each labelled with what sounds when. When something
        is misjudged, adding the exported WAV and JSON and labelling them pins
        the fix down. The recordings are not part of the repository; without
        them these tests are skipped.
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
*   The record of past sessions and the settings live in the browser's
    storage on one device. They are not synchronized or backed up, and the
    desktop app and a browser do not share them.

## Licence

Guitauri is licensed under the [Mozilla Public License 2.0](LICENSE).
