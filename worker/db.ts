import { CHARACTERS, OUTFITS } from '../shared/catalog.ts';
import {
  RANK_DELTA,
  REWARD_COINS,
  isRankedMode,
  type AiDifficulty,
  type GameMode,
  type Lang,
} from '../shared/constants.ts';
import type {
  FriendItem,
  LeaderboardEntry,
  RoomInviteItem,
  UserProfile,
} from '../shared/protocol.ts';
import { hashPassword, randomHex, verifyPassword } from './auth.ts';
import { REGIONS } from './regions.ts';

export interface UserProfileV2 extends UserProfile {
  unlockedChars: string[];
  unlockedOutfits: string[];
}

export interface MatchSettleOptions {
  mode: 'online' | 'private' | 'solo';
  maxBotDifficulty?: AiDifficulty;
  winReward?: number;
  playReward?: number;
}

export interface UserMatchSettlement {
  userId: string;
  coinsDelta: number;
  rankDelta: number;
  newRankPoints: number;
}

export interface LeaderboardResult {
  entries: LeaderboardEntry[];
  myRank: number | null;
  myEntry: LeaderboardEntry | null;
}

export interface FriendsAndInvitesResult {
  friends: FriendItem[];
  incomingRequests: FriendItem[];
  outgoingRequests: FriendItem[];
  roomInvites: RoomInviteItem[];
}

export interface RecentMatchItem {
  roomId: string;
  winnerUserId: string | null;
  mode: string;
  gameMode: GameMode;
  humanCount: number;
  rewardCoins: number;
  endedAt: number;
  won: boolean;
}

interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  password_salt: string;
  coins: number;
  rank_points: number;
  region: string;
  wins: number;
  games_played: number;
  equipped_char_id: string;
  equipped_outfit_id: string;
  preferred_lang: string;
  created_at: number;
}

const DEFAULT_UNLOCKS = ['char_m1', 'char_f1', 'outfit_m1_1', 'outfit_f1_1'];
/** Who a new account sits at the table as: one of the two it owns, so that two new people are not twins. */
const STARTERS = [
  { charId: 'char_m1', outfitId: 'outfit_m1_1' },
  { charId: 'char_f1', outfitId: 'outfit_f1_1' },
];
const DEFAULT_REGION = 'AS-SE';
const INVITE_TTL_MS = 15 * 60 * 1000;

function normalizeRegion(region?: string): string {
  return region && REGIONS[region] ? region : DEFAULT_REGION;
}

function normalizeGameMode(mode?: string): GameMode {
  if (mode === 'devil' || mode === 'chaos' || mode === 'dice' || mode === 'items') return mode;
  return 'classic';
}

async function loadInventory(db: D1Database, userId: string): Promise<string[]> {
  const res = await db
    .prepare('SELECT item_id FROM user_inventory WHERE user_id = ?')
    .bind(userId)
    .all<{ item_id: string }>();
  return res.results.map((r) => r.item_id);
}

function rowToProfile(row: UserRow, inventory: string[]): UserProfileV2 {
  const unlockedChars = inventory.filter((id) => id.startsWith('char_'));
  const unlockedOutfits = inventory.filter((id) => id.startsWith('outfit_'));
  return {
    id: row.id,
    username: row.username,
    coins: row.coins,
    rankPoints: row.rank_points ?? 1000,
    region: row.region || DEFAULT_REGION,
    wins: row.wins,
    gamesPlayed: row.games_played,
    equippedCharId: row.equipped_char_id,
    equippedOutfitId: row.equipped_outfit_id,
    preferredLang: row.preferred_lang === 'en' ? 'en' : 'zh',
    inventory,
    unlockedChars,
    unlockedOutfits,
  };
}

