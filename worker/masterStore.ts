import { DurableObject } from 'cloudflare:workers';
import { json, type Env } from './env.ts';

interface DoSqlCursor {
  toArray(): Record<string, unknown>[];
  readonly rowsRead: number;
  readonly rowsWritten: number;
}

interface DoSqlStorage {
  exec(query: string, ...bindings: unknown[]): DoSqlCursor;
}

interface StorageWithSql {
  sql?: DoSqlStorage;
  transactionSync?: <T>(closure: () => T) => T;
}

type MasterQueryRequest =
  | {
      op: 'first';
      sql: string;
      params?: unknown[];
      colName?: string;
    }
  | {
      op: 'all' | 'run';
      sql: string;
      params?: unknown[];
    }
  | {
      op: 'batch';
      statements: { sql: string; params?: unknown[] }[];
    }
  | {
      op: 'exec';
      sql: string;
    };

interface MasterD1Meta {
  duration: number;
  size_after: number;
  rows_read: number;
  rows_written: number;
  last_row_id: number;
  changed_db: boolean;
  changes: number;
}

interface MasterD1Result<T = Record<string, unknown>> {
  results: T[];
  success: true;
  meta: MasterD1Meta;
}

const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    coins INTEGER NOT NULL DEFAULT 300,
    rank_points INTEGER NOT NULL DEFAULT 1000,
    region TEXT NOT NULL DEFAULT 'AS-E',
    wins INTEGER NOT NULL DEFAULT 0,
    games_played INTEGER NOT NULL DEFAULT 0,
    equipped_char_id TEXT NOT NULL DEFAULT 'char_m1',
    equipped_outfit_id TEXT NOT NULL DEFAULT 'outfit_m1_1',
    preferred_lang TEXT NOT NULL DEFAULT 'zh',
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS catalog_items (
    id TEXT PRIMARY KEY,
    item_type TEXT NOT NULL CHECK (item_type IN ('character', 'outfit')),
    char_id TEXT NOT NULL,
    gender TEXT NOT NULL CHECK (gender IN ('male', 'female')),
    tier INTEGER NOT NULL DEFAULT 1,
    price INTEGER NOT NULL DEFAULT 0,
    is_default INTEGER NOT NULL DEFAULT 0,
    name_zh TEXT NOT NULL,
    name_en TEXT NOT NULL,
    asset_key TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS user_inventory (
    user_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    unlocked_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, item_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (item_id) REFERENCES catalog_items(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS match_logs (
    room_id TEXT PRIMARY KEY,
    winner_user_id TEXT,
    mode TEXT NOT NULL,
    game_mode TEXT NOT NULL DEFAULT 'classic',
    human_count INTEGER NOT NULL,
    reward_coins INTEGER NOT NULL,
    participants_csv TEXT NOT NULL DEFAULT '',
    ended_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS friendships (
    user_id TEXT NOT NULL,
    friend_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, friend_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (friend_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS room_invites (
    id TEXT PRIMARY KEY,
    from_user_id TEXT NOT NULL,
    to_user_id TEXT NOT NULL,
    room_id TEXT NOT NULL,
    room_code TEXT NOT NULL,
    game_mode TEXT NOT NULL DEFAULT 'classic',
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    FOREIGN KEY (from_user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (to_user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_users_username ON users(username)`,
  `CREATE INDEX IF NOT EXISTS idx_users_rp_global ON users(rank_points DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_users_rp_region ON users(region, rank_points DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_inventory_user ON user_inventory(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_friends_target ON friendships(friend_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_invites_target ON room_invites(to_user_id, expires_at DESC)`,
  `INSERT OR IGNORE INTO catalog_items (id, item_type, char_id, gender, tier, price, is_default, name_zh, name_en, asset_key) VALUES
    ('char_m1', 'character', 'char_m1', 'male',   1, 0,    1, '陆小卷', 'Leo Crunch',    'models/chars/m1_base.glb'),
    ('char_f1', 'character', 'char_f1', 'female', 1, 0,    1, '林早八', 'Mia Dawn',      'models/chars/f1_base.glb'),
    ('char_m2', 'character', 'char_m2', 'male',   2, 600,  0, '陈大饼', 'Victor Vision', 'models/chars/m2_base.glb'),
    ('char_m3', 'character', 'char_m3', 'male',   2, 800,  0, '张秃然', 'Kevin Root',    'models/chars/m3_base.glb'),
    ('char_m4', 'character', 'char_m4', 'male',   3, 1000, 0, '顾摸鱼', 'Owen Slack',    'models/chars/m4_base.glb'),
    ('char_f2', 'character', 'char_f2', 'female', 2, 600,  0, '苏甲甲', 'Claire Client', 'models/chars/f2_base.glb'),
    ('char_f3', 'character', 'char_f3', 'female', 2, 800,  0, '周复盘', 'Grace Retro',   'models/chars/f3_base.glb'),
    ('char_f4', 'character', 'char_f4', 'female', 3, 1000, 0, '许实习', 'Chloe Intern',  'models/chars/f4_base.glb')`,
  `INSERT OR IGNORE INTO catalog_items (id, item_type, char_id, gender, tier, price, is_default, name_zh, name_en, asset_key) VALUES
    ('outfit_m1_1', 'outfit', 'char_m1', 'male', 1, 0, 1, '标准格子衬衫', 'Standard Plaid', 'models/outfits/m1_1.glb'),
    ('outfit_m1_2', 'outfit', 'char_m1', 'male', 2, 350, 0, '通宵发版连帽衫', 'Midnight Deploy Hoodie', 'models/outfits/m1_2.glb'),
    ('outfit_m1_3', 'outfit', 'char_m1', 'male', 2, 450, 0, '带薪摸鱼颈枕装', 'Paid-Nap Neck Pillow', 'models/outfits/m1_3.glb'),
    ('outfit_m1_4', 'outfit', 'char_m1', 'male', 3, 750, 0, '年会画饼西装', 'Gala Pitch Suit', 'models/outfits/m1_4.glb'),
    ('outfit_m1_5', 'outfit', 'char_m1', 'male', 4, 1200, 0, '已读乱回毛毯披风', 'Chaos Blanket Cape', 'models/outfits/m1_5.glb'),
    ('outfit_f1_1', 'outfit', 'char_f1', 'female', 1, 0, 1, '早八通勤衬衫', '8AM Commute Shirt', 'models/outfits/f1_1.glb'),
    ('outfit_f1_2', 'outfit', 'char_f1', 'female', 2, 350, 0, '凌晨赶稿针织衫', 'Late-Night Knit', 'models/outfits/f1_2.glb'),
    ('outfit_f1_3', 'outfit', 'char_f1', 'female', 2, 450, 0, '降噪耳机卫衣', 'ANC Hoodie', 'models/outfits/f1_3.glb'),
    ('outfit_f1_4', 'outfit', 'char_f1', 'female', 3, 750, 0, '晋升答辩小西装', 'Promo Defense Blazer', 'models/outfits/f1_4.glb'),
    ('outfit_f1_5', 'outfit', 'char_f1', 'female', 4, 1200, 0, '冰美式续命战袍', 'Iced-Latte Survival', 'models/outfits/f1_5.glb'),
    ('outfit_m2_1', 'outfit', 'char_m2', 'male', 1, 0, 0, '中层商务POLO', 'Middle-Mgmt Polo', 'models/outfits/m2_1.glb'),
    ('outfit_m2_2', 'outfit', 'char_m2', 'male', 2, 350, 0, '枸杞保温杯马甲', 'Goji-Thermos Vest', 'models/outfits/m2_2.glb'),
    ('outfit_m2_3', 'outfit', 'char_m2', 'male', 2, 450, 0, '团建徒步冲锋衣', 'Team-Building Shell', 'models/outfits/m2_3.glb'),
    ('outfit_m2_4', 'outfit', 'char_m2', 'male', 3, 750, 0, '赋能演讲三件套', 'Keynote Three-Piece', 'models/outfits/m2_4.glb'),
    ('outfit_m2_5', 'outfit', 'char_m2', 'male', 4, 1200, 0, '期权大饼黄金袍', 'Golden Options Robe', 'models/outfits/m2_5.glb'),
    ('outfit_m3_1', 'outfit', 'char_m3', 'male', 1, 0, 0, '架构师旧卫衣', 'Architect Old Hoodie', 'models/outfits/m3_1.glb'),
    ('outfit_m3_2', 'outfit', 'char_m3', 'male', 2, 350, 0, '机房防寒羽绒背心', 'Server-Room Puffer', 'models/outfits/m3_2.glb'),
    ('outfit_m3_3', 'outfit', 'char_m3', 'male', 2, 450, 0, '人字拖极客套装', 'Flip-Flop Geek Set', 'models/outfits/m3_3.glb'),
    ('outfit_m3_4', 'outfit', 'char_m3', 'male', 3, 750, 0, '技术峰会黑高领', 'Tech-Summit Turtleneck', 'models/outfits/m3_4.glb'),
    ('outfit_m3_5', 'outfit', 'char_m3', 'male', 4, 1200, 0, '删库跑路防辐射服', 'Drop-DB Hazmat Suit', 'models/outfits/m3_5.glb'),
    ('outfit_m4_1', 'outfit', 'char_m4', 'male', 1, 0, 0, '松弛感工装夹克', 'Chill Work Jacket', 'models/outfits/m4_1.glb'),
    ('outfit_m4_2', 'outfit', 'char_m4', 'male', 2, 350, 0, '工位午睡毛毯装', 'Desk-Nap Blanket', 'models/outfits/m4_2.glb'),
    ('outfit_m4_3', 'outfit', 'char_m4', 'male', 2, 450, 0, '茶水间特工风衣', 'Pantry-Spy Trench', 'models/outfits/m4_3.glb'),
    ('outfit_m4_4', 'outfit', 'char_m4', 'male', 3, 750, 0, '创意总监潮牌西装', 'Creative Dir. Suit', 'models/outfits/m4_4.glb'),
    ('outfit_m4_5', 'outfit', 'char_m4', 'male', 4, 1200, 0, '精神离职度假衫', 'Quiet-Quit Aloha', 'models/outfits/m4_5.glb'),
    ('outfit_f2_1', 'outfit', 'char_f2', 'female', 1, 0, 0, '干练职业套裙', 'Sharp Office Suit', 'models/outfits/f2_1.glb'),
    ('outfit_f2_2', 'outfit', 'char_f2', 'female', 2, 350, 0, '红眼航班风衣', 'Red-Eye Trench', 'models/outfits/f2_2.glb'),
    ('outfit_f2_3', 'outfit', 'char_f2', 'female', 2, 450, 0, '咖啡厅控场针织', 'Cafe-Pitch Cardigan', 'models/outfits/f2_3.glb'),
    ('outfit_f2_4', 'outfit', 'char_f2', 'female', 3, 750, 0, '酒会签单晚礼服', 'Deal-Closer Gown', 'models/outfits/f2_4.glb'),
    ('outfit_f2_5', 'outfit', 'char_f2', 'female', 4, 1200, 0, '血压拉满雷霆披肩', 'High-BP Storm Cape', 'models/outfits/f2_5.glb'),
    ('outfit_f3_1', 'outfit', 'char_f3', 'female', 1, 0, 0, '敏捷项目管理套装', 'Agile PM Set', 'models/outfits/f3_1.glb'),
    ('outfit_f3_2', 'outfit', 'char_f3', 'female', 2, 350, 0, '甘特图深夜大衣', 'Gantt Midnight Coat', 'models/outfits/f3_2.glb'),
    ('outfit_f3_3', 'outfit', 'char_f3', 'female', 2, 450, 0, '站会运动休闲装', 'Standup Athleisure', 'models/outfits/f3_3.glb'),
    ('outfit_f3_4', 'outfit', 'char_f3', 'female', 3, 750, 0, 'OKR 评审高定装', 'OKR Review Couture', 'models/outfits/f3_4.glb'),
    ('outfit_f3_5', 'outfit', 'char_f3', 'female', 4, 1200, 0, '灵魂对齐赛博风衣', 'Alignment Cyber Coat', 'models/outfits/f3_5.glb'),
    ('outfit_f4_1', 'outfit', 'char_f4', 'female', 1, 0, 0, '实习生帆布卫衣', 'Intern Canvas Hoodie', 'models/outfits/f4_1.glb'),
    ('outfit_f4_2', 'outfit', 'char_f4', 'female', 2, 350, 0, '赶毕设冲锋衣', 'Thesis-Crunch Shell', 'models/outfits/f4_2.glb'),
    ('outfit_f4_3', 'outfit', 'char_f4', 'female', 2, 450, 0, '二次元痛包套装', 'Ita-Bag Streetwear', 'models/outfits/f4_3.glb'),
    ('outfit_f4_4', 'outfit', 'char_f4', 'female', 3, 750, 0, '转正答辩学院风', 'Return-Offer Preppy', 'models/outfits/f4_4.glb'),
    ('outfit_f4_5', 'outfit', 'char_f4', 'female', 4, 1200, 0, '整顿职场反光马甲', 'Chaos-Intern Hi-Vis', 'models/outfits/f4_5.glb')`,
];

function sanitizeBindings(params?: unknown[]): unknown[] {
  if (!Array.isArray(params)) return [];
  return params.map((v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
  });
}

function buildMeta(rowsRead: number, rowsWritten: number): MasterD1Meta {
  return {
    duration: 0,
    size_after: 0,
    rows_read: rowsRead,
    rows_written: rowsWritten,
    last_row_id: 0,
    changed_db: rowsWritten > 0,
    changes: rowsWritten,
  };
}

/**
 * MasterStoreDO provides an auto-migrating SQLite-backed Durable Object fallback for
 * ALL_IN_ONE and GAME_MASTER Workers when a Cloudflare D1 binding (`env.DB`) is not
 * provisioned (e.g. Workers-only API tokens without D1 account scope).
 */
export class MasterStoreDO extends DurableObject<Env> {
  private initialized = false;

  private getSqlStorage(): { sql: DoSqlStorage; runTx: <T>(fn: () => T) => T } {
    const raw = this.ctx.storage as unknown as StorageWithSql;
    if (!raw.sql) {
      throw new Error('MasterStoreDO requires new_sqlite_classes SQLite storage');
    }
    const sql = raw.sql;
    const runTx = <T>(fn: () => T): T => {
      if (typeof raw.transactionSync === 'function') {
        return raw.transactionSync(fn);
      }
      return fn();
    };
    return { sql, runTx };
  }

  private ensureInitialized(): DoSqlStorage {
    const { sql, runTx } = this.getSqlStorage();
    if (!this.initialized) {
      runTx(() => {
        for (const ddl of SCHEMA_STATEMENTS) {
          sql.exec(ddl);
        }
        try {
          sql.exec(`ALTER TABLE match_logs ADD COLUMN participants_csv TEXT NOT NULL DEFAULT ''`);
        } catch {
          /* column already exists */
        }
      });
      this.initialized = true;
    }
    return sql;
  }

  private execStatement(sql: DoSqlStorage, query: string, params?: unknown[]): MasterD1Result {
    const cursor = sql.exec(query, ...sanitizeBindings(params));
    const rows = cursor.toArray();
    return {
      results: rows,
      success: true,
      meta: buildMeta(cursor.rowsRead ?? rows.length, cursor.rowsWritten ?? 0),
    };
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname !== '/query' || req.method !== 'POST') {
      return json({ ok: false, error: 'not found' }, 404);
    }

    try {
      const sql = this.ensureInitialized();
      const { runTx } = this.getSqlStorage();
      const body = (await req.json()) as MasterQueryRequest;

      if (body.op === 'first') {
        const res = this.execStatement(sql, body.sql, body.params);
        const firstRow = res.results[0] ?? null;
        if (!firstRow) {
          return json({ ok: true, row: null });
        }
        if (typeof body.colName === 'string' && body.colName.length > 0) {
          return json({ ok: true, row: firstRow[body.colName] ?? null });
        }
        return json({ ok: true, row: firstRow });
      }

      if (body.op === 'all' || body.op === 'run') {
        const res = this.execStatement(sql, body.sql, body.params);
        if (body.op === 'run') {
          return json({ ok: true, result: { ...res, results: [] } });
        }
        return json({ ok: true, result: res });
      }

      if (body.op === 'batch') {
        const stmts = Array.isArray(body.statements) ? body.statements : [];
        const results = runTx(() => stmts.map((st) => this.execStatement(sql, st.sql, st.params)));
        return json({ ok: true, results });
      }

      if (body.op === 'exec') {
        const parts = body.sql
          .split(';')
          .map((s) => s.trim())
          .filter(Boolean);
        let count = 0;
        runTx(() => {
          for (const stmt of parts) {
            sql.exec(stmt);
            count += 1;
          }
        });
        return json({ ok: true, count, duration: 0 });
      }

      return json({ ok: false, error: 'unsupported op' }, 400);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return json({ ok: false, error: msg }, 500);
    }
  }
}

class DoBackedPreparedStatement {
  readonly __sql: string;
  readonly __params: unknown[];
  private readonly stub: DurableObjectStub;

  constructor(stub: DurableObjectStub, sql: string, params: unknown[] = []) {
    this.stub = stub;
    this.__sql = sql;
    this.__params = sanitizeBindings(params);
  }

  bind(...values: unknown[]): D1PreparedStatement {
    return new DoBackedPreparedStatement(this.stub, this.__sql, values) as unknown as D1PreparedStatement;
  }

  private async postQuery<T>(payload: MasterQueryRequest): Promise<T> {
    const res = await this.stub.fetch('https://master-store/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string } & T;
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `MasterStoreDO query failed (${res.status})`);
    }
    return data;
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    const data = await this.postQuery<{ row: T | null }>({
      op: 'first',
      sql: this.__sql,
      params: this.__params,
      ...(colName ? { colName } : {}),
    });
    return data.row ?? null;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const data = await this.postQuery<{ result: D1Result<T> }>({
      op: 'all',
      sql: this.__sql,
      params: this.__params,
    });
    return data.result;
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const data = await this.postQuery<{ result: D1Result<T> }>({
      op: 'run',
      sql: this.__sql,
      params: this.__params,
    });
    return data.result;
  }

  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
    const res = await this.all<Record<string, unknown>>();
    const rows = res.results ?? [];
    if (rows.length === 0) return [];
    const cols = Object.keys(rows[0]);
    const out: unknown[][] = [];
    if (options?.columnNames) {
      out.push(cols);
    }
    for (const r of rows) {
      out.push(cols.map((c) => r[c]));
    }
    return out as unknown as T[];
  }
}

const adapterCache = new WeakMap<DurableObjectNamespace, D1Database>();

/**
 * Wraps `MasterStoreDO` (`global-master-store`) in a `D1Database`-compatible adapter
 * so every function in `worker/db.ts` executes unmodified against DO SQLite storage.
 */
export function createDoBackedD1(ns: DurableObjectNamespace): D1Database {
  const cached = adapterCache.get(ns);
  if (cached) return cached;

  const getStub = () => ns.get(ns.idFromName('global-master-store'));

  const adapter = {
    prepare(query: string): D1PreparedStatement {
      return new DoBackedPreparedStatement(getStub(), query) as unknown as D1PreparedStatement;
    },

    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      if (statements.length === 0) return [];
      const payloadStmts = statements.map((s) => {
        const internal = s as unknown as DoBackedPreparedStatement;
        return {
          sql: internal.__sql,
          params: internal.__params,
        };
      });
      const res = await getStub().fetch('https://master-store/query', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op: 'batch', statements: payloadStmts } satisfies MasterQueryRequest),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; results?: D1Result<T>[] };
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `MasterStoreDO batch failed (${res.status})`);
      }
      return data.results ?? [];
    },

    async exec(query: string): Promise<D1ExecResult> {
      const res = await getStub().fetch('https://master-store/query', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op: 'exec', sql: query } satisfies MasterQueryRequest),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; count?: number; duration?: number };
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || `MasterStoreDO exec failed (${res.status})`);
      }
      return { count: data.count ?? 0, duration: data.duration ?? 0 };
    },

    withSession(): D1DatabaseSession {
      return adapter as unknown as D1DatabaseSession;
    },

    async dump(): Promise<ArrayBuffer> {
      return new ArrayBuffer(0);
    },
  } as unknown as D1Database;

  adapterCache.set(ns, adapter);
  return adapter;
}

export function resolveMasterDb(env: Pick<Env, 'DB' | 'MASTER_STORE'>): D1Database | null {
  if (env.DB) return env.DB;
  if (env.MASTER_STORE) return createDoBackedD1(env.MASTER_STORE);
  return null;
}
