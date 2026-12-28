# 序章和员工手册的教学文字：改前 / 改后（12 月 28 日）

标准是 `docs/redesign/copy-style.md` 的「第零条之二：教学文字说完整的话」。范围是 `client/src/menu/Prologue.tsx`、`client/src/menu/Handbook.tsx`，第二轮加上了 `client/src/menu/modes.ts` 里玩法的一句话介绍。道具列表页每一行的说明来自 `client/src/stage/game/items.ts`，不在这张表里。

规则和数字一条没动，只改句子。两句 ★ 规则原样用在经典牌局里：「百搭可以作为任何牌」「可以出假牌，别人是否质疑就看你表演」。所有 `${...}` 都还在。

手机横屏 844x390 排不下的地方，靠拆句、把意思挪到卡片标题，或者挪到同一页的另一处来解决，见表后的「为了排得下做的取舍」。截图在 `captures/wip/menu/teach/`，改前的在 `captures/wip/menu/teach/before/`。

## 序章（4 句）

序章每句只有一行的位置：844x390 下一行最多放 25 个字，超过就会压到画面上。

| 镜头 | 改前 | 改后 |
|---|---|---|
| 1 | 今晚上线，四个人只批一个下班。 | 今晚项目上线，四个人里只有一个人能下班。 |
| 2 | 谁走，牌说了算。扣着出，真假自己知道。 | 谁能走，打一局牌来定。可以撒谎，别被抓到就行。 |
| 3 | 撒谎被抓，点开一条未读。 | 撒谎被人抓到，就要在手机上点开一条未读消息。 |
| 4 | 七条未读里，有一条是加班通知。 | 七条未读消息里有一条是加班通知，点到它就得加班。 |

## 员工手册：规则页

