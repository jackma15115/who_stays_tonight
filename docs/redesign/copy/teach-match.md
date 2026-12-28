# 第一局新手提示和道具说明：说完整的话

12 月 28 日按 `docs/redesign/copy-style.md`「第零条之二：教学文字说完整的话」改。规则和数字一条没动，只改句子。名字后面不再空一格（那是对局播报的格式，教学文字是完整的句子）。

## 第一局新手提示（`client/src/stage/game/help.ts`）

`王姐`、`小唐`、`7`、`3`、`账单` 是例子，实际是 `${...}` 里的人名、条数和牌名。

| 什么时候 | 以前 | 现在 |
|---|---|---|
| 第一次发牌（手机） | 左上角是本轮真牌，出的牌都要当作它 | 左上角的「账单」是本轮真牌。这一轮每个人出牌，都等于在说自己出的是「账单」。 |
| 第一次发牌（电脑） | 桌子中间是本轮真牌，出的牌都要当作它 | 桌子中间浮着的「账单」是本轮真牌。这一轮每个人出牌，都等于在说自己出的是「账单」。 |
| 再次发牌，真牌没变 | 受罚后重新发牌，本轮真牌还是「账单」 | 重新发牌，本轮真牌还是「账单」。 |
| 再次发牌，真牌变了 | 受罚后重新发牌，本轮真牌换成「账单」 | 重新发牌，本轮真牌换成了「账单」。 |
| 没轮到你，还没举牌（手机） | 点左下角「举牌」查看手牌 | 点左下角的「举牌」，看看手牌。 |
| 没轮到你，还没举牌（电脑，前面有空格键图标） | 举牌查看手牌 | 举起手牌看看。 |
| 别人出了牌，还没轮到你 | 轮到你时才能质疑上家 | 轮到你出牌时，才能质疑上一个人出的牌。 |
| 轮到你，可以质疑 | 质疑：有假牌，王姐受罚；全是真牌，你受罚 | 觉得王姐出了假牌，就质疑。只要有一张是假牌，王姐受罚。如果全是真牌，受罚的是你。 |
| 同上（抓到假牌由质疑的人选谁受罚的模式） | 质疑：有假牌，你选择谁受罚；全是真牌，你受罚 | 觉得刚出的牌里有假牌，就质疑。只要有一张是假牌，你就可以选一个人受罚。如果全是真牌，受罚的是你。 |
| 轮到你，举着牌 | ★ 可以出假牌，别人是否质疑就看你表演 | ★ 可以出假牌，别人是否质疑就看你表演 |
| 轮到你，手里有百搭 | ★ 百搭可以作为任何牌 | 你手里有百搭。★ 百搭可以作为任何牌，所以出百搭永远不算假牌。 |
| 你的牌出完了 | 你的牌出完了，等下一轮发牌 | 你的牌出完了，等下一轮重新发牌。 |
| 翻牌：有假牌，你出的 | 有假牌，你受罚 | 你出的牌里有假牌，你受罚。 |
| 翻牌：有假牌，你质疑的 | 有假牌，质疑成功，王姐受罚 | 有假牌，你质疑成功了，王姐受罚。 |
| 翻牌：有假牌，别人之间 | 有假牌，王姐受罚 | 有假牌，王姐受罚。 |
| 翻牌：有假牌，选人模式，你质疑的 | 有假牌！选一个人受罚 | 有假牌。这个玩法由质疑的人选谁受罚，你来选。 |
| 翻牌：有假牌，选人模式，别人质疑的 | 有假牌！小唐选择谁受罚 | 翻开的牌里有假牌。这个玩法里由质疑的人来选谁受罚，所以由小唐来选。 |
| 翻牌：全是真牌，你质疑的 | 全是真牌，质疑失败，你受罚 | 全是真牌，你质疑失败，要受罚。 |
| 翻牌：全是真牌，别人质疑的 | 全是真牌，质疑失败，小唐受罚 | 全是真牌，质疑的小唐受罚。 |
| 翻牌：全是真牌，自动翻开，下家是别人 | 全是真牌，下家小唐受罚 | 全是真牌，下家小唐受罚。 |
| 翻牌：全是真牌，自动翻开，下家是你 | 全是真牌，质疑失败，你受罚（你并没有质疑） | 全是真牌。你是下家，所以你受罚。 |
| 翻牌：全是真牌，里面有百搭 | 百搭可以作为任何牌。（放在前面） | （接在结果后面）百搭可以作为任何牌。 |
| 自动翻开（接上面的结果） | 只剩一人有牌，最后一手自动算下家质疑。 | 其他人手里都没牌了，所以刚出的牌会直接翻开，就当是下家质疑了。 |
| 别人查手机 | 王姐 查手机：7 条未读里有 1 条加班通知，点到就中招 | 王姐要查手机，从 7 条未读消息里点开一条。其中有一条是加班通知，点到它就中招出局。 |
| 你没中招 | 你没中招。未读剩 3 条，下次更危险 | 你没中招。还剩 3 条未读消息，下次更容易点到加班通知。 |
| 别人没中招 | 王姐 没中招。未读剩 3 条，下次更危险 | 王姐没中招。还剩 3 条未读消息，下次更容易点到加班通知。 |
| 你中招 | 你出局了。加班费在本局结束后结算 | 你点到了加班通知，出局了。加班费在这一局结束后结算。 |
| 别人中招，还剩两人以上 | 最后一个没中招的人获胜 | 王姐中招出局了。最后一个没中招的人获胜。 |

