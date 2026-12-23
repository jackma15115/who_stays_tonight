import type { Say } from './kit.tsx';

/**
 * What a table answers when a move is refused, or lets nobody in: every text of worker/room.ts, shared/gameEngine.ts and
 * go-server's room and engine, word for word (`node captures/wip/menu/errors.mjs` finds the ones that are missing). Mostly
 * the player was a moment too late.
 */
const TABLE: Record<string, [zh: string, en: string]> = {
  'not your turn': ['还没轮到你。', 'It is not your turn.'],
  'invalid phase': ['晚了一步，错过了。', 'Too late. That moment has passed.'],
  'seat not alive': ['已经出局了，看着就行。', 'You are on overtime already. Just watch.'],
  'invalid play': ['这样出不了。', 'You cannot play that.'],
  'select 1 to 3 cards': ['一次出 1 到 3 张。', 'Play 1 to 3 cards.'],
  'chaos mode allows 1 card per turn': ['短局乱斗一次只出 1 张。', 'One card at a time in Quick Brawl.'],
  'devil boss card must be played alone': ['急件只能单独出。', 'The Trap has to be played alone.'],
  'use dice actions in dice mode': ['这桌只玩骰子，没有牌。', 'This table plays dice, not cards.'],
  'use dice_call in dice mode': ['这桌只玩骰子，不信就开盅。', 'This table plays dice. Call the bid instead.'],
  'cannot challenge': ['现在不能质疑。', 'You cannot call it now.'],
  'no previous play to challenge': ['还没人出牌，没什么好质疑的。', 'Nobody has played yet. There is nothing to call.'],
  'cannot challenge your own play': ['自己出的牌不能质疑。', 'That play was your own.'],
  'this play is stamped': ['这手盖了公章，不能质疑。', 'That play is sealed. It cannot be called.'],
  'not choosing target': ['现在不用点人。', 'Nobody is to be picked now.'],
  'invalid target': ['不能点这个人。', 'You cannot pick them.'],
  'pick an alive coworker': ['点一个还在桌上的人。', 'Pick somebody who is still at the table.'],
  'not your phone check': ['这回不是你查手机。', 'It is not you who opens a message now.'],
  'invalid app': ['这条开不了，换一条。', 'That one does not open. Try another.'],
  'invalid work app': ['这条开不了，换一条。', 'That one does not open. Try another.'],
  'app already checked': ['这条看过了，换一条。', 'That one is read. Pick another.'],
  'invalid bid': ['不能这么叫。', 'You cannot bid that.'],
  'bid must be higher than current bid': ['要叫得比上家大。', 'Bid higher than the last one.'],
  'cannot call': ['现在不能开盅。', 'You cannot call now.'],
  'no bid to challenge': ['还没人叫点，没什么好开的。', 'Nobody has bid yet. There is nothing to call.'],
  'no items in this mode': ['这个玩法没有道具。', 'There are no items in this mode.'],
  'invalid item': ['这个道具现在用不了。', 'You cannot use that now.'],
  'you do not hold this item': ['手里没有这个道具。', 'You do not hold that item.'],
  'one item a round': ['这一轮已经用过道具了。', 'One item a round, and yours is used.'],
  'use it before the deal': ['这个道具要在发牌前用。', 'That one is for before the deal.'],
  'use it with a play': ['这个道具要跟着牌一起出。', 'That one goes with a play.'],
  'nobody to use it on': ['现在没人可选，这个道具用不了。', 'There is nobody to use it on.'],
  'not on this one': ['不能对这个人用。', 'You cannot use it on them.'],
  'nobody could play on': ['后面没人有牌了，盖公章也没用。', 'Nobody after you has cards. A seal would do nothing.'],
  'your last card has to be played': ['只剩一张牌，碎纸机用不了。', 'Your last card has to be played, not shredded.'],
  'pick another card': ['只能改成别的牌，不能选这轮亮出的那种。', 'Pick a different card.'],
  'no such card': ['手里没有这张牌。', 'You do not hold that card.'],
  'no such item': ['手里没有这个道具。', 'You do not hold that item.'],
  'nothing to drop': ['道具没超过两个，不用丢。', 'You hold no more than two. Nothing to drop.'],
  'unknown action': ['现在不能这么做。', 'You cannot do that now.'],
  'invalid room code': ['房间号不对，要 6 位字母和数字。', 'That is not a room code. It has 6 letters and numbers.'],
  'room closed': ['这桌已经散了。', 'This table has broken up.'],
  'room already active': ['这桌已经开始了。', 'That table has already started.'],
  'ticket bound to another user': ['这个座位是别人的。', 'That seat belongs to somebody else.'],
  'ticket slot mismatch': ['这个座位是别人的。', 'That seat belongs to somebody else.'],
  'room full or unauthorized': ['这桌坐满了。', 'That table is full.'],
  'ready timeout': ['签字晚了，这桌没等你，再排一次吧。', 'You signed too late and they went on. Queue again.'],
  flood: ['点得太快了，过一会儿再试。', 'Too many tries. Wait a moment.'],
  replaced: ['在另一个页面排上了，这里就不排了。', 'You are queueing somewhere else, so this one stopped.'],
  silent: ['页面太久没响应，排队取消了，再排一次吧。', 'This page went quiet for too long and was taken out of the queue. Queue again.'],
  error: ['排队断了，再排一次吧。', 'The queue broke off. Queue again.'],
};