| 位置 | 改前 | 改后 |
|---|---|---|
| 经典 · 开头 | 四个人，只能走一个。 | 四个人里只有一个人能下班。 |
| 经典 · 卡 1 标题 | 每人 5 张 | 每轮每人发 5 张牌 |
| 经典 · 卡 1 | 整副 20 张：合同、账单、档案各 6 张，百搭 2 张。每轮开局亮出一种，比如合同，这轮出的牌都得说是合同。 | 一副牌有 20 张：合同、账单、档案各 6 张，百搭 2 张。百搭可以作为任何牌。每轮发完牌，会亮出一种牌作为本轮真牌，比如合同。 |
| 经典 · 卡 2 标题 | 扣着出 1 到 3 张 | 轮流出牌，每次 1 到 3 张 |
| 经典 · 卡 2 | 真的假的自己知道。百搭永远算真。 | 出牌时牌面朝下，出的牌都要说是本轮真牌。可以出假牌，别人是否质疑就看你表演。 |
| 经典 · 卡 3 标题 | 下家不信就质疑 | 下家如果不信，可以质疑 |
| 经典 · 卡 3 | 掀开刚出的牌。有一张假的，出牌的人受罚；全是真的，质疑的人受罚。 | 质疑时，刚出的牌会翻开。只要有一张是假牌，出牌的人就受罚。如果全是真牌，就是质疑的人受罚。 |
| 经典 · 卡 4 标题 | 受罚就点一条未读 | 受罚的人要点开一条未读消息 |
| 经典 · 卡 4 | 手机里 7 条未读，藏着 1 条加班通知，点到就出局、留下加班。没点到的算看过，下次少一条，更容易点到。 | 7 条未读消息里有 1 条加班通知，点到它的人出局，留下加班。点过的消息变成已读，下次更容易点到它。 |
| 经典 · 结尾 | 罚完重新发牌，开下一轮。只剩一个人有牌时，他出的牌自动掀开，算下家质疑。 | 有人受罚后重新发牌。如果只剩一个人有牌，他出的牌会直接翻开，算作下家质疑。 |
| 急件 · 开头 | 和经典牌局一样，只是混进一张急件。 | 规则和经典牌局一样，只是牌里混进了一张急件。 |
| 急件 · 卡 1 | 急件顶掉一张百搭，全场就这一张。扣在桌上，看着跟别的牌一样。 | 急件替换了一张百搭，整副牌里只有这一张。 |
| 急件 · 卡 2 标题 | 掀开急件，别人全受罚 | 急件被翻开，其他人都要受罚 |
| 急件 · 卡 2 | 除了出急件的人，其他人轮流点一条未读。 | 急件被翻开时，出急件的人不用受罚。其他人都要轮流点开一条未读消息，包括质疑的人。 |
| 急件 · 结尾 | 有人只出一张，可能就是急件，先想想再质疑。没人质疑，急件就白出了。 | 有人只出一张牌时，那张可能就是急件，质疑之前想清楚。没人质疑，急件就不会翻开。 |
| 乱斗 · 开头 | 牌少，一局很快。抓到撒谎，由质疑的人挑一个人受罚，不一定是撒谎的那个。 | 质疑时如果翻出假牌，由质疑的人指定谁受罚，不一定是出假牌的人。 |
| 乱斗 · 卡 1 标题 | 每人 3 张，一次出 1 张 | 每人 3 张牌，每次只能出 1 张 |
| 乱斗 · 卡 1 | 整副 12 张：合同、账单各 5 张，点名、连坐各 1 张。没有档案和百搭。 | 一副牌只有 12 张：合同、账单各 5 张，点名、连坐各 1 张。没有档案和百搭。 |
| 乱斗 · 点名 | 被掀开时，出这张牌的人挑一个人受罚。 | 点名被翻开时，出这张牌的人不用受罚，由他指定另一个人受罚。 |
| 乱斗 · 连坐 | 被掀开时，全桌都受罚，出这张牌的人也跑不掉。 | 连坐被翻开时，桌上所有人都要受罚，出这张牌的人也一样。 |
| 乱斗 · 结尾 | 点名和连坐都不算撒谎，谁质疑谁后悔。 | 点名和连坐都不算撒谎，所以质疑这两张牌，只会让它们生效。 |
| 骰子 · 开头 | 不打牌，猜全桌一共有几个几。 | 这个玩法不用牌，改用骰子。大家要猜全桌的骰子里，某个点数一共有几颗。 |
| 骰子 · 卡 1 标题 | 每人 5 颗，只看自己的 | 每人摇 5 颗骰子 |
| 骰子 · 卡 1 | 每轮重新摇。别人杯子里有什么，全靠猜。 | 每轮开始时，每个人都重新摇一次，只能看自己杯子里的骰子。 |
| 骰子 · 卡 2 标题 | 轮流往上叫 | 轮流叫点，每次要叫得更大 |
| 骰子 · 卡 2 | 「5 个 4」是说全桌至少五颗 4 点。下一个人要么多叫几颗，要么颗数不变、点数更大。 | 叫「5 个 4」，意思是全桌至少有 5 颗 4 点。下一个人要叫更多颗，或者颗数一样、点数更大。 |
| 骰子 · 卡 3 | 叫别的点数，1 点也算进去。直接叫 1 点，就只数 1 点。 | 如果叫的是别的点数，1 点也算作那个点数。如果叫的就是 1 点，那就只数 1 点。 |
| 骰子 · 卡 4 标题 | 不信就开盅 | 如果不信，可以开盅 |
| 骰子 · 卡 4 | 不够数，上一个叫的人喝一罐；够数，开盅的人喝。喊「正好」，一颗不差就其他人各喝一罐，不然自己喝。 | 开盅就是掀开所有杯子一起数。如果数量不够，上一个叫点的人喝一罐。如果够了，就是开盅的人喝一罐。 |
| 骰子 · 结尾 | 喝到第 2 罐就出局，今晚留下加班。 | 轮到你时也可以喊「正好」。如果数出来正好是叫的颗数，其他人各喝一罐，不然你自己喝。喝到第 2 罐的人出局，留下加班。 |
| 道具赛 · 开头 | 照经典牌局打，每人手里多几样道具。 | 规则和经典牌局一样，只是多了道具。 |
| 道具赛 · 卡 1 标题 | 第 1、4、7 轮，每人发一个道具 | 第 1、4、7 轮开始时，每人拿到一个道具 |
| 道具赛 · 卡 1 | 往后每 3 轮再发一次。发到什么看运气，越狠的越少见。 | 之后每 3 轮再发一次。拿到哪个道具是随机的，效果越强的道具越少见。 |
| 道具赛 · 卡 2 标题 | 手里最多 2 个道具 | 每人手里最多 2 个道具 |
| 道具赛 · 卡 2 | 有几个大家都看得见，是什么只有自己知道。拿到第 3 个时，当场挑一个丢掉。 | 你有几个道具，大家都看得见，但是具体是什么，只有你自己知道。如果拿到第 3 个，就要当场挑一个丢掉。 |
| 道具赛 · 卡 3 标题 | 一轮只能用 1 个 | 每人一轮最多用 1 个道具 |
| 道具赛 · 卡 3 | 每样道具什么时候能用，翻过来就能看到。用了全桌都看得见。 | 每个道具能在什么时候用，下一页都写着。你用了道具，全桌都会看到你用的是什么。 |
| 道具赛 · 结尾 | 这个玩法不算积分，加班费照发。 | 这个玩法不加也不扣积分，加班费和别的玩法一样结算。 |
| 道具赛 · 翻页按钮 | 翻过来看看有什么 | 翻到下一页，看看有哪些道具 |