## 道具说明（`client/src/stage/game/items.ts`）

员工手册的道具页、对局里的道具卡、用不了时的提示都用这一句。句末不加句号：对局里「用不了」的提示会在后面接「。」和使用时机。

| 道具 | 以前 | 现在 |
|---|---|---|
| 怪果 | 偷看一个人的手牌。本轮受罚时至少点开 2 条未读 | 偷看一个人的手牌。但如果本轮你受罚，至少要点开 2 条未读消息 |
| 厕纸 | 躲进洗手间，本轮不发牌，也不受罚 | 躲进洗手间。这一轮不给你发牌，你也不会受罚 |
| 黑锅 | 这次查手机甩给另一个人 | 让另一个人替你查这次手机 |
| 信号屏蔽器 | 查手机时少点开一条未读 | 你这次查手机可以少点开一条未读消息 |
| 公章 | 盖章出牌，下家不能质疑 | 出牌时盖上公章，你的下家就不能质疑这次出的牌 |
| 需求变更单 | 把本轮真牌改成另一种 | 把本轮真牌换成另一种。上一个人出的牌还按原来的真牌算 |
| 碎纸机 | 碎掉 1 张手牌，不算出牌 | 把 1 张手牌碎掉。这不算出牌，别人也看不到碎的是什么 |
| 老板来电 | 把一个人手机上 2 条安全的未读变成已读 | 选一个人，把他最多 2 条未读消息变成已读，但不会是加班通知 |
| 转椅 | 本轮出牌顺序反转 | 这一轮接下来的出牌顺序反过来，下一轮恢复原样 |
| 催办单 | 本轮受罚的人多点开一条未读 | 这一轮受罚的人要多点开一条未读消息 |

说明：
- 需求变更单的第二句是规则里本来就有的（改之前已经出的牌按旧的真牌算），以前没写。
- 老板来电保留「最多」：引擎里对方只剩 3 条未读消息时只消 1 条（`count = min(2, 安全的条数 - 1)`），所以写「2 条」不准。

### 使用时机（`WHEN`）

| 时机 | 以前 | 现在 |
|---|---|---|
| 发牌前（厕纸） | 发牌前用 | 发牌之前用 |
| 出牌前（怪果、需求变更单、碎纸机、老板来电、转椅、催办单） | 你出牌前用 | 轮到你出牌时用 |
| 出牌时（公章） | 你出牌时用 | 出牌时一起用 |
| 查手机前（黑锅、信号屏蔽器） | 你查手机前用 | 轮到你查手机时用 |

## 英文

| 什么 | 以前 | 现在 |
|---|---|---|
| 第一次发牌（手机） | Top left is the true card. Every card you play counts as it | The Invoice at the top left is this round's true card. Whenever anyone plays cards this round, they are saying the cards are Invoice. |
| 第一次发牌（电脑） | The card over the table is the true card. Every card you play counts as it | The Invoice floating over the middle of the table is this round's true card. Whenever anyone plays cards this round, they are saying the cards are Invoice. |
| 再次发牌 | New deal. True card: Invoice (again) | After someone pays, the cards are dealt again and a new round starts. The true card is still / now Invoice. |
| 举牌（手机 / 电脑） | Tap "Pick up", lower left, to see your hand / Pick up your cards to see them | Tap "Pick up" at the lower left to look at your cards. / Pick up your cards to see what you have. |
| 别人出了牌 | You can call the last play on your turn | You can only call the last play when it is your turn. |
| 可以质疑 | Call it: a false card and Wang pays; all true and you pay | If you think Wang played a false card, you can call it and turn the cards over. If even one is false, Wang pays. If they are all true, you pay. |
| 举着牌 | You may play false cards. Whether anyone calls it is down to your acting | Cards are played face down, so nobody can see whether yours are really Invoice. You may play false cards. Whether anyone calls it is down to your acting. |
| 有百搭 | A wild counts as any card | You hold a wild. A wild counts as any card, so playing one is never a lie. |
| 牌出完了 | Out of cards: wait for the next deal | You have played all your cards, so your turn will not come again this round. After someone pays, the cards are dealt again. |
| 翻牌结果 | A false card: Wang pays / All true: Tang called it and pays … | There is a false card, so Wang, who played it, pays. / The cards are all true, so Tang, who called it, pays. …（每种情况一句完整的话） |
| 自动翻开 | Nobody else has cards: the last play is called for them. | Nobody else has any cards left, so the last play is turned over at once, as if the next player had called it. |
| 别人查手机 | Wang checks the phone: 1 of 7 unread is the overtime notice | Wang has to check the phone and open one of 7 unread messages. One of them is the overtime notice, and opening it means Wang is out. |
| 没中招 | Safe. 3 unread left: next time is riskier | What Wang opened was not the overtime notice. Wang has 3 unread messages left and the notice is one of them, so next time it is more likely. |
| 你中招 | You're out. Pay comes when the match ends | You opened the overtime notice and are out. Your pay is settled when the match ends. |
| 别人中招 | The last one without the notice wins | Wang is out. The last one who has not opened the notice wins. |
| 道具说明 | See one hand. Lose this round and you open more … | See one hand. If you pay this round, you open 2 or more …（见下面） |
| 使用时机（只改了查手机那条） | Before you open one | When you check your phone |

