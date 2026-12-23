# A real match on the stage: handoff

The stage is the default look; `?old` brings the old one (`client/src/old/OldApp.tsx`), and `?v2` below means the default.

Owner files: `client/src/stage/game/*`, `client/src/stage/Table.ts`, plus the stream's earlier files
(`Puppet.ts`, `Performer.ts`, `Cards.ts`, `demo.ts`, `clip.ts`, `scripts/capture/*`). In `client/src/App.tsx`
only the switch (three places, see below). Nothing is committed.

## How it is wired

- Switch: `V2` in `client/src/stage/game/index.ts`. On by default (`?v2` still works and means nothing); `?old` in the address: the
  old scene, untouched.
- `App.tsx`, all behind `V2` (another stream edits the login and lobby parts of this file: small edits only):
  1. the import of `GameStage, V2` and the lazy `MatchHud`;
  2. where the scene is made: `sc = V2 ? (new GameStage(el) as unknown as OfficeScene) : new OfficeScene(el);`
  3. after `dispatchGameplayAction`: `setPlayer({ inGame, hand, dice, send, offsetMs })`, `setTalk(floatingReactions)`,
     `handleShowPlates`;
  4. in the game screen: `<MatchHud>` in place of `<GameTableHUD>`;
  5. `fireStateTransitionEffects` only shakes the picture; every sound of the match is played by the stage, when it shows it
     (`Table.touched`, `game/hearing.ts`; see "Sound" in `menus.md`).
- `GameStage` (`game/index.ts`) is thin and answers the calls the old scene answers: `syncState(state, mySeat)`,
  `getSeatScreenPositions()`, `triggerImpact(type)`, `applySeatAct(frame)`, `applyRemotePose(frame)` (people's gestures),
  `dispose()`, and the new calls `setPlayer`, `setTalk`, `showPlates`. It loads `game/match.ts` (and with it the whole stage and its style sheets) on first use, so none
  of it is in the page while the switch is off.
- `Match` (`game/match.ts`) owns the mapping from match state to the stage. It is state driven like the old
  scene: every `syncState` is compared with what was already shown (`Shown`), and each new thing is performed
  once: deal, play, reveal, phone check, phone result, end, whose turn.
- `Table.ts` is the table that both the `?stage` demo and the match sit at (moved out of `demo.ts`): characters,
  puppets, fans, performers, phones, played cards, and `act`, `setHand`, `deal`, `playCards`, `reveal`,
  `clearPlayed`, `after`, `step`, `dispose`.
- Seats: the local player is always seat 0 of the table; table seat `k` is match seat `(mySeat + k) % 4`.
- Characters and names: `game/names.ts` (`CAST`: catalogue id to stage character; `CAST_NAMES`: zh and en;
  `seatName(seat, lang)`). 阿杰 Ah Jie, 薇薇安 Vivian, 老周 Lao Zhou, 托尼 Tony, 强哥 Qiang Ge, 王姐 Wang Jie,
  小唐 Xiao Tang, 可可 Coco. Used by everything that is on the picture in a match. Wire ids and saves are as they were.
- Cards: `Cards.ts` `CardFace` is now every card name plus `'hidden'` (back on both sides, for cards nobody at
  this screen may read). The player's fan shows `myHand` in order; the others hold `handCount` hidden cards.
  `CardFan.choose(indices)`, `.point(index)`, `.pick(card)`: chosen cards stand 20 mm out of the fan, the card
  under the pointer 6 mm, and any card can be the one offered and taken.
- The player's interface: `mountStageHud` from `client/src/stage/hud/` on a `StageTable` whose `can` flags are
  the rules (`tableState()` in `match.ts`); moves go out through `PlayerSide.send`, which is the game's own
  `dispatchGameplayAction`. A line above the bar says what to do with the cards (kit classes `xb-hint xb-glass`).
- Old interface: `GameTableHUD` is not mounted under `?v2` (see "What lies over the match").
- Phone check: `Performer.checkPhone(true)` holds the phone up until `putPhone()` (`Table.takePhone` /
  `putPhone`). Others take theirs when the check starts; the player takes theirs with the action bar (key 3) and
  chooses on its screen (second pass, item 1). Safe: put down. Bomb: `lose`.
- Small acts: `Performer.aside(name, { seconds, intensity, target })` for the 25 names (`ASIDES`), an overlay
  on eyes, head, face, upper body and the free right hand. Not done while a gesture runs or a pose is held;
  ended by any gesture that starts. `Table.aside(seat, name, { target: seat })`; the match feeds it from
  `applySeatAct` (`Match.seatAct`). By hand: the second developer panel, key B (`mountAsidePanel` in
  `Table.ts`; demo always, `&acts` opens it; match with `&dev`).

## Second pass (the old windows off the performances): done

1. Phone check on the phone in the hand. `game/apps.ts`: the one table of app names (`APP_NAMES`, the parody
   names of step 1; wire ids unchanged) and the icons of `client/src/art/apps/`. `game/phoneScreen.ts`:
   `PhoneScreen` draws a phone's screen on its own canvas: `choose` (seven tiles, red dots, opened ones greyed,
   hover ring, key caps with a keyboard only, the rule's timer as a bar and seconds from `state.deadlineMs`),
   `opening`, `safe` (an ordinary message), `hit` (the overtime notice). In `match.ts`: the player takes the
   phone with key 3 (`Performer.checkPhone(true)`, first person: `OWN.read`, square to the eyes); the view
   follows it up and the lens narrows until it fills most of the picture (`phoneFrame`); a choice by click or tap
   on a tile (ray to the screen's uv, `PhoneScreen.appAt`), or by keys 1 to 7 shown as a row of the kit's action
   bar in the main bar's place (hidden on a touch screen); `showResult` plays the result on the screen and in the
   body. If the rule's time runs out before the phone is taken, it comes up with the answer already on it.
   Other seats: phone up, eyes on it (`look('phone')`), a point light on the screen for the glow on the face
   (`glow`), the others watch, and the player's view goes 60% of the way to that seat (`turnTo`, back with
   `turnBack` unless the player has looked elsewhere since). `PlayerSide.offsetMs` (the server clock offset)
   was added to the one effect in `App.tsx`.
2. No red wash: under `?v2` the old phone window never opens, nor the red stare vignette; with the phone before
   the player's eyes all plates and buttons are off too (`stageNews.reading`). A hit: the
   notice on the phone, a dip of the lamp (`stage.room.key`, `through`, `bounce`; 0.95 s), a small shake, one
   line over the action bar (for the player's own hit it comes as the phone goes down), the body (`lose`; the
   player's own: a slump with the view down to the own hands, `slumpOwn`; the dice host's `sinkBack` calls it).
3. The end: the win and the losses play first, the view goes half way to the winner, and the paper comes
   5 s later (`stageNews.ended`).
4. The look hint shows for the first 7 s of a match (or until the kit sees the view turned), then not again in
   that match (hidden, not dismissed: dismissing would be remembered for ever).
- The action bar no longer fades out while the match waits for the player (their turn, their phone to take).

## The modes (devil, chaos, dice): done

- Devil: the urgent card goes alone (choosing it drops the others, choosing another drops it). A rule card turned
  over has its own beat (`special`), and the phones of the seats still in the server's queue buzz on the table
  (`Table.buzz`, from `state.punishQueue`) until it is their turn.
- Chaos: `game/target.ts` (`TargetPicker`). Whoever is under the pointer, or else nearest to the middle of the view,
  is marked by corners round head and shoulders, their plate over the head, a little more of the lamp on them; a click or tap on the person, their number (1 to 3) or Space
  chooses. The chooser points (`Performer.point`), then the chosen seat takes its phone. When another seat chooses,
  its stare goes round the table first.
- Dice: `game/dice.ts` (`DiceGame`, `BidPicker`). A queue of round, bid, reveal and end, each performed after the
  other. Bar: look [Space] (own cup tipped, the view goes down to the dice), bid [1] with the picker over the bar
  (count and face, arrow keys), call [2], exact [3]. A bid is two raps (`knock`) and the bid plate. A call: slam (exact:
  raps), all cups off, the dice counted one by one (lit or dimmed) with the plate counting, the verdict, the drink.
  Other seats' dice are blank until the call: the client does not know them.
- Props (`props/tableProps.ts`): can, dice cup with its tray, die, bid plate. `Rounds.ts`: `HeldRound` (a round thing
  between table and hand) and `DiceSet`. Hands hold them by round grips (`ROUNDS` in `Performer.ts`, `RoundHold` /
  `solveRound` in `Puppet.ts`). `sip_drink` is a real sip from the can in every mode.
- A call takes at most 6.4 s on the stage; the server waits 7 s (`DICE_REVEAL_DELAY_MS`, `DiceRevealDelayMs`). The dice
  traces in `go-server/internal/engine/testdata/bot_golden.json` were written again for it
  (`node scripts/test_bot_behaviour.mjs --write-golden`). The end waits for the last loser (`DiceGame.lostAt`).
- The player's own can is held up first, its label to them (`OWN_CAN`), then drunk; the action bar goes down meanwhile.
- `Performer.play` puts a can or cup back before the next gesture begins; `Table.act(k, 'rest')` with a cup in the
  hand covers the dice first.
- A fist hangs lower from the wrist than an open hand, and the table stop is measured for the open hand: a gesture with
  a fist sets its own wrist height (`KNOCK`), and is made and opened in the air.

## What lies over the match

Two halves, both on the kit (`hud/tokens.css`, `hud/hud.css`, icons only in `hud/icons.ts`):

- Drawn by the stage (`match.ts` `peopleFrame`, `game.css`), so it can only say what the scene has shown:
  - `.v2-status`, top left: round, the card or the bid that counts, what lies on the table. The top centre stays free.
  - `plates.ts` (`Plates`): name with cards and unread messages, or cans, over a head: on their turn, under the pointer or for
    2.5 s after the player turned the view to them, all with Tab held (touch: the button with two people). Under the
    chin when there is no room over the head. What others say comes over the plate.
  - Unread and "out" are held from a check's result until the phone shows it (`factsFrom`); cans, bid and "out" of the dice game
    come from `DiceGame` (`cans`, `bid`, `gone`), set at the beat that shows them.
  - `.v2-note`: the one line over the bar, with the player's own time (red for the last 10 s).
- React, `game/ui/MatchHud.tsx` (portal on `body`): the corner's button and panel (sound, full screen, room code, invite,
  leave with a second click in a running match), delay over 350 ms, trouble with the line, talk (T), the waiting room, the paper.
  It learns from `game/news.ts` when the end has been shown, what the wall clock said, and when the phone is up.
