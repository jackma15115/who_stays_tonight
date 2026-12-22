import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CHARACTERS,
  OUTFITS,
  getOutfitsForCharacter,
  type CosmeticSeriesKey,
  type Gender,
} from '@shared/catalog.ts';
import type { Lang } from '@shared/constants.ts';
import { t } from '@shared/i18n.ts';
import type { UserProfile } from '@shared/protocol.ts';
import { AvatarPreview3D } from './AvatarPreview3D.tsx';

export interface ShopModalProps {
  lang: Lang;
  user: UserProfile;
  onBuy: (itemId: string) => Promise<void>;
  onEquip: (charId: string, outfitId: string) => Promise<void>;
  onClose: () => void;
}

type GenderFilter = 'all' | Gender;

const TOTAL_CATALOG_ITEMS = CHARACTERS.length + OUTFITS.length;

/** What the server answers when a purchase is refused, in Chinese. */
const SHOP_ERRORS_ZH: Record<string, string> = {
  'Not enough overtime pay': '加班费不够',
  'Already owned': '已经拥有了',
  'Unlock the character first': '需先解锁该角色',
};

const SERIES_RARITY_STYLE: Record<
  CosmeticSeriesKey,
  {
    badge: { zh: string; en: string };
    icon: string;
    color: string;
    bg: string;
    border: string;
    glow: string;
  }
> = {
  classic: {
    badge: { zh: '基础 · 经典常服', en: 'COMMON · CLASSIC' },
    icon: '🧥',
    color: '#d6cec0',
    bg: 'rgba(214, 199, 173, 0.14)',
    border: 'rgba(214, 199, 173, 0.34)',
    glow: 'none',
  },
  neon: {
    badge: { zh: '稀有 · 霓虹夜行', en: 'RARE · NEON RAIN' },
    icon: '⚡',
    color: '#22d3ee',
    bg: 'rgba(34, 211, 238, 0.15)',
    border: 'rgba(34, 211, 238, 0.48)',
    glow: '0 0 18px rgba(34, 211, 238, 0.22)',
  },
  velvet: {
    badge: { zh: '史诗 · 港风暗夜', en: 'EPIC · 90S VELVET' },
    icon: '🥃',
    color: '#f59e0b',
    bg: 'rgba(245, 158, 11, 0.16)',
    border: 'rgba(245, 158, 11, 0.50)',
    glow: '0 0 18px rgba(245, 158, 11, 0.22)',
  },
  gala: {
    badge: { zh: '史诗 · 黑金晚宴', en: 'EPIC · OBSIDIAN GALA' },
    icon: '✦',
    color: '#fde047',
    bg: 'rgba(250, 204, 21, 0.16)',
    border: 'rgba(250, 204, 21, 0.54)',
    glow: '0 0 20px rgba(250, 204, 21, 0.24)',
  },
  crimson: {
    badge: { zh: '传说 · 绯红庄家', en: 'LEGEND · CRIMSON HOUSE' },
    icon: '♛',
    color: '#f87171',
    bg: 'rgba(239, 68, 68, 0.20)',
    border: 'rgba(248, 113, 113, 0.65)',
    glow: '0 0 24px rgba(239, 68, 68, 0.32)',
  },
};

export const ShopModal: React.FC<ShopModalProps> = ({ lang, user, onBuy, onEquip, onClose }) => {
  const L = t(lang);
  const [genderFilter, setGenderFilter] = useState<GenderFilter>('all');
  const [selectedCharId, setSelectedCharId] = useState(user.equippedCharId);
  const [previewOutfitId, setPreviewOutfitId] = useState<string | null>(user.equippedOutfitId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const flashFeedback = (msg: string) => {
    setFeedback(msg);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
      feedbackTimerRef.current = null;
    }, 2600);
  };

  const filteredCharacters = useMemo(() => {
    if (genderFilter === 'all') return CHARACTERS;
    return CHARACTERS.filter((c) => c.gender === genderFilter);
  }, [genderFilter]);

  const charDef =
    filteredCharacters.find((c) => c.id === selectedCharId) ??
    CHARACTERS.find((c) => c.id === selectedCharId) ??
    filteredCharacters[0] ??
    CHARACTERS[0];

  const charOwned = user.inventory.includes(charDef.id);
  const outfits = getOutfitsForCharacter(charDef.id);
  const activePreviewOutfit =
    outfits.find((o) => o.id === previewOutfitId) ??
    outfits.find((o) => o.id === user.equippedOutfitId) ??
    outfits[0];

  const ownedOutfitsCount = outfits.filter((o) => user.inventory.includes(o.id)).length;
  const collectionPct = Math.min(
    100,
    Math.round((user.inventory.length / TOTAL_CATALOG_ITEMS) * 100),
  );

  const handleSelectCharacter = (cid: string) => {
    setSelectedCharId(cid);
    setErr('');
    const charOutfits = getOutfitsForCharacter(cid);
    if (cid === user.equippedCharId) {
      setPreviewOutfitId(user.equippedOutfitId);
    } else {
      const firstOwned = charOutfits.find((o) => user.inventory.includes(o.id));
      setPreviewOutfitId((firstOwned ?? charOutfits[0])?.id ?? null);
    }
  };

  const handleFilterChange = (next: GenderFilter) => {
    setGenderFilter(next);
    const pool = next === 'all' ? CHARACTERS : CHARACTERS.filter((c) => c.gender === next);
    if (pool.length > 0 && !pool.some((c) => c.id === selectedCharId)) {
      handleSelectCharacter(pool[0].id);
    }
  };

  const handleAction = async (fn: () => Promise<void>, successMsg?: string) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
      if (successMsg) flashFeedback(successMsg);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setErr(lang === 'zh' ? (SHOP_ERRORS_ZH[message] ?? message) : message);
    } finally {
      setBusy(false);
    }
  };

  const activeSeriesMeta = SERIES_RARITY_STYLE[activePreviewOutfit.seriesKey];
  const isPreviewEquipped =
    user.equippedCharId === charDef.id && user.equippedOutfitId === activePreviewOutfit.id;

  const filterLabels: Record<GenderFilter, string> = {
    all: lang === 'zh' ? `全部 (${CHARACTERS.length})` : `All (${CHARACTERS.length})`,
    male:
      lang === 'zh'
        ? `♂ 男 (${CHARACTERS.filter((c) => c.gender === 'male').length})`
        : `♂ Male (${CHARACTERS.filter((c) => c.gender === 'male').length})`,
    female:
      lang === 'zh'
        ? `♀ 女 (${CHARACTERS.filter((c) => c.gender === 'female').length})`
        : `♀ Female (${CHARACTERS.filter((c) => c.gender === 'female').length})`,
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card shop-modal shop-noir-modal"
        style={{ maxWidth: 1180 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="modal-header shop-noir-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 21, letterSpacing: 0.6, color: '#faf5e8' }}>
              {L.shop}
            </h2>

            <span className="pill-coins" style={{ borderRadius: 4, padding: '4px 10px' }}>
              🪙 {user.coins} {L.coins}
            </span>

            <div className="shop-archive-meter">
              <span>
                {lang === 'zh'
                  ? `已收集 ${user.inventory.length}/${TOTAL_CATALOG_ITEMS}`
                  : `Collected ${user.inventory.length}/${TOTAL_CATALOG_ITEMS}`}
              </span>
              <span className="shop-archive-bar">
                <span style={{ width: `${collectionPct}%` }} />
              </span>
            </div>

            {feedback && (
              <span role="status" className="shop-feedback-pill">
                {feedback}
              </span>
            )}
          </div>

          <button
            type="button"
            className="btn-ghost"
            onClick={onClose}
            aria-label="Close"
            style={{ borderRadius: 4, padding: '6px 12px', fontWeight: 800 }}
          >
            ✕ {lang === 'zh' ? '关闭' : 'Close'}
          </button>
        </div>

        {err && <div className="err-banner" style={{ marginBottom: 10 }}>{err}</div>}

        <div className="shop-widescreen-body">
          {/* LEFT COLUMN: 3D Turntable + Character Personality & Signature Table Item + Equipped Skin Perk */}
          <div className="char-action-bar shop-studio-column">
            <div className="avatar-preview-frame shop-studio-turntable">
              <AvatarPreview3D
                charId={charDef.id}
                outfitId={activePreviewOutfit.id}
                width={308}
                height={318}
              />
              <div
                className="shop-studio-tag"
                style={{
                  borderColor: isPreviewEquipped ? 'rgba(74, 222, 128, 0.55)' : activeSeriesMeta.border,
                  color: isPreviewEquipped ? '#86efac' : activeSeriesMeta.color,
                }}
              >
                {isPreviewEquipped
                  ? `✓ ${L.equipped}`
                  : `${activeSeriesMeta.icon} ${activePreviewOutfit.seriesLabel[lang]}`}
              </div>
            </div>

            <div className="shop-dossier-card">
              <div className="shop-dossier-top">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 19, color: '#faf5e8' }}>
                      {charDef.name[lang]}
                    </strong>
                    <span className="shop-role-tag">{charDef.role[lang]}</span>
                  </div>
                  <span style={{ fontSize: 11.5, color: '#fbbf24', fontWeight: 700 }}>
                    {charDef.traitLabel[lang]} ·{' '}
                    {lang === 'zh'
                      ? `随身物品：${charDef.propLabel.zh}`
                      : `Table Prop: ${charDef.propLabel.en}`}
                  </span>
                </div>

                <div style={{ flexShrink: 0 }}>
                  {!charOwned ? (
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      style={{ borderRadius: 4 }}
                      disabled={busy || user.coins < charDef.price}
                      onClick={() =>
                        handleAction(
                          () => onBuy(charDef.id),
                          lang === 'zh'
                            ? `✓ 已解锁角色：${charDef.name.zh}`
                            : `✓ Unlocked: ${charDef.name.en}`,
                        )
                      }
                    >
                      {L.buy} · 🪙 {charDef.price}
                    </button>
                  ) : (
                    <span className="tag-owned shop-owned-seal">
                      ✓ {charDef.isDefault ? L.defaultGift : L.owned}
                    </span>
                  )}
                </div>
              </div>

              <div className="shop-dossier-bio">{charDef.bio[lang]}</div>

              <div
                className="shop-active-outfit-spec"
                style={{
                  borderColor: activeSeriesMeta.border,
                  background: activeSeriesMeta.bg,
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                  <strong style={{ fontSize: 12.5, color: '#faf5e8' }}>
                    {activeSeriesMeta.icon} {activePreviewOutfit.name[lang]}
                  </strong>
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 900,
                      color: activeSeriesMeta.color,
                    }}
                  >
                    {activeSeriesMeta.badge[lang]}
                  </span>
                </div>
                <span style={{ fontSize: 11.5, color: activeSeriesMeta.color, fontWeight: 800 }}>
                  ✦ {activePreviewOutfit.perkLabel[lang]}
                </span>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: 8 Distinct Characters + 5 Collectible Skin Series With Live Perks */}
          <div className="shop-catalog-column">
            <div className="shop-panel-bar">
              <div className="shop-section-title" style={{ margin: 0, color: '#e2c792' }}>
                {L.characters}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {(['all', 'male', 'female'] as GenderFilter[]).map((f) => {
                  const active = genderFilter === f;
                  return (
                    <button
                      key={f}
                      type="button"
                      className="btn-sm"
                      onClick={() => handleFilterChange(f)}
                      style={{
                        borderRadius: 3,
                        padding: '4px 11px',
                        fontSize: 11.5,
                        fontWeight: 800,
                        background: active
                          ? 'rgba(212, 163, 89, 0.24)'
                          : 'rgba(255, 255, 255, 0.04)',
                        border: active
                          ? '1px solid #d4a359'
                          : '1px solid rgba(214, 199, 173, 0.2)',
                        color: active ? '#fef3c7' : '#a8a29e',
                      }}
                    >
                      {filterLabels[f]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="char-grid shop-char-blade-grid">
              {filteredCharacters.map((c) => {
                const owned = user.inventory.includes(c.id);
                const active = charDef.id === c.id;
                const equipped = user.equippedCharId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`char-tile shop-char-blade ${active ? 'active' : ''} ${owned ? 'owned' : ''}`}
                    onClick={() => handleSelectCharacter(c.id)}
                  >
                    <div
                      className="char-swatch shop-char-mugshot"
                      style={{
                        borderColor: active
                          ? '#f59e0b'
                          : equipped
                            ? 'rgba(74, 222, 128, 0.6)'
                            : 'rgba(212, 163, 89, 0.32)',
                      }}
                    >
                      <img
                        src={`/textures/portraits/${c.id.replace('char_', '')}.jpg`}
                        alt={c.name[lang]}
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      />
                    </div>
                    <div className="shop-char-blade-meta">
                      <div className="char-name">{c.name[lang]}</div>
                      <div className="char-role">{c.role[lang]}</div>
                      <div
                        className="char-badge"
                        style={{
                          color: equipped ? '#4ade80' : owned ? '#e2c792' : '#fbbf24',
                        }}
                      >
                        {equipped ? `✓ ${L.equipped}` : owned ? c.propLabel[lang] : `🪙 ${c.price}`}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="shop-panel-bar" style={{ marginTop: 6 }}>
              <div className="shop-section-title" style={{ margin: 0, color: '#e2c792' }}>
                {charDef.name[lang]} · {L.outfits}
              </div>
              <span className="shop-outfit-count-tag">
                {ownedOutfitsCount} / {outfits.length} {L.owned}
              </span>
            </div>

            <div className="outfit-grid shop-outfit-rack">
              {outfits.map((o) => {
                const owned = user.inventory.includes(o.id);
                const equipped = user.equippedCharId === charDef.id && user.equippedOutfitId === o.id;
                const isPreviewed = activePreviewOutfit.id === o.id;
                const sMeta = SERIES_RARITY_STYLE[o.seriesKey];
                const canAfford = user.coins >= o.price;

                return (
                  <div
                    key={o.id}
                    className={`outfit-card shop-outfit-blade ${equipped ? 'equipped' : ''} ${
                      isPreviewed ? 'is-previewed' : ''
                    }`}
                    onMouseEnter={() => setPreviewOutfitId(o.id)}
                    onClick={() => setPreviewOutfitId(o.id)}
                    style={{
                      borderColor: equipped
                        ? '#22c55e'
                        : isPreviewed
                          ? sMeta.color
                          : sMeta.border,
                      boxShadow: equipped
                        ? '0 0 18px rgba(34, 197, 94, 0.24)'
                        : isPreviewed
                          ? sMeta.glow
                          : undefined,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 900,
                          padding: '2px 6px',
                          borderRadius: 3,
                          color: sMeta.color,
                          background: sMeta.bg,
                          border: `1px solid ${sMeta.border}`,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {sMeta.icon} {o.seriesLabel[lang]}
                      </span>
                    </div>

                    {/* Vivid Trail & Garment Color Bar */}
                    <div
                      style={{
                        height: 8,
                        borderRadius: 999,
                        background: `linear-gradient(90deg, ${o.topColor} 0%, ${o.accentColor} 55%, ${o.trailColor} 100%)`,
                        boxShadow: o.seriesKey !== 'classic' ? `0 0 10px ${o.trailColor}88` : 'none',
                      }}
                    />

                    <div className="outfit-name shop-outfit-title">
                      {o.name[lang]}
                    </div>

                    <div
                      style={{
                        fontSize: 10.5,
                        lineHeight: 1.35,
                        color: o.seriesKey === 'classic' ? '#9ca3af' : sMeta.color,
                        fontWeight: 700,
                        minHeight: 28,
                      }}
                    >
                      {o.perkLabel[lang]}
                    </div>

                    {equipped ? (
                      <button
                        type="button"
                        className="btn-ghost btn-sm shop-outfit-cta"
                        disabled
                        style={{
                          color: '#4ade80',
                          borderColor: 'rgba(34, 197, 94, 0.5)',
                          background: 'rgba(34, 197, 94, 0.12)',
                          opacity: 0.98,
                        }}
                      >
                        ✓ {L.equipped}
                      </button>
                    ) : owned ? (
                      <button
                        type="button"
                        className="btn-secondary btn-sm shop-outfit-cta"
                        disabled={busy}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleAction(
                            () => onEquip(charDef.id, o.id),
                            lang === 'zh'
                              ? `✓ 已换上：${o.name.zh}`
                              : `✓ Equipped: ${o.name.en}`,
                          );
                        }}
                      >
                        {L.equip}
                      </button>
                    ) : !charOwned ? (
                      <button type="button" className="btn-ghost btn-sm shop-outfit-cta" disabled>
                        🔒 {L.unlockCharFirst}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn-primary btn-sm shop-outfit-cta"
                        disabled={busy || !canAfford}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleAction(
                            () => onBuy(o.id),
                            lang === 'zh'
                              ? `✓ 已解锁：${o.name.zh}`
                              : `✓ Unlocked: ${o.name.en}`,
                          );
                        }}
                      >
                        {L.buy} · 🪙 {o.price}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ShopModal;
