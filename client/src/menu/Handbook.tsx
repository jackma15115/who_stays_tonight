import React, { useState } from 'react';
import { ITEM_HOLD_MAX, ITEM_ROUNDS, ITEMS, type GameMode, type ItemId, type Lang } from '../../../shared/constants.ts';
import { ITEM_TEXT, whenOf } from '../stage/game/items.ts';
import { Back, Icon, useKeys, type Say } from './kit.tsx';
import type { MenuIcon } from './icons.ts';
import { MODES } from './modes.ts';
import { THINGS, type Thing } from './things.ts';

type Both = { zh: string; en: string };
/** A place for an item, drawn: what is in it, what stands under it, and whether it is used up or one too many. */
interface Slip {
  item: ItemId;
  under?: string;
  gone?: boolean;
}
interface Part {
  picture: Thing | readonly Slip[];
  head: Both;
  text: Both;
}

/**
 * The rules, from the engine (shared/gameEngine.ts): how many cards, who may call, who pays. A page is one mode; the
 * first says how the game goes, the next two only what is different.
 */
const RULES: Record<GameMode, { lead: Both; parts: readonly Part[]; last: Both }> = {
  classic: {
    lead: { zh: '四个人里只有一个人能下班。', en: 'Only one of the four gets to go home.' },
    parts: [
      { picture: 'hand', head: { zh: '每轮每人发 5 张牌', en: 'Five cards each' }, text: { zh: '一副牌有 20 张：合同、账单、档案各 6 张，百搭 2 张。百搭可以作为任何牌。每轮发完牌，会亮出一种牌作为本轮真牌，比如合同。', en: 'Six contracts, six invoices, six dossiers and two wilds. A wild counts as any card. Each round names a true card.' } },
      { picture: 'down', head: { zh: '轮流出牌，每次 1 到 3 张', en: 'Play 1 to 3 face down' }, text: { zh: '出牌时牌面朝下，出的牌都要说是本轮真牌。可以出假牌，别人是否质疑就看你表演。', en: 'They all count as the true card. You may play false cards. Whether anyone calls it is down to your acting.' } },
      { picture: 'turned', head: { zh: '下家如果不信，可以质疑', en: 'The next player may call it' }, text: { zh: '质疑时，刚出的牌会翻开。只要有一张是假牌，出牌的人就受罚。如果全是真牌，就是质疑的人受罚。', en: 'The cards are turned over. If any is false, whoever played them pays. If all are true, the caller pays.' } },
      { picture: 'phone', head: { zh: '受罚的人要点开一条未读消息', en: 'Pay with a message' }, text: { zh: '7 条未读消息里有 1 条加班通知，点到它的人出局，留下加班。点过的消息变成已读，下次更容易点到它。', en: 'Seven unread messages hide one overtime notice. Open it and you are out. Others become read, so the risk grows.' } },
    ],
    last: { zh: '有人受罚后重新发牌。如果只剩一个人有牌，他出的牌会直接翻开，算作下家质疑。', en: 'Then comes a new deal. If only one player has cards, the next player must call.' },
  },
  devil: {
    lead: { zh: '规则和经典牌局一样，只是牌里混进了一张急件。', en: 'It is Classic Bluff with one trap card in the deck.' },
    parts: [
      { picture: 'devil', head: { zh: '急件只能单独出', en: 'The trap card is played alone' }, text: { zh: '急件替换了一张百搭，整副牌里只有这一张。', en: 'It replaces one wild, and there is only one.' } },
      { picture: 'phones', head: { zh: '急件被翻开，其他人都要受罚', en: 'If it is turned over, everyone else pays' }, text: { zh: '急件被翻开时，出急件的人不用受罚。其他人都要轮流点开一条未读消息，包括质疑的人。', en: 'Everyone but the player who played it opens a message, the caller too.' } },
    ],
    last: { zh: '有人只出一张牌时，那张可能就是急件，质疑之前想清楚。没人质疑，急件就不会翻开。', en: 'A single card may be the trap, so think before you call. If nobody calls it, it is never turned over.' },
  },
  chaos: {
    lead: { zh: '质疑时如果翻出假牌，由质疑的人指定谁受罚，不一定是出假牌的人。', en: 'If a call finds a false card, the caller chooses who pays, and it need not be the liar.' },
    parts: [
      { picture: 'hand3', head: { zh: '每人 3 张牌，每次只能出 1 张', en: 'Three cards each, one at a time' }, text: { zh: '一副牌只有 12 张：合同、账单各 5 张，点名、连坐各 1 张。没有档案和百搭。', en: 'The deck: five contracts (blue), five invoices (orange), and the two cards on the right. There are no dossiers and no wilds.' } },
      { picture: 'master', head: { zh: '点名', en: 'Pick' }, text: { zh: '点名被翻开时，出这张牌的人不用受罚，由他指定另一个人受罚。', en: 'When this card is turned over, the player who played it is safe and picks someone else to pay.' } },
      { picture: 'chaos', head: { zh: '连坐', en: 'All-In' }, text: { zh: '连坐被翻开时，桌上所有人都要受罚，出这张牌的人也一样。', en: 'When this card is turned over, everybody pays, the player who played it too.' } },
    ],
    last: { zh: '点名和连坐都不算撒谎，所以质疑这两张牌，只会让它们生效。', en: 'Neither card counts as a lie, so calling one only sets it off.' },
  },
  dice: {
    lead: { zh: '这个玩法不用牌，改用骰子。大家要猜全桌的骰子里，某个点数一共有几颗。', en: 'No cards, only dice. Guess how many of one face are under all the cups.' },
    parts: [
      { picture: 'cup', head: { zh: '每人摇 5 颗骰子', en: 'Five dice each' }, text: { zh: '每轮开始时，每个人都重新摇一次，只能看自己杯子里的骰子。', en: 'Everyone shakes again each round. You see only your own dice.' } },
      { picture: 'bid', head: { zh: '轮流叫点，每次要叫得更大', en: 'Bid higher in turn' }, text: { zh: '叫「5 个 4」，意思是全桌至少有 5 颗 4 点。下一个人要叫更多颗，或者颗数一样、点数更大。', en: 'A bid of 5 × 4 means at least five fours. The next bid needs more dice, or as many with a higher face.' } },
      { picture: 'one', head: { zh: '1 点是百搭', en: 'Ones are wild' }, text: { zh: '如果叫的是别的点数，1 点也算作那个点数。如果叫的就是 1 点，那就只数 1 点。', en: 'A one counts as whatever face is bid. When ones are bid, only ones count.' } },
      { picture: 'cans', head: { zh: '如果不信，可以开盅', en: 'Call if you doubt it' }, text: { zh: '开盅就是掀开所有杯子一起数。如果数量不够，上一个叫点的人喝一罐。如果够了，就是开盅的人喝一罐。', en: 'Calling lifts all the cups. If there are too few, the bidder drinks a can. Otherwise the caller does.' } },
    ],
    last: { zh: '轮到你时也可以喊「正好」。如果数出来正好是叫的颗数，其他人各喝一罐，不然你自己喝。喝到第 2 罐的人出局，留下加班。', en: 'You may also say spot on. If the count is exact, all the others drink. If not, you do. A second can means you stay tonight.' },
  },
  items: {
    lead: { zh: '规则和经典牌局一样，只是多了道具。', en: 'The rules of Classic Bluff, plus a few things to use.' },
    parts: [
      {
        picture: [
          { item: 'pot', under: '1' },
          { item: 'chair', under: String(1 + ITEM_ROUNDS) },
          { item: 'fruit', under: String(1 + 2 * ITEM_ROUNDS) },
        ],
        head: { zh: `第 1、${1 + ITEM_ROUNDS}、${1 + 2 * ITEM_ROUNDS} 轮开始时，每人拿到一个道具`, en: `Everyone gets one as rounds 1, ${1 + ITEM_ROUNDS} and ${1 + 2 * ITEM_ROUNDS} begin` },
        text: { zh: `之后每 ${ITEM_ROUNDS} 轮再发一次。拿到哪个道具是随机的，效果越强的道具越少见。`, en: `After that, every ${ITEM_ROUNDS} rounds. Which one you get is luck, and the strongest are the rarest.` },
      },
      {
        picture: [{ item: 'stamp' }, { item: 'jammer' }, { item: 'urge', gone: true }],
        head: { zh: `每人手里最多 ${ITEM_HOLD_MAX} 个道具`, en: `No more than ${ITEM_HOLD_MAX} in hand` },
        text: { zh: `你有几个道具，大家都看得见，但是具体是什么，只有你自己知道。如果拿到第 ${ITEM_HOLD_MAX + 1} 个，就要当场挑一个丢掉。`, en: 'Everyone can see how many you hold, but only you know what they are. If you get one more, you have to throw one away at once.' },
      },
      {
        picture: [{ item: 'stamp', gone: true }, { item: 'jammer' }],
        head: { zh: '每人一轮最多用 1 个道具', en: 'Use at most one a round' },
        text: { zh: '每个道具能在什么时候用，下一页都写着。你用了道具，全桌都会看到你用的是什么。', en: 'Each one can only be used at a certain moment, shown on the next page. When you use one, the whole table sees which.' },
      },
    ],
    last: { zh: '这个玩法不加也不扣积分，加班费和别的玩法一样结算。', en: 'This mode does not change your ranking points. Pay is counted as in the other modes.' },
  },
};

/** How often an item turns up, in a word (the chances are the engine's: docs/redesign/item-mode-rules.md). */
const rarity = (weight: number): Both =>
  weight <= 3 ? { zh: '传说', en: 'Legendary' } : weight <= 6 ? { zh: '珍稀', en: 'Epic' } : weight <= 10 ? { zh: '稀有', en: 'Rare' } : { zh: '普通', en: 'Common' };

/** The things themselves, photographed from the models they are on the table (`captures/wip/game/items/`); three of them have words on them. */
const WORDED: readonly ItemId[] = ['boss_call', 'change', 'urge'];
const pictureOf = (id: ItemId, lang: Lang): string => `/models/items/pictures/${id}${lang === 'en' && WORDED.includes(id) ? '_en' : ''}.webp`;

/** Every spread of the book, in order. A tab can have two. */
type Spread = GameMode | 'list' | 'keys';
const SPREADS: readonly Spread[] = [...MODES.flatMap((mode): Spread[] => (mode.id === 'items' ? ['items', 'list'] : [mode.id])), 'keys'];
const tabOf = (spread: Spread): GameMode | 'keys' => (spread === 'list' ? 'items' : spread);

type Key = { caps: readonly string[]; does: string };

/** The keys, or what a finger does, as the match has them. */
const keysOf = (t: Say, touch: boolean): { head: string; keys: Key[] }[] =>
  touch
    ? [
        { head: t('打牌', 'Cards'), keys: [{ caps: [t('点牌', 'Tap a card')], does: t('选中这张牌，再点一次就放回去', 'Pick the card. Tap it again to put it back') }, { caps: [t('点下面的按钮', 'Tap a button below')], does: t('出牌、质疑，或者查手机', 'Play, call, or check the phone') }, { caps: [t('点道具', 'Tap an item')], does: t('使用这个道具', 'Use the item') }] },
        { head: t('骰子', 'Dice'), keys: [{ caps: [t('加减和点数', 'Plus, minus, faces')], does: t('调好要叫的颗数和点数', 'Set how many dice and which face you bid') }] },
        { head: t('随时', 'Any time'), keys: [{ caps: [t('拖动画面', 'Drag the picture')], does: t('转头看桌上的人', 'Turn your head to look around the table') }, { caps: [t('点左下角', 'Tap the lower left')], does: t('说话，或者做个动作', 'Say something or make a gesture') }] },
      ]
    : [
        {
          head: t('打牌', 'Cards'),
          keys: [
            { caps: [t('空格', 'Space')], does: t('举起手牌，再按一次放下', 'Raise your cards. Press again to lay them down') },
            { caps: [t('鼠标', 'Mouse')], does: t('点一下牌就能选中。挑人时点那个人', 'Click a card to pick it. To choose a person, click them') },
            { caps: ['1'], does: t('出牌', 'Play') },
            { caps: ['2'], does: t('质疑', 'Call it') },
            { caps: ['3'], does: t('查手机，再按数字点开一条未读消息', 'Check the phone, then press a number to open a message') },
            { caps: ['Q', 'E'], does: t('使用道具', 'Use an item') },
          ],
        },
        {
          head: t('菜单', 'Menus'),
          keys: [
            { caps: ['↑', '↓', '←', '→'], does: t('移动选择', 'Move between choices') },
            { caps: ['Enter'], does: t('按下亮着的按钮', 'Press the lit button') },
            { caps: ['Esc'], does: t('返回上一层，或者打开设置', 'Go back, or open the settings') },
          ],
        },
        {
          head: t('骰子', 'Dice'),
          keys: [
            { caps: [t('空格', 'Space')], does: t('掀开杯子看骰子，再按一次盖回去', 'Lift your cup to see your dice. Press again to cover them') },
            { caps: ['↑', '↓', '←', '→'], does: t('调整要叫的颗数和点数', 'Change how many dice and which face you bid') },
            { caps: ['1'], does: t('叫点', 'Bid') },
            { caps: ['2'], does: t('开盅', 'Call') },
            { caps: ['3'], does: t('正好', 'Spot on') },
          ],
        },
        {
          head: t('随时', 'Any time'),
          keys: [
            { caps: ['Tab'], does: t('按住时显示每个人的名牌', 'Hold it to show the name of each player') },
            { caps: ['T'], does: t('说话，或者做个动作', 'Say something or make a gesture') },
            { caps: [t('拖动', 'Drag')], does: t('转头看桌上的人', 'Turn your head to look around the table') },
          ],
        },
      ];

interface HandbookProps {
  t: Say;
  lang: Lang;
  input: 'keys' | 'touch';
  paused: boolean;
  /** the mode it opens at: the one the player has chosen */
  mode: GameMode;
  onClick(): void;
  onBack(): void;
  onPrologue(): void;
}

/** The staff handbook, open on the glass: a spread for each mode (two for the items), one for the keys. */
export const Handbook: React.FC<HandbookProps> = ({ t, lang, input, paused, mode, onClick, onBack, onPrologue }) => {
  const [spread, setSpread] = useState<Spread>(mode);
  const page = tabOf(spread);
  const tabs: { id: GameMode | 'keys'; name: string; icon: MenuIcon }[] = [...MODES.map((item) => ({ id: item.id, name: item.name[lang], icon: item.icon })), { id: 'keys', name: input === 'touch' ? t('操作', 'Controls') : t('按键', 'Keys'), icon: input === 'touch' ? 'finger' : 'keyboard' }];
  const show = (next: Spread): void => {
    if (next === spread) return;
    onClick();
    setSpread(next);
  };
  const turn = (by: 1 | -1): void => show(SPREADS[(SPREADS.indexOf(spread) + by + SPREADS.length) % SPREADS.length]);
  /** (the open tab again: over to its other spread) */
  const pick = (tab: GameMode | 'keys'): void => show(tab === 'items' && spread === 'items' ? 'list' : tab);
  const at = tabs.findIndex((tab) => tab.id === page);
  useKeys((_event, code) => {
    if (code === 'Escape') {
      onBack();
      return true;
    }
    const digit = /^Digit([1-9])$/.exec(code);
    if (digit && Number(digit[1]) <= tabs.length) pick(tabs[Number(digit[1]) - 1].id);
    else if (code === 'ArrowRight' || code === 'ArrowDown') turn(1);
    else if (code === 'ArrowLeft' || code === 'ArrowUp') turn(-1);
    else return false;
    return true;
  }, !paused);

  const rules = spread === 'keys' || spread === 'list' ? null : RULES[spread];
  const lead = rules ? rules.lead[lang] : spread === 'list' ? t('一共有 10 种道具。', 'There are ten things.') : input === 'touch' ? t('手指就够了。', 'A finger is enough.') : t('左手键盘，右手鼠标。', 'Left hand on the keys, right hand on the mouse.');
  return (
    <div className="mn-room mn-handbook">
      <Back t={t} input={input} onBack={onBack} />
      <div className="mn-book">
        <div className="mn-book__tabs" role="tablist" aria-label={t('员工手册', 'Handbook')}>
          {tabs.map((tab) => (
            <button key={tab.id} type="button" role="tab" aria-selected={tab.id === page} tabIndex={tab.id === page ? 0 : -1} onClick={() => pick(tab.id)}>
              <Icon name={tab.icon} />
              {tab.name}
            </button>
          ))}
        </div>
        <article className="mn-paper mn-book__pages" data-page={spread} data-parts={rules?.parts.length} key={spread}>
          <header>
            <h2>{tabs[at].name}</h2>
            <p>{lead}</p>
          </header>
          {rules ? (
            <>
              <ol className="mn-parts">
                {rules.parts.map((part) => (
                  <li key={part.head.en}>
                    {typeof part.picture === 'string' ? (
                      <img src={THINGS[part.picture][lang]} alt="" draggable={false} data-thing={part.picture} />
                    ) : (
                      <div className="mn-slips" aria-hidden="true">
                        {part.picture.map((slip) => (
                          <span key={slip.item} data-gone={slip.gone || undefined}>
                            <Icon name={ITEM_TEXT[slip.item].icon} />
                            {slip.under && <em>{t(`第 ${slip.under} 轮`, `Round ${slip.under}`)}</em>}
                          </span>
                        ))}
                      </div>
                    )}
                    <div>
                      <h3>{part.head[lang]}</h3>
                      <p>{part.text[lang]}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="mn-book__last" data-turn={spread === 'items' ? 'over' : undefined}>
                {rules.last[lang]}
                {spread === 'items' && (
                  <button type="button" className="mn-word" onClick={() => show('list')}>
                    <b>{t('翻到下一页，看看有哪些道具', 'Turn the page to see them all')}</b>
                    <Icon name="ahead" />
                  </button>
                )}
              </p>
            </>
          ) : spread === 'list' ? (
            <>
              <ol className="mn-items">
                {ITEMS.map(({ id, weight }) => (
                  <li key={id}>
                    <img src={pictureOf(id, lang)} alt="" draggable={false} width={256} height={256} />
                    <div>
                      <h3>
                        {ITEM_TEXT[id][lang]}
                        <em>{whenOf(id)[lang]}</em>
                        <span>{rarity(weight)[lang]}</span>
                      </h3>
                      <p>{ITEM_TEXT[id].line[lang]}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="mn-book__last" data-turn="back">
                <button type="button" className="mn-word" onClick={() => show('items')}>
                  <Icon name="back" />
                  <b>{t('翻回上一页看规则', 'Back to the rules')}</b>
                </button>
              </p>
            </>
          ) : (
            <>
              <div className="mn-keys">
                {keysOf(t, input === 'touch').map((group) => (
                  <section key={group.head}>
                    <h3>{group.head}</h3>
                    <dl>
                      {group.keys.map((key) => (
                        <div key={key.does}>
                          <dt>
                            {key.caps.map((cap) => (
                              <kbd key={cap} className="xb-key">
                                {cap}
                              </kbd>
                            ))}
                          </dt>
                          <dd>{key.does}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                ))}
              </div>
              <p className="mn-book__last">
                <button type="button" className="mn-word" onClick={onPrologue}>
                  <b>{t('再看一遍序章', 'See the prologue again')}</b>
                </button>
              </p>
            </>
          )}
        </article>
      </div>
    </div>
  );
};