/** The rest of what the server and the network answer, in plain words. (The API's texts are English and for developers.) */
const KNOWN: [RegExp, string, string][] = [
  [/client outdated/i, '游戏更新了，刷新一下页面。', 'The game was updated. Reload the page.'],
  [/could not allocate|no healthy|allocation failed|allocate failed|init failed|manager unavailable|missing join ticket|did not return/i, '现在没有空桌，过一会儿再试。', 'No table is free right now. Try again in a moment.'],
  [/invalid username or password/i, '账号或密码不对。', 'Wrong account or password.'],
  [/username already taken/i, '这个账号有人用了，换一个。', 'That account name is taken. Try another.'],
  [/username must/i, '账号要 3 到 20 位，只能用字母、数字和下划线。', 'Account names are 3 to 20 letters, numbers or underscores.'],
  [/password must/i, '密码要 6 到 72 位。', 'Passwords are 6 to 72 characters.'],
  [/too many requests/i, '点得太快了，过一会儿再试。', 'Too many tries. Wait a moment.'],
  [/not enough/i, '加班费不够。', 'Not enough overtime pay.'],
  [/already owned/i, '已经买过了。', 'You already have this.'],
  [/unlock the character first/i, '先录用这个人，再买衣服。', 'Hire them first, then buy the outfit.'],
  [/not unlocked|does not match/i, '这一身还没买。', 'You do not have this outfit yet.'],
  [/unauthori[sz]ed|\b401\b/i, '登录过期了，重新打卡上班。', 'Your session has ended. Sign in again.'],
  [/user not found/i, '没有这个账号，看看有没有打错。', 'No such account. Check the spelling.'],
  [/yourself as a friend/i, '不能加自己。', 'That is you.'],
  [/already friends/i, '已经在通讯录里了。', 'Already in your contacts.'],
  [/request already sent/i, '已经申请过了，等对方通过。', 'Already asked. It is up to them.'],
  [/request not found/i, '这条申请已经失效了。', 'That request is gone.'],
  [/only invite accepted/i, '对方还没通过好友申请，叫不了。', 'They have not accepted you yet.'],
  [/room.*(not found|closed|expired)|not found.*room|\b404\b/i, '没有这个房间，看看房间号对不对。', 'No such room. Check the code.'],
  [/room.*full|full/i, '这桌已经满了。', 'That table is full.'],
  [/already started|in progress/i, '这桌已经开始了。', 'That table has already started.'],
  [/failed to fetch|network|load failed|timeout|timed out|\b50[0234]\b/i, '连不上服务器，检查一下网络再试。', 'No connection to the server. Check your network and try again.'],
];

/** The words for an answer that is known. */
export function known(text: string): [zh: string, en: string] | null {
  const said = TABLE[text.trim().toLowerCase()];
  if (said) return said;
  const [, zh, en] = KNOWN.find(([pattern]) => pattern.test(text)) ?? [];
  return zh && en ? [zh, en] : null;
}

export function plain(text: string, t: Say): string {
  if (!text) return '';
  const said = known(text);
  if (said) return t(...said);
  // (the page's own messages are already in the player's language)
  return /^[\x20-\x7e]+$/.test(text) ? t('没成功，再试一次。', text) : text;
}