- Reactions: `game/reactions.ts`, eight wire characters (unchanged) to eight icons. Other pictures in what people type are
  left out of what is shown.
- The view: at rest `REST` (cards) or `REST_DICE` with a lens of 66 degrees, so that wall clock, banners and the bid plate can be
  read; down over the player's own things while they decide, and up again (`leanOver`), unless they have looked elsewhere.
- Before a match an empty chair is empty (`Table.show`).
- The paper stands low on the right, under the faces (on the left if the winner sits on the right). On a phone there is no room
  for all of it: there it is a slip with winner, pay, points and grade. The points, here and in the old end window
  (`components/useSettledPoints.ts`): the account's own once it is settled (`match_result` comes before the state `ended`), else
  what the match began with plus the change.
- A click never leaves the keyboard on a button of the overlays (Space would press it again). Whoever is out has no action bar
  (`data-out`), except while their notice phone is up (one prompt: 收起手机 / Put it away).
- The player's own loss: `Performer.loseOwn` (cards down, hands to the glass and lying there, slumped, frozen; `outNow` at 2.6 s) and
  `Match.slumpOwn` / `slumpFrame` (`SLUMP`): the view goes down to the own hands and phone (pitch 0.62) over 1.3 s, the picture dims by
  20 per cent (`toneMappingExposure`), and from 3 s both come back to where the player looked, by 4.1 s. A look of their own meanwhile
  ends it at once. A win seen from there brings the view back to the table (`turnTo` uses the view from before the slump). While the
  view is down (to 3.7 s) the status line and the corner's buttons fade out (`data-slump` on `.v2-hud`): the faces are up there then.
  The dice game has the same (its second can, `DiceGame` calls `sinkBack`).
- 5.5 s after that (`NOTICE_AFTER`) the player's phone comes up low in the hand (`checkPhone(true, true)`, `OWN.notice`, tired face)
  with what hit them on it (`{ kind: 'hit' }`, the same screen as the hit), its light on, the view 0.3 down if it was higher, and a
  pulse. Space or the tile puts it away (`notice:away`, `noticeDown`), or it goes down by itself after 9 s (`NOTICE_HOLD`); the match
  ending, or another room, puts it away too. Nothing
  shown that the table has not seen; nothing sent. In the dice game (no phones on the table) the own phone is shown for it and hidden
  again 1.8 s after it is put away; its screen has a line from the line manager about the two cans (lark). The notice prompt comes
  before the dice prompts (`tableState`, `perform`).
- The flat hand (`game/fan.ts` `FlatFan`, switched by `game/flatHand.ts`, kept in the browser as `ol_flat_hand`; on by default on a
  touch phone or with `?touch`, off on a computer): the player's own cards along the bottom of the picture, drawn from the same art
  as the table's (`cardPicture` in `props/tableProps.ts`: the face without the stock printed under it for the lamp, half size, made
  once). A tap or click goes to `togglePick` (same rules, same limits, in anyone's turn); the chosen stand a fifth of their height up
  with the accent at their edge; the arrow keys still go along the hand (`data-at`: a white outline). Down on the table they are a
  pile of three backs with the count; a tap on it is `raise`. Busy (sent, on their way) they dim. `Match.flatRoomFor` puts it in the
  widest stretch along the bottom left of the middle that the bar's tiles, the talk button and its open panel and the items leave
  (anywhere if that is under 2.2 cards; from its left end, clear on both ends by what the outer cards' turn takes; the cards shrink rather than
  hide their corners). The bar's tiles, the items and the line over the bar count as far as each has reached in this match
  (`flatRoom.seen`, new with every match and every size of the picture; on a touch screen the line's place is put in from the start,
  from its `right` and `max-width`), so the cards do not grow and shrink as they come and go;
  only the open talk panel counts just while it is open. The look hint of the first seconds is hidden while the hand is shown. Meanwhile the table's own cards are hidden (`fan.group.visible` only while a card is drawn to be played), the hand
  that holds them rests at the table's edge and gives the card from there too (`Performer.flat`, `downLeft`), and clicks on the
  table go past them. Hidden while the own phone is up, when out or
  away, at the end and in the dice game. `Match.spots` and `taken` know its cards, so the help, the plates and the checks keep off
  them; the own plate and what was said stand over it. The switch: a tile beside the corner's menu on a touch screen (not while a
  panel is open, not in dice), a row in the in-match menu (not in dice) and one in the menu's settings (`平铺手牌` / `Flat hand`).
  Switching keeps the choice. `probe().flat` says on, shown, down and whether the table's cards are drawn.
- Card faces follow the player's language (22 December). `props/tableProps.ts` prints the corner name from `I18N[lang].cards`
  (Contract, Invoice, Dossier, Wild, Trap, Pick, All-In, upper case), so face and interface always agree; in English the name runs
  down the left edge like a book's spine (`CORNER_EN`: 64 px, 3 px spacing, fitted to 420 px), the Chinese keeps its two stacked
  characters. The words in the pictures (CONTRACT, INVOICE / TOTAL / $, DOSSIER / SECRET, WILD, URGENT) and the mottos are fitted
  (`fitLabel`) to the room the Chinese had; the Chinese is drawn as before. The back (下班别走) is the same in both. Where the
  language comes from: `localStorage.ol_lang` at first, then `GameStage.setLang` (an effect on `lang` in `App.tsx`) calls
  `setCardLanguage`, which draws the table's face textures again in place (cards on the table change at once); `cardPicture` is kept
  per language, and `FlatFan` compares the picture, not only the face, so the flat hand is right at the next deal. The language can
  only be changed in the menus, not during a match. Pictures: `captures/wip/game/cards_en/`.
- A phone held sideways (at most 480 px high): the view stands lower and wider (`LOW` in `match.ts`), so that the tiles are clear of the
  cards at the table's edge; talk is one bar along the upper edge, what was said before a second tap; what a neighbour says stands
  beside their head when there is no room over it, and never over their own cards in the hand (`Plates` `held`; it happens with the
  talk bar open, which pushes everybody's words down, and to the one across under the chin). Off the cards it goes, in this order,
  to the first place free of the cards, every face and everybody else's words, inside the picture and under the bar: up, the other
  side of the head, beside the head at the eyes (towards the middle first), over the head; else out of sight while that lasts
  (`offCards`). The place found is tried first next frame (`spot`), so that a breathing head does not send it to and fro. The corner's panel is one row along the upper edge too (over the status line
  while open, right-aligned against the close button; a second line on a phone too narrow for it, never off the picture). The slip at
  the end is laid out unseen, then `Match.placePaper` measures it and puts it on the side where it covers the least (the winner's face
  6, other faces 3, cards laid down or on the table 1 each; `stageNews.side`, `placed`).
- Dice with a mouse: the line always stands beside the talk button, off the bid plate; the bid panel has two rows, so that it
  fits between the neighbours' cups.
