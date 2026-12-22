import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import { CHARACTERS, getCharacter, getOutfit, OUTFITS } from '@shared/catalog.ts';
import {
  getRankTier,
  RANK_DELTA,
  RANK_TIERS,
  REWARD_COINS,
  type GameMode,
  type Lang,
  type RankTierDef,
} from '@shared/constants.ts';
import { t } from '@shared/i18n.ts';
import type { UserProfile } from '@shared/protocol.ts';
import { api, type RecentMatchItem } from '../api.ts';

export interface CareerModalProps {
  open: boolean;
  lang: Lang;
  user: UserProfile;
  onClose: () => void;
}

interface FlexibleMatchRecord extends Partial<RecentMatchItem> {
  rewardCoins?: number;
  endedAt?: number;
  mode?: string;
  humanCount?: number;
  winnerUserId?: string | null;
}

interface NormalizedMatchRow {
  key: string;
  roomId: string;
  gameMode: GameMode;
  won: boolean;
  coinsDelta: number;
  rankDelta: number;
  timestampMs: number;
}

const CORPORATE_GRADE_META: Record<string, { code: string; subZh: string; subEn: string }> = {
  intern:   { code: 'P1', subZh: '试用期背锅位', subEn: 'Probation Scapegoat' },
  junior:   { code: 'P2', subZh: '全栈牛马专员', subEn: 'Associate Grinder' },
  senior:   { code: 'P3', subZh: '茶水间情报员', subEn: 'Pantry Ops Specialist' },
  manager:  { code: 'M1', subZh: '跨部门甩锅负责人', subEn: 'Cross-Team Blame Lead' },
  director: { code: 'M2', subZh: 'PPT 赋能副总裁', subEn: 'VP of Deck Alignment' },
  god:      { code: 'CTO', subZh: '到点就走的大老板', subEn: 'CTO / Partner' },
};

const MODE_BADGE_STYLE: Record<
  GameMode,
  { icon: string; zh: string; en: string; color: string; bg: string; border: string }
> = {
  classic: {
    icon: '🗂️',
    zh: '经典牌局',
    en: 'Classic',
    color: '#7dd3fc',
    bg: 'rgba(56, 189, 248, 0.14)',
    border: 'rgba(56, 189, 248, 0.38)',
  },
  devil: {
    icon: '😈',
    zh: '单张急件',
    en: 'Devil',
    color: '#fca5a5',
    bg: 'rgba(239, 68, 68, 0.16)',
    border: 'rgba(239, 68, 68, 0.42)',
  },
  chaos: {
    icon: '🌪️',
    zh: '短局乱斗',
    en: 'Chaos',
    color: '#d8b4fe',
    bg: 'rgba(192, 132, 252, 0.16)',
    border: 'rgba(192, 132, 252, 0.42)',
  },
  dice: {
    icon: '🎲',
    zh: '吹牛骰子',
    en: 'Dice',
    color: '#fcd34d',
    bg: 'rgba(245, 158, 11, 0.16)',
    border: 'rgba(245, 158, 11, 0.42)',
  },
  items: {
    icon: '◆',
    zh: '道具赛',
    en: 'Office Perks',
    color: '#86efac',
    bg: 'rgba(34, 197, 94, 0.14)',
    border: 'rgba(34, 197, 94, 0.38)',
  },
};

function sanitizeGameMode(raw: unknown): GameMode {
  if (raw === 'devil' || raw === 'chaos' || raw === 'dice' || raw === 'items' || raw === 'classic') {
    return raw;
  }
  return 'classic';
}

