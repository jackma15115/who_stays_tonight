import React, { useCallback, useEffect, useState } from 'react';
import { getCharacter } from '@shared/catalog.ts';
import { getRankTier, type GameMode, type Lang } from '@shared/constants.ts';
import { t } from '@shared/i18n.ts';
import type { FriendItem, RoomInviteItem } from '@shared/protocol.ts';
import { api } from '../api.ts';

export interface FriendsModalProps {
  open: boolean;
  lang: Lang;
  currentRoom?: { roomId: string; roomCode: string; gameMode: GameMode } | null;
  defaultGameMode: GameMode;
  onClose: () => void;
  onJoinRoom: (roomId: string, roomCode: string) => void;
  onCreateAndInvite: (friendId: string, friendName: string) => Promise<void>;
}

type FriendsTab = 'friends' | 'requests' | 'invites';

interface ToastState {
  kind: 'success' | 'error';
  text: string;
}

export const FriendsModal: React.FC<FriendsModalProps> = ({
  open,
  lang,
  currentRoom,
  defaultGameMode,
  onClose,
  onJoinRoom,
  onCreateAndInvite,
}) => {
  const L = t(lang);
  const [tab, setTab] = useState<FriendsTab>('friends');
  const [friends, setFriends] = useState<FriendItem[]>([]);
  const [invites, setInvites] = useState<RoomInviteItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [addUsername, setAddUsername] = useState('');
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getFriends();
      setFriends(Array.isArray(res.friends) ? res.friends : []);
      setInvites(Array.isArray(res.invites) ? res.invites : []);
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (!open) return;
    setToast(null);
    void refresh();
  }, [open, refresh]);

  if (!open) return null;

  const acceptedFriends = friends.filter((f) => f.status === 'accepted');
  const incomingRequests = friends.filter((f) => f.status === 'pending_in');
  const outgoingRequests = friends.filter((f) => f.status === 'pending_out');
  const now = Date.now();
  const activeInvites = invites.filter((inv) => !inv.expiresAt || inv.expiresAt > now);

  const handleSendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = addUsername.trim();
    if (!trimmed) return;
    setAdding(true);
    setToast(null);
    try {
      await api.sendFriendRequest(trimmed);
      setAddUsername('');
      showToast(
        'success',
        lang === 'zh' ? `已向 ${trimmed} 发送好友申请！` : `Friend request sent to ${trimmed}!`,
      );
      await refresh();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : String(err));
    } finally {
      setAdding(false);
    }
  };

  const handleRespond = async (requesterId: string, accept: boolean) => {
    setBusyId(requesterId);
    setToast(null);
    try {
      await api.respondFriendRequest(requesterId, accept);
      showToast(
        'success',
        accept
          ? lang === 'zh'
            ? '已通过好友申请！'
            : 'Friend request accepted!'
          : lang === 'zh'
            ? '已拒绝好友申请'
            : 'Friend request declined.',
      );
      await refresh();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (friendId: string) => {
    setBusyId(friendId);
    setToast(null);
    try {
      await api.removeFriend(friendId);
      showToast('success', lang === 'zh' ? '已移除好友' : 'Friend removed.');
      await refresh();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleInviteToCurrentRoom = async (friend: FriendItem) => {
    if (!currentRoom) return;
    setBusyId(friend.userId);
    setToast(null);
    try {
      await api.inviteFriend(
        friend.userId,
        currentRoom.roomId,
        currentRoom.roomCode,
        currentRoom.gameMode,
      );
      showToast('success', `${L.inviteSent} (${friend.username})`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateAndInviteClick = async (friend: FriendItem) => {
    setBusyId(friend.userId);
    setToast(null);
    try {
      await onCreateAndInvite(friend.userId, friend.username);
      showToast('success', `${L.inviteSent} (${friend.username})`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleDismissInvite = async (inviteId: string) => {
    setBusyId(inviteId);
    try {
      await api.dismissInvite(inviteId);
      setInvites((prev) => prev.filter((i) => i.id !== inviteId));
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleJoinInvite = async (inv: RoomInviteItem) => {
    void api.dismissInvite(inv.id).catch(() => {});
    onJoinRoom(inv.roomId, inv.roomCode);
    onClose();
  };

  const renderFriendAvatar = (charId: string) => {
    const c = getCharacter(charId);
    return (
      <span
        style={{
          width: 34,
          height: 34,
          borderRadius: '50%',
          background: c.skinTone,
          border: `2px solid ${c.hairColor}`,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#0f172a',
          fontWeight: 900,
          fontSize: 13,
          flexShrink: 0,
        }}
      >
        {c.gender === 'male' ? '♂' : '♀'}
      </span>
    );
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 660,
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
            <h2 style={{ margin: 0, fontSize: 20 }}>👥 {L.friends}</h2>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
              {currentRoom
                ? lang === 'zh'
                  ? `当前房间：${currentRoom.roomCode} · ${L.modes[currentRoom.gameMode].name}`
                  : `In Room: ${currentRoom.roomCode} · ${L.modes[currentRoom.gameMode].name}`
                : lang === 'zh'
                  ? `建房邀请的默认玩法：${L.modes[defaultGameMode].name}`
                  : `Lobby Quick-Invite Mode: ${L.modes[defaultGameMode].name}`}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn-ghost btn-sm" onClick={() => void refresh()} disabled={loading}>
              ↻
            </button>
            <button className="btn-ghost btn-sm" onClick={onClose} aria-label="Close">
              ✕
            </button>
          </div>
        </div>

        {/* Add Friend Bar */}
        <form
          onSubmit={handleSendRequest}
          style={{
            padding: '12px 20px',
            borderBottom: '1px solid var(--border)',
            background: 'rgba(255,255,255,0.02)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              value={addUsername}
              onChange={(e) => setAddUsername(e.target.value)}
              placeholder={L.addFriendPlaceholder}
              style={{ flex: 1, fontSize: 14, padding: '9px 12px' }}
              disabled={adding}
            />
            <button
              type="submit"
              className="btn-primary"
              disabled={adding || !addUsername.trim()}
              style={{ whiteSpace: 'nowrap' }}
            >
              {adding ? '...' : L.addFriendBtn}
            </button>
          </div>

          {toast && (
            <div
              style={{
                padding: '7px 12px',
                borderRadius: 8,
                fontSize: 12,
                fontWeight: 600,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background:
                  toast.kind === 'success'
                    ? 'rgba(34, 197, 94, 0.16)'
                    : 'rgba(239, 68, 68, 0.16)',
                border: `1px solid ${toast.kind === 'success' ? 'var(--safe)' : 'var(--danger)'}`,
                color: toast.kind === 'success' ? '#bbf7d0' : '#fecaca',
              }}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                style={{ background: 'transparent', color: 'inherit', padding: '0 4px', fontSize: 12 }}
              >
                ✕
              </button>
            </div>
          )}
        </form>

        {/* 3 Tabs */}
        <div
          style={{
            padding: '10px 20px 0',
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 8,
          }}
        >
          {(
            [
              { id: 'friends', label: L.friendList, count: acceptedFriends.length },
              {
                id: 'requests',
                label: lang === 'zh' ? '好友申请' : 'Requests',
                count: incomingRequests.length,
              },
              {
                id: 'invites',
                label: lang === 'zh' ? '房间邀请' : 'Invites',
                count: activeInvites.length,
              },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                style={{
                  padding: '9px 8px',
                  borderRadius: 10,
                  border: active ? '1px solid var(--accent)' : '1px solid var(--border)',
                  background: active ? 'rgba(56,189,248,0.16)' : 'rgba(255,255,255,0.04)',
                  color: active ? 'var(--text)' : 'var(--muted)',
                  fontWeight: 700,
                  fontSize: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <span>{item.label}</span>
                {item.count > 0 && (
                  <span
                    style={{
                      background:
                        item.id === 'friends' ? 'rgba(148,163,184,0.25)' : 'var(--danger)',
                      color: '#fff',
                      fontSize: 10,
                      fontWeight: 800,
                      padding: '1px 6px',
                      borderRadius: 999,
                    }}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '14px 20px 18px' }}>
          {loading && friends.length === 0 && invites.length === 0 ? (
            <div style={{ padding: '36px 0', textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
              {lang === 'zh' ? '正在加载好友数据...' : 'Loading friends...'}
            </div>
          ) : tab === 'friends' ? (
            acceptedFriends.length === 0 ? (
              <div style={{ padding: '36px 0', textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                {lang === 'zh'
                  ? '还没有好友，在上方输入对方账号添加吧。'
                  : 'No work buddies yet. Add a coworker by username above!'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {acceptedFriends.map((f) => {
                  const tier = getRankTier(f.rankPoints);
                  const isBusy = busyId === f.userId;
                  return (
                    <div
                      key={f.userId}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                        padding: '10px 12px',
                        borderRadius: 12,
                        background: 'rgba(255,255,255,0.035)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        {renderFriendAvatar(f.equippedCharId)}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 14 }}>{f.username}</div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3, flexWrap: 'wrap' }}>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 700,
                                padding: '2px 7px',
                                borderRadius: 999,
                                background: `${tier.color}20`,
                                border: `1px solid ${tier.color}55`,
                                color: tier.color,
                              }}
                            >
                              {tier.icon} {tier.name[lang]} · {f.rankPoints} {L.rp}
                            </span>
                            <span style={{ fontSize: 11, color: 'var(--muted)' }}>{f.region}</span>
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        {currentRoom ? (
                          <button
                            className="btn-primary btn-sm"
                            disabled={isBusy}
                            onClick={() => void handleInviteToCurrentRoom(f)}
                          >
                            {L.inviteToRoom}
                          </button>
                        ) : (
                          <button
                            className="btn-primary btn-sm"
                            disabled={isBusy}
                            onClick={() => void handleCreateAndInviteClick(f)}
                          >
                            {L.inviteQuickRoom}
                          </button>
                        )}
                        <button
                          className="btn-ghost btn-sm"
                          disabled={isBusy}
                          onClick={() => void handleRemove(f.userId)}
                          style={{ color: '#fca5a5', borderColor: 'rgba(239,68,68,0.35)' }}
                        >
                          {L.remove}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : tab === 'requests' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Incoming */}
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', marginBottom: 8, textTransform: 'uppercase' }}>
                  {L.pendingRequests} ({incomingRequests.length})
                </div>
                {incomingRequests.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--muted)', padding: '10px 0' }}>
                    {lang === 'zh' ? '暂无收到的好友申请' : 'No incoming friend requests.'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {incomingRequests.map((f) => {
                      const tier = getRankTier(f.rankPoints);
                      const isBusy = busyId === f.userId;
                      return (
                        <div
                          key={f.userId}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            flexWrap: 'wrap',
                            padding: '10px 12px',
                            borderRadius: 12,
                            background: 'rgba(56,189,248,0.08)',
                            border: '1px solid rgba(56,189,248,0.32)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            {renderFriendAvatar(f.equippedCharId)}
                            <div>
                              <div style={{ fontWeight: 700, fontSize: 14 }}>{f.username}</div>
                              <div style={{ fontSize: 11, color: tier.color, fontWeight: 700 }}>
                                {tier.icon} {tier.name[lang]} · {f.rankPoints} {L.rp}
                              </div>
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              className="btn-primary btn-sm"
                              disabled={isBusy}
                              onClick={() => void handleRespond(f.userId, true)}
                            >
                              {lang === 'zh' ? '同意' : 'Accept'}
                            </button>
                            <button
                              className="btn-ghost btn-sm"
                              disabled={isBusy}
                              onClick={() => void handleRespond(f.userId, false)}
                            >
                              {L.decline}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Outgoing */}
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', marginBottom: 8, textTransform: 'uppercase' }}>
                  {lang === 'zh' ? '已发出的申请' : 'Sent Requests'} ({outgoingRequests.length})
                </div>
                {outgoingRequests.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--muted)', padding: '10px 0' }}>
                    {lang === 'zh' ? '暂无等待对方确认的申请' : 'No outgoing pending requests.'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {outgoingRequests.map((f) => {
                      const tier = getRankTier(f.rankPoints);
                      const isBusy = busyId === f.userId;
                      return (
                        <div
                          key={f.userId}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            padding: '9px 12px',
                            borderRadius: 12,
                            background: 'rgba(255,255,255,0.03)',
                            border: '1px solid var(--border)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            {renderFriendAvatar(f.equippedCharId)}
                            <div>
                              <div style={{ fontWeight: 700, fontSize: 13 }}>{f.username}</div>
                              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                                {tier.icon} {tier.name[lang]} · {lang === 'zh' ? '等待对方同意' : 'Pending'}
                              </div>
                            </div>
                          </div>
                          <button
                            className="btn-ghost btn-sm"
                            disabled={isBusy}
                            onClick={() => void handleRemove(f.userId)}
                          >
                            {L.cancel}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : activeInvites.length === 0 ? (
            <div style={{ padding: '36px 0', textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
              {lang === 'zh' ? '暂无房间邀请' : 'No active room invites.'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {activeInvites.map((inv) => {
                const modeInfo = L.modes[inv.gameMode] ?? L.modes.classic;
                const isBusy = busyId === inv.id;
                return (
                  <div
                    key={inv.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                      padding: '12px 14px',
                      borderRadius: 12,
                      background: 'rgba(245,158,11,0.09)',
                      border: '1px solid rgba(245,158,11,0.4)',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 800 }}>
                        {inv.fromUsername}{' '}
                        <span style={{ fontWeight: 500, color: '#cbd5e1', fontSize: 12 }}>
                          {L.incomingInvite}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: 'rgba(56,189,248,0.18)',
                            border: '1px solid rgba(56,189,248,0.45)',
                            color: '#bae6fd',
                          }}
                        >
                          {modeInfo.name}
                        </span>
                        <span
                          style={{
                            fontFamily: 'monospace',
                            fontSize: 12,
                            fontWeight: 800,
                            letterSpacing: 1.5,
                            padding: '2px 8px',
                            borderRadius: 6,
                            background: 'rgba(0,0,0,0.45)',
                            border: '1px solid var(--border)',
                            color: '#fde68a',
                          }}
                        >
                          {L.roomCode}: {inv.roomCode}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="btn-primary btn-sm"
                        disabled={isBusy}
                        onClick={() => void handleJoinInvite(inv)}
                      >
                        {lang === 'zh' ? L.joinNow : 'Join Table'}
                      </button>
                      <button
                        className="btn-ghost btn-sm"
                        disabled={isBusy}
                        onClick={() => void handleDismissInvite(inv.id)}
                      >
                        {lang === 'zh' ? '忽略' : 'Dismiss'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
