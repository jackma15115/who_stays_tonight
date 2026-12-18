import React, { useEffect, useState } from 'react';
import { getCharacter } from '@shared/catalog.ts';
import { getRankTier, RANK_TIERS, type Lang } from '@shared/constants.ts';
import { t } from '@shared/i18n.ts';
import { api, type LeaderboardEntryRow, type MyRankSummary } from '../api.ts';

export interface LeaderboardModalProps {
  open: boolean;
  lang: Lang;
  userRegion: string;
  onClose: () => void;
}

const REGION_OPTIONS: readonly { code: string; zh: string; en: string }[] = [
  { code: 'AS-E',  zh: '东亚 (AS-E)',    en: 'East Asia (AS-E)' },
  { code: 'AS-SE', zh: '东南亚 (AS-SE)', en: 'SE Asia (AS-SE)' },
  { code: 'AS-S',  zh: '南亚 (AS-S)',    en: 'South Asia (AS-S)' },
  { code: 'OC',    zh: '大洋洲 (OC)',    en: 'Oceania (OC)' },
  { code: 'EU-W',  zh: '西欧 (EU-W)',    en: 'West Europe (EU-W)' },
  { code: 'EU-E',  zh: '东欧 (EU-E)',    en: 'East Europe (EU-E)' },
  { code: 'NA-W',  zh: '北美西 (NA-W)',  en: 'NA West (NA-W)' },
  { code: 'NA-E',  zh: '北美东 (NA-E)',  en: 'NA East (NA-E)' },
  { code: 'SA',    zh: '南美 (SA)',      en: 'South America (SA)' },
  { code: 'ME',    zh: '中东 (ME)',      en: 'Middle East (ME)' },
  { code: 'AF',    zh: '非洲 (AF)',      en: 'Africa (AF)' },
];

function isValidRegion(code: string): boolean {
  return REGION_OPTIONS.some((r) => r.code === code);
}

function getNextTierProgress(rp: number) {
  const current = getRankTier(rp);
  const idx = RANK_TIERS.findIndex((tier) => tier.id === current.id);
  const next = idx >= 0 && idx < RANK_TIERS.length - 1 ? RANK_TIERS[idx + 1] : null;
  if (!next) {
    return { current, next: null, pct: 100, needed: 0 };
  }
  const span = Math.max(1, next.minRp - current.minRp);
  const pct = Math.max(0, Math.min(100, Math.round(((rp - current.minRp) / span) * 100)));
  return { current, next, pct, needed: Math.max(0, next.minRp - rp) };
}

function renderRankBadge(rank: number): React.ReactNode {
  if (rank === 1) return <span style={{ fontSize: 18 }} title="#1">🥇</span>;
  if (rank === 2) return <span style={{ fontSize: 18 }} title="#2">🥈</span>;
  if (rank === 3) return <span style={{ fontSize: 18 }} title="#3">🥉</span>;
  return (
    <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--muted)' }}>
      #{rank}
    </span>
  );
}

export const LeaderboardModal: React.FC<LeaderboardModalProps> = ({
  open,
  lang,
  userRegion,
  onClose,
}) => {
  const L = t(lang);
  const [scope, setScope] = useState<'global' | 'region'>('global');
  const [selectedRegion, setSelectedRegion] = useState<string>(() =>
    isValidRegion(userRegion) ? userRegion : 'AS-E',
  );
  const [entries, setEntries] = useState<LeaderboardEntryRow[]>([]);
  const [myRank, setMyRank] = useState<MyRankSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (isValidRegion(userRegion)) {
      setSelectedRegion(userRegion);
    }
  }, [userRegion]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setErr('');

    api
      .getLeaderboard(scope, scope === 'region' ? selectedRegion : undefined)
      .then(async (res) => {
        if (cancelled) return;
        const rows = Array.isArray(res.entries) ? res.entries : [];
        setEntries(rows);
        if (res.myRank) {
          setMyRank(res.myRank);
        } else {
          try {
            const prof = await api.profile();
            if (cancelled) return;
            const u = prof.user;
            const found = rows.find((r) => r.userId === u.id);
            setMyRank({
              rank: found ? found.rank : null,
              userId: u.id,
              username: u.username,
              rankPoints: u.rankPoints,
              wins: u.wins,
              gamesPlayed: u.gamesPlayed,
              region: u.region,
              equippedCharId: u.equippedCharId,
            });
          } catch {
            if (!cancelled) setMyRank(null);
          }
        }
      })
      .catch((e) => {
        if (!cancelled) setErr(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, scope, selectedRegion]);

  if (!open) return null;

  const progress = myRank ? getNextTierProgress(myRank.rankPoints) : null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 740,
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          background: '#0f1523',
          border: '1px solid var(--border)',
          borderRadius: 18,
          overflow: 'hidden',
          boxShadow: '0 26px 64px rgba(0,0,0,0.72)',
        }}
      >
        {/* Header */}
        <div
          className="modal-header"
          style={{
            padding: '16px 20px 12px',
            marginBottom: 0,
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>🏆 {L.leaderboard}</h2>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
              {scope === 'global'
                ? lang === 'zh'
                  ? '全球前 50 名准点下班之神'
                  : 'Global Top 50 Clock-Out Legends'
                : lang === 'zh'
                  ? `地区前 50 名 · ${selectedRegion}`
                  : `Regional Top 50 · ${selectedRegion}`}
            </div>
          </div>
          <button className="btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {/* Scope Toggle + Region Dropdown */}
        <div
          style={{
            padding: '12px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            borderBottom: '1px solid var(--border)',
            background: 'rgba(255,255,255,0.02)',
          }}
        >
          <div className="tab-row" style={{ marginBottom: 0, flex: '1 1 240px', maxWidth: 340 }}>
            <button
              className={scope === 'global' ? 'active' : ''}
              onClick={() => setScope('global')}
            >
              🌍 {L.globalBoard}
            </button>
            <button
              className={scope === 'region' ? 'active' : ''}
              onClick={() => setScope('region')}
            >
              📍 {L.regionBoard}
            </button>
          </div>

          {scope === 'region' && (
            <select
              value={selectedRegion}
              onChange={(e) => setSelectedRegion(e.target.value)}
              aria-label={lang === 'zh' ? '选择地区' : 'Select region'}
              style={{
                background: 'rgba(0,0,0,0.45)',
                color: 'var(--text)',
                border: '1px solid var(--accent)',
                borderRadius: 10,
                padding: '9px 12px',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {REGION_OPTIONS.map((r) => (
                <option key={r.code} value={r.code} style={{ background: '#0f1523', color: '#f1f5f9' }}>
                  {r[lang]}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* List Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '10px 20px' }}>
          {err && <div className="err-banner" style={{ marginBottom: 10 }}>{err}</div>}

          {loading ? (
            <div style={{ padding: '42px 0', textAlign: 'center', color: 'var(--muted)', fontSize: 14 }}>
              {lang === 'zh' ? '正在拉取最新段位榜...' : 'Loading rankings...'}
            </div>
          ) : entries.length === 0 ? (
            <div style={{ padding: '42px 0', textAlign: 'center', color: 'var(--muted)', fontSize: 14 }}>
              {L.noData}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {/* Column headers */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '48px 1.6fr 1.2fr 82px 96px',
                  gap: 8,
                  padding: '4px 10px',
                  fontSize: 11,
                  color: 'var(--muted)',
                  textTransform: 'uppercase',
                  letterSpacing: 0.5,
                }}
              >
                <span>#</span>
                <span>{L.username}</span>
                <span>{lang === 'zh' ? '职场段位' : 'Rank Tier'}</span>
                <span style={{ textAlign: 'right' }}>{L.rp}</span>
                <span style={{ textAlign: 'right' }}>
                  {lang === 'zh' ? '胜场 / 胜率' : 'Wins / WR'}
                </span>
              </div>

              {entries.map((row) => {
                const tier = getRankTier(row.rankPoints);
                const charDef = getCharacter(row.equippedCharId);
                const isMe = myRank && row.userId === myRank.userId;
                const winRate =
                  typeof row.gamesPlayed === 'number' && row.gamesPlayed > 0
                    ? `${Math.round((row.wins / row.gamesPlayed) * 100)}%`
                    : null;

                return (
                  <div
                    key={`${row.userId}-${row.rank}`}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '48px 1.6fr 1.2fr 82px 96px',
                      gap: 8,
                      alignItems: 'center',
                      padding: '9px 10px',
                      borderRadius: 12,
                      background: isMe
                        ? 'rgba(56, 189, 248, 0.14)'
                        : row.rank <= 3
                          ? 'rgba(245, 158, 11, 0.08)'
                          : 'rgba(255, 255, 255, 0.03)',
                      border: isMe
                        ? '1px solid var(--accent)'
                        : row.rank <= 3
                          ? '1px solid rgba(245, 158, 11, 0.3)'
                          : '1px solid var(--border)',
                    }}
                  >
                    <div style={{ textAlign: 'center' }}>{renderRankBadge(row.rank)}</div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: '50%',
                          background: charDef.skinTone,
                          border: `2px solid ${charDef.hairColor}`,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#0f172a',
                          fontWeight: 900,
                          fontSize: 12,
                          flexShrink: 0,
                        }}
                      >
                        {charDef.gender === 'male' ? '♂' : '♀'}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontWeight: 700,
                            fontSize: 13,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {row.username}
                          {isMe && (
                            <span style={{ marginLeft: 6, fontSize: 10, color: 'var(--accent)' }}>
                              ({lang === 'zh' ? '你' : 'You'})
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                          {row.region} · {charDef.name[lang]}
                        </div>
                      </div>
                    </div>

                    <div>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 11,
                          fontWeight: 700,
                          padding: '3px 8px',
                          borderRadius: 999,
                          background: `${tier.color}20`,
                          border: `1px solid ${tier.color}55`,
                          color: tier.color,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {tier.icon} {tier.name[lang]}
                      </span>
                    </div>

                    <div style={{ textAlign: 'right', fontWeight: 800, fontSize: 13, color: '#fde68a' }}>
                      {row.rankPoints}
                    </div>

                    <div style={{ textAlign: 'right', fontSize: 12, color: '#cbd5e1' }}>
                      <strong>{row.wins}</strong>
                      {winRate ? (
                        <span style={{ color: 'var(--muted)', marginLeft: 4 }}>({winRate})</span>
                      ) : (
                        <span style={{ color: 'var(--muted)', marginLeft: 3 }}>{L.wins}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Your Rank Footer Bar */}
        {myRank && progress && (
          <div
            style={{
              padding: '12px 20px',
              borderTop: '1px solid rgba(56,189,248,0.35)',
              background: 'linear-gradient(90deg, rgba(15,23,42,0.98), rgba(30,41,59,0.96))',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span
                  style={{
                    background: 'rgba(56,189,248,0.18)',
                    border: '1px solid var(--accent)',
                    color: '#bae6fd',
                    borderRadius: 8,
                    padding: '3px 9px',
                    fontSize: 12,
                    fontWeight: 800,
                  }}
                >
                  {lang === 'zh' ? '你的排名' : 'Your Rank'}:{' '}
                  {myRank.rank !== null ? `#${myRank.rank}` : '—'}
                </span>
                <strong style={{ fontSize: 14 }}>{myRank.username}</strong>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: `${progress.current.color}22`,
                    border: `1px solid ${progress.current.color}55`,
                    color: progress.current.color,
                  }}
                >
                  {progress.current.icon} {progress.current.name[lang]}
                </span>
              </div>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#fde68a' }}>
                {myRank.rankPoints} {L.rp}
                <span style={{ marginLeft: 8, fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
                  {myRank.wins} {L.wins}
                  {typeof myRank.gamesPlayed === 'number' && myRank.gamesPlayed > 0
                    ? ` · ${Math.round((myRank.wins / myRank.gamesPlayed) * 100)}%`
                    : ''}
                </span>
              </div>
            </div>

            {/* RP Progress Bar */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>
                <span>
                  {progress.current.icon} {progress.current.name[lang]} ({progress.current.minRp})
                </span>
                <span>
                  {progress.next
                    ? lang === 'zh'
                      ? `距离 ${progress.next.icon} ${progress.next.name.zh} 还差 ${progress.needed} RP`
                      : `${progress.needed} RP to ${progress.next.icon} ${progress.next.name.en}`
                    : lang === 'zh'
                      ? '已达最高职场段位！'
                      : 'Max Corporate Tier Reached!'}
                </span>
              </div>
              <div
                style={{
                  width: '100%',
                  height: 8,
                  borderRadius: 999,
                  background: 'rgba(148,163,184,0.18)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${progress.pct}%`,
                    height: '100%',
                    borderRadius: 999,
                    background: `linear-gradient(90deg, ${progress.current.color}, ${progress.next ? progress.next.color : '#f59e0b'})`,
                    transition: 'width 0.3s ease',
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