- What others say never lies over a face: `plates.ts` knows the head boxes of all (`--v2-room` is the space up to the next face),
  the one across gets a wide low line, a neighbour's line goes below it, and long ones are cut at 2 to 4 rows. With both neighbours
  speaking the line of the one across is fitted by where their eyes are (`tight`: all of it, one row, under the chin); with the talk
  bar open and somebody tall there no place may be free, then it waits out of sight (the bar's list has it).
  On a phone the name plate goes while its owner speaks, and a tall neighbour's words go up over the one across (`above`) before they
  are squeezed in beside the head: two rows at most. Check: `captures/wip/lines/bubble.mjs [mode] [--beside tony]` (every line of all three).
- `Match.noteFrame`: the line over the bar goes to its other place (`data-side`: over the right thumb's tiles, or beside the bar) while
  a card lies under it and nobody's cards are held up there. On a phone the notices (`.v2-notices`) stand beside the corner's buttons, clear of the wall clock.
- `turnTo` and the own phone end a look at the own act first (`lookFar`): what is remembered is the view from before the act.
- Overtime pay (paper and old end window): the account's own `coinsDelta` out of `settlements` in `match_result` (`settled` in
  `App.tsx`); empty until it is there. `state.rewardCoins` is the winner's reward and is shown nowhere.
- The fast-forward (round L): with no person left in the match (`withoutPeople`) the AI seats take 1/16 of their time
  (`WITHOUT_PEOPLE_PACE`, on top of `AI_PACE`) and what has to be read 1/5 (`WITHOUT_PEOPLE_READING`), in both backends (the
  person's own last phase stays at full length). The page plays its side `QUICK_SPEED` (= (2/3)/(1/5), 3.3) times as fast from
  the deal after the last person's own loss (`Match.quickFrame`, `Table.quicken`): the others, the cards and things on the table and
  the table's timers; the player's own body, view, notice and slump keep their pace (`Match.later` for the notice, a timer on the
  page's clock). Acts of the AI last what the server meant (`seatAct` seconds times the speed), the out seats' things too
  (`Stuck` host `speed`); no mutters and no lean-in to a reveal while it runs. The status line says 剩下的都是 AI，快进中. No
  decision changes: the bot golden file was written again once, only times, act lengths and talk cues after the person is out
  differ (6 of 28 traces).
- A lost graphics process (a phone in the background, a driver restart) takes every drawn canvas with it: such canvases are made
  with `KEPT` (`client/src/stage/canvas.ts`), and `Stage` takes the light probe again.

## Item mode (`items`, 道具赛 / Office Perks)

Rules: `docs/redesign/item-mode-rules.md`, with the cases the text left open under 「实现时的取舍」. Classic play and ten items.
It is in the menus (`client/src/menu/modes.ts`).

- Constants: `shared/constants.ts` (`ITEMS`: id, weight, moment; `ITEM_*`; `isRankedMode`). Ids: `fruit tissue pot jammer stamp
  change shredder boss_call chair urge`.
- Rules: `shared/gameEngine.ts` (item section) and its twin `go-server/internal/engine/items.go`; AI: `shared/itemAi.ts` and
  `item_ai.go`, timing in `botBehavior.ts` / `bot_behavior.go`. Every random draw has the same place and order in both.
- Three more phases: `item_discard` (three held, one goes, 15 s), `item_break` (the secret choice before the deal, 6 or 9 s, the
  same for everybody whether or not anybody holds a tissue), `item_shown` (a message that was not opened, 2.6 s).
- Wire: `state.items` (`PublicItems`: how many, what was used, who is away, order, urges, seal, the last `event` with its number
  `n`); `myItems` beside `myHand` in the state message (`PrivateItems`: own items, the hand that was seen, the own secret choice).
  Moves: `use_item`, `drop_item`, `take_break` (answered to the sender only), `play_cards.stamp`. Nothing new in the other modes.
- No ranking points: `match_result`, the state and the account say 0; pay, matches and wins count. The paper leaves the two
  rows out (`MatchHud`).
- On the picture: `game/items.ts` (names, lines, who can be a target, what is said of a use, `ItemTray`) and the item section of
  `match.ts`. Own items lie over the talk button (Q and E, or a click). An item that is used goes in two steps: ready
  (`arm`), then confirmed on the bar (Space), on a person (`TargetPicker`), on a card, or with the play (seal); Esc gives it up.
  Before its moment a click says what it is for. On a phone the tiles carry the name only; the line comes when they are touched,
  and before the deal, when there is room.
- Whoever sits a round out is not on their chair: gone in the dark of the lamp (`Table.leave`, below).
- `Match.settle()`: what has just come in is put on the table before a key or click is looked at. A key pressed between a message
  and the next picture was lost before, in every mode.

### State

- All ten items have their act (part E, 22 December). `items.glb` 697 KB of at most 700: a further thing needs a smaller atlas. Sounds at the
  end of `SoundEngine.ts`; two browsers at most.
- `Match.clearFrame`: prompts, item tiles, corner buttons and the line turn nearly clear (`data-thin`) over cards, cups and faces while the
  match does not wait for the player. `Performer.clearView`: the hand of cards goes down in an own act that looks at the table.
- `ITEM_DRAWS=fruit,-,stamp` for local tests (cyclic over all seats, `-` is chance), in both servers; the Worker hears it only with `ENVIRONMENT`
  'dev'. Both say so in the log.

### The long neck (`neck.ts`, `Performer.eatFruit`)

- `LongNeck` takes the skin between collar and jaw out of Body and Head (`prepare`, once per outfit), cuts it finer, and lays it every
  frame round a curve from the collar to the head (`after`, called by `Puppet` when the head bone is at its place). While it is out, what
  is above goes with the head alone and what is below does not know of it (`bind`: other weights and an extra bone `still`), so long hair
  and collars do not stretch. Skin that comes up is never wider than the neck was at that height (`keepShape`): it stays inside collars.
- `Table.step` makes the necks ready one after the other once the items are loaded (cut, shaders, upload): without that the first frame of
  the act took 300 ms, now 12.
- By the player there is no neck: `Performer.flight` (eye, target, share, lens) goes to `Stage.flight`, and the player's own head is shown
  while the view is away. `match.ts` puts the real cards (`items.peek`) into the other's hand from the beat `stretch` until `snap`.
- Beats: `crack` twice, `stretch` (goes over; the victim's `shrink` follows .28 s later, the others look at `longNeck.middle`), `over`
  (there: the panel and the line may follow), `snap` (back). In all 3.9 s with the fetching.
- Hair keeps out of the way (`hairPush.ts`, `MOST` 10): the cans, the cup, each seat's own fruit (`TableItems.hairWay`, 42 mm round,
  a little wider than it is) and, after the standing things, the glass (anything within 0 to `BED` of the top goes up onto it). A neck
  that went out on the side of the cards in the left hand comes back over them: they go in and down for 0.9 s (`fanSide`).

### Paperwork and the chair (需求变更单, 催办单, 转椅)

- Nobody reaches the middle of the table (arms end 0.6 m in, the middle is at 0.82). So the sheet is filled in before its user and then
  glides to the middle, turned to the player (`TableItems.publish`, aside if a wok lies there), and everybody has a spike and bell of their own.
- `papers.ts`: `ChangeSheet` (`strike`, `print`), `makeSlip(count)`: drawn, held by `HOLD.paper` / `HOLD.slip`. In the card game nothing else
  shows the round's card, so the sheet is that sign until the round ends.
- Ink lies 0.4 mm on the bent paper (`onPaper`), sheets 0.9 mm on each other (`SHEET_ON_SHEET`): with an offset in the depth instead, the stamp
  of the sheet below came through the one on top.
- 需求变更单: `Performer.fileChange`: slapped down, struck out, the pen tossed over in the hand, stamped. The line at the top, the arrows and what
  is said keep the old state until the beat (`Match.ruled`, `untold`): `printed`, `bell` and `turned` end the act (`work(k)`).
- 催办单: `Performer.chase`: spike and bell, a red slip with "+N" (how many are due by now, not how many this seat asked for), one stroke of the
  fist. Is the act cut short (the next move comes first), the slip is on the spike all the same (`TableItems.wants`). Over the spike the
  slip points out to the right (`way` in `chase`): the hand stands under its near end, on the spike's left. Pointing straight ahead put
  the wrist at the bell's near edge, and tony `cos`'s cuff 7 mm into the bell at every seat; the spike turns the slip to the reader anyway.
- 转椅: `Performer.spinChair` / `goRound`: the person's root turns once with the chair (`stage.chairs.turn`), feet up (`Puppet.feetUp`), the
  head goes with it (`Puppet.carry`; left to itself it stayed behind and bent backwards). By the player: 1.12 s, `Stage.spin`; with reduced
  motion no turn at all, only the arrows. The chairs' own boxes in `room.json` do not turn: `stage_items.mjs --item chair --clip` leaves
  spine, back and seat out. The push rolls the chair 15 cm back meanwhile (`Performer.rolled`, `chairs.turn(k, angle, back)`; not the
  player's), and the feet come down at 84 % of the turn: tony's long legs went 67 mm through the thigh of the one beside, his shoe into
  his own chair's star. The chest keeps out of the glass only while it faces the table (`Puppet`, torso pass): costumes whose side came
  in under the glass (xiao_tang and keke in `cos`) laid the whole body flat for 0.7 s.
- `order.ts`: the four arrows, there in every match with items from the first turn, the one from whoever's turn it is a little brighter.
- While a bell and spike stand before a seat its right hand rests 24 mm nearer to its owner (`Puppet.drawnBack`) and comes home over them
  (`Performer.home`, `tall`). On the way in with the sheet the wrist stays high and near the body until it is past the can: an elbow that
  goes up instead sweeps the sleeve through can and sheet (25 mm).
- `Performer.makeRoom` also for the one across (sheet, slip); `Match.turnTo(…, low)`: the view goes far enough down for what lies before a neighbour.
- `Match.looks()`: the view's goal, where it was sent (`turned`, `near`) and where it goes back to. Whatever moves the head by itself (the lean
  over the own cards, the nod on the phone) moves all of them; before, the view stayed turned to a neighbour for the rest of the match when
  that fell into a turn. `turnBack` goes by the yaw alone, and a new round brings the view home in any case.
- Own shredder: `flight` again (`shredCard`): the view leans over to the left while the card is drawn, then goes in to the slot.
- Long hair (`hairPush.ts`): the shader of slot `hair` lays every point that would be inside a can, the cup, the glass or a phone at an ear on
  its outside; `Table.step` says what stands there (`hairMeets`), `clip.ts` does the same for the checks. Shadows do not know of it.
- First use: `TableItems.samples()` and `Chairs.show()` are drawn once out of sight after loading.
- The empty chair wears a jacket (`jacket` in `items.glb`, `TableItems.jacket`), its wool a little different for each seat.
- In `build_items.py` everything stands in the same place while it is baked: `run` hides all of the others, of the other atlases too, or their
  shadows end up on this one.
- Pictures for the handbook: `node scripts/capture/item_pictures.mjs [name...]` -> `client/public/models/items/pictures/<item>[_en].webp`.
- Measured 22 December with the final usual clothes of all eight, all ten acts by every seat: nothing over 5 mm but the bite into the fruit
  (10 mm, meant). 5.0 mm: 老周's wide suit sleeve on the bell as the slip goes down; 4.7: back of the hand on the own can as the plate is set
  down. Everybody plays on with the things lying there: 3.7 mm. Logs: `captures/build_logs/fin6_*.log`.
- To hear them: group 道具 in `captures/review/sounds.html` (`captures/wip/sound/render.mjs`, `measure.py`, `page.py`).

### Four more (厕纸, 信号屏蔽器, 碎纸机, 老板来电)

- 厕纸: `Table.leave(seat, away)`, asked for in the dip of the lamp (`match.ts`). The person goes, their chair runs out turning
  (`stage/chairs.ts`: takes each chair's triangles out of the baked room meshes once and draws them by themselves from then on, with
  the room's materials but for a faint cold fresnel edge (`RIM`, less on level sides), so that in the lamp's dark they read as chairs;
  `turn(k, angle, back)`), a roll with the plate 「使用中」
  stands at their place. For the player the roll stands on the right; no hands, no cards. `clearItems` leaves the rolls alone.
- 信号屏蔽器: `Performer.jamSignal`: the phone is held out to the table, the left hand (`inLeft`) sets the box down, switch, away. For the
  player the view goes down to the box and at the switch up to the phone (`jamPhone`). The hand leaves the box straight back towards the
  body (seat space): out to the side the forearm went 9.8 mm through the next seat's can (王姐, across). 20 acts over all seats and four
  casts after that: at most 4.3 mm, a thumb on the own phone (`items/g_round/jammer_*.txt`).
- 碎纸机: `Performer.shredCard`: set down, a card drawn (`drawCard`, shared with `playCard`), upright over the slot with its face to its owner,
  `TableItems.feed`. The strips (`gadgets.ts` `Strips`) stay in the bin. What is sent never says which card it was (`scramble` in
  `test_item_mode.mjs` changes it and nothing the others get may change).
- 老板来电: `Table.call(seat)` and `called(step, seat)`: `ring` (creeps over the glass while it buzzes), `up`, `ear`, `dots`, `gone` twice, `back`.
  The unread number over the head follows the dots (`phoneActs.held`).
- Pictures on the phones: `game/phoneScreen.ts` (`call dots noise none dark`), driven by `game/phoneActs.ts`.
- A use goes before that seat's next card, cuts a sip short (`Performer.hurry`) and keeps small acts away until it is over.
- `RoundHold.bar`: a hand round the end of a bar (jammer, shredder): fingers and thumb go along its sides. `Puppet.gripOffset` measures a
  grip once for good: it now does so free of what the hand did before (a card taken for the first time straight after a can was held askew
  for the rest of the match).
- Second atlas in `items.glb` (`items_more`: roll, jammer, shredder; `make_*` in `build_items.py`, `--look roll jammer shredder`).
- On the stage page: `window.__stage.use(what, seat, target)`, `stage_items.mjs --item shredder|jammer|boss_call|tissue`.
- `Performer.makeRoom(seconds)`: the player's raised cards go down while the left neighbour does something on the table (shredder, jammer,
  seal: it is right behind them); asked for in `Match.hearItem`.
- Lights never leave the scene and never go with something that can be hidden: a change in their number has every shader built again
  (4 to 6 s of standstill when the player hid in the restroom after their phone had been lit). `Match.glow` follows the phone instead.
- `node scripts/capture/v2_items.mjs --states --strips --acts [--wear cos]`: these four in the match, by others, on and by the player.
- 催办单 with thick cuffs: the hand rises off the bell before it comes back (the can stands right beside), and the fetch goes 3 cm higher
  over the can: keke `cos` went 12.5 mm into her own can, qiang_ge `cos` 7 mm. Fruit: the head of whoever bites comes up 2 cm higher
  before the player's cards (a long neck went 5 mm into them).
- Sheets: `captures/wip/game/items/sheet_four_{default,dressed,phone}_<act>.jpg`.

### Things and acts (怪果, 黑锅, 公章)

- Models: `pipeline/props/itemkit.py` (tools), `build_items.py` (fruit, bitten piece, wok, seal; own work, no downloads), `pictures.py`,
  `pack_items.mjs` -> `client/public/models/items/items.glb` (three materials with three textures each). Build:
  `.tools/blender-4.5.18-windows-x64/blender.exe --background --factory-startup --python-exit-code 1 --python
  pipeline/props/build_items.py [-- --look]`, then `node pipeline/props/pack_items.mjs`.
- `stage/Items.ts`: `ITEM_SPOTS` (where things lie, clear of cards, phones and cans, and of each other when all lie there),
  `TableItems` (`load` (called in a match with items only), `bring`, `bite`, `put`, `mark`, `setDown`, `shove`, `lying`, `carrier`, `clear`). `ready` is true once the models are there and
  their shaders made (`Stage.prepare`, public for it); until then a use looks as before (pointing, stare).
- `Table.useItem(seat, item, target?, done?)`: waits until the hands are free (8 s at most); `done` when it has had its effect. The peek
  panel and the wok carrier's phone wait for that. `clearItems()` in the dark of the lamp at the change of round.
- `Performer`: `eatFruit`, `pressSeal`, `shoveWok`. Beats: `itemReady item bite crack snap sealDown wokDown itemLoose itemAway`.
  `slam` comes down nearer to the edge while something lies at that seat (`taken`).
- A hand round a thing: `HeldRound.ready(hold, thing?, height, after)` opens and closes round it, `loosen()` before it runs on. For the wok
  the times in `shoveWok` belong together: the hand has to close (0.12 s after `itemReady`) before it comes down on the ear.
- Text on the things: `lettering` and `SIT` of `stage/font.ts`; `loadItems` waits for `fontReady()`. After a new text
  `node pipeline/fonts/characters.mjs` (see `menus.md`).
- Sounds: `SoundEngine.playTableItem(what, near)`; levels set by measure against the card sounds, never listened to.
- Checks: `node scripts/capture/stage_items.mjs --item pot --by 2 --target 0 [--cast a:cos,b,c,d] [--before pot:3:2] [--clip]` (strip or contacts of
  one act), `--round [--item a,b] [--least 3]` (contacts of every act by every seat in one page, 5 minutes for all ten), `--after [--sets 0,2]`
  (everything lies there and all go on playing), `v2_items.mjs --states --strips [--every 0.25] [--still]` (in the match; `--still`: reduced motion).
  With `--url http://127.0.0.1:5183` (hot reload off) nobody's saving a file disturbs a long check.

- Measured (two casts, two dressed ones): contacts of the three acts under 2 mm but for the bite itself; passing the wok on up to 4 mm at the
  release. Frame 4.4 to 4.8 ms with and without; one frame of 15 ms when the first fruit of a match comes into a hand.
- Pictures: `captures/wip/game/items/sheet_pilot_{default,dressed,phone}_<act>.jpg` (single moments in `pilot_*`).

The little finger in the dice cup had two causes: the solver in `Puppet.ts` (`RoundHold.stands`), and the left hand, which `rest` held up in
front of the chest as if with cards; the shaken cup ran into it, how deep hung on the chance phase of the shake. `Performer.rest` now never
holds cards over dice, and `toCup` puts the left hand down. A check of a gesture with chance in it needs several runs and every frame.
A fist (`curl` from 0.9 on) does not open out of the table's way, it is lifted; its thumb lies beside the index finger (`FIST_THUMB`).

Checks:
- `node scripts/test_item_mode.mjs`: 49 cases shared with Go (`write_item_cases.mjs` writes `testdata/item_cases.json`), chances,
  secrets, 600 matches. Go: `items_test.go`. Golden matches with items in `test_bot_behaviour.mjs` and `bot_golden.json`.
- `node scripts/test_item_mode_e2e.mjs`: both backends over sockets, alone against AI and four people, to the end (about 7 minutes).
- `node scripts/capture/v2_items.mjs --states [--size 844x390 --touch] [--lang en]`: every choice of the interface, what is sent for it, and
  nothing over a face or a card (about a minute). Without `--states`: a whole match by clicks and keys.
- Until the menus offer it, `enter.mjs` with `mode: 4` fills in the classic form and writes `items` into the request.

## Help in the first match

- `game/help.ts` (`Help`, made by `Match`), `game/firstMatch.ts` (whether, and which lines were had; `localStorage` `ol_first_match`),
  `components/useFirstMatch.ts` (the row 新手提示 / Tips in both settings panels: `menu/Menu.tsx` `Settings`, `MatchHud` `Menu`).
  On for an account with `gamesPlayed === 0` (`App.tsx` tells it the account), until its first card match ends (`Match.over`); a dice
  match before it leaves it on in this browser (`fresh`), not in another one. Off by
  hand: never again; on again by hand: every line once more, for one match. Not in the dice game, not while the phone is before the
  eyes, a choice is the player's, or an item asks something.
- Fifteen lines, each once: `claim` (the round's card, at the first deal), `raise`, `others` (only whose turn it is may call), `doubt`
  and `choose` (the player's turn), `wild`, `lie` / `truth` (who pays and why, when the cards lie open), `forced` (nobody else has cards:
  turned by itself), `phone` (somebody else's check: one of n is the notice), `closer` (read ones no longer count, worse each time),
  `again` (new cards, the new card to claim), `empty`, `last` (the last one without the notice goes home), `out` (the pay comes at the
  end). Lines about a move go when the move is done; the others when they have been read (1.8 s + 0.17 s a character, English 0.055).
  Whoever raises the cards on their own never hears `raise` (it came in round 3 to somebody who had raised them twice).
- Where: the free place nearest to the line over the bar, searched over the whole picture against the others' faces (forehead to chin),
  every card on the table and in the hands, the plates, the line, the look hint, the tiles and the corner (`Match.taken()` and the page's own boxes);
  a narrower box, then one long line, if there is no room. What comes under it is seen in the next picture: it moves or goes
  (measured to the fraction of a pixel, 2 px of room where it stays: a fan that crept up to a rounded edge lay under it for seconds).
- `node scripts/capture/first_match.mjs [--solo] [--lang en --touch --size 844x390] [--calls n]`: somebody new, from signing up to the
  paper, doing only what the picture says; every line with its time and a picture (`lines.txt`), and how often the help lay over a face
  or a card. Runs: `captures/wip/game/first_before` (without help), `first_help3` (Chinese, 1366x768), `first_help_en4` (English phone).

## While the AI thinks, and cards chosen ahead (round H)

- `game/thinking.ts` (`Thinking`, made by `Match`): on top of the server's acts. In an AI turn, from the turn's start (`deadlineMs -
  TURN_TIMEOUT_MS`): a beat whenever 3 to 4 s have passed since the last one (the server's count too, by their `ts`), and the last is
  over: own cards, a card touched or re-sorted, a look at the one who played before (or the seat before), the pile, at most one sip
  (dice: cup, the one before, the bid plate, a sip). At most one line under the breath per think, when the server says it may come
  (the `mutter` cue, below), chance 0.35, only if the thinker has said nothing and nobody is speaking: the character's own five lines (`talk/mutters.ts` `mutterLines(who, lang,
  'think')`, recorded by the voices worker), else the five said by anybody (`MUTTER`, one more for cards); on the plate, never in the
  talk, and heard quietly from the seat when it can begin into a silence (`mutterAloud`). Over the phone in a check, before a message
  is opened: at most one of the character's two `phone` lines, at the server's cue, chance 0.45 (none for anybody without lines).
  Everything from the match's seed, the turn and the server's time: both pages make the same beats
  (a page that was away does not make up for missed ones). A line ends with the think it was said in (`Thinking.current` changes: the
  move, a challenge, the phase, the phone check over), the plate at the latest after 2.8 s; its recording fades out with it
  (`mutterEnd`).
- The `mutter` cue (round I, server code, both backends): the director lays it with the think's acts, 7 to 12 s into a turn's think
  or 2.6 to 4.2 s after the phone came up (by the pace), only if the move comes at least 1.5 s after it (`MUTTER_CUE`, `pushMutter`
  in `shared/botBehavior.ts`; `pushMutter` in `bot_behavior.go`). The moment within the spread is `cueFraction(round, seat, gen)`,
  a hash, so no random number is drawn: 5,000 seeded matches make every decision and every think time as before. The rooms send
  `{ t: 'mutter', seat, ts }`; the page (`Thinking.cue`) decides with its own seeded roll. It says nothing of the cards, and only that
  the move is at least 1.5 s away. `test_bot_behaviour.mjs` checks the distance (14,839 cues, at least 1,500 ms, median 4,035 ms);
  the golden trace carries the cues (`M <t> s<seat>`).
- An AI's phone check: the thumb, cut out of the time since the phone came up in pieces of 0.7 to 2.2 s: over an unread message, lifted,
  over another; now and then the list pulled down a little (`PhoneView.drag`). The screen faces its holder, so from across the table the
  hand shows it (`Performer.thumb`: the phone dips and tips a little with the row, comes up when the thumb is lifted). Not while a jammer
  or a call has the screen (`PhoneActs.busy`). Put back (`Performer.phoneBack`, also the jammer's end and the call's): as the phone
  is let go the hand comes up 12 mm, goes towards its rest 2 cm over it, and down onto the table 0.2 s later as a `tail` cue
  (nothing waits for it), so that the thumb passes over the phone's back and not through it. The beats are where they were.
- Cards chosen ahead: a click, a tap or the arrow keys (left and right along the hand, up takes one in or out) in anybody's turn while
  the cards are up; nothing is sent before the player's own turn (`can.play` is the turn's). The choice stays while the cards go down
  and up; it goes when the round's card or the hand changes (`pickedFor`) and with every new deal. The note says 已选 N 张，轮到你再出;
  the turn's line adds 方向键也行 for a keyboard.
- Checks: `real_pace.mjs` writes each AI stretch's visible beats (`moving`: a small act or a gesture of the hands) and what the page made
  (`__match.probe().thinking`: beats, yielded, mutters, thumbs), and prints the longest stillness of the long AI thinks.

## Out of the match, and the reveal (round I)

- A seat that is out: the lose beat at the hit (cards down, hands to the head, slumped back) for 2.6 s, then `Performer.outNow`:
  sitting on, tired face (`TIRED`), and `game/stuck.ts` (`Stuck`, made by `Match`) gives it things to do until the match is over: the
  phone (thumb along the list in 0.7 s slots, the screen's cold light on the face: two `PointLight`s made at the start, 0.32 at the
  phone), head in both hands, rubbing an eye, a short weary look up with the mouth shut, the chin on the knuckles, a sip, a sigh
  (`Performer.stuck(kind, seconds)`). Each character has its own mix and lengths (`MIXES`; phone weight 3 for vivian, wang_jie and
  xiao_tang, more for the others), chained from the match's seed and the match's start in server time, so every page shows the same;
  a page that comes in late starts only what begins within 0.6 s. Between things 2.8 s of sitting. When something happens (the cards
  turned up, a hit, the bell) each out seat looks at it after a seeded 0.15 to 0.65 s for 1.3 to 2.4 s (one on the phone skips it
  with chance 0.35). At the end every loser takes a last pose, a seeded order of hands / phone / chin / eye, so no two are the same.
  The player's own seat: its own lose beat and the notice phone (see What lies over the match), then it watches. A sip of an out seat:
  sitting up, the hand up behind the can first (`stuck('sip')`). Stage demo: `__stage.stuck([1,2,3], seed)`, `stuckEnd`, `stuckGlance`,
  `stuckDoing`; `__match.probe().stuck` gives what each does and the counts.
- The reveal: the turned-up cards land flat as before, then 0.55 s after the turn stand up on their near edge towards whoever looks at
  this page, 10 cm nearer, for 2.5 s, and lie down again (`REVEAL` in `Table.ts`; timers from the reveal, so the same on every page).
  Meanwhile the player leans in over the glass (`Performer.leanIn`: from 7 cm right of the eyes, so the cards in the left hand stay
  out of the way, 40 per cent of the way, the lens 40 degrees, 22 on a screen under 520 px high); a gesture that starts meanwhile
  leaves the lean alone (`closer`). Not with the phone up in the hand (the notice of one who is out: the view went through it and
  the phone and thumb filled the picture), and a phone that comes up meanwhile ends it within 0.55 s; not in the fast-forward. The first glyph of the corner label measures 19.5 px at
  1366x768 and 18.5 px at 844x390 while they stand (`__stage.screen` projects points; 3.5 px when they lie). Portrait phones get the
  turn-the-phone screen (App.tsx), so they were not measured for this.

## Leaving, the queue, the AI's time (round H, server code)

- Nobody connected any more: the match goes on, both backends. `withoutPeople` (`shared/gameEngine.ts`, `engine.go`): the last living
  person is out, or every person has gone (`!connected && disconnectedAtMs > 0`); then the fast-forward (`tablePace`, `readingMs`,
  see What lies over the match). `worker/room.ts` `alarm`/`scheduleNextAlarm` and `room.go`
  `scheduleTimerLocked`/`onTimerTick` stop only once the match has ended. A disconnected person's turns are played for them as
  before; the paper and pay are written for the seat as it ends. Whoever comes back within the 28 minutes sits down again, and the
  pace is the normal one again. `test_backend_e2e.mjs` [7]: Worker and Go, the person leaves, comes back after 4 s, leaves for good;
  the match ends and pays (2 to 3 minutes). Round L adds `outLeaver`: a person plays badly until out, closes the socket; the match
  ends by itself and pays `REWARD_COINS.aiPlay`, `RANK_DELTA.soloLoss`, one more game, the list's own entry with those points.
- Out, then gone: both backends keep the seat as a person's (`bot` false, `userId` kept), settle every person with a user id at the
  end (`trySettleRewards` / `prepareSettlementIfEndedLocked`), and nothing stops a new queue meanwhile. So leaving costs nothing.
  The page: once the notice is put away (or has gone down by itself after 9 s, `NOTICE_HOLD`), the bar asks 多看一会 / Watch a bit
  (Space, an eye) or 先去加班 / Off to work (L, a laptop; on a touch screen a row of one or two tiles widens to a longer English
  label, `game.css`), the note over it says 多看一会，还是先去加班？加班费这局结完照样到账
  (`Match.outStage`: wait, ask, watch; a page that came when the player was out already asks after 1.5 s, otherwise it waits for
  the notice to have come and gone, 25 s at most); watching keeps 先去加班 in the bar, and the menu's last row is 先去加班 too, without the
  mid-game confirmation. Going calls `PlayerSide.leave` (App's `leaveRoom`), which also asks for the account again every 5 s
  until the games played change (6 min at most), so the menus show the pay once the match is settled, and says it once beside the
  settings (`Menu` `paid`: 上一局结完了：加班费 +15，积分 -8 / Last match settled: pay +15, points -8; a tap puts it away,
  the next match too). The first-match help line, during the slump, says
  你今晚留下了。加班费照样有，这局结完到账.
- The queue: pages send `{ t: 'ping' }` every 5 s while queued (`api.openMatchWs`); a ticket silent for 20 s is dropped with the
  message `silent` (said in plain words, `menu/trouble.ts`), as is one whose socket closes (Worker `MatchmakerDO.sweep`, Go
  `Matchmaker.sweep`, `heardAt`). Pings do not count towards the flood limit. [7] checks a page that stops answering on both.
- People first: after 20 s with nobody else the waiting plate says 没人来，叫了几个同事补位 and asks for AI 1.4 s later (`menu/Queue.tsx`,
  the same `pick_ai` as the button); the plate on the table says 叫同事了 / 没人来，同事来补位 from the same moment (`menu/Menu.tsx`,
  `wait` 'fill'). How far the search goes: 先找附近的人 / 附近地区也在找 / 全国都在找 (en: looking for people nearby first / nearby regions
  are looking too / looking everywhere). The request form has 没人来 叫同事补位 / 只等真人 (`menu/peopleOnly.ts`, kept in the browser);
  with 只等真人 it waits, and the AI button stays offered after 10 s as before.
- The AI's think time as a tell (`lieSlow`, `truthQuick`; `docs/redesign/ai-behaviour.md`): laying cards, the two low levels take
  visibly longer over a lie and are quick over a true card, the third less so, the top one shows nothing and stages the opposite.
  Mean per level unchanged (5,000 seeded matches: within 0.1 %, every decision the same).

## A lost picture, and a page loaded again

`MatchHud` uses the menus' `useLostPicture` / `<LostPicture>`: dark over the canvas while the graphics card is away, the message when it
stays away. `game/seat.ts` keeps the seat while a match runs, in the tab (`sessionStorage`: a reload) and in the browser
(`localStorage`: a tab that was closed and opened again, for 28 minutes, unless another tab still sits there: that one says so every 4 s);
the page goes straight back to it (two effects after `leaveRoom` in `App.tsx`); if nobody answers for that room, the menus come. Leaving
the table gives it up. Whoever comes back finds the cards that were laid on the table (`Table.lieBy`). Check: `node scripts/capture/v2_lost.mjs`.
Chrome keeps 3D from the site for 120 s after the second loss: `location.reload()` does not lift that, the browser's own reload (F5) does
(measured). A page that comes up meanwhile has no stage and says nothing yet.

## Other people at the table

`game/others.ts`, called from `Match.othersFrame()`. The server passes `pose` messages on as they are; the page sends one when the
player's view or their cards have changed (at most three a second): `yaw`, `pitch`, `lean` -0.12 for "cards laid down", and `lookAtSeat`
when the player has turned to somebody by themselves (an AI player that is looked at looks back: the server's old rule). At the others'
screens the head follows (`Performer.attend`), and the cards go up and down, also while a phone is checked (not at the seat that checks). Everybody sits in the first seat at their own screen, so who
is looked at is worked out from that seat and counted round. A seat whose `connected` is false: one line, its plate stays up with 掉线,
and the person stares at the table. Their last 15 seconds stand on their plate. A move made for the player says 时间到.

## The graphics memory, and how finely it is drawn

- `Table.dispose()` gives back its people, phones and cans (`letGo.ts`). It did not before 22 December: every match kept four more people,
  about 200 MB. What is loaded for one use has to be let go by whoever takes it out of the scene (also: the long neck's carriers and its
  one-bone skeleton in `neck.ts`, the bid plate, the sample strips of `TableItems.samples`).
- `stage/quality.ts`: three steps (pixels, the lamp's shadow map, how many looks into it), same light and same shaders, so a change is
  seen at once. Four seconds under 40 pictures a second and it goes a step down; if both steps have not helped, it goes back up and stays.
  Kept for three days (`ol_picture_found`). Settings, both panels: 画质 自动/高/中/低 (`components/useQuality.ts`, `ol_picture`). A page driven
  by a script stays at the full picture; `?pace` lets it find out.
- `node scripts/capture/v2_endure.mjs`: match after match in one tab, the lockers, a match again, with what the page holds after each.
  With `--hop 30 --modes 4,0,3` it only sits down and leaves again, other people each time, and names what is new and still held: the
  quickest way to see a leak (8 s a table). 22 December: 193 geometries and 148 textures from the sixth table to the 30th, the page's own
  process level at about 710 MB from the twelfth. Three whole matches, the lockers twice through everything, a match again (`endure_final`):
  159, 171, 219, 180, back in the menus 199, lockers 302 and 291, 233 geometries; heap 18 to 31 MB, 25 at the end.
  `node scripts/capture/v2_pace.mjs`: what each step costs the graphics card, its picture, and the way down.

## The way in for the menus

In `client/src/stage/game/index.ts` (nothing else of the stage is loaded by it):

- `onStage(listener)`: told of the running stage at once if it is there, else when it has loaded, and `null` when it goes. Returns
  the way to stop listening. `GameStage.menu()` gives the same object to whoever has the `GameStage`.
- `MenuStage`: `stage`, `table`, `settled` (everyone wanted at the table is there), and `frame`: the menus' own
  `(dt) => Vector3`, called for every picture after the people have moved and just before it is drawn; it may set camera, light and
  `stage.look`/`lookGoal`, and returns where the picture is seen from. `frame = null` gives the view back as the match expects it
  (look, lens, view offset, `tableSet` and the player's own body in sight).
- `stage.tableSet`: one group round the seats with their people and all that lies on the table (cards, phones, cans, cups, plate).
  `visible = false` leaves the room, its light and the menus' own things. The phone's glow is a light and stays outside it, so
  hiding costs no new shaders.

## Clothes at the table

- `game/outfits.ts`, shared with the menus: catalogue slot to outfit file (slot 2 `cave`, 4 `socialite`, 5 `cos`; 1 is the usual, 3
  has no counterpart). What exists is read from each character's `manifest.json`; what does not falls back to the usual clothes.
- Everyone is loaded already dressed (`Character.load(url, { outfit })`), legs by the outfit's `outfit.json`. Other clothes or other
  people make a new table, so `Puppet.remeasure()` is not needed for the arms.
- To try on: `&wear=cos` (everyone) or `&wear=cos,,cave,socialite` (seat by seat, the player first).
- AI players: half in their usual clothes, else slot 2, 4 or 5 with equal chance, at most two dressed up at a table. The same in
  `worker/rooms.ts` (`makeBotSlot`, `countDressedBots`) and `go-server/internal/catalog/catalog.go` (`MakeBotSlot`,
  `CountDressedBots`); the draw is not the match's seeded one.
- New accounts begin as 阿杰 (`char_m1`/`outfit_m1_1`) or 薇薇安 (`char_f1`/`outfit_f1_1`), by the last hex digit of the account id:
  `STARTERS` in `worker/db.ts`, `starters` in `go-server/internal/db/db.go` (creation only). 40 accounts on each server: 20/20 and 22/18.
- Two people as the same character in the usual clothes: the later match seat wears the top in another muted tone (`game/twins.ts`:
  `tonesOf`, `dye`; the top's material colour multiplied, no new file). Every page counts by match seat, so all agree. Dressed sets keep
  their colour. Pictures of all eight with their tones: `tones.mjs` in my scratch folder; the table: `captures/wip/game/pair_eyes1`.

## Eyes and the clock, the same on every page

- `game/glances.ts`: where an AI player's eyes go between gestures follows from the room, the match's start (`startedAt`), the seat and
  the server's time (`Date.now() + offsetMs`) alone: looks of about 2 s with seeded boundaries; a person (two in three when there is one),
  anybody else, their own cards (at most 1.7 s), or the table, never the same twice running. `Performer.guide` takes it (set by the
  match for the AI seats; the stage demo stays random); every pause that decides when the eyes move is fixed while a guide is there, and
  whom they look at after a gesture is the guide's (`company`), not the viewer of the page. Whoever speaks or acts is looked at by a
  seeded share (0.62), after a seeded delay.
- Real people's heads come from their own pages (`others.ts`); the rest of their seat follows the guide like an AI's, only to the one
  across, their cards or the table.
- Looks that only one page made are gone: in dice the one whose turn it is is looked at (it was always the page's own player), whoever
  drinks looks at whoever brought it on; the chooser in chaos goes round the others by server time, longer on people; the AI players pick
  their cards up after the deal at seeded times; nobody looks up because somebody raises or lowers cards.
- `startedAt` (when round 1 began, server time) is in the public state of both engines (`shared/gameEngine.ts` `startNewRound`,
  `toPublicState`; `engine.go` and `types.go`).
- The wall clock (`stage/night.ts`, round I): seconds since 23:52, from 23:52 when the page opens, only ever forward. From 05:30 it
  slows (half speed at 05:45, a sixth at 05:55) and creeps after 06:00 without getting there (`advance`), so there is no new night and
  no step back. Each page sends its clock with the room's ping (`ping.night`, every 4 s); the room keeps the furthest (`reportNight`,
  both backends; compared as run on from when it was read) and gives it in the public state as `night: { wall, at }`. In a match
  `Stage.clock` is `advance(night.wall, serverNow - night.at)`: the same on every page, also after a reload, and never behind what one
  of its people saw before; a page shows its own clock while it is still ahead (its report not in yet). After the match each page goes
  on from where the match was, so the next match starts at least there. A late page can carry a whole table forward (never back).
  A check may open a page later in the night: `window.__nightStart` (seconds) before the page loads. The phones' lock
  screens (`tableProps.lockTime`, the date turns at midnight), the status bar of the phone in a check (`PhoneScreen`), the address book
  (`menu/Contacts.tsx`), the midnight sound and the time on the paper all read it. `__match.probe().wall` gives it.
- `v2_pair.mjs` measures both: AI eyes on the same person or thing in both pages 411 of 424 (classic), 273 of 288 (chaos), 1282 of 1298
  (dice), 910 of 946 with the tab closed and opened again; before 45 to 75 %. What differs is the moment of change (one frame of each
  page is a little older than the other's). Wall clocks at most 0.02 to 0.15 s apart, also after the return.

## Commands

- Game server of my own (port 8796, not left running): `AI_PACE=0.25 node scripts/e2e_local_server.mjs --port 8796`
  (leave `AI_PACE` out for the real pace).
- Dev server of my own (port 5183, its own cache, API on 8796; not left running), then `http://127.0.0.1:5183/`:
  `V2_API=8796 npx vite --config scripts/capture/vite.v2.config.ts`
- A scripted match with pictures: `node scripts/capture/v2_match.mjs --out captures/wip/game/<name>`
  (`--until room|deal|turn|play|devil|myphone|end|ui`, `--ui`, `--lang en`, `--minutes`, `--size 1920x1080`, `--mode 0..4`: classic, devil, chaos, dice, items; `--level 0..3`, `--challenge 0.35`;
  `--touch` for a touch screen, `--lazy` to let the phone check's time run out; `--lose`: a weak player, out early; `--leave`: out,
  先去加班, wait for the pay in the menus and tap its notice away; `--throttle 4`: the processor slowed over CDP; `--pace`: the
  picture step found by the page, as for a person).
  It writes `summary.json` (events, frame time, page errors) next to the pictures, and prints `frames` (every frame's time by what
  went on: menu, deal, playing, reveal, phone_check, out phone...; frames the check itself touched, a probe or a picture, counted
  apart), the long frames over 100 ms with the scripts in them, and `voices` (each line spoken, with start and end, and how many ran
  into each other, over the match and in the fast-forward; `window.__voices.log`).
- All scripts go in through `scripts/capture/enter.mjs`: account over the API (with its language: it wins over the page's), then the
  menus' start button and request form. A change to those two screens is made there.
- Every state of the interface at one size, about a minute: `node scripts/capture/v2_hud.mjs --size 844x390 --touch
  [--lang en] [--dice | --room]`. It changes the server's messages on their way to the page (choice, both ends, bad line)
  (`--across char_f3`: who sits across; the tallest, `char_m3`, if not said)
  and fails on a page error, a state that does not come up, a piece of the interface that leaves the picture, or one that lies over
  a face, a card, a cup or the bid (`Match.spots()`); what an opened panel or the paper covers is listed as `covered`.
- Two people in one private room, the host at 1366x768, the guest on a phone, waiting room to paper (4 to 11 minutes at the fast pace):
  `node scripts/capture/v2_pair.mjs [--mode 2] [--db <file>]`. With `--db`, the file the game server was started with
  (`--db <file>`), the host buys and wears a cosplay first. It compares what both see all the way (cards, hands, phones, turn, plates),
  when each thing is shown, who looks at whom, and reads every message for what must not be told. `--back`: the guest closes the tab and
  opens the game again; `--leave`: the guest leaves for good; `--slow`: the host's time runs out; `--again`: another match.
  Pictures `same_*`: both screens in the same second.
- `--wear` (v2_match, v2_hud) dresses the seats, `--lazy` (v2_match) lets the phone's and the choice's time run out.
- Real pace beside the fast one: `node scripts/e2e_local_server.mjs --port 8794` and
  `V2_API=8794 V2_PORT=5182 npx vite --config scripts/capture/vite.v2.config.ts`, then `--url http://127.0.0.1:5182`.
- Contacts: `node scripts/capture/stage_clip.mjs --cast a,b,c,d [--dice]`, `node scripts/capture/stage_acts.mjs --cast
  a,b,c,d` (both take `--url` and `--only`; `id:outfit` for somebody dressed up). Demo with the dice table: `/?stage&dice`.
- Played cards against phones and cans, both quartets, half a minute: `node scripts/capture/stage_piles.mjs`.
- In the page: `window.__match.probe()`, `.events`, `.pick([i])`, `.cardOnScreen(i)`, `.appOnScreen(id)`.
- Typecheck: `npx tsc -p tsconfig.client.json` and `npx tsc -p tsconfig.worker.json`: both 0 lines, unfiltered. Keep it so.
- Somebody new, signing up to the paper: `node scripts/capture/first_match.mjs [--solo] [--lang en --touch --size 844x390]` (see Help).
- Real pace, two people and two AI, as a time line: game server without `AI_PACE`, then `node scripts/capture/real_pace.mjs --out
  captures/wip/game/real_pace [--think 6] [--minutes 45]`: who is waited for, how long, what is said meanwhile (`timeline.json`).
  Round G (before): `real_pace`, 15:16, 17 rounds, AI turns 14.1 s on average, 2 of 16 long AI turns with a line. Round H (after):
  `real_pace_h`, 8:05, 7 rounds (the host was out after one phone check in the second round), AI turns 13.9 s, 6 of 15 long ones
  with a line (3 of them under the breath); between rises of movement in long AI turns 4.7 s at most on average, 6.5 s worst
  (start to start, so the stillness itself is shorter); AI phone checks 10 and 17 thumb moves.

## State by milestone (all five work in all four modes)

1. Stage mounts in a real match, real hand and seats: WORKS (also behind the menus, as a waiting table).
2. Plays, challenge with the reveal on the table, results, end: WORKS.
3. Card picking (hover, click or tap, at most the rule's number) and the action bar on the real rules: WORKS.
4. Phone check: WORKS, on the phone in the hand (second pass, item 1).
5. The 25 acts: WORK, in the demo and fed by the bots in a match.

## Checks (22 December, round N, cut short)

- Pay notice tapped away in a real run (`v2_match --lose --leave`, 844x390 en): paid 18 s after leaving, the menus said "Last match
  settled: pay +15, points -8", gone at the tap (`captures/wip/game/round_n/paid_notice_*_844en.jpg`). Also at 1366 zh with 4x throttle.
- Voices in the fast-forward: 1366 zh 78 s, 6 lines; 844 en 70 s, 3 lines (sound running); 0 overlaps, 0 cut, 0 mutters, each begun
  62-65 ms after its line. Over whole matches 27 and 22 lines, 0 overlaps. Nothing changed (one voice at a time is by construction).
- Plates (`platesflake.mjs --ab`: every other cycle the old rule, 844x390 touch, talk open): six matches, 96 looks a side: lines hidden
  for the cards 78 old / 87 new, hidden in all 109 / 104, lines over somebody else's words 22 / 0; 0 over own cards on both sides.
  Two earlier matches (before `inside` and the lower `beside`): 12 / 1 and 12 / 3. Most of what stays hidden: the one across, with
  words on both sides of the head and the bar over it.
- Thumb on the phone put back (`pipeline/outfits/phone_thumb_probe.mjs` on my server): check seats 1-3 2.5 / 4.0 / 2.6 mm before, none /
  0 / none after; jammer 2.5 / 4.0 / 2.6 before, none / 0.1 / none after; boss call after: none / 0.3 / none. `stage_clip --only
  phone,sip,point`: 0 failed (deepest 1.1, 1, 0 mm). Picture `round_n/phone_thumb_after_435.jpg`.
- Weak machine (CPU throttle over CDP, `v2_match --throttle`): 1366 4x frames median 33.3, p95 33.5 ms, stage frame 26.5 ms median;
  844 4x median 16.8, p95 33.5, stage 28.7; deal and phone check p95 50 ms. Long frames: 1.3-1.9 s at the first menu table, at sitting
  down and back in the menus (GLTF parse in three's chunk, an unnamed setTimeout, the first frame), 0.9 s module start; in play at
  most 117 ms (phone check). Profile in play at 4x: three's render 60% (uniform upload per draw 37%, shadow pass 18.5%), Puppet 22%
  (touchTable, skinPoint, solveGrip), plates 3.4% (getBoundingClientRect). Fix, not measured: `quality.cpuBound` (fewer pixels did not
  help) makes `Stage.render` draw the lamp's shadows every second picture. 6x not run.
- Weak machine A/B (`v2_match --throttle 4|6 --cpubound on|off --lose --until myphone`, 1366x768, AI_PACE 0.35, the opening only:
  deal, a few plays, the own phone check; `--cpubound` sets `window.__cpuBound`, read by quality.ts in the dev build only). Frames
  in the match, median / p95 ms (deal p95, phone check p95; match.ts's own frame time median):
  4x off 33.3 / 50 (50.1, 50.1; 28.1), 4x on 33.3 / 50 (50, 50.1; 27.4); 6x off 66.6 / 100 (116.5 and 83.4, 116.6 and 99.9;
  59.0 and 55.5, two runs), 6x on 50.1 / 83.4 (99.9 and 83.4, 99.9 and 100.1; 50.1 and 52.1, two runs). At 4x the work stays over
  one vsync either way (no change but 3% of the frame's work); at 6x the p95 goes down 17% and the median a whole vsync. Kept.
  Unthrottled with `--pace`, 60 s: cpuBound false, step 0, 16.7 / 16.8 ms, frame work 3.9 ms. One moment of `tap_table` in the
  stage demo with rAF held, the shadow map one frame (1/15 s) behind against up to date: `captures/wip/game/weak/shadow_lag_on_
  tap_table.jpg` and `_off_`; no shadow comes loose from a hand, only the left man's face is a little darker under his own stale
  shadow (scratch script `shadow_lag.mjs`, not kept).

## Checks (22 December, round M)

- The dice notice again and again (`dicenotice.mjs` in my scratch folder: lose fast by calling every bid, tap 收起手机 0, 0.3, 0.8, 2
  or 4 s after the notice is first seen, leave, again; my server with AI_PACE 0.35): 12 at 844x390 touch, 12 at 1366x768 with the
  mouse, 6 at 844x390 with 多看一会 chosen before the notice came (as in the run that failed): 30 of 30 down at once, every tap reached
  `perform('notice:away')` and `noticeDown`. Not reproduced.
- What the others say, over a real match (`platesflake.mjs`, 844x390 touch, three lines at once every 4 s, looked at every 0.5 s): with
  the talk bar open, before: 38 of 192 looks had a neighbour's words over their own held cards (19 the left one, beside the head but
  pushed down under the bar; 19 the one across, under the chin); now 0, and 13 times somebody's words were out of sight. With the talk
  bar shut: 0 over cards, 0 out of sight in 144 looks.
- The flat hand's width by the number of cards, a whole match each (`v2_match` now logs it): 844x390 en 5 and 4 cards 223 px, 3 cards
  208 px; zh 5 and 4 cards 223 px, one width each from the first deal. Before the line's place was put in from the start: 335 px for
  the first 4 s, then 223.
- The flat hand at 844x390 en over two more whole matches: 5 and 4 cards 223 px, 3 cards 208 px, nothing else.
- The notice of the pay in the menus: `08s_menu_after_pay` of `v2_match --leave`, 1366x768 zh and 844x390 en; at real pace the pay
  came 3 to 38 s after leaving, the menus had it within 2.5 s (every 5 s). `--leave` now also reads the notice and taps it away, but
  none of the two runs since came to leaving (out last but one, and a win), so the tap is not checked.

## Checks (22 December, round L)

- `v2_match.mjs` at real pace (`node scripts/e2e_local_server.mjs --port 8796`, no AI_PACE), notice put away after 4 s. From the own
  loss to the paper: 844x390 touch zh 108.5 s (out in round 1; 13 rounds and 54 plays after it, 102 s of server time), en 52.4, 66.8
  and 47.1 s, dice 60 s. The coordinator's run before: 315 s for 13 rounds and 26 plays. Per round now: deal to first play 1.55 s, a
  play 0.97 s, last play to the turn 0.64 s, turn to phone 0.89 s, phone to result 0.78 s, result to deal 0.63 s, so a remainder like
  the one before comes to about 70 s; dice: deal to bid 1.56 s, a bid 0.76 s, count 1.06 s. Paid 15 on the paper and the account
  every time. Frame medians 2.8 to 4.1 ms, no problems.
- `--leave` at 1366x768: en left 3 s before the end, zh 28 s before; the account had 15 coins and -8 points when the match was settled,
  the menus showed 992 分 / 加班费 315 2.5 s after it.
- The out bar: 多看一会 / 先去加班 and the note at 844x390 zh (dice) and en, 1366x768 zh and en. English tiles at 844x390 widen to
  their label (99 px) instead of running into each other.
- `test_bot_behaviour.mjs`: the remainder after the last person's loss, median of the simulated matches, 172 s before and 41 s now.
- `flat.mjs` (my scratch folder) at 1366x768 with T: the open talk panel (14..285) and the fan (887..1357) apart, 0 cards under it;
  three pictures 0.2, 0.5 and 0.8 s after 出牌: no hand comes up into the picture. 844x390 touch 0 problems.
- `lens.mjs` (my scratch folder, the stage page): the own phone up and a reveal: no lean-in (0), nearest the view comes to the phone
  301 mm (the phone where it is held); without the phone the lean-in goes all the way as before.

## Checks (22 December, round K)

- `v2_hud.mjs` (now `--flat on|off`; the menu button is `.v2-corner .v2-tool[aria-expanded]`): 844x390 touch (flat hand on) 0
  problems in Chinese and in English, nothing covered in Chinese; 844x390 touch dice 0; 1366x768 0 with the flat hand off and 0 with it
  on (the open talk panel lies over its left cards: listed as covered). In other runs one line of somebody else lay over that
  person's own held cards (`06_talk`, `06a`), as in round J. `07d_my_loss` no longer covers anything.
- The flat hand in a real match (`flat.mjs` in my scratch folder: my turn with two chosen, switched off and on in the turn, a card played,
  another's turn with one chosen ahead, down by the tile or Space and up from the pile, a reveal): 844x390 touch Chinese and English and
  1366x768 with the switch on, classic; 844x390 touch in devil, chaos (one card, three in the hand) and items (the item tile stays over
  the talk button); no problems, nothing of the interface over its cards. A devil card did not come up in the devil run. Portrait 390x844: the turn-the-phone screen lies over
  it. The menu's settings row fits at 844x390 and 1366x768 in both languages, and is kept.
- The dice loss (`diceloss.mjs`): no tile and no menu row in dice; the status line hidden in the slump; the phone with the notice up,
  收起手机 tapped, phone gone again.

## Checks (22 December, round J)

- `v2_hud.mjs` with the own loss and the notice (`07d_my_loss`: the slump and the dim; `07d2_my_notice`: the phone up, then Space or a
  tap on 收起手机). The menu at 844x390 covers no face; in English its entries wrap to a second row.
- The fruit act with every target in four casts (`stage_items --round --all --item fruit`): besides the bite (9 to 11 mm, meant) at
  most 3.2 mm (hair on the held cards). Before: hair 12 to 14 mm into the own fruit lying on the glass, the neck 7.8 to 9.4 mm into
  the neighbour's held cards, hair 12.2 mm into the own held cards on the way back. All ten items in the four casts: hair at most
  4.3 mm (the phone at the ear in the boss call); all else under 5 mm but the boss call in cast `qiang_ge:cave,xiao_tang:cos,wang_jie,keke`
  (see below).
- Sip and drink by every seat in four casts (`sipall.mjs`, frame by frame): nothing of 3 mm and more after the first frame (before:
  lao_zhou's middle finger 6 mm into the glass as the hand left it, 6.3 mm into the can on the way round). An out seat's sip: 2.6 mm.
- Chairs: the edge measured in the same frame, off and on: +0.11 per cent of the picture from seat 0, +0.12 from seat 2, +0.8 to 0.95
  looking at the empty chair from beside it; 5 to 7 levels (of 255) where it falls. Draw calls the same (121).
- Leaderboard: the check alone on its own Worker 20 times (`lb20.sh`): with the old check 5 of 13 failed, every time the region rank:
  alice was 8th of the 8 AS-SE accounts (her 16 abandoned AI rooms settle as losses meanwhile), the check wanted 6th or better. The
  code was right; the test now checks the winner's place against the other three, `myEntry` and `myRank` against the lists. 6 of 6
  with the new check (two of them with alice 8th); the whole suite 23 of 23.

## Cold first visit (22 December, the coordinator's measure)

- Built client (`npm run build`), a fresh browser with an empty cache on a 20 Mbps line: the table was there 3.1 s after the colleagues
  were asked for (`captures/wip/integration/dec22/cold.mjs`). The 30 s seen once before was the dev server transforming the modules on
  its first visit, not the game.

## Checks (22 December, round I)

- One people-queue match on my own servers (`v2_match.mjs --people --every 15`, with the page sampled every 0.25 s): 18:40, 20 rounds
  (no hit in the first 15 checks), 0 problems, frame median 3.7 ms. Wall clock: never back in 4,579 samples; 4739.4 to 4739.7 s as the
  table came up. 13 lines under the breath: 6 ended with their think 0.74 to 1.51 s in, the rest at 2.7 to 3.0 s; none outlived its
  think. The plate said 叫同事了 together with the bar. Out seats: 15 things, 8 glances, 77 thumb moves, two losers' last poses
  different. That page had the code from before the recorded lines, the right-hand lean and the heavier tired face.
- After the session restart, with the server's mutter cue and the forward-only clock: one people-queue match from 05:40 (a page opened
  late: `__nightStart`), then a second one from the paper (`captures/wip/game/round_i/real_two_matches`): 9:29, 0 problems, frame
  median 3.3 ms. Wall clock 05:40:20 to 05:45:50 over the two matches, never back, no jump (2,373 samples), at half speed by 05:45;
  the paper said 05:45 至天亮. 8 lines under the breath, all the characters' own recorded ones, none outlived its think. The reveal's
  lean-in with the right-hand lean seen in the real match (`06_challenge_reveal_2.png`).
- Wire, both backends (`wire_i.mjs`, own port, real pace): a reported clock comes back as the match's, a lower one changes nothing, a
  higher one is taken; 6 mutter cues on each, every one in its own seat's think and 2.0 to 8.7 s before the move. 5,000 seeded matches:
  decisions differ in 0, every think time the same. `test_bot_behaviour.mjs` all passed; `go test`, `go vet` passed; the backend suite
  23 of 23 (a first run stopped at the leaderboard check: see round J, the test was wrong). The voices
  worker's recordings check: 11 of 11 in Chinese (once 10: the fade measured over another sound) and in English.
- Stage sheets, three out seats for 60 s and the end (`captures/wip/game/round_i/out_st6*`, `out_st7*`): 15 and 17 things, three
  different last poses each. Contacts of 3 mm and more: the thumb on the phone 3.1 to 4.2 mm; a sip as in a plain sip (lao_zhou's
  fingers into his can 4.7 to 6.4 mm, the plain act 4.8 to 5.8 mm); one frame of 6 mm into the glass as that sip begins (the sips
  were fixed in round J).

## Real pace (22 December, round G; nothing changed in the pace)

- Classic, two people (each thinking 6 s, 0.6 to 1.4 times that, calling with chance 0.3) and two AI, Worker without `AI_PACE`:
  15:16 for 17 rounds (31 to 76 s each, 2 to 6 turns). 小唐 (AI) was out after round 3, the rest was three players.
- Who is waited for: AI turns 4:15 (28 %, mean 14.1 s, 可可 14.8 s, longest 24.5 s), AI phone checks 1:26 (mean 10.7 s, longest 17.2 s),
  the people's turns 3:21 and 3:00 (mean 9 s), the reveals 1:10 (4.1 s each), phone results 0:54 (3.2 s each), the end 5 s.
- Each person decided for 26 % and 23 % of the match; the rest is watching. Of the 14 AI stretches over 12 s, 2 had a spoken line;
  otherwise only the AI's idle motions. The twelve longest stretches are all AI turns or AI phone checks.

## Checks (22 December, two people, endurance)

- Two people in one room by its code, Worker and Go server, classic and items, six matches to the end: cards, hands, phones,
  turn and lines agree (events at most 20 ms apart, spoken lines at most 740), nothing secret in any message, pay on paper is the account's.
  Tab closed and opened again, one leaves for good, time runs out, another match: all seen on both sides. `captures/review/match_two_people.jpg`.
- Quality steps on this machine at 2880x1620: 6.3, 2.6 and 2.0 ms a picture; light and colours the same (`captures/wip/game/pace`).

## Checks (21 December, phone layout, outfits, two people)

- Real pace, classic, 1366x768: 12 rounds in 20 minutes, 0 problems (`captures/wip/game/modes/i6_real`). The player was out after 3
  minutes and watched for 17.
- Two people, classic and chaos, waiting room to paper, 0 problems: same round and card, each hears the other over the right head,
  the paper's points are the account's (`captures/wip/game/pair`, `pair_chaos`).
- Chaos, the 15 s to choose run out in a real match: the server chose after 16.2 s and the match went on (`modes/i6_lazy`); the line then
  says so. Both engines have a test for it and for a wrong spot-on (`scripts/test_engine_stress.mjs`, `engine_test.go`).
- `v2_hud.mjs`: 1920x1080, 1366x768, 844x390, Chinese; the two small ones in English; dice at 1366x768 and 844x390. Sheets:
  `captures/wip/game/hud/overview_phone.jpg`, `pair/overview.jpg`, `modes/i6_overview.jpg`.
- `stage_clip.mjs` with and without `--dice` and `stage_acts.mjs`: both quartets in their usual clothes and dressed up, exit 0 (`fidget`
  now lifts the hand 2 cm: with puffed sleeves the little finger went up to 3.8 mm into the glass).
- Old end window with the switch off: 980 points in both orders of the messages. `test_browser_e2e.mjs` 91 assertions, Go vet and
  tests, `test_backend_e2e.mjs`, `vite build`, `tsc`: pass.
- From the loss of the last person to the paper, real pace: 1019 s before, 237 s now (one match each); simulated over many
  matches, median 367 s and 171 s. Pay on paper against the account: 40 and 40 (two people, both lost), 15 and 15 (with AI). A
  winner's pay is checked with a forged `match_result` only.

## Where played cards lie

A card let go slides on to its seat's pile (`pileAt` in `Table.ts`): past the far end of that seat's phone, clear of all cans, short of
the row a reveal lays out. Before, every seat's cards went under its own phone by up to 64 mm.

## Not good enough, and not done

- No item sound was ever listened to by a person.
- The ten items with the dressed sets of 22 December, 06:40 (four casts, every act by every seat, `items/g_round/after*`): all under
  5 mm but the fruit's bite (9 to 11 mm, meant). The bell act again after the turned slip (five casts, tony `cos` at every seat): nothing
  on bell or spike; the hand brushes its own can as the plate is set down, 4.5 to 4.7 mm, in every cast.
- Three new people at one table: two of them are the same character; the third of the same one gets the third tone. Never seen with
  three real pages.
- Firefox and WebKit: never tried, they are not installed for Playwright on this machine.
- The hand that lets go of the wok's ear goes up to 4 mm into it for a frame or two, in fast motion.
- Boss call in cast `qiang_ge:cave,xiao_tang:cos,wang_jie,keke`: seat 0's overalls collar (vertices on the head bone) 4.1 to 5.8 mm into
  the phone as it goes to the ear (1.7 to 2.3 s), seat 1's maid bodice 5.3 mm. The same full round (`stage_items --round`) gave 1.9 and
  4.7 mm at 11:23 on 22 December, so it is a real change. Not from my code: my Performer edits since then (own loss, `checkPhone` low,
  the fruit's cards, sip, drink) do not run in the call, the ear hold is the one of the morning, and Table / hairPush / Items move hair
  only. qiang_ge's body of 11:46 served in place of the 11:53 one (whose skin binding and positions differ, not only its texture) gave
  the same 4.2 to 5.8 mm; his overalls are byte for byte those of 10:45. Left: the faces worker's Character.ts and faces.ts (11:50) and
  the other bodies rebuilt at 11:53. Stopped after the hour.
- The thumb on the phone (jammer, AI phone checks): 3.8 to 4.3 mm, under 5 but not under 4.
- The desk chairs further back stay dark shapes (they read against the lit monitors); only the four at the table have the edge.

- Slogans and posters are Chinese in the English game too (the card faces follow the language since 22 December; the card back keeps
  下班别走).
- Outfits: the eight old slot 3 items (`outfit_<char>_3`) have no counterpart. Of the mapped ones ten are made (21 December, evening):
  `cos` for everyone but a_jie, `cave` for lao_zhou, qiang_ge and tony, `socialite` for wang_jie. All of them passed the contact checks.
- lao_zhou in `cos`: the skin of the neck comes through the collar (seen from every seat; the outfit's file, not the table).
- Whoever is out while another person still plays has a long time to watch (no fast-forward while a person plays), with 先去加班 at
  hand.
- The fast-forward is 3.3 times the clock for the others and the table (mutters off, fewer lines from the server); the voice log shows
  no overlaps there (round N), but nobody has listened to it. Touch was checked only in emulation.
- In one dice run (before the choice waited for the notice) a tap on 收起手机 did not put the phone away; it went by itself after 9 s.
  Not seen again in 30 tries (round M), not explained.
- An AI's thumb on its phone is seen only as the hand: the screen faces its holder. A beat can come out a moment different on two pages
  when a server act lands at the same instant (each page waits for the acts it has seen).
- Out seats: some faces have a smile of their own that the tired face does not quite take away (tony in `cos` with the chin on his
  hand). The faces worker takes the resting smile off frowning faces since 22 December; I have not looked at it since.
- In one wire check the page's first ping (sent as the socket opens) seemed lost on the local Worker runtime; the clock then arrives
  with the next one (4 s). Until then that page shows its own clock.
- A page left open long past 05:30 shows 05:59 for good (the seconds stop moving about two hours after 05:30).