export async function registerUser(
  db: D1Database,
  usernameRaw: string,
  password: string,
  region: string = DEFAULT_REGION,
  lang: Lang = 'zh',
): Promise<{ ok: true; user: UserProfileV2 } | { ok: false; error: string; status: number }> {
  const username = usernameRaw.trim();
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
    return { ok: false, error: 'Username must be 3-20 chars (letters, numbers, _)', status: 400 };
  }
  if (typeof password !== 'string' || password.length < 6 || password.length > 72) {
    return { ok: false, error: 'Password must be 6-72 characters', status: 400 };
  }

  const existing = await db.prepare('SELECT id FROM users WHERE username = ?').bind(username).first();
  if (existing) return { ok: false, error: 'Username already taken', status: 409 };

  const userId = 'u_' + randomHex(8);
  const now = Date.now();
  const validRegion = normalizeRegion(region);
  const starter = STARTERS[parseInt(userId.slice(-1), 16) % STARTERS.length];
  const { hash, salt } = await hashPassword(password);

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO users (id, username, password_hash, password_salt, coins, rank_points, region, wins, games_played, equipped_char_id, equipped_outfit_id, preferred_lang, created_at)
         VALUES (?, ?, ?, ?, 300, 1000, ?, 0, 0, ?, ?, ?, ?)`,
      )
      .bind(userId, username, hash, salt, validRegion, starter.charId, starter.outfitId, lang, now),
    ...DEFAULT_UNLOCKS.map((itemId) =>
      db
        .prepare('INSERT OR IGNORE INTO user_inventory (user_id, item_id, unlocked_at) VALUES (?, ?, ?)')
        .bind(userId, itemId, now),
    ),
  ];

  await db.batch(stmts);
  const profile = await getUserProfile(db, userId);
  if (!profile) return { ok: false, error: 'Registration failed', status: 500 };
  return { ok: true, user: profile };
}

export async function loginUser(
  db: D1Database,
  usernameRaw: string,
  password: string,
  region?: string,
): Promise<{ ok: true; user: UserProfileV2 } | { ok: false; error: string; status: number }> {
  const username = usernameRaw.trim();
  const row = await db.prepare('SELECT * FROM users WHERE username = ?').bind(username).first<UserRow>();
  if (!row) return { ok: false, error: 'Invalid username or password', status: 401 };
  const valid = await verifyPassword(password, row.password_hash, row.password_salt);
  if (!valid) return { ok: false, error: 'Invalid username or password', status: 401 };

  if (region && REGIONS[region] && region !== row.region) {
    await db.prepare('UPDATE users SET region = ? WHERE id = ?').bind(region, row.id).run();
    row.region = region;
  }

  const inventory = await loadInventory(db, row.id);
  return { ok: true, user: rowToProfile(row, inventory) };
}

export async function getUserProfile(db: D1Database, userId: string): Promise<UserProfileV2 | null> {
  const row = await db.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first<UserRow>();
  if (!row) return null;
  const inventory = await loadInventory(db, userId);
  return rowToProfile(row, inventory);
}

export async function buyCatalogItem(
  db: D1Database,
  userId: string,
  itemId: string,
): Promise<{ ok: true; user: UserProfileV2 } | { ok: false; error: string; status: number }> {
  const charItem = CHARACTERS.find((c) => c.id === itemId);
  const outfitItem = OUTFITS.find((o) => o.id === itemId);
  if (!charItem && !outfitItem) return { ok: false, error: 'Item not found', status: 404 };

  const profile = await getUserProfile(db, userId);
  if (!profile) return { ok: false, error: 'User not found', status: 404 };
  if (profile.inventory.includes(itemId)) return { ok: false, error: 'Already owned', status: 409 };

  if (outfitItem && !profile.inventory.includes(outfitItem.charId)) {
    return { ok: false, error: 'Unlock the character first', status: 400 };
  }

  const price = charItem ? charItem.price : outfitItem!.price;
  if (profile.coins < price) return { ok: false, error: 'Not enough overtime pay', status: 400 };

  const now = Date.now();
  const stmts: D1PreparedStatement[] = [
    db.prepare('UPDATE users SET coins = coins - ? WHERE id = ? AND coins >= ?').bind(price, userId, price),
    db
      .prepare('INSERT OR IGNORE INTO user_inventory (user_id, item_id, unlocked_at) VALUES (?, ?, ?)')
      .bind(userId, itemId, now),
  ];

  // Unlocking a character automatically grants their starter tier-1 outfit
  if (charItem) {
    const starterOutfitId = `outfit_${charItem.id.replace('char_', '')}_1`;
    stmts.push(
      db
        .prepare('INSERT OR IGNORE INTO user_inventory (user_id, item_id, unlocked_at) VALUES (?, ?, ?)')
        .bind(userId, starterOutfitId, now),
    );
  }

  await db.batch(stmts);
  const updated = await getUserProfile(db, userId);
  return { ok: true, user: updated! };
}

export async function equipLoadout(
  db: D1Database,
  userId: string,
  charId: string,
  outfitId: string,
): Promise<{ ok: true; user: UserProfileV2 } | { ok: false; error: string; status: number }> {
  const profile = await getUserProfile(db, userId);
  if (!profile) return { ok: false, error: 'User not found', status: 404 };
  const outfit = OUTFITS.find((o) => o.id === outfitId);
  if (!outfit || outfit.charId !== charId) return { ok: false, error: 'Outfit does not match character', status: 400 };
  if (!profile.inventory.includes(charId) || !profile.inventory.includes(outfitId)) {
    return { ok: false, error: 'Item not unlocked', status: 403 };
  }

  await db
    .prepare('UPDATE users SET equipped_char_id = ?, equipped_outfit_id = ? WHERE id = ?')
    .bind(charId, outfitId, userId)
    .run();

  const updated = await getUserProfile(db, userId);
  return { ok: true, user: updated! };
}

export async function updateLang(db: D1Database, userId: string, lang: Lang): Promise<void> {
  await db.prepare('UPDATE users SET preferred_lang = ? WHERE id = ?').bind(lang, userId).run();
}

export async function settleMatch(
  db: D1Database,
  roomId: string,
  gameMode: GameMode,
  winnerUserId: string | null,
  participants: string[],
  opts?: MatchSettleOptions,
): Promise<Record<string, UserMatchSettlement>> {
  const uniqueIds = [...new Set(participants.filter(Boolean))];
  if (uniqueIds.length === 0) return {};

  const existing = await db.prepare('SELECT room_id FROM match_logs WHERE room_id = ?').bind(roomId).first();
  if (existing) return {}; // Idempotent guard

  const isOnlinePvP = uniqueIds.length >= 2;
  const mode = opts?.mode ?? (isOnlinePvP ? 'online' : 'solo');
  const diffIdx = Math.max(0, Math.min(3, opts?.maxBotDifficulty ?? 1));

  const winReward = opts?.winReward ?? (isOnlinePvP ? REWARD_COINS.onlineWin : REWARD_COINS.aiWinByDifficulty[diffIdx]);
  const playReward = opts?.playReward ?? (isOnlinePvP ? REWARD_COINS.onlinePlay : REWARD_COINS.aiPlay);
  const ranked = isRankedMode(normalizeGameMode(gameMode));
  const rpWin = !ranked ? 0 : isOnlinePvP ? RANK_DELTA.onlineWin : RANK_DELTA.soloWinByDifficulty[diffIdx];
  const rpLoss = !ranked ? 0 : isOnlinePvP ? RANK_DELTA.onlineLoss : RANK_DELTA.soloLoss;

  // Fetch current rank_points so we can return accurate post-match RP
  const placeholders = uniqueIds.map(() => '?').join(', ');
  const rpRows = await db
    .prepare(`SELECT id, rank_points FROM users WHERE id IN (${placeholders})`)
    .bind(...uniqueIds)
    .all<{ id: string; rank_points: number }>();
  const currentRpMap = new Map<string, number>();
  for (const r of rpRows.results) currentRpMap.set(r.id, r.rank_points ?? 1000);

  const now = Date.now();
  const settlements: Record<string, UserMatchSettlement> = {};
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT OR IGNORE INTO match_logs (room_id, winner_user_id, mode, game_mode, human_count, reward_coins, participants_csv, ended_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(roomId, winnerUserId, mode, normalizeGameMode(gameMode), uniqueIds.length, winReward, `,${uniqueIds.join(',')},`, now),
  ];

  for (const uid of uniqueIds) {
    const isWin = uid === winnerUserId;
    const coinsDelta = isWin ? winReward : playReward;
    const rankDelta = isWin ? rpWin : rpLoss;
    const prevRp = currentRpMap.get(uid) ?? 1000;
    const newRankPoints = Math.max(0, prevRp + rankDelta);

    settlements[uid] = {
      userId: uid,
      coinsDelta,
      rankDelta,
      newRankPoints,
    };

    stmts.push(
      db
        .prepare(
          `UPDATE users
           SET coins = coins + ?,
               wins = wins + ?,
               games_played = games_played + 1,
               rank_points = MAX(0, rank_points + ?)
           WHERE id = ?`,
        )
        .bind(coinsDelta, isWin ? 1 : 0, rankDelta, uid),
    );
  }

  await db.batch(stmts);
  return settlements;
}

export async function getLeaderboard(
  db: D1Database,
  scope: 'global' | 'region',
  region: string,
  currentUserId?: string,
): Promise<LeaderboardResult> {
  const validRegion = normalizeRegion(region);

  interface LbRow {
    id: string;
    username: string;
    rank_points: number;
    wins: number;
    region: string;
    equipped_char_id: string;
    created_at: number;
  }

  const res =
    scope === 'region'
      ? await db
          .prepare(
            `SELECT id, username, rank_points, wins, region, equipped_char_id, created_at
             FROM users
             WHERE region = ?
             ORDER BY rank_points DESC, wins DESC, created_at ASC
             LIMIT 50`,
          )
          .bind(validRegion)
          .all<LbRow>()
      : await db
          .prepare(
            `SELECT id, username, rank_points, wins, region, equipped_char_id, created_at
             FROM users
             ORDER BY rank_points DESC, wins DESC, created_at ASC
             LIMIT 50`,
          )
          .all<LbRow>();

  const entries: LeaderboardEntry[] = res.results.map((r, idx) => ({
    rank: idx + 1,
    userId: r.id,
    username: r.username,
    rankPoints: r.rank_points ?? 1000,
    wins: r.wins,
    region: r.region || DEFAULT_REGION,
    equippedCharId: r.equipped_char_id,
  }));

  if (!currentUserId) {
    return { entries, myRank: null, myEntry: null };
  }

  const found = entries.find((e) => e.userId === currentUserId);
  if (found) {
    return { entries, myRank: found.rank, myEntry: found };
  }

  const me = await db
    .prepare(
      'SELECT id, username, rank_points, wins, region, equipped_char_id, created_at FROM users WHERE id = ?',
    )
    .bind(currentUserId)
    .first<LbRow>();

  if (!me || (scope === 'region' && me.region !== validRegion)) {
    return { entries, myRank: null, myEntry: null };
  }

  const countRow =
    scope === 'region'
      ? await db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM users
             WHERE region = ?
               AND (rank_points > ? OR (rank_points = ? AND wins > ?) OR (rank_points = ? AND wins = ? AND created_at < ?))`,
          )
          .bind(validRegion, me.rank_points, me.rank_points, me.wins, me.rank_points, me.wins, me.created_at)
          .first<{ cnt: number }>()
      : await db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM users
             WHERE rank_points > ? OR (rank_points = ? AND wins > ?) OR (rank_points = ? AND wins = ? AND created_at < ?)`,
          )
          .bind(me.rank_points, me.rank_points, me.wins, me.rank_points, me.wins, me.created_at)
          .first<{ cnt: number }>();

  const myRank = (countRow?.cnt ?? 0) + 1;
  const myEntry: LeaderboardEntry = {
    rank: myRank,
    userId: me.id,
    username: me.username,
    rankPoints: me.rank_points ?? 1000,
    wins: me.wins,
    region: me.region || DEFAULT_REGION,
    equippedCharId: me.equipped_char_id,
  };

  return { entries, myRank, myEntry };
}

export async function getFriendsAndInvites(
  db: D1Database,
  userId: string,
): Promise<FriendsAndInvitesResult> {
  const now = Date.now();
  const minCreatedAt = now - INVITE_TTL_MS;

  // Prune expired room invites (> 15 minutes old or past expires_at)
  await db
    .prepare('DELETE FROM room_invites WHERE expires_at <= ? OR created_at < ?')
    .bind(now, minCreatedAt)
    .run();

  interface FriendQueryRow {
    other_id: string;
    username: string;
    rank_points: number;
    region: string;
    equipped_char_id: string;
    status: 'pending' | 'accepted';
    requester_id: string;
  }

  const friendRows = await db
    .prepare(
      `SELECT
         CASE WHEN f.user_id = ? THEN f.friend_id ELSE f.user_id END AS other_id,
         u.username,
         u.rank_points,
         u.region,
         u.equipped_char_id,
         f.status,
         f.user_id AS requester_id
       FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.user_id = ? THEN f.friend_id ELSE f.user_id END
       WHERE f.user_id = ? OR f.friend_id = ?
       ORDER BY f.created_at DESC`,
    )
    .bind(userId, userId, userId, userId)
    .all<FriendQueryRow>();

  const friends: FriendItem[] = [];
  const incomingRequests: FriendItem[] = [];
  const outgoingRequests: FriendItem[] = [];
  const seen = new Set<string>();

  for (const r of friendRows.results) {
    if (seen.has(r.other_id)) continue;
    seen.add(r.other_id);

    const base = {
      userId: r.other_id,
      username: r.username,
      rankPoints: r.rank_points ?? 1000,
      region: r.region || DEFAULT_REGION,
      equippedCharId: r.equipped_char_id,
    };

    if (r.status === 'accepted') {
      friends.push({ ...base, status: 'accepted' });
    } else if (r.requester_id === userId) {
      outgoingRequests.push({ ...base, status: 'pending_out' });
    } else {
      incomingRequests.push({ ...base, status: 'pending_in' });
    }
  }

  interface InviteQueryRow {
    id: string;
    from_user_id: string;
    from_username: string;
    room_id: string;
    room_code: string;
    game_mode: string;
    expires_at: number;
  }

  const inviteRows = await db
    .prepare(
      `SELECT i.id, i.from_user_id, u.username AS from_username, i.room_id, i.room_code, i.game_mode, i.expires_at
       FROM room_invites i
       JOIN users u ON u.id = i.from_user_id
       WHERE i.to_user_id = ? AND i.expires_at > ? AND i.created_at >= ?
       ORDER BY i.created_at DESC
       LIMIT 20`,
    )
    .bind(userId, now, minCreatedAt)
    .all<InviteQueryRow>();

  const roomInvites: RoomInviteItem[] = inviteRows.results.map((r) => ({
    id: r.id,
    fromUserId: r.from_user_id,
    fromUsername: r.from_username,
    roomId: r.room_id,
    roomCode: r.room_code,
    gameMode: normalizeGameMode(r.game_mode),
    expiresAt: r.expires_at,
  }));

  return { friends, incomingRequests, outgoingRequests, roomInvites };
}

export async function sendFriendRequest(
  db: D1Database,
  userId: string,
  targetUsernameRaw: string,
): Promise<{ ok: true; status: 'pending' | 'accepted' } | { ok: false; error: string; status: number }> {
  const targetUsername = targetUsernameRaw.trim();
  if (!targetUsername) {
    return { ok: false, error: 'Username is required', status: 400 };
  }

  const target = await db
    .prepare('SELECT id FROM users WHERE username = ?')
    .bind(targetUsername)
    .first<{ id: string }>();

  if (!target) return { ok: false, error: 'User not found', status: 404 };
  if (target.id === userId) return { ok: false, error: 'Cannot add yourself as a friend', status: 400 };

  const existing = await db
    .prepare(
      `SELECT user_id, friend_id, status FROM friendships
       WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)`,
    )
    .bind(userId, target.id, target.id, userId)
    .all<{ user_id: string; friend_id: string; status: 'pending' | 'accepted' }>();

  for (const row of existing.results) {
    if (row.status === 'accepted') {
      return { ok: false, error: 'Already friends', status: 409 };
    }
    if (row.user_id === userId && row.friend_id === target.id) {
      return { ok: false, error: 'Friend request already sent', status: 409 };
    }
    if (row.user_id === target.id && row.friend_id === userId) {
      // Target already requested user: auto-accept!
      await db
        .prepare(`UPDATE friendships SET status = 'accepted' WHERE user_id = ? AND friend_id = ?`)
        .bind(target.id, userId)
        .run();
      return { ok: true, status: 'accepted' };
    }
  }

  await db
    .prepare(`INSERT INTO friendships (user_id, friend_id, status, created_at) VALUES (?, ?, 'pending', ?)`)
    .bind(userId, target.id, Date.now())
    .run();

  return { ok: true, status: 'pending' };
}

export async function respondFriendRequest(
  db: D1Database,
  userId: string,
  requesterId: string,
  accept: boolean,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  if (!requesterId) return { ok: false, error: 'requesterId is required', status: 400 };

  const row = await db
    .prepare('SELECT status FROM friendships WHERE user_id = ? AND friend_id = ?')
    .bind(requesterId, userId)
    .first<{ status: string }>();

  if (!row || row.status !== 'pending') {
    return { ok: false, error: 'Pending friend request not found', status: 404 };
  }

  if (accept) {
    await db
      .prepare(`UPDATE friendships SET status = 'accepted' WHERE user_id = ? AND friend_id = ?`)
      .bind(requesterId, userId)
      .run();
  } else {
    await db
      .prepare('DELETE FROM friendships WHERE user_id = ? AND friend_id = ?')
      .bind(requesterId, userId)
      .run();
  }

  return { ok: true };
}

export async function removeFriend(
  db: D1Database,
  userId: string,
  friendId: string,
): Promise<{ ok: true }> {
  await db
    .prepare('DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)')
    .bind(userId, friendId, friendId, userId)
    .run();
  return { ok: true };
}

export async function createRoomInvite(
  db: D1Database,
  fromUserId: string,
  toUserId: string,
  roomId: string,
  roomCode: string,
  gameMode: GameMode,
): Promise<{ ok: true; inviteId: string; expiresAt: number } | { ok: false; error: string; status: number }> {
  if (!toUserId || !roomId || !roomCode) {
    return { ok: false, error: 'friendId, roomId, and roomCode are required', status: 400 };
  }

  const friendship = await db
    .prepare(
      `SELECT 1 AS ok FROM friendships
       WHERE status = 'accepted'
         AND ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?))`,
    )
    .bind(fromUserId, toUserId, toUserId, fromUserId)
    .first();

  if (!friendship) {
    return { ok: false, error: 'You can only invite accepted friends', status: 403 };
  }

  const now = Date.now();
  const expiresAt = now + INVITE_TTL_MS;
  const inviteId = 'inv_' + randomHex(8);
  const validMode = normalizeGameMode(gameMode);

  await db.batch([
    db
      .prepare('DELETE FROM room_invites WHERE from_user_id = ? AND to_user_id = ? AND room_id = ?')
      .bind(fromUserId, toUserId, roomId),
    db
      .prepare(
        `INSERT INTO room_invites (id, from_user_id, to_user_id, room_id, room_code, game_mode, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(inviteId, fromUserId, toUserId, roomId, roomCode.trim().toUpperCase(), validMode, now, expiresAt),
  ]);

  return { ok: true, inviteId, expiresAt };
}

