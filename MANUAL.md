# Sephral’s Instant Replay: Manual

Instant Replay keeps the last seconds of the battle map on every screen and turns them into a short video clip with one click. It records only the map (the canvas of the scene). Windows, the chat and the dice of other modules that are drawn on top of the page are not in the clip.

## How it works

Each browser copies the map a few times a second into a small hidden picture and encodes it with the browser's own video recorder. Two recorders take turns, so at any moment one of them holds at least the seconds you chose. A saved clip is therefore between the chosen number of seconds and twice that (shorter in the first seconds after the page loaded or after recording resumed). Nothing is sent anywhere while recording, and nothing is saved until you click or an automatic clip fires.

Every screen records its own map. A player's clip shows what that player sees, so hidden tokens, walls, doors and anything else the player may not see are not in it. A GM's clip shows the GM's screen, with everything the GM sees. That is why a GM's clip is private (whispered to the GM) until the GM shows it.

The recorder needs a browser with `MediaRecorder` and `canvas.captureStream`: Chrome, Edge, Firefox and the Foundry app have them. It also works on plain HTTP. Safari is not tested.

## Saving a clip

The token controls on the left have two new tools:

* **Save the last seconds** (clapperboard) saves a clip and posts it in the chat.
* **Recording the map** (record dot) is a switch. Turn it off to pause recording, which also throws the buffer away. Turn it on to start again.

The macro API below does the same things from a macro.

## The clip in the chat

The message holds the video, its length and what caused it (a replay by hand, a critical hit or a fumble). Below it:

| Control | Does |
| --- | --- |
| 1x, 0.5x, 0.25x | Plays at normal speed or in slow motion. |
| Larger view | Opens the clip in its own window, which can be resized. |
| Download | Saves the video file (WebM) to your computer, for example to post it where your group talks. |
| Show everyone | GM only, on private clips. Asks first (a GM's clip shows the GM's screen, a player's private clip may come from a private roll), then makes the message public. |

The video file stays in the world's data folder (`worlds/<world>/sephrals-instant-replay/clips`) after the chat message is deleted. Foundry offers no way for a module to delete files, so remove old clips with a file manager when you want the space back. A clip of 6 to 12 seconds takes around 100 to 300 KB at the normal quality. File names contain a random part so they cannot be guessed, but the files are not access protected: whoever knows the address can open one, and a private clip is private in the chat only.

## Players without the right to upload

Foundry lets only some players upload files. When a player may upload, the player's browser stores the clip itself, into the clip folder the GM's browser created at the start of the session. When not (or when that fails), the browser sends the clip over the module socket to the active GM, whose browser stores it and posts the message in the player's name. With no GM online the clip is downloaded to the player's computer instead. The pieces are sent to the active GM only. The GM's browser checks what arrives: only from players, at most 12 MB, at most two transfers per player at once, and not while *Clips of players* is *Players cannot record*.

## Automatic clips

*Clip automatically* (world setting, off by default) saves a clip for the player whose roll it was, two seconds after a critical hit, a fumble or both. Each client reacts to its own rolls only, so everybody's clip comes from their own screen.

* Pathfinder 2e reads the degree of success of the message: critical success and critical failure.
* Every other system uses the natural d20: a kept die showing 20 is a critical hit, 1 is a fumble. With advantage or disadvantage the kept die counts.
* *Which rolls count* chooses attack rolls only (where the system says which rolls are attacks, which dnd5e and Pathfinder 2e do) or every d20 roll. Systems that do not mark attacks use the d20 rule for every roll.
* There is a pause of 15 seconds between two automatic clips of one user.
* A roll that was private (whispered or blind) makes a clip that is whispered to the same people. A GM's automatic clip is private like any GM clip.

## Slow screens

The recorder watches the frame rate of the map. When it stays below *Pause below this frame rate* (20 by default) for five seconds, recording pauses itself, drops its buffer and shows a notice once. After a minute it tries again. When the screen is slow again within two minutes of a try, the pause doubles up to ten minutes. *0* never pauses automatically. The first four seconds after a scene is drawn and time in a background tab do not count.

## Settings

Device settings belong to one browser, world settings are the GM's choice for the table.

| Setting | Scope | Does |
| --- | --- | --- |
| Module language | device | Language of the module, like Foundry or German or English. |
| Record the map on this device | device | Switches recording and the controls off on this computer. On by default. |
| Seconds to keep | device | 3 to 20, default 6. A clip is this long and up to twice as long. |
| Picture quality | device | Small (480 wide, 8 frames a second), Normal (640 wide, 10) or Sharp (960 wide, 15). |
| Pause below this frame rate | device | See *Slow screens*. |
| Clip automatically | world | Off, on critical hits, on fumbles, on both. Off by default. |
| Which rolls count | world | Attack rolls or all d20 rolls. |
| Clips of players | world | Shown to everyone in the chat (default), shown only to the GM, or players cannot record (their recorders and controls stay off). |
| Look | device | Signature (paper) or Foundry (dark) for the clip window. |

The settings tab also has *Sephral’s Modules* (first entry), *Run self test* and *Save debug file*.

## Tips

The clip window shows one quiet tip at a time about a feature you have not used yet (*Did you know?*), with *Show me*, *Next tip*, *Hide this tip* and *No tips*. Tips are kept in the browser per world. The client setting *Show tips* switches them off. The sample windows list all tips.

## Self test

*Run self test* in the module settings (GMs) checks that the browser can record a canvas, that a video format is available, that the scene canvas and its ticker exist, that this user may upload files, that the socket is there, that the recorder has copied frames and that the video length fix works. The result appears as a notice and as a whisper in the chat. It also tells you once when Foundry is newer than the version the module was verified with.

## Module tools

When Sephral's modules bring more than two tools, one button in the token controls on the left collects them: *Sephral’s Module Tools* (grid icon). A click opens a small window that lists every tool by name, sorted into categories. With many modules it has a tab for each category, a search and the tools used last. It only shows what this user may use.

The star behind a name keeps a tool in the bar, right below the button, and another click takes it out again. Every user decides this for themselves. Until then a few tools are chosen. Switches that show a state, for example a running recording, always stay in the bar, and so do the buttons of all other modules.

Arrow keys move through the list, Enter opens a tool and Escape closes the window. With one or two tools there is no such button, and the modules keep their own buttons in the bar.

## Debug file

For bug reports, the GM saves one file about all of Sephral’s modules in this world: `Save debug file` in the module settings, or `Save Debug File (Sephral’s Modules)` in the context menu of a chat message. The module's part lists the state of the recorder (picture size, buffer, frame rate, cost of one copy), the settings and the recent saves, never the clips.

It starts with a short summary and also lists where the world runs, the errors and warnings of the session from every source and the core and system settings the module depends on. The file contains chat text, whispers and error messages. Check it before you share it.

## Sephral’s Modules

The first button in the module settings, *Sephral’s Modules* (GMs only), opens one window for all of Sephral's modules in the world: the version, self test, settings, manual and demo video of each, a button that switches on an installed module that is off (Foundry then reloads the world for everyone), and the debug file. Below, *More from Sephral* lists other modules that fit the game system of the world, shown only after a click, each with its demo video and an *Install* button. Foundry installs modules only on its setup screen, so the button copies the module's link (manifest URL) and shows the steps with a short clip. When the GM launches the world again, the window opens once with the new module and its *Enable* button. The list is part of the module. Only a video you start is loaded, from the module page on GitHub. If the GM agreed to the usage statistics, the window also counts how it is used: opened, the other modules shown, a video or install link of one of them, a module installed or switched on from it. It never records which module.

## Macro API

```js
const api = game.modules.get("sephrals-instant-replay").api;

await api.saveClip();                     // like the control: save and post, returns {ok, path, seconds, ...}
await api.saveClip({kind: "crit"});       // kind: "manual", "crit" or "fumble" (changes the caption)
api.pause();                              // like the switch in the controls
api.resume();
api.status();                             // {state, size, fps, seconds, bufferedSeconds, avgCopyMs, canvasFps, ...}
api.show("worlds/<world>/sephrals-instant-replay/clips/<file>.webm");   // open a clip in the window
api.samples();                            // sample windows with made-up clips, nothing is saved
await api.runSelfTest();                  // GM
await api.saveDebugFile();                // GM
```

`state` is `recording`, `paused` (by the switch), `slow` (paused by the frame rate guard) or `off`.

## Usage statistics

The module can take part in a small usage report shared by all of Sephral’s modules. Nothing is counted or sent until the GM agrees: shortly after the world starts, the active GM is asked, and the question comes back at every start until there is an answer. The answer counts for all of Sephral’s modules in the world. *Share usage statistics* in the module settings turns the report on or off at any time, and *Manage statistics* below it shows what the report contains right now.

With the GM’s consent only the active GM’s browser counts, and it sends at most one report a day. The counts are kept in a hidden world setting, so all browsers and computers of the GM count together, and turning the statistics off deletes them. A copy of a world gets its own world ID. The question lists everything the report contains, from the Foundry version to a random world ID. For Instant Replay it holds:

* on how many of the last 30 days the module was used
* how many clips were saved by hand, how many automatically, and how many private GM clips were shown to everyone (counted in the active GM's browser, so a private clip that only another GM received is not counted)
* the settings *Clip automatically*, *Which rolls count*, *Clips of players*, *Seconds to keep* and *Picture quality* of the GM (only the chosen option)
* where errors occur in the module code: file, line, error type and whether the error arose in the module itself, in Foundry, in the game system or in another module, never the error message or the name of another module

No names, notes, pictures or other content of the world are sent.