（道具赛里的 1、4、7、3、2 在代码里是 `${...}`，由 `ITEM_ROUNDS`、`ITEM_HOLD_MAX` 算出来。）

## 员工手册：道具列表页和按键页

| 位置 | 改前 | 改后 |
|---|---|---|
| 道具列表 · 开头（只在电脑上显示） | 一共 10 样，用对时候才值钱。 | 一共有 10 种道具。 |
| 道具列表 · 返回按钮 | 翻回去看规则 | 翻回上一页看规则 |
| 操作页 · 开头（触屏） | 手指就够了。 | 手指就够了。 |
| 按键页 · 开头（电脑） | 左手键盘，右手鼠标。 | 左手键盘，右手鼠标。 |
| 触屏 · 点牌 | 选中，再点放回 | 选中这张牌，再点一次就放回去 |
| 触屏 · 点下面的按钮 | 出牌、质疑、查手机 | 出牌、质疑，或者查手机 |
| 触屏 · 点道具 | 用掉它 | 使用这个道具 |
| 触屏 · 加减和点数 | 定好要叫什么 | 调好要叫的颗数和点数 |
| 触屏 · 拖动画面 | 转头看人 | 转头看桌上的人 |
| 触屏 · 点左下角 | 说话、做动作 | 说话，或者做个动作 |
| 电脑 · 空格（打牌） | 举牌、放牌 | 举起手牌，再按一次放下 |
| 电脑 · 鼠标 | 点牌选中，挑人时点那个人 | 点一下牌就能选中。挑人时点那个人 |
| 电脑 · 3 | 查手机，再按数字点开一条未读 | 查手机，再按数字点开一条未读消息 |
| 电脑 · Q E | 用道具 | 使用道具 |
| 电脑 · 方向键（菜单） | 挑 | 移动选择 |
| 电脑 · Esc | 退回去，或者打开设置 | 返回上一层，或者打开设置 |
| 电脑 · 空格（骰子） | 看骰子、盖回去 | 掀开杯子看骰子，再按一次盖回去 |
| 电脑 · 方向键（骰子） | 改颗数和点数 | 调整要叫的颗数和点数 |
| 电脑 · Tab | 看清谁是谁 | 按住时显示每个人的名牌 |
| 电脑 · T | 说话、做动作 | 说话，或者做个动作 |
| 电脑 · 拖动 | 转头看人 | 转头看桌上的人 |

## 玩法的一句话介绍（modes.ts）

只显示在「加班申请」表单上：电脑上每个玩法按钮下面各一段（一栏大约 10 个字宽），手机上只在表单底部显示选中的那一个（一行大约 45 个字）。通讯录、考勤记录和手册的页签只用玩法名，不用这句话。

| 玩法 | 改前 | 改后 |
|---|---|---|
| 经典牌局 | 扣着出 1 到 3 张，真假自己知道，下家不信就掀。 | 每次牌面朝下出 1 到 3 张。可以出假牌，别人是否质疑就看你表演。 |
| 单张急件 | 混进一张急件，被掀开时，除了出急件的人全受罚。 | 牌里混进了一张急件。急件被翻开时，除了出急件的人，其他人都要受罚。 |
| 短局乱斗 | 一次只出一张，还能点名拉人下水。 | 每人只有 3 张牌，每次出 1 张。质疑时翻出假牌，由质疑的人指定谁受罚。 |
| 吹牛骰子 | 不打牌，摇骰子往上叫，输两次出局。 | 不用牌，改用骰子。大家轮流叫全桌某个点数有几颗，每次要叫得更大。输两次就出局。 |
| 道具赛 | 经典打法，手里多几样道具，看准时机再用。 | 规则和经典牌局一样，只是多了道具。每个道具能用的时候不一样。 |

电脑上骰子那段是 5 行，其他是 4 行，表单因此往上长了大约 20px，仍在画面里。手机上最长的骰子那句刚好一行。AI 难度的四句（撒谎会脸红、真假掺着来、爱给人下套、每张牌都记着）是性格描写，不是教学文字，没动。