function inferRankDelta(rec: FlexibleMatchRecord, won: boolean, coins: number): number {
  if (typeof rec.rankDelta === 'number' && Number.isFinite(rec.rankDelta)) {
    return rec.rankDelta;
  }
  if (rec.gameMode === 'items') return 0; // no ranking points in this mode
  const isSolo = rec.mode === 'solo' || (typeof rec.humanCount === 'number' && rec.humanCount <= 1);
  if (isSolo) {
    if (!won) return RANK_DELTA.soloLoss;
    const diffIdx = REWARD_COINS.aiWinByDifficulty.findIndex((c) => c === coins);
    return diffIdx >= 0 ? RANK_DELTA.soloWinByDifficulty[diffIdx] : RANK_DELTA.soloWinByDifficulty[1];
  }
  return won ? RANK_DELTA.onlineWin : RANK_DELTA.onlineLoss;
}

function normalizeMatchRow(rec: FlexibleMatchRecord, index: number, userId: string): NormalizedMatchRow {
  const roomId = typeof rec.roomId === 'string' && rec.roomId ? rec.roomId : `room-${index}`;
  const gameMode = sanitizeGameMode(rec.gameMode);
  const won =
    typeof rec.won === 'boolean'
      ? rec.won
      : rec.winnerUserId !== undefined
        ? rec.winnerUserId === userId
        : false;

  const rawCoins =
    typeof rec.coinsEarned === 'number'
      ? rec.coinsEarned
      : typeof rec.rewardCoins === 'number'
        ? rec.rewardCoins
        : won
          ? REWARD_COINS.onlineWin
          : REWARD_COINS.onlinePlay;

  const rankDelta = inferRankDelta(rec, won, rawCoins);

  const rawTs =
    typeof rec.playedAt === 'number'
      ? rec.playedAt
      : typeof rec.endedAt === 'number'
        ? rec.endedAt
        : 0;
  const timestampMs = rawTs > 0 && rawTs < 1e11 ? rawTs * 1000 : rawTs;

  const key = typeof rec.id === 'string' && rec.id ? rec.id : `${roomId}-${timestampMs || index}`;

  return {
    key,
    roomId,
    gameMode,
    won,
    coinsDelta: Math.max(0, Math.round(rawCoins)),
    rankDelta: Math.round(rankDelta),
    timestampMs,
  };
}

function computeRoadmapProgress(rp: number): {
  currentTier: RankTierDef;
  currentIndex: number;
  nextTier: RankTierDef | null;
  rpNeeded: number;
  trackFillPct: number;
  tierSpanPct: number;
} {
  const safeRp = Math.max(0, rp);
  const currentTier = getRankTier(safeRp);
  const currentIndex = Math.max(
    0,
    RANK_TIERS.findIndex((tier) => tier.id === currentTier.id),
  );
  const nextTier = currentIndex < RANK_TIERS.length - 1 ? RANK_TIERS[currentIndex + 1] : null;

  if (!nextTier) {
    return {
      currentTier,
      currentIndex,
      nextTier: null,
      rpNeeded: 0,
      trackFillPct: 100,
      tierSpanPct: 100,
    };
  }

  const span = Math.max(1, nextTier.minRp - currentTier.minRp);
  const withinSegment = Math.max(0, Math.min(1, (safeRp - currentTier.minRp) / span));
  const totalSegments = Math.max(1, RANK_TIERS.length - 1);
  const trackFillPct = Math.max(
    0,
    Math.min(100, ((currentIndex + withinSegment) / totalSegments) * 100),
  );

  return {
    currentTier,
    currentIndex,
    nextTier,
    rpNeeded: Math.max(0, nextTier.minRp - safeRp),
    trackFillPct,
    tierSpanPct: Math.round(withinSegment * 100),
  };
}

function formatMatchTimestamp(tsMs: number, lang: Lang): { relative: string; exact: string } {
  if (!tsMs || !Number.isFinite(tsMs) || tsMs <= 0) {
    return {
      relative: lang === 'zh' ? '近期记录' : 'Recent',
      exact: '--',
    };
  }

  const d = new Date(tsMs);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const exact = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 60) {
    return { relative: lang === 'zh' ? '刚刚' : 'Just now', exact };
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return {
      relative: lang === 'zh' ? `${diffMin} 分钟前` : `${diffMin}m ago`,
      exact,
    };
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return {
      relative: lang === 'zh' ? `${diffHr} 小时前` : `${diffHr}h ago`,
      exact,
    };
  }
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) {
    return {
      relative: lang === 'zh' ? `${diffDay} 天前` : `${diffDay}d ago`,
      exact,
    };
  }
  return { relative: exact, exact };
}

