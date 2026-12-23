# The menus on the new stage: handoff

Owner files: `client/src/menu/**`, this note, `captures/wip/menu/**` (git-ignored: scripts and pictures). In
`client/src/App.tsx` only the login and lobby parts, by small edits. Nothing is committed.

The new look is what everybody gets. `?old` brings the old one (`client/src/old/OldApp.tsx`, the whole old page as it was; its
scene, dialogs, styles, fonts and models load only then). `?v2` is allowed and means nothing. The switch is `V2` in
`client/src/stage/game/index.ts`; `main.tsx` decides by the same word. When the old look may go: delete `client/src/old`,
`client/src/scene`, `client/src/styles.css`, the old dialogs in `client/src/components`, `client/src/art/ArtBible.ts` and the old models.

State (21 December): sign-in and register, the prologue, main menu, the form for a match, the wait and the ready check,
the locker room, rankings, record, contacts and handbook, the way to a table, and the "turn the phone" screen are built
and work. The lobby room belongs to the match overlays; only the contacts phone that opens over it is from here.

## The idea

- The scene is the title screen. The menu lies at the lower edge, on the table before the player, and in the two
  upper corners. Faces, the wall clock and the slogans stay free. The title stands on a folded metal plate on the
  table; while others are waited for the same plate says what the wait is about (审批中, 还差人, 人齐了, 已签字), and
  turns round to say it.
- The words are the company's own software: 打卡上班 (sign in), 办理入职 (register), 开始加班 (start), 加班申请 (the form),
  审批中 and 签字 (queue and ready check), 更衣室, 绩效排名, 考勤记录, 通讯录, 员工手册, 下班 (sign out), 录用 (buy a
  character). Every one has its plain meaning beside it where it could be missed (`title`, `aria-label`, or the line).
- One word for one thing across menus and match: 积分, 加班费, 房间号, 职级, AI (not 电脑).
- No place is a dialog box. 绩效排名 is on the office's own television, 考勤记录 is a time card and 员工手册 an open book on
  the glass, 通讯录 is the player's phone at 23:52 with 3% left.

## Files

| File | What it does |
| --- | --- |
| `Menu.tsx` | The root and `MenuProps`: all the page gives and gets. Which screen is up (`screen`, `drawer`, `PLACES`), the plate's words, status line, notices, settings, the phone's keyboard, the lost picture |
| `SignIn.tsx`, `Home.tsx`, `Request.tsx`, `Queue.tsx`, `LockerRoom.tsx` | One screen each |
| `Ranking.tsx`, `Record.tsx`, `Contacts.tsx`, `Handbook.tsx` | The four places; styles in `places.css` |
| `career.ts` | The ranks as a ladder with a dry line each, what a match brought (`gains`), whose badge photo |
| `view.ts` | `MenuView`: the menus' camera and lamp on the running stage, and who sits across in the locker room |
| `sitter.ts` | One character alone at the table, with their own idle and one reaction (`MANNERS`) |
| `plate.ts` | The desk plate |
| `wardrobe.ts` | People's jobs and lines, outfit names and lines, `ROSTER`, `dressesOf` |
| `prologue.ts`, `Prologue.tsx` | The four shots (`Story`: who does what when, where the camera is) and what lies over them (line, skip) |
| `TurnPhone.tsx` | The screen for a phone that stands upright, or a window that is too narrow |
| `LostPicture.tsx` | `useLostPicture()` and `<LostPicture>`: usable anywhere, see "The white picture"; styles of this and `TurnPhone` in `notices.css` |
| `Entering.tsx` | From going to a table until it answers for the first time: 正在入座, trying again, full, no line; with a way back |
| `Part.tsx` | Round every part that is loaded on its own: a word while it comes, a way out when it does not. Both lie over the first picture |
| `page.ts` | The tab's title in the player's language |
| `../base.css` | What holds for the whole page (size, scroll bars, focus, plain controls), in the main bundle |
| `modes.ts`, `table.ts` | Modes, levels and regions; who sits at the table behind the menu |
| `trouble.ts` | `plain(text, t)`: what a server or the network answers, in plain words. `TABLE` has every text of a table word for word, for menus and match; `errors.mjs` finds missing ones |
| `kit.tsx`, `icons.ts`, `menu.css` | Pieces, keys and focus; own icons; styles |
| `photos/`, `photos.ts` | The eight badge photos, made by `captures/wip/menu/photos.mjs` |
| `things/`, `things.ts` | The handbook's pictures: the game's real cards, phone, cup, dice and cans, made by `captures/wip/menu/things.mjs`. Make them again when one of those changes |