export async function dismissRoomInvite(
  db: D1Database,
  userId: string,
  inviteId: string,
): Promise<{ ok: true }> {
  await db
    .prepare('DELETE FROM room_invites WHERE id = ? AND to_user_id = ?')
    .bind(inviteId, userId)
    .run();
  return { ok: true };
}

export async function getRecentMatches(
  db: D1Database,
  userId: string,
  limit = 15,
): Promise<RecentMatchItem[]> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit) || 15));

  interface MatchRow {
    room_id: string;
    winner_user_id: string | null;
    mode: string;
    game_mode: string;
    human_count: number;
    reward_coins: number;
    ended_at: number;
  }

  const res = await db
    .prepare(
      `SELECT room_id, winner_user_id, mode, game_mode, human_count, reward_coins, ended_at
       FROM match_logs
       WHERE winner_user_id = ? OR participants_csv LIKE ?
       ORDER BY ended_at DESC
       LIMIT ?`,
    )
    .bind(userId, `%,${userId},%`, safeLimit)
    .all<MatchRow>();

  return res.results.map((r) => ({
    roomId: r.room_id,
    winnerUserId: r.winner_user_id,
    mode: r.mode,
    gameMode: normalizeGameMode(r.game_mode),
    humanCount: r.human_count,
    rewardCoins: r.reward_coins,
    endedAt: r.ended_at,
    won: r.winner_user_id === userId,
  }));
}