export function CareerModal(props: CareerModalProps): JSX.Element {
  const { open, lang, user, onClose } = props;
  const L = t(lang);

  const [matches, setMatches] = useState<NormalizedMatchRow[]>([]);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [fetchErr, setFetchErr] = useState('');

  const loadMatches = useCallback(() => {
    let cancelled = false;
    setLoadingMatches(true);
    setFetchErr('');

    api
      .getRecentMatches()
      .then((res) => {
        if (cancelled) return;
        const rawList = Array.isArray(res?.matches) ? (res.matches as FlexibleMatchRecord[]) : [];
        const normalized = rawList.map((item, idx) => normalizeMatchRow(item, idx, user.id));
        setMatches(normalized);
      })
      .catch((err) => {
        if (!cancelled) {
          setFetchErr(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingMatches(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user.id]);

  useEffect(() => {
    if (!open) return;
    return loadMatches();
  }, [open, loadMatches, user.gamesPlayed]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const roadmap = useMemo(() => computeRoadmapProgress(user.rankPoints), [user.rankPoints]);

  const kpis = useMemo(() => {
    const gamesPlayed = Math.max(0, user.gamesPlayed);
    const wins = Math.max(0, Math.min(gamesPlayed || user.wins, user.wins));
    const overtimeNights = Math.max(0, gamesPlayed - wins);

    const winRatePct = gamesPlayed > 0 ? ((wins / gamesPlayed) * 100).toFixed(1) : '0.0';

    // P0 Work-Phone Survival Rate (models survival across 7-app P0 roulette checks + match escapes)
    const estimatedChecks = gamesPlayed * 2 + wins;
    const survivedChecks = Math.max(0, estimatedChecks - overtimeNights);
    const survivalRatePct =
      estimatedChecks > 0 ? ((survivedChecks / estimatedChecks) * 100).toFixed(1) : '85.7';

    const invSet = new Set(user.inventory);
    const unlockedChars = CHARACTERS.filter((c) => c.isDefault || invSet.has(c.id)).length;
    const unlockedOutfits = OUTFITS.filter((o) => o.isDefault || invSet.has(o.id)).length;
    const totalUnlocked = unlockedChars + unlockedOutfits;
    const totalCatalog = CHARACTERS.length + OUTFITS.length; // 8 + 40 = 48
    const collectionPct = Math.round((totalUnlocked / Math.max(1, totalCatalog)) * 100);

    return {
      gamesPlayed,
      wins,
      overtimeNights,
      winRatePct,
      survivalRatePct,
      unlockedChars,
      unlockedOutfits,
      totalUnlocked,
      totalCatalog,
      collectionPct,
    };
  }, [user.gamesPlayed, user.wins, user.inventory]);

  if (!open) {
    return <></>;
  }

  const equippedChar = getCharacter(user.equippedCharId);
  const equippedOutfit = getOutfit(user.equippedOutfitId);
  const currentGrade = CORPORATE_GRADE_META[roadmap.currentTier.id] ?? CORPORATE_GRADE_META.intern;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 780,
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          background: '#0e1422',
          border: '1px solid var(--border)',
          borderRadius: 18,
          overflow: 'hidden',
          boxShadow: '0 28px 68px rgba(0, 0, 0, 0.78)',
        }}
      >
        {/* Modal Header */}
        <div
          className="modal-header"
          style={{
            padding: '16px 20px 14px',
            marginBottom: 0,
            borderBottom: '1px solid var(--border)',
            background:
              'linear-gradient(90deg, rgba(56, 189, 248, 0.08) 0%, rgba(15, 21, 35, 0.4) 60%, rgba(245, 158, 11, 0.08) 100%)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: equippedChar.skinTone,
                border: `2.5px solid ${roadmap.currentTier.color}`,
                boxShadow: `0 0 16px ${roadmap.currentTier.color}44`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 21,
              }}
            >
              {roadmap.currentTier.icon}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 19, letterSpacing: 0.3 }}>
                  {lang === 'zh' ? '个人战绩与收集进度' : 'Corporate Career & Overtime Dossier'}
                </h2>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: 'rgba(56, 189, 248, 0.14)',
                    border: '1px solid rgba(56, 189, 248, 0.35)',
                    color: '#bae6fd',
                  }}
                >
                  {user.region || 'GLOBAL'}
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
                <strong style={{ color: 'var(--text)' }}>{user.username}</strong>
                {' · '}
                {equippedChar.name[lang]} ({equippedChar.role[lang]})
                {' · '}
                <span style={{ color: equippedOutfit.accentColor }}>{equippedOutfit.name[lang]}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Body */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '16px 20px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          {/* 1. Corporate Promotion Roadmap */}
          <section
            style={{
              background: 'rgba(255, 255, 255, 0.025)',
              border: '1px solid rgba(148, 163, 184, 0.2)',
              borderRadius: 14,
              padding: '14px 16px 16px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
                marginBottom: 14,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '4px 11px',
                    borderRadius: 999,
                    fontSize: 13,
                    fontWeight: 800,
                    color: '#fff',
                    background: `${roadmap.currentTier.color}26`,
                    border: `1px solid ${roadmap.currentTier.color}`,
                  }}
                >
                  <span>{roadmap.currentTier.icon}</span>
                  <span>
                    {currentGrade.code} · {roadmap.currentTier.name[lang]}
                  </span>
                </span>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                  {lang === 'zh' ? currentGrade.subZh : currentGrade.subEn}
                </span>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 16, fontWeight: 800, color: roadmap.currentTier.color }}>
                  {user.rankPoints.toLocaleString()} {L.rp}
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 1 }}>
                  {roadmap.nextTier
                    ? lang === 'zh'
                      ? `距晋升【${roadmap.nextTier.name.zh}】还差 ${roadmap.rpNeeded} 积分 (${roadmap.tierSpanPct}%)`
                      : `${roadmap.rpNeeded} RP to ${roadmap.nextTier.name.en} (${roadmap.tierSpanPct}%)`
                    : lang === 'zh'
                      ? '已登顶最高段位 · 下班之神'
                      : 'Max Corporate Tier Reached · CTO / Partner'}
                </div>
              </div>
            </div>

            {/* 6-Tier Visual Progression Bar */}
            <div style={{ position: 'relative', padding: '4px 6px 0' }}>
              {/* Background Track */}
              <div
                style={{
                  position: 'relative',
                  height: 8,
                  borderRadius: 999,
                  background: 'rgba(15, 23, 42, 0.92)',
                  border: '1px solid rgba(148, 163, 184, 0.2)',
                  overflow: 'hidden',
                  margin: '0 24px',
                }}
              >
                <div
                  style={{
                    width: `${roadmap.trackFillPct}%`,
                    height: '100%',
                    borderRadius: 999,
                    background: `linear-gradient(90deg, #38bdf8 0%, ${roadmap.currentTier.color} 100%)`,
                    boxShadow: `0 0 12px ${roadmap.currentTier.color}`,
                    transition: 'width 0.35s ease',
                  }}
                />
              </div>

              {/* 6 Tier Milestone Nodes */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${RANK_TIERS.length}, minmax(0, 1fr))`,
                  gap: 4,
                  marginTop: -17,
                }}
              >
                {RANK_TIERS.map((tier, idx) => {
                  const unlocked = user.rankPoints >= tier.minRp;
                  const isCurrent = tier.id === roadmap.currentTier.id;
                  const meta = CORPORATE_GRADE_META[tier.id];
                  return (
                    <div
                      key={tier.id}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        textAlign: 'center',
                        opacity: unlocked ? 1 : 0.52,
                      }}
                    >
                      <div
                        style={{
                          width: isCurrent ? 30 : 26,
                          height: isCurrent ? 30 : 26,
                          borderRadius: '50%',
                          background: unlocked ? '#131c2e' : '#0b101b',
                          border: `2px solid ${unlocked ? tier.color : 'rgba(148, 163, 184, 0.35)'}`,
                          boxShadow: isCurrent ? `0 0 14px ${tier.color}` : 'none',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: isCurrent ? 15 : 13,
                          zIndex: 2,
                        }}
                      >
                        {tier.icon}
                      </div>
                      <div
                        style={{
                          marginTop: 5,
                          fontSize: 11,
                          fontWeight: isCurrent ? 800 : 600,
                          color: isCurrent ? tier.color : unlocked ? 'var(--text)' : 'var(--muted)',
                          lineHeight: 1.2,
                        }}
                      >
                        {tier.name[lang]}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 1 }}>
                        {meta ? `${meta.code} · ` : ''}
                        {idx === 0 ? '0+' : tier.minRp}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 2. Executive KPI Summary Cards */}
          <section>
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: 'var(--muted)',
                textTransform: 'uppercase',
                letterSpacing: 0.7,
                marginBottom: 8,
              }}
            >
              {lang === 'zh' ? '核心对局数据' : 'Executive KPI Summary'}
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))',
                gap: 10,
              }}
            >
              {/* Total Matches */}
              <div
                style={{
                  background: 'rgba(255, 255, 255, 0.03)',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: '12px 14px',
                }}
              >
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  📋 {lang === 'zh' ? '累计出勤局数' : 'Total Matches'}
                </div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>
                  {kpis.gamesPlayed.toLocaleString()}
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  {lang === 'zh'
                    ? `其中 ${kpis.overtimeNights} 次留下加班`
                    : `${kpis.overtimeNights} all-nighter shifts logged`}
                </div>
              </div>

              {/* Escaped On Time / Wins */}
              <div
                style={{
                  background: 'rgba(34, 197, 94, 0.06)',
                  border: '1px solid rgba(34, 197, 94, 0.28)',
                  borderRadius: 12,
                  padding: '12px 14px',
                }}
              >
                <div style={{ fontSize: 12, color: '#86efac' }}>
                  🏃 {lang === 'zh' ? '安全下班（胜场）' : 'Escaped On Time'}
                </div>
                <div style={{ fontSize: 22, fontWeight: 800, color: '#4ade80', marginTop: 4 }}>
                  {kpis.wins.toLocaleString()}
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  {lang === 'zh' ? '成功把锅甩给同桌同事' : 'Clean clock-outs without laptop'}
                </div>
              </div>

              {/* Win Rate % */}
              <div
                style={{
                  background: 'rgba(56, 189, 248, 0.06)',
                  border: '1px solid rgba(56, 189, 248, 0.28)',
                  borderRadius: 12,
                  padding: '12px 14px',
                }}
              >
                <div style={{ fontSize: 12, color: '#7dd3fc' }}>
                  📈 {lang === 'zh' ? '安全下班率' : 'Win Rate %'}
                </div>
                <div style={{ fontSize: 22, fontWeight: 800, color: '#38bdf8', marginTop: 4 }}>
                  {kpis.winRatePct}%
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  {lang === 'zh'
                    ? `${kpis.wins} 胜 / ${kpis.overtimeNights} 加班 (4人局基准 25%)`
                    : `${kpis.wins}W / ${kpis.overtimeNights}OT (4P baseline 25%)`}
                </div>
              </div>

              {/* Overtime Survival Rate */}
              <div
                style={{
                  background: 'rgba(168, 85, 247, 0.07)',
                  border: '1px solid rgba(168, 85, 247, 0.3)',
                  borderRadius: 12,
                  padding: '12px 14px',
                }}
              >
                <div style={{ fontSize: 12, color: '#d8b4fe' }}>
                  📱 {lang === 'zh' ? '红点存活率' : 'Overtime Survival Rate'}
                </div>
                <div style={{ fontSize: 22, fontWeight: 800, color: '#c084fc', marginTop: 4 }}>
                  {kpis.survivalRatePct}%
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  {kpis.gamesPlayed > 0
                    ? lang === 'zh'
                      ? '点开未读消息没中招的比例'
                      : '7-App P0 roulette survival rate'
                    : lang === 'zh'
                      ? '还没开过局 · 7 个红点里 6 个安全'
                      : 'Base 6/7 work-phone safe odds'}
                </div>
              </div>

              {/* Coins */}
              <div
                style={{
                  background: 'rgba(245, 158, 11, 0.07)',
                  border: '1px solid rgba(245, 158, 11, 0.32)',
                  borderRadius: 12,
                  padding: '12px 14px',
                }}
              >
                <div style={{ fontSize: 12, color: '#fde68a' }}>
                  🪙 {lang === 'zh' ? '加班费余额' : 'Overtime Pay'}
                </div>
                <div style={{ fontSize: 22, fontWeight: 800, color: '#fbbf24', marginTop: 4 }}>
                  {user.coins.toLocaleString()}
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  {lang === 'zh' ? '可以去「角色与装扮」解锁新装扮' : 'Spend in Shop on avatars & outfits'}
                </div>
              </div>

              {/* Collection Progress */}
              <div
                style={{
                  background: 'rgba(255, 255, 255, 0.03)',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: '12px 14px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: 12,
                    color: 'var(--muted)',
                  }}
                >
                  <span>👔 {lang === 'zh' ? '收集进度' : 'Collection Progress'}</span>
                  <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                    {kpis.collectionPct}%
                  </span>
                </div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>
                  {kpis.totalUnlocked}{' '}
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>
                    / {kpis.totalCatalog}
                  </span>
                </div>
                <div
                  style={{
                    height: 5,
                    borderRadius: 999,
                    background: 'rgba(148, 163, 184, 0.16)',
                    overflow: 'hidden',
                    marginTop: 5,
                  }}
                >
                  <div
                    style={{
                      width: `${kpis.collectionPct}%`,
                      height: '100%',
                      background: 'var(--accent)',
                      borderRadius: 999,
                    }}
                  />
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                  {lang === 'zh'
                    ? `角色 ${kpis.unlockedChars}/${CHARACTERS.length} · 装扮 ${kpis.unlockedOutfits}/${OUTFITS.length}`
                    : `${kpis.unlockedChars}/${CHARACTERS.length} Chars · ${kpis.unlockedOutfits}/${OUTFITS.length} Outfits`}
                </div>
              </div>
            </div>
          </section>

          {/* 3. Recent Overtime Logs */}
          <section>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 8,
                gap: 8,
              }}
            >
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  color: 'var(--muted)',
                  textTransform: 'uppercase',
                  letterSpacing: 0.7,
                }}
              >
                {lang === 'zh' ? '近期对局记录' : 'Recent Overtime Logs'}
              </div>

              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => loadMatches()}
                disabled={loadingMatches}
                style={{ padding: '4px 10px', fontSize: 11 }}
              >
                {loadingMatches
                  ? lang === 'zh'
                    ? '同步中...'
                    : 'Syncing...'
                  : lang === 'zh'
                    ? '↻ 刷新记录'
                    : '↻ Refresh'}
              </button>
            </div>

            {fetchErr && (
              <div className="err-banner" style={{ marginBottom: 10 }}>
                {fetchErr}
              </div>
            )}

            {loadingMatches && matches.length === 0 ? (
              <div
                style={{
                  padding: '34px 16px',
                  textAlign: 'center',
                  color: 'var(--muted)',
                  fontSize: 13,
                  background: 'rgba(255, 255, 255, 0.02)',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                }}
              >
                {lang === 'zh'
                  ? '正在调取行政部凌晨门禁打卡记录...'
                  : 'Pulling 1:30 AM badge-swipe logs from HR...'}
              </div>
            ) : matches.length === 0 ? (
              <div
                style={{
                  padding: '28px 20px',
                  textAlign: 'center',
                  background:
                    'radial-gradient(circle at 50% 0%, rgba(56, 189, 248, 0.09), rgba(15, 20, 32, 0.75) 75%)',
                  border: '1px dashed rgba(148, 163, 184, 0.28)',
                  borderRadius: 14,
                }}
              >
                <div style={{ fontSize: 30, marginBottom: 6 }}>☕💻🌙</div>
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
                  {lang === 'zh'
                    ? '考勤表干干净净 —— 暂无近期牌局记录'
                    : 'Spotless Timesheet — No Overtime Battles Logged Yet'}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--muted)',
                    marginTop: 5,
                    maxWidth: 460,
                    marginInline: 'auto',
                    lineHeight: 1.5,
                  }}
                >
                  {lang === 'zh'
                    ? '牌桌已经摆好，去赢下第一局，赚点加班费和积分吧。'
                    : 'The 1:30 AM conference room coffee is still lukewarm. Jump into a match, bluff your PRDs, and escape before P0 strikes!'}
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {matches.map((m) => {
                  const modeStyle = MODE_BADGE_STYLE[m.gameMode];
                  const timeInfo = formatMatchTimestamp(m.timestampMs, lang);
                  const rpPositive = m.rankDelta >= 0;

                  return (
                    <div
                      key={m.key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 10,
                        padding: '10px 14px',
                        borderRadius: 12,
                        background: m.won
                          ? 'rgba(34, 197, 94, 0.05)'
                          : 'rgba(239, 68, 68, 0.05)',
                        border: `1px solid ${
                          m.won ? 'rgba(34, 197, 94, 0.22)' : 'rgba(239, 68, 68, 0.22)'
                        }`,
                      }}
                    >
                      {/* Left: Mode Badge + Victory/Overtime Status Badge */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '3px 9px',
                            borderRadius: 8,
                            fontSize: 12,
                            fontWeight: 700,
                            color: modeStyle.color,
                            background: modeStyle.bg,
                            border: `1px solid ${modeStyle.border}`,
                          }}
                        >
                          <span>{modeStyle.icon}</span>
                          <span>{lang === 'zh' ? modeStyle.zh : modeStyle.en}</span>
                        </span>

                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '3px 10px',
                            borderRadius: 999,
                            fontSize: 12,
                            fontWeight: 800,
                            color: m.won ? '#86efac' : '#fca5a5',
                            background: m.won
                              ? 'rgba(34, 197, 94, 0.16)'
                              : 'rgba(239, 68, 68, 0.18)',
                            border: `1px solid ${
                              m.won ? 'rgba(34, 197, 94, 0.4)' : 'rgba(239, 68, 68, 0.4)'
                            }`,
                          }}
                        >
                          {m.won
                            ? lang === 'zh'
                              ? '✅ 安全下班'
                              : '✅ Victory · Escaped'
                            : lang === 'zh'
                              ? '💻 通宵加班'
                              : '💻 Overtime'}
                        </span>
                      </div>

                      {/* Right: Coins & RP Delta + Relative/Formatted Timestamp */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          marginLeft: 'auto',
                        }}
                      >
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 700,
                            color: '#fde68a',
                          }}
                        >
                          🪙 +{m.coinsDelta}
                        </span>

                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 800,
                            minWidth: 58,
                            textAlign: 'right',
                            color: rpPositive ? '#4ade80' : '#f87171',
                          }}
                        >
                          {rpPositive ? `+${m.rankDelta}` : m.rankDelta} {L.rp}
                        </span>

                        <span
                          title={timeInfo.exact}
                          style={{
                            fontSize: 11,
                            color: 'var(--muted)',
                            minWidth: 74,
                            textAlign: 'right',
                          }}
                        >
                          {timeInfo.relative}
                          {timeInfo.exact !== '--' && timeInfo.relative !== timeInfo.exact
                            ? ` · ${timeInfo.exact}`
                            : ''}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

export default CareerModal;