英文道具说明（手册道具页每条只有两行，约 60 个字母，所以比中文短）：

| 道具 | 以前 | 现在 |
|---|---|---|
| Odd Fruit | See one hand. Lose this round and you open more | See one hand. If you pay this round, you open 2 or more |
| Toilet Roll | Hide in the restroom and sit this round out | Hide in the restroom and sit this round out. You cannot pay |
| The Buck | Pass it: somebody else opens this message | Somebody else checks the phone instead of you |
| Signal Jammer | One message you do not have to open | You open one message fewer on this phone check |
| Company Seal | Seal your play: the next one cannot call it | Seal your play. The next player cannot call it |
| Change Request | Make another card the true one this round | Pick another true card. The last play keeps the old one |
| Shredder | Destroy one of your cards, no claim made | Shred one card unseen. It does not count as a play |
| Boss Calling | Two safe messages on somebody's phone get read | Up to 2 safe messages on somebody's phone become read |
| Swivel Chair | Play goes the other way for this round | Play goes the other way until this round ends |
| Urgent Notice | Whoever loses this round opens one more | Whoever pays this round opens one more message, whoever it is |

## 提示的时机（`help.ts`）

句子变长以后，一条提示要停留更久，后面关于「正在发生的事」的提示会晚到，比如别人已经点开消息了，「王姐要查手机」才出来。现在的规则：

- **新的换掉旧的。** 一条提示已经显示了它阅读时间的一半（最少 2.5 秒，最多 3.5 秒），这时如果出现了更新的提示，旧的就淡出，新的顶上（中间隔 0.2 秒）。更新的提示是指：在它之后才发生的事（翻牌结果、查手机、没中招、中招、重新发牌）；或者旧的是一条讲过去的事的提示，而现在轮到你出牌（质疑、可以出假牌、百搭这三条）。讲你出牌的提示之间不互相顶掉。
- **晚了就不说。** 翻牌结果、自动翻开、查手机、没中招、你中招、别人中招这几条，事情发生后 2 秒内出不来就放弃（等别人的气泡也算在这 2 秒里），不记成已经说过，下次再发生时再说。第一次发牌和重新发牌那两条照旧可以等，因为本轮真牌整轮都在。
- **事情刚发生，先占住。** 上面那几条提示在事情发生到提示该出来之间（比如翻牌的 1.9 秒），不让新的气泡冒出来；已经在的气泡照样说完，提示照样等它下去。不这样的话，翻牌时 AI 的反应气泡几乎每次都正好把提示挤过 2 秒，翻牌结果的提示就一直出不来（第一次跑电脑那局，三次有假牌的翻牌都没出提示）。
- 每个字的阅读时间不变；屏幕上还是最多一条提示；照样先等别人的气泡下去。

## 放不放得下

- 第一局提示：844x390 手机横屏和 1366x768 电脑都截了图（`captures/wip/game/teach/844`、`captures/wip/game/teach/1366`），没有一条盖住脸、牌或罐子。长的几条在手机上会退到窄框，四行；查手机那条改成两句以后在手机上是两行。
- 改了时机以后又各跑一次（`captures/wip/game/teach/844b`、`captures/wip/game/teach/1366b`，看 `lines.txt`）：
  - 电脑：翻牌 39.4，提示 41.4；翻牌 88.5，提示 90.5；结果 99.5，「没中招」101.1；轮到你 111.8，「质疑」那条出来。
  - 手机：翻牌 254.4，提示 255.1；查手机 257.3，提示 258.4（顶掉了翻牌那条）；结果 260.5，「没中招」262.2（顶掉了查手机那条）。
- 员工手册道具页：844x390（中英）和 1366x768（中英）用 `scripts/capture/handbook.mjs` 查过，全部放得下，使用时机不再挤掉稀有度（`captures/wip/game/teach/handbook`）。
- 对局里的道具卡（`captures/wip/game/teach/items_844`）：发牌前手机上展开的道具卡里，怪果那句折成三行，最后一行只有一个「息」字，但不挡东西。点了信号屏蔽器、转椅、催办单以后，操作栏上方那行字是「道具名：说明」，手机上折成三行。


12 月 28 日用户说「出牌时牌面朝下，所以能撒谎。这种就有点废话了」之后，按 copy-style 第零条之二「不说废话」又删了一轮：去掉显而易见的因果、复述画面的话和多余的「所以」。上表已是删过之后的版本。