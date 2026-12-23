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
    lead: { zh: '四个人，只能走一个。', en: 'Four people. One gets to leave.' },
    parts: [
      { picture: 'hand', head: { zh: '每人 5 张', en: 'Five cards each' }, text: { zh: '整副 20 张：合同、账单、档案各 6 张，百搭 2 张。每轮开局亮出一种，比如合同，这轮出的牌都得说是合同。', en: 'Six contracts (blue), six invoices (orange), six dossiers (brown), two wilds. Each round names a kind; every card played claims to be it.' } },
      { picture: 'down', head: { zh: '扣着出 1 到 3 张', en: 'Play 1 to 3 face down' }, text: { zh: '真的假的自己知道。百搭永远算真。', en: 'True or not, only you know. A wild is always true.' } },
      { picture: 'turned', head: { zh: '下家不信就质疑', en: 'The next may call it' }, text: { zh: '掀开刚出的牌。有一张假的，出牌的人受罚；全是真的，质疑的人受罚。', en: 'The cards are turned. One false card and whoever played them pays. All true, and the caller pays.' } },
      { picture: 'phone', head: { zh: '受罚就点一条未读', en: 'Pay with a message' }, text: { zh: '手机里 7 条未读，藏着 1 条加班通知，点到就出局、留下加班。没点到的算看过，下次少一条，更容易点到。', en: 'One of seven is the overtime notice. Open it and you stay. Otherwise it is read, and next time there is one less.' } },
    ],
    last: { zh: '罚完重新发牌，开下一轮。只剩一个人有牌时，他出的牌自动掀开，算下家质疑。', en: 'New deal after each call. If only one player has cards, the next must call.' },
  },
  devil: {
    lead: { zh: '和经典牌局一样，只是混进一张急件。', en: 'Like Classic Bluff, with one trap in the deck.' },
    parts: [
      { picture: 'devil', head: { zh: '急件只能单独出', en: 'The trap goes alone' }, text: { zh: '急件顶掉一张百搭，全场就这一张。扣在桌上，看着跟别的牌一样。', en: 'It takes the place of one wild. There is only one, and face down it looks like any other card.' } },
      { picture: 'phones', head: { zh: '掀开急件，别人全受罚', en: 'Turn it and everyone else pays' }, text: { zh: '除了出急件的人，其他人轮流点一条未读。', en: 'Everybody but its owner opens a message, one after the other.' } },
    ],
    last: { zh: '有人只出一张，可能就是急件，先想想再质疑。没人质疑，急件就白出了。', en: 'Think twice before you call a single card. If nobody calls, the trap is wasted.' },
  },
  chaos: {
    lead: { zh: '牌少，一局很快。抓到撒谎，由质疑的人挑一个人受罚，不一定是撒谎的那个。', en: 'Few cards, quick rounds. Catch a lie and you choose who pays.' },
    parts: [
      { picture: 'hand3', head: { zh: '每人 3 张，一次出 1 张', en: 'Three cards each, one at a time' }, text: { zh: '整副 12 张：合同、账单各 5 张，点名、连坐各 1 张。没有档案和百搭。', en: 'Five contracts (blue), five invoices (orange), and the two over there. No dossiers, no wilds.' } },
      { picture: 'master', head: { zh: '点名', en: 'Pick' }, text: { zh: '被掀开时，出这张牌的人挑一个人受罚。', en: 'Turned over, its owner picks who pays.' } },
      { picture: 'chaos', head: { zh: '连坐', en: 'All-In' }, text: { zh: '被掀开时，全桌都受罚，出这张牌的人也跑不掉。', en: 'Turned over, everybody pays. Its owner too.' } },
    ],
    last: { zh: '点名和连坐都不算撒谎，谁质疑谁后悔。', en: 'Neither of the two counts as a lie. Whoever calls them will be sorry.' },
  },
  dice: {
    lead: { zh: '不打牌，猜全桌一共有几个几。', en: 'No cards. Guess what lies under all the cups together.' },
    parts: [
      { picture: 'cup', head: { zh: '每人 5 颗，只看自己的', en: 'Five dice each, see only yours' }, text: { zh: '每轮重新摇。别人杯子里有什么，全靠猜。', en: 'Shaken anew every round. What the others have is a guess.' } },
      { picture: 'bid', head: { zh: '轮流往上叫', en: 'Bid higher in turn' }, text: { zh: '「5 个 4」是说全桌至少五颗 4 点。下一个人要么多叫几颗，要么颗数不变、点数更大。', en: 'A bid of 5 × 4 says there are at least five fours. The next needs more dice, or as many with a higher face.' } },
      { picture: 'one', head: { zh: '1 点是百搭', en: 'Ones are wild' }, text: { zh: '叫别的点数，1 点也算进去。直接叫 1 点，就只数 1 点。', en: 'They count as whatever is bid. When ones are bid, only ones count.' } },
      { picture: 'cans', head: { zh: '不信就开盅', en: 'Or call' }, text: { zh: '不够数，上一个叫的人喝一罐；够数，开盅的人喝。喊「正好」，一颗不差就其他人各喝一罐，不然自己喝。', en: 'Too few and the bidder drinks, enough and the caller does. Or say spot on: if it is, all the others drink. If not, you.' } },
    ],
    last: { zh: '喝到第 2 罐就出局，今晚留下加班。', en: 'The second can means you stay tonight.' },
  },
  items: {
    lead: { zh: '照经典牌局打，每人手里多几样道具。', en: 'Classic Bluff, and you hold a few things.' },
    parts: [
      {
        picture: [
          { item: 'pot', under: '1' },
          { item: 'chair', under: String(1 + ITEM_ROUNDS) },
          { item: 'fruit', under: String(1 + 2 * ITEM_ROUNDS) },
        ],
        head: { zh: `第 1、${1 + ITEM_ROUNDS}、${1 + 2 * ITEM_ROUNDS} 轮，每人发一个道具`, en: `One each in rounds 1, ${1 + ITEM_ROUNDS} and ${1 + 2 * ITEM_ROUNDS}` },
        text: { zh: `往后每 ${ITEM_ROUNDS} 轮再发一次。发到什么看运气，越狠的越少见。`, en: `Then every ${ITEM_ROUNDS} rounds. What you get is luck, and the strong ones are rare.` },
      },
      {
        picture: [{ item: 'stamp' }, { item: 'jammer' }, { item: 'urge', gone: true }],
        head: { zh: `手里最多 ${ITEM_HOLD_MAX} 个道具`, en: `No more than ${ITEM_HOLD_MAX} in hand` },
        text: { zh: `有几个大家都看得见，是什么只有自己知道。拿到第 ${ITEM_HOLD_MAX + 1} 个时，当场挑一个丢掉。`, en: 'All can see how many, only you know what. One too many and one has to go.' },
      },
      {
        picture: [{ item: 'stamp', gone: true }, { item: 'jammer' }],
        head: { zh: '一轮只能用 1 个', en: 'Use one a round' },
        text: { zh: '每样道具什么时候能用，翻过来就能看到。用了全桌都看得见。', en: 'Each has its moment, shown overleaf. Used, the whole table sees it.' },
      },
    ],
    last: { zh: '这个玩法不算积分，加班费照发。', en: 'No ranking points here. The pay is the same.' },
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
        { head: t('打牌', 'Cards'), keys: [{ caps: [t('点牌', 'Tap a card')], does: t('选中，再点放回', 'Pick it, tap again to put it back') }, { caps: [t('点下面的按钮', 'Tap a button below')], does: t('出牌、质疑、查手机', 'Play, call, check the phone') }, { caps: [t('点道具', 'Tap an item')], does: t('用掉它', 'Use it') }] },
        { head: t('骰子', 'Dice'), keys: [{ caps: [t('加减和点数', 'Plus, minus, faces')], does: t('定好要叫什么', 'Set your bid') }] },
        { head: t('随时', 'Any time'), keys: [{ caps: [t('拖动画面', 'Drag the picture')], does: t('转头看人', 'Look around') }, { caps: [t('点左下角', 'Tap the lower left')], does: t('说话、做动作', 'Talk and gesture') }] },
      ]
    : [
        {
          head: t('打牌', 'Cards'),
          keys: [
            { caps: [t('空格', 'Space')], does: t('举牌、放牌', 'Raise and lay down the cards') },
            { caps: [t('鼠标', 'Mouse')], does: t('点牌选中，挑人时点那个人', 'Pick cards, point at people') },
            { caps: ['1'], does: t('出牌', 'Play') },
            { caps: ['2'], does: t('质疑', 'Call it') },
            { caps: ['3'], does: t('查手机，再按数字点开一条未读', 'Check the phone, then a number') },
            { caps: ['Q', 'E'], does: t('用道具', 'Use an item') },
          ],
        },
        {
          head: t('菜单', 'Menus'),
          keys: [
            { caps: ['↑', '↓', '←', '→'], does: t('挑', 'Choose') },
            { caps: ['Enter'], does: t('按下亮着的按钮', 'Press the lit button') },
            { caps: ['Esc'], does: t('退回去，或者打开设置', 'Go back, or open the settings') },
          ],
        },
        {
          head: t('骰子', 'Dice'),
          keys: [
            { caps: [t('空格', 'Space')], does: t('看骰子、盖回去', 'Look at your dice, cover them') },
            { caps: ['↑', '↓', '←', '→'], does: t('改颗数和点数', 'Change number and face') },
            { caps: ['1'], does: t('叫点', 'Bid') },
            { caps: ['2'], does: t('开盅', 'Call') },
            { caps: ['3'], does: t('正好', 'Spot on') },
          ],
        },
        {
          head: t('随时', 'Any time'),
          keys: [
            { caps: ['Tab'], does: t('看清谁是谁', 'See who is who') },
            { caps: ['T'], does: t('说话、做动作', 'Talk and gesture') },
            { caps: [t('拖动', 'Drag')], does: t('转头看人', 'Look around') },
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
  const lead = rules ? rules.lead[lang] : spread === 'list' ? t('一共 10 样，用对时候才值钱。', 'Ten things, each good at one moment.') : input === 'touch' ? t('手指就够了。', 'A finger is enough.') : t('左手键盘，右手鼠标。', 'Left hand on the keys, right hand on the mouse.');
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
                    <b>{t('翻过来看看有什么', 'Turn over to see them')}</b>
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
                  <b>{t('翻回去看规则', 'Back to the rules')}</b>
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