英文：Play 1 to 3 cards face down. They may be false, and the next player may call it. / One card is a trap. When it is turned over, everyone but its owner pays. / Three cards each, one per turn. Whoever catches a lie picks who pays. / Dice instead of cards. Bid higher in turn. Lose twice and you are out. / Classic Bluff with items. Each item can only be used at its own moment.

## 为了排得下做的取舍

- **经典牌局**的右页最挤，因为手机图片占掉了宽度。所以开头只留一句「四个人里只有一个人能下班。」，结尾压成两行，卡 4 去掉了「今晚」和「每个人的」。意思都还在：卡 4 的标题已经说了是受罚的人的手机。
- 「本轮真牌」放在卡 1 先解释（亮出一种牌作为本轮真牌），卡 2 再说出的牌要当作它。「下家」在卡 2 末尾解释，卡 3 直接用。
- **骰子**卡 1 标题原来会折成两行，最后一行只剩一个「的」，所以「只能看自己的」挪进正文。「正好」的规则从卡 4 挪到结尾，因为卡 4 放不下。
- 骰子结尾第二轮改成「数出来正好……不然你自己喝」以后在手机上变成四行，所以删掉了「今晚」，句尾也不再重复「一罐」。电脑按键页「点一下牌就能选中。要挑人时，点那个人」会折行，留下「个人」两个字，所以后半句改成「挑人时点那个人」。
- **序章**第 2、4 句一开始写长了，在手机上折成两行压到画面，所以缩到 24 个字。

## 英文

| 位置 | 改前 | 改后 |
|---|---|---|
| 序章 1 | Release tonight. Four people, one approved to go home. | The project goes live tonight. Only one of the four gets to go home. |
| 序章 2 | The cards decide who. Played face down, so you can lie. | A card game decides who. Cards are played face down, so you can lie. |
| 序章 3 | Caught lying, you open an unread message. | If you are caught lying, you have to open an unread message on your phone. |
| 序章 4 | One of the seven is the overtime notice. | One of the seven unread messages is the overtime notice. Whoever opens it stays tonight. |
| 经典 · 开头 | Four people. One gets to leave. | Only one of the four gets to go home. |
| 经典 · 卡 1 | Six contracts (blue), … Each round names a kind; every card played claims to be it. | Six contracts, six invoices, six dossiers and two wilds. A wild counts as any card. Each round names a true card. |
| 经典 · 卡 2 | True or not, only you know. A wild is always true. | They all count as the true card. You may play false cards. Whether anyone calls it is down to your acting. Then the next player goes. |
| 经典 · 卡 3 | The next may call it / The cards are turned. One false card and whoever played them pays. All true, and the caller pays. | The next player may call it / The cards are turned over. If any is false, whoever played them pays. If all are true, the caller pays. |
| 经典 · 卡 4 | One of seven is the overtime notice. Open it and you stay. Otherwise it is read, and next time there is one less. | Seven unread messages hide one overtime notice. Open it and you are out. Others become read, so the risk grows. |
| 经典 · 结尾 | New deal after each call. If only one player has cards, the next must call. | Then comes a new deal. If only one player has cards, the next player must call. |
| 急件 | The trap goes alone / Turn it and everyone else pays / … | The trap card is played alone / If it is turned over, everyone else pays / Everyone but the player who played it opens a message, the caller too. |
| 乱斗 · 点名、连坐 | Turned over, its owner picks who pays. / Turned over, everybody pays. Its owner too. | When this card is turned over, the player who played it is safe and picks someone else to pay. / When this card is turned over, everybody pays, the player who played it too. |
| 骰子 · 卡 4 + 结尾 | Too few and the bidder drinks, enough and the caller does. Or say spot on: … | Calling lifts all the cups. If there are too few, the bidder drinks a can. Otherwise the caller does. / You may also say spot on. If the count is exact, all the others drink. If not, you do. A second can means you stay tonight. |
| 道具赛 | All can see how many, only you know what. One too many and one has to go. | Everyone can see how many you hold, but only you know what they are. If you get one more, you have to throw one away at once. |
| 按键页 | Pick it, tap again to put it back / Use it / See who is who … | Pick the card. Tap it again to put it back / Use the item / Hold it to show the name of each player … |

英文在 844x390 下也一页一页查过，都放得下。经典卡 4 的标题保留了原来的 "Pay with a message"（祈使句），因为长一点的标题会折成两行，正文就挤出去了。

12 月 28 日用户说「出牌时牌面朝下，所以能撒谎。这种就有点废话了」之后，按 copy-style 第零条之二「不说废话」又删了一轮。上表已是删过之后的版本。