**Order of the style sheets.** `main.tsx` imports `base.css`, `tokens.css` and `hud.css` before anything else. They have to be in
the main bundle: a built page loads the sheets of the parts in another order than the dev server, and with `hud.css` after
`menu.css` the kit's `.xb-panel { width }` beat the form's own (round 2 had that fault, only in the built page). Take pictures
and checks from the built page; `styles.mjs <dev> <built>` compares every element's place and style.

`App.tsx` keeps the account, the connection and all rules, and hands them to `<Menu>` while `screen` is not `'game'`.
The old gesture keys 1 to 4 are gone: only the keys that the interface names do anything. `MenuContacts` (`Contacts.tsx`, default export)
opens from the match's waiting room through `onInvite`; it closes by itself when the match begins.

After a match 离开牌桌 leads to the main menu (`setMenuScreen('title')` in `enterRoom`), not to the form.

## The stage

`MenuView` uses the stage's official way in (`game-wiring.md`, "The way in for the menus"): `onStage(listener)`,
`menuStage.frame = (dt) => Vector3`, `stage.tableSet.visible`, and `room.lampGlow` for the lamp. `lampGlow`, not
`lampShow`: the glass has to stay in the picture while the lamp is down. Nothing in `client/src/menu` reads
`window.__match`; the check scripts do.

- Places: `table`, `form`, `person` (locker room), `wall` (rankings), `desk` (card, phone, book). The change to and from
  `person` is a cut through the dark, all others move.
- `wall`: the page says where its rectangle is (`fit(rect)`), and lens and picture shift are worked out so that the real
  television lies exactly under it. Its place in the room is `SCREEN` in `view.ts`: when the room moves the television,
  that has to follow (`check_places.mjs` measures it, 3 px allowed).
- What a drag does to `stage.lookGoal` counts only while the picture is held; `match.ts` also writes to it.

Which catalogue item stands for which outfit is in `client/src/stage/game/outfits.ts` (the match worker's file), read
by the table and by the locker room. Which outfits exist is read from each model folder's `manifest.json`: a new one
appears by itself. Its name and line are in `wardrobe.ts` for all 24; without them the line's own name is shown.

## The start of the page

What happens, in order (built page, empty cache, browser running; laptop size; milliseconds):
first picture 50, letters 50, sign-in 390, room built 390, room drawn 700, veil gone 1450, people there and lamp on 2050. In a browser that has just been started the room comes at 1900 to 2000.

1. `index.html` holds the first picture: the wall clock at 23:52:00 in the dark (`#first`), drawn like `drawClock()` and put where
   the title camera sees the real one. `python captures/wip/menu/first_clock.py` writes it; run it again after a change of the clock,
   its place, or the title camera. `Menu.tsx` takes `#first` into the veil and it goes with it. The room's own clock and the
   camera's drift stand still until the room is drawn, so the one becomes the other. Not shown with a kept seat, `?old` or the work pages.
2. A script in `index.html` asks for the room's four files at once. People are asked for when these are here (`Character.after`).
3. `main.tsx` starts everything the first minute needs side by side, and mounts the page after the first picture is painted.
   No `<Suspense>` round the page: React holds back what replaces a placeholder for 300 ms.
4. **No shader is waited for.** `client/src/stage/warm.ts` (`Warmer`): `rehearse(draw)` runs a pass with `renderBufferDirect` replaced by
   `renderer.compile`, so that every shader is asked for exactly as that pass needs it (screen, light probe, lamp's shadow);
   `ready()` waits until the driver has them, while the page goes on. `Stage.show()` does it for the room and its probe,
   `Character.load` for each character (`Character.warm`), and `Stage.render` once for the first table. `stage.open`: the room can
   be drawn, nothing is drawn before. `stage.peopled`: the first table too. `stage.probed`: its light probe is taken.
5. The probe's textures (`environment`, `mirror`, `roomCube` in `Room.ts`) exist from the start, black and of the right size: with
   them every shader was made twice before. `takeProbe()` turns the lamp up for itself, whatever the menus have made of it.

The desk plate comes with the menus' own part, which may be later than the rehearsal: `MenuView.attach` has its shaders made
(`stage.prepare`) and does not show it before. Whatever else is put on the running stage later needs the same.

A new pass, or a material that is made after the start, is not in the rehearsal: its shader is made when it is first drawn,
as before, and the picture stands for 50 to 100 ms. `shaders.mjs <url> "" [--running] [--waits]` lists every shader, how long the page waited for it, and from where. Look with
`--running` too: the order of things is another one, and a fresh browser did not show the plate's 280 ms.

`same.mjs <url before> <url after>` freezes both pages and compares them point by point.

## The font

Page and canvases are set in our own cut of Noto Sans SC, under the family name `Office Sans`: `client/public/fonts/office-sans.woff2`
(302 kB, weights 400 to 900 in one file, only the characters the game uses) with its licence `OFL.txt` beside it. The original is
tag Sans2.004 of notofonts/noto-cjk in `.tools/dl/noto-sans-sc/`. What is not in the cut, such as a player's name, comes from the
machine's font, character by character. `?old` does not ask for it and still takes its fonts from Google.

- `node pipeline/fonts/characters.mjs`: the check. It collects the characters from the sources of both languages and from what the
  servers send, and ends with 1 when the cut lacks one, with the file that uses it. `vite build` prints the same as a warning.
- **After a new text**: `PYTHONUTF8=1 .tools/fonts-venv/Scripts/python pipeline/fonts/cut.py`. It writes the font, `characters.json` and
  `client/src/stage/room/neon.ts`. The environment: Python 3.12 with fonttools, brotli and skia-pathops.
- `client/src/stage/font.ts` for canvases: `lettering(size, weight)` and `SIT`. Noto is smaller, lighter and sits lower than the
  Microsoft YaHei the pictures were drawn with; these two make up for it. Write `c.font = lettering(32, 'bold')` and add
  `32 * SIT.middle` (or `SIT.alphabetic`) to y. `fontReady()` comes before any canvas is drawn: `stage/game/index.ts` waits for it, and the work
  pages in `main.tsx`. It gives up after 12 s and the machine's font is used. Clock and sign-in do not wait.
- The neon slogan is drawn from merged outlines (`neon.ts`): the strokes of a variable font overlap, and `strokeText` shows the crossings.
- `cold.mjs --no-font` measures the start without it: with the font the room is there 200 to 300 ms earlier (the stage starts sooner), the people about 100 ms later. `font_check.mjs`: every sign on the page and in a match comes from our font; the file missing, the file hanging, the old look.
  `font_pictures.mjs <url> <folder>` saves the 47 drawn textures, `font_room.mjs` the title and the stage, `font_sheet.py` puts two
  states side by side. `captures/wip/menu/font/before_after.png` is the comparison with YaHei.
- Two small fonts beside it, each with its own licence file: `office-mono.woff2` (JetBrains Mono 2.304, 107 characters, 8.9 kB) for code,
  logs, numbers and the time on the overtime sheet, and `office-hand.woff2` (LXGW Marker Gothic 1.016, 6 kB) for the whiteboard, which has
  only the characters inside the quotes of `drawWhiteboard`. `cut.py` makes all three, `characters.mjs` also checks the board. In a canvas:
  `typed(size, weight)` and `HAND` from `font.ts`. Both are so small that `fontReady()` waits for them with the first.
  `captures/wip/sound/room/sheet.png` has the board and the screens before and after.

## Sound

Three files make it, all in `client/src/audio/`:

- `foley.ts`: every sound of the new look, computed (noise through filters, struck bodies), by name in `SOUNDS`. `foley.play(name, place, way)`
  plays one; a place is pan, gain and share of the room's echo. It also has the room itself (air conditioning, fans, now and then somebody
  typing far off): `foley.room('table' | 'menus')`. Nothing is played or kept before the first touch or key, nor while the sound is off.
- `voices.ts`: what the AI players say, see below.
- `SoundEngine.ts`: the context, the switch and the compressor for all of it (`port()`, `whenRunning()`), the old look's sounds, and the
  item mode's things (`playTableItem`, the match worker's). The old look's sounds are not to be changed.

**A sound belongs to the picture, not to the message.** `Table.touched(what, where, seat, way)` is called at the moment something touches
something: from the performers' beats, and when a thing that glides has landed (`settle(..., landed)`). `stage/game/hearing.ts` turns the
place into pan and distance, as the view is turned at that moment, and plays it. What the match itself makes heard (a hit, the lamp, the end) goes through
`hearing.play`. `App.tsx` only has the buttons, chat, matchmaking and the shop. A new thing at the table: a `touch(...)` in `Table.ts` at its
moment and a sound of that name in `foley.ts`. The prologue listens to the same table from its own camera.

**What they say.** The server decides who speaks and on which occasion (a key of `botLines`, with the common Chinese line as text);
`client/src/talk/` decides the words and the moment.

- `words.json`: `own` has for every person and key one to three wordings `[Chinese, English]`; `answers` has the eleven pairs that take up each
  other's lines (everybody answers somebody and is answered), with the occasions they answer. To change a line: change it there, then
  `words_check.mjs`, the font check, `record.py`, `page.py` (all below). The wording is chosen by who sits there and by what has
  been said in this match, never by anything about the cards. Nobody says the same words twice in a match; who has nothing new keeps silent.
- `mutters` in `words.json`: under the breath, for each person 5 while thinking long (`think`) and 2 over the phone (`phone`), at most 8
  characters, nothing about cards or messages (written with `captures/wip/lines/round7/mutters.py`). `talk/mutters.ts` gives them to the match:
  `mutterLines(who, lang, kind)` and `mutterAloud(seat, clip)`; `thinking.ts` (the match worker's) decides when. Check: `captures/wip/lines/mutter_check.mjs`.
- Words and voices belong together: `RECORDED` in `voiceFiles.ts` (written by `record.py`) is `own`. The common lines of `shared/i18n.ts` are only
  for the old look, which has no voices.
- Remarks about others (`see_*`, `bid_high`) and the hour (`hour`) only say what everybody could see; `words_check.mjs` looks for words that would
  give away a belief or the speaker's own cards. The clock in the room shows 23:52 to 23:56: a line about the hour has to fit that.
- `tableTalk.ts` holds a line back while the table has the floor: `hold(what, ms)` from `match.ts` (a challenge until the last card lies there, the first
  second of the player's turn), `hearing.ts` (the hand, the cards) and `dice.ts` (the count). One at a time, 3.5 s each. A line that would come more than 3.5 s
  late is left out. Text and voice come together, with sound or without. Answers are this page's own: they go by the message's number, so everybody at the
  table sees the same, and nothing is sent.
- How often they speak is in `shared/botBehavior.ts` and its Go twin, see `docs/redesign/ai-behaviour.md`.
- `captures/review/lines.html` is the page on which the user reads, hears and strikes out lines and chooses between two voices a person (one file of 14 MB,
  made by `captures/wip/lines/page.py` from `page.html`, the recordings and `pilot.json`; make it again after `record.py`). Checks in `captures/wip/lines/`:
  `words_check.mjs` (the words), `page_check.mjs` (the page), `rate.mjs [matches]` (how often, who, how much a line gives away; `before.json` and `after.json`),
  `same_moves.mjs` (every move against the bot files before the lines were changed, in `old/`), `table.mjs [mode] [--lang en] [--size 844x390]` (a real match
  in the built page: when each line came, its voice, and what the table was doing), `bubble.mjs [mode] [--beside tony]` (every line of three
  people at 844x390: rows, what it covers), `talkbar.mjs [en|zh]` (all three speaking at once, frame by frame: no line over a face).

**Voices.** `pipeline/voices/voices.json` says which voice, speed and pitch each person has in each language.
`PYTHONUTF8=1 .tools/voices-venv/Scripts/python pipeline/voices/record.py` records what is new or changed and writes
`client/public/voices/<language>/<person>.bin` and `client/src/audio/voiceFiles.ts`. `--pick "<the answer from lines.html>"` first puts the chosen
voices of `pilot.json` into the table; `--check` ends with 1 when the files are not what table and lines ask for (run it after a change of `words.json`);
`--odd` lists recordings whose length does not fit their text, and silences in the middle. A stands in for everybody until the user has chosen. The service drops connections often: the command tries four times and can be run again,
the recordings that are there stay in `.tools/voices/`. Only the line and the voice's settings go out.

- 1178 recordings, 34 minutes, 11.1 MB at 40 kbit/s (`kbit`); one person in one language 440 to 1030 kB. The 108 mutters (`mutter_think#n`,
  `mutter_phone#n`) are 148 s and 808 kB of it: recorded 8 points slower and 6 Hz lower than the person's voice and kept 9 dB quieter (`mutter` in
  `voices.json`); `voices.mutter` speaks them only into a silence, the room does not step back for them, the mouth moves at 0.45. The service leaves about a second between two
  sentences: `stop` in `voices.json` is the longest silence that stays (0.25 s for 托尼 and 阿杰, 0.5 s for 强哥 and 可可; 1.6 times as long after an ellipsis). A table asks for three files, in the player's language, 2.5 s
  after the match has begun and not before the cards lie there, with low priority. Their address has a mark of the content (`?v=`).
- `voices.say(seat, name)` from `tableTalk.ts` when an AI player's line comes up (chat messages with a key). Typed lines and reactions are never spoken.
  One speaks at a time; the next waits, and is dropped when it would begin more than 2.2 s after it came up. Without a recording: silence.
- The rest steps back while somebody speaks (`foley.hush`). Their own volume is in both settings panels (`useVoiceVolume.ts`, `ol_voice`, 0 to 3);
  the icon shows the level (`voice0` to `voice3`), because a phone in English has no room for the word.
- The mouth goes by the loudness of the recording, whether it can be heard or not: `voices.frame()` -> `Puppet.speech` -> `FaceLife.speech`
  (`SPEECH` in `faces.ts` says which parts of the face move, over whatever the face does). `Character.ts` was not touched.
- A line that comes before the first touch is begun again, from its start, when the touch comes within 2.2 s.

**Every moment and its sound.** "Before" is the state at the start of this round: `App.tsx` and `match.ts` in the lines they had then,
the sounds in the lines of `captures/wip/sound/SoundEngine.before.ts`. Times are medians, sound against contact in the picture; minus is early.

| Moment | Before: called from, sound (line) | What was wrong | Now (`foley.ts`) |
|---|---|---|---|
| deal | `App.tsx:807` `playCardThrow` (255) | one sound for four hands, 254 ms early | `slide`, then `lower` as each hand lies |
| hand taken up, laid down | nothing | silent | `raise`, `lower` |
| card picked | `App.tsx:977` `playCardSelect` (214) | on the click (not measured) | `pick` |
| card played | `App.tsx:818` `playCardThrow` | 1.6 s early (0.7 to 2.8) | `slide` when let go, `card` when it lies |
| slam | `App.tsx:837, 843` `playLiarCall` (435) | 0.4 to 0.5 s early; old look: a brass chord on top of the blow | `slam` |
| cards turned over | nothing | silent | `turn`, `turned` |
| phone lit, buzzing on the glass | `App.tsx:794, 852` `playPhoneRing` (591) | old look: a three-tone ring; the buzz itself silent | `buzz`, each burst |
| phone taken, laid back | nothing | silent | `phoneUp`, `phoneDown` |
| message opened | nothing | silent | `open` |
| safe | `match.ts:878` `playPhoneSafe` (828) | old look: a rising chord | `safe`, short and dull |
| hit, the lamp drops | `match.ts:876` `playPhoneP0Hit` (869) | old look: a siren | `hit` with `lamp` |
| own pulse | `App.tsx:795, 855` `playHeartbeat` (793) | with the message, not measured | `pulse` |
| can opened, drunk, put down | `match.ts:1451` `playPoisonDrink` (967) | one sound for all, dice only; silent in cards | `can`, `gulp`, `canDown`, taken up `canUp` |
| dice shaken, cup down | `App.tsx:791, 804` `playDiceRoll` (502) | 0.6 s before the shaking, 1.9 s before the cup is down | `shake`, `cupDown` |
| bid | `App.tsx:830` `playDiceBid` (551) | 0.4 s before the knock; old look: a chime | `knock` |
| cups up, dice counted | nothing | silent | `cupUp`, `die` for each that counts |
| out | `match.ts:1451` `playPhoneP0Hit` | old look: a siren; no lamp | `sink`, `lamp` |
| won, lost | `match.ts:1464` `playVictory` (1134), `playDefeat` (1206) | old look: a fanfare, a sad trombone | `home`, `stay` |
| 00:00, the last five seconds | nothing | silent | `midnight`, `second` |
| message, reaction | `App.tsx:1031, 1269` `playChatMsg` (1031), `1068, 1300` `playEmoji` (1053) | old look: the reaction a bubbly boop | `message`, `reaction`; the AI players' lines are spoken |
| notice | `match.ts:695, 1307` `playTargetReveal` (654) | old look: a chord | `notice` |
| table found, seated | `App.tsx:1711` `playPhoneRing`, `1740` `playPhoneSafe` | old look | `found`, `seated` |
| bought, put on | `App.tsx:2033` `playShopBuy` (1078), nothing | old look: coins; putting on silent | `print` (a receipt), `wear` |
| buttons | `playClick` (174) | | `button` |
| the room | `startAmbience` (137) at the table, nothing in the menus | 96 % below 150 Hz: small speakers give nothing of it | air, machines, a keyboard far off, in both |
| prologue | `prologue.ts:76, 277, 294` | set by hand to a time | from the table's own contacts |
| the item mode's things | `match.ts:1246, 1274` `playTableItem` (372) | | unchanged, the match worker's |

Checks, all in `captures/wip/sound/` (nobody here can hear, so everything is measured):

(The recordings of whole matches, 50 MB and more each, are deleted: `proof.py`, `levels.py` and `film.py` need a new one, made with `HEAR=`.)

- `render.mjs` computes every sound to `out/new` and `out/old`, `measure.py` gives peak, length, loudness and balance (`measured.txt`),
  `page.py` makes the user's page `captures/review/sounds.html`, `sounds_check.mjs` plays every row of it.
- `HEAR=<file> node --import ./captures/wip/sound/hook.mjs <any playwright script>` puts `probe.js` into its pages: when every sound starts, when
  things touch in the picture, and what comes out of the speakers as a .wav. `after.py <name>` sets one against the other.
  With `FILM=<folder>` the picture too; `film.py` makes an .mp4 of both.
- `proof.py <before> <after> <out.png>`: tape and contacts of a slam as one picture. `levels.py <name>`: how loud a whole match is.
- `story.mjs`: the prologue's sounds against its shots, and the settings in three sizes. `buzz.mjs`: a phone that buzzes. `deal.mjs`: the start of
  a match again and again (when the voices are asked for). `signed.mjs`: a dropped `/api/profile` does not sign the player out.
- `voice_check.mjs [en]`: the voices in a match. `mouth_strip.mjs <folder>`: the three mouths, picture by picture.

## The build

`vite.config.ts` has a small plugin of ours, `publicFiles()`: it copies `client/public` without the `trial_*` folders, ends the build
when a file that a `manifest.json` or `outfit.json` names is not there, and warns when the font lacks a character.
`scripts/build_client.mjs` calls the same `vite build` into `dist/client` (the old browser test, the README and the deploy script use that folder).

## The white picture

It is a lost graphics context. The page holds one. After one crash of the browser's graphics process every screen comes back by
itself. After a second within minutes Chrome refuses 3D to the whole site for about 120 seconds, also after `location.reload()`;
the browser's own reload (F5, the button) lifts that at once. `useLostPicture()` says which it is, `<LostPicture>` says it to the player:

| `picture` | When | What is said |
| --- | --- | --- |
| `on` | all is well | nothing |
| `lost` | a moment ago | nothing yet: put something dark over the white canvas |
| `blocked` | refused for a while, after a crash or from the start of the page | F5 (a phone: the browser's menu), and a clock that counts down; the page asks every 2 s and reloads by itself |
| `gone` | does not come back, not refused | a button |
| `none` | no 3D on this machine at all | turn on graphics acceleration, or another browser |
| `broken` | the stage's files did not come | a button |

In the menus it stands in the middle on the title, up at the edge with the form or the locker room open, and is quiet on the
ranking, time card, contacts and handbook, which can be read without the room.

Used by `Menu`, `Entering` and the match (`MatchHud.tsx`), never two at once. `seat` puts 「座位给你留着。」 in the place of
「不会掉东西。」. A page that starts without 3D is told by `onNoStage` in `client/src/stage/game/index.ts`. A reload in a match leads
back to the seat (`client/src/stage/game/seat.ts`); leaving the table and signing out forget it.

## The prologue

Four shots on the running stage with the people who sit there anyway: the room and the four, seat 2 (老周) plays face down,
seat 3 (托尼) calls and the card is turned, the player's side of 老周's phone when the overtime notice comes. The lines are in
`Prologue.tsx`, the takes (3.5, 3.3, 3.5 and 4.2 s) in `TAKES` in `prologue.ts`: every one has its camera, its cues
and the moment that is its still picture.

- It starts when `App.tsx` has `showComic` (first sign-in, or 「再看一遍序章」), and waits while the phone stands upright.
- Esc or the button ends it. Enter, Space, right, a click or a tap go to the next shot. Always the main menu afterwards.
- Reduced motion: each shot is drawn once onto a canvas and stands still.
- At every cut and at the end `reset()` puts phones, cards and hands back. `check_prologue.mjs` compares the table and the
  match afterwards with a page that never saw it. If the stage gives no settled table within 8 seconds, it gives up.
- For the film only, 老周's phone lies a little aside: cards laid by the seat across land exactly under it (card z
  0.335, phone z 0.39). That is so in a match too.

## Keys and touch

`useKeys` listens before the stage (priority 20) and is silent while an old dialog is open (`covered()`) or while the
settings are (`paused`). With `alone` (priority 40, the contacts over the waiting room) it lets nothing but Tab through to
the match. Enter does the blue button everywhere, Esc goes back one step, arrows move the focus, 1 to 5 open the five
places. In the locker room left and right change the person, up and down the outfit; in the rankings left and right change
between company and region, up and down scroll; in the handbook arrows and digits turn the pages (5 twice: the list of items). Spending overtime pay,
removing a colleague and signing out take a second press. A click must not leave the focus where Enter would then press
again (`letGo` in `kit.tsx`): Enter is always the blue button's.

Signing in (23 December, user: "账号登录/注册可以做二级弹窗"): the title screen has no fields. Under the plate stand the
line about the game, 「打卡上班」 (blue, Enter) and 「办理入职」 (glass), and the server line (beside the buttons on a
phone). Either opens the form (`Form` in `SignIn.tsx`, a portal into `.mn` so that it is not inside the dock): a dimmed
backdrop, the two ways in as tabs that are the title, account and password, one line for the rules or the error, the
blue button, × / Esc. It holds the keys with `alone`; Tab goes round inside, Enter sends, up and down move between the
fields, left and right on the tabs switch. Keys: the account has the focus at once; touch: the form itself (no keyboard
unasked). Busy: × and the tabs are off. It sits above `--mn-keyboard`; on a phone the fields stand in one row (form 178 px
high at 844x390). Pictures and checks: `captures/wip/menu/signin_dialog/shots.mjs`. Scripts sign in by `.mn-sign .mn-also`
(get hired) or Enter, then `.mn-dialog input` 0/1 and `.mn-dialog .mn-main`. (`captures/wip/menu/all.mjs` and the other
older menu scripts there still look for the old strip.)

`@media (max-height: 500px)` is the phone on its side: status in the corner beside the banner, one row at the lower
edge, the form without its lines (the chosen mode's stands beside the button).

## The item mode

Id `items`, 道具赛, "Office Perks", the fifth in `modes.ts`; form, contacts, record and handbook follow that list. It does not count
for the ranking (`isRankedMode` in `shared/constants.ts`): the form names only the pay, the time card says 不计.

The handbook has two spreads for it, both under the one tab: the rules, and the list of ten. Names, lines and moments come
from `ITEM_TEXT` and `whenOf` in `client/src/stage/game/items.ts`, numbers from `shared/constants.ts`; the word for how rare one is
follows from its weight (`rarity` in `Handbook.tsx`). The pictures are the match's icons until its models are there: they stand in
`.mn-items` and `.mn-slips`. On an English phone the moment is left out, there is no room.

The record's totals are over all modes, as the server gives them; only the list names the mode.

## Selectors that other scripts use

`scripts/capture/enter.mjs` goes in by these. Keep them:
`.mn-home .mn-main` (start), `.mn-request`, `.mn-modes button` (mode), `.mn-choice` first (with whom: people, AI,
friends) and second (AI level), `.mn-request footer .mn-main` (hand in). The five places are `.mn-item` in order, the way
back is `.mn-back`.

## Tokens defined here

In `menu.css` on `.mn`: `--mn-main-h` (blue button), `--mn-field-h`, `--mn-card-w` (locker card), `--mn-fs-name` (a
person's name), and `--mn-keyboard` (set by `Menu.tsx`: how much a phone's keyboard covers). The red of a line of
error text, `#ff8a8e`, is written out: `--xb-alert` is too dark for small text. English takes 0.01em tracking in place
of `--xb-track`, which is meant for Chinese.

In `places.css`: `--mn-ink`, `--mn-ink-dim`, `--mn-ink-line`, `--mn-ink-red`, `--mn-ink-blue` (print on paper),
`--tv-h`, `--tv-top`, `--tv`, `--tv-row` (the television and a hundredth of its height), `--mn-turn` (how a thing lies).

## Checks

Own servers, both on this machine:

```
AI_PACE=0.25 node scripts/e2e_local_server.mjs --port 8797 --db captures/wip/menu/test.db
V2_API=8797 V2_PORT=5184 npx vite --config captures/wip/menu/vite.menu.config.ts
```

The built page: `npx vite build --config vite.config.ts --outDir ../captures/wip/menu/after --emptyOutDir`, then
`V2_API=8797 V2_PORT=5192 node node_modules/vite/bin/vite.js preview --config captures/wip/menu/vite.preview.config.ts --outDir ../captures/wip/menu/after`.
`MENU_URL=http://127.0.0.1:5192` sends every script there, `WITH_V2=1` puts `?v2` into the address.

- **All of them:** `MENU_URL=... bash captures/wip/menu/run_all.sh [tag]` (about 4 minutes; logs in `captures/wip/menu/logs`).
- `run_match.sh [tag]`: the match worker's scripts and every real crash, both on the built page (about 17 minutes);
  `run_last.sh`: what to run after a last edit (menus, a match, the HUD by touch, the old look, dev against built).
- `cold.mjs <url> [--slow] [--running] [--runs 5] [--query ""] [--detail]`: the start, measured. `first.mjs <url>`: its pictures.
  `slowest.mjs <url>`: 3 Mbit/s. `shaders.mjs`, `profile.mjs`: what the page waits for. `same.mjs`: the finished picture.
- `loads.mjs <url>`: nothing of the old look and nothing from outside without `?old`.
- The run scripts keep to two browsers at a time: more has used up the machine's memory.
- `errors.mjs` (`node --experimental-strip-types`): every error text in the servers' sources has its words. `refused.mjs`: a refused
  move in a real match.
- `items_in.mjs`: into the item mode by the form and by calling a friend. `five.mjs`: that mode in every size and language.
- `lost3.mjs <menus|match|none|wait> [size] [lang]`: every case of "The white picture" with real crashes. `lost_places.mjs [size]
  [lang]`: that message with every page open.
- `check.mjs` (26 checks, about 40 s): register, settings, locker room, buying, the form, a match and back, by keys and by
  touch; a bought outfit worn at the table; the match's view compared with a match that never had the menu's camera.
- `check_prologue.mjs` (29 checks, about 90 s; one part alone: `itself|ways|after|quiet|upright`): length, every way out,
  the table and a match afterwards, reduced motion, upright during the film and over a match.
- `walk.mjs [new|table|page]` (about 2 minutes): every way through the page with the switch on. Whatever is put into the
  page with a class that is not `mn-`, `v2-` or `xb-` is reported. Also a slow page, a part that does not load, a table that
  does not answer, is full, or cannot be reached.
- `check_places.mjs` (26 checks, about 40 s): the four places by keys and touch, with two accounts that add each other,
  call each other in, meet at one table and begin.
- `enter_check.mjs`: the shared way in. `still.mjs`: reduced motion.
- `lost.mjs <size> <places>` and `lost2.mjs`: the graphics process crashed on purpose, once and several times.
- Pictures: `prologue.mjs [size] [zh|en] [still]` (also prints when each shot began), `prologue_sheet.mjs`,
  `prologue_strip.mjs <shot> <t,...>`, `turn.mjs`, `entering.mjs`, `book.mjs [page]`, `all.mjs desk|laptop|phone zh|en` (sign-in to locker room), `places.mjs desk|laptop|phone zh|en [numbers]` (the
  four places), `fix.mjs` (settings, invitation, long rank), `lockers.mjs`. They report text that sticks out of its box.
  Lists, the other side of the queue and failures are played by the scripts. One page at a time: several at once can
  use up the machine's memory and lose the graphics context.
- The old look: `node scripts/test_browser_e2e.mjs --url http://127.0.0.1:5184 --shots-dir <folder of its own>` with `AI_PACE=0.25`. Without `--url`
  it tests `dist/client`: run `scripts/build_client.mjs` first.
- `npx tsc -p tsconfig.client.json` gives no line at all. Keep it so.

## What today's data cannot say honestly

- The catalogue has five outfits a character under old names, series and "card trail" perks. The new ones use slot 2
  (cave, 350), 4 (socialite, 750) and 5 (cosplay, 1200). Slot 3 (450) stands for nothing and is not offered. Perks and old
  names are not shown. The price is the old slot's, so it follows the line and not the work in the outfit.
- Whoever owns an old outfit that has no new model reads 「以前买的 N 套还在改，改好会挂在这里。」
- The old record showed a survival rate of the red dots and a change of rank for each match. Both were made up in the
  browser and are gone. Points and pay for each match now follow from the server's result and the game's constants.
- The card faces have Chinese words only. For English players the handbook names the colours.

## Open

- Outfit names wait for the user's word.
- Not tried on a real phone, nor with a real keyboard on the screen (only a made-up `visualViewport`).
- `scripts/deploy_office_cards_live.mjs` was changed for the new page (its live check, the file types; `/models/` for one hour, then the browser
  asks again; `/voices/` for a year, its addresses carry a mark of the content) but never run.
- Words and voices wait for the user's answer on `captures/review/lines.html` (voices: A for everybody until then). Then: struck lines out of `words.json`,
  `record.py --pick "<the answer>"`, `page.py`, build. Nobody has listened to the recordings; only their length, loudness and silences are measured.
- `App.tsx` forgets a stored sign-in only when the server answers `unauthorized`. The old look (`client/src/old/OldApp.tsx`) still forgets it at any
  failure of `/api/profile`, a dropped line included.
- Nobody has listened to any sound yet: `captures/review/sounds.html` is the page for the user.
- 托尼's Chinese mutters think 1, 2, 3 and 5 have no recording: on 2026-12-22 the speech service refused any new text in his voice
  (`zh-TW-YunJheNeural`, `ConnectionClosedBeforeAudio`; the other voices recorded). Until then those four are a plate only. To fill them in:
  `record.py`, then `page.py`.
- Curly apostrophes are drawn a whole character wide by the Chinese fonts: write `'` in English texts.
