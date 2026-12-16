import React, { useEffect, useState } from 'react';
import { Settings, Volume2, VolumeX } from 'lucide-react';
import { GameCatalogItem, GameLaunchConfig } from './types/game';
import { soundEngine } from './utils/soundEngine';
import { isFirebaseConfigured, isFirebaseConnected, peekRoom } from './services/roomService';
import {
  PlayerProfile,
  getLevelProgress,
  loadPlayerProfile,
  subscribePlayerProfile,
} from './services/playerProfileService';
import { PWAInstallButton, OfflineIndicator } from './components/PWAInstallButton';
import { FirebaseConfigModal } from './components/FirebaseConfigModal';
import { ModeSelectorModal } from './components/ModeSelectorModal';
import { MultiplayerModal } from './components/MultiplayerModal';
import { PlayerProfileModal } from './components/PlayerProfileModal';
import { PoolGame } from './games/pool/PoolGame';
import { Tawla31Game } from './games/tawla31/Tawla31Game';
import { TawlaRegularGame } from './games/tawlaRegular/TawlaRegularGame';
import { LudoGame } from './games/ludo/LudoGame';
import { DominoGame } from './games/domino/DominoGame';
import { ChessGame } from './games/chess/ChessGame';

const GAME_CATALOG: GameCatalogItem[] = [
  {
    id: 'pool',
    title: '8-Ball Pool',
    tagline: 'Rigid-body physics, spin English & cue armory',
    playersLabel: '2 Players · WPA Rules',
    landscapeRecommended: true,
    coverImage: '/src/assets/images/game_pool_cover_1797443868475.jpg',
    accentColor: '#10B981',
  },
  {
    id: 'tawla31',
    title: 'Tawla 31',
    arabicSubtitle: 'طاولة ٣١',
    tagline: 'Egyptian 31 race with single-checker blocks',
    playersLabel: '2 Players · First to 31',
    landscapeRecommended: true,
    coverImage: '/src/assets/images/game_tawla31_cover_1797443867989.jpg',
    accentColor: '#D4AF37',
  },
  {
    id: 'tawlaRegular',
    title: 'Egyptian Tawla',
    arabicSubtitle: 'الطاولة العادية',
    tagline: 'Authentic El-Ada with bar hitting & Mars',
    playersLabel: '2 Players · Classic El-Ada',
    landscapeRecommended: true,
    coverImage: '/src/assets/images/game_tawla_elada_cover_1797443869517.jpg',
    accentColor: '#F59E0B',
  },
  {
    id: 'ludo',
    title: 'Ludo Club',
    tagline: 'Safe stars, captures & 2v2 team battles',
    playersLabel: '2–4 Players · 2v2 Teams',
    landscapeRecommended: false,
    coverImage: '/src/assets/images/game_ludo_cover_1797443869795.jpg',
    accentColor: '#3B82F6',
  },
  {
    id: 'domino',
    title: 'Dominoes',
    tagline: 'Smart snake auto-wrap · All Fives, Draw & Block',
    playersLabel: '2 Players · Double-Six',
    landscapeRecommended: false,
    coverImage: '/src/assets/images/game_domino_cover_1797443867747.jpg',
    accentColor: '#34D399',
  },
  {
    id: 'chess',
    title: '3D Chess Realm',
    tagline: 'Isometric 3D & 2D · Full FIDE & clocks',
    playersLabel: '2 Players · Blitz & Rapid',
    landscapeRecommended: false,
    coverImage: '/src/assets/images/game_chess_cover_1797443891768.jpg',
    accentColor: '#E5C158',
  },
];

function useDigitalClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const iv = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(iv);
  }, []);

  const timeStr = now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  const dateStr = now.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  return { timeStr, dateStr };
}

export default function App() {
  const [selectedCatalogGame, setSelectedCatalogGame] = useState<GameCatalogItem | null>(null);
  const [inviteModal, setInviteModal] = useState<{
    game: GameCatalogItem;
    roomCode: string;
  } | null>(null);
  const [activeLaunch, setActiveLaunch] = useState<GameLaunchConfig | null>(null);
  const [rematchEpoch, setRematchEpoch] = useState(0);
  const [showFirebaseModal, setShowFirebaseModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [firebaseReady, setFirebaseReady] = useState(() => isFirebaseConnected());
  const [profile, setProfile] = useState<PlayerProfile>(() => loadPlayerProfile());
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const { timeStr, dateStr } = useDigitalClock();

  const firebaseConfigured = firebaseReady || isFirebaseConfigured();
  const levelProgress = getLevelProgress(profile.xp);

  useEffect(() => {
    const unsub = subscribePlayerProfile((updated) => setProfile(updated));
    return () => unsub();
  }, [firebaseReady]);

  // Auto-detect ?room=CODE invite URL parameter
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room')?.trim().toUpperCase();
    if (!code) return;

    let cancelled = false;
    peekRoom(code).then((room) => {
      if (cancelled) return;
      const targetGame =
        (room ? GAME_CATALOG.find((g) => g.id === room.gameId) : null) || GAME_CATALOG[0];
      setInviteModal({ game: targetGame, roomCode: code });
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Remount active online game cleanly when all players vote Rematch
  useEffect(() => {
    const onRematch = () => setRematchEpoch((e) => e + 1);
    window.addEventListener('majlis-online-rematch', onRematch);
    return () => window.removeEventListener('majlis-online-rematch', onRematch);
  }, []);

  const handleToggleMute = () => {
    setMuted(soundEngine.toggleMute());
  };

  // Active Game Router
  if (activeLaunch) {
    const exitToLobby = () => {
      setActiveLaunch(null);
      setRematchEpoch(0);
    };
    const instanceKey = `${activeLaunch.gameId}-${activeLaunch.roomCode || 'offline'}-${rematchEpoch}`;
    switch (activeLaunch.gameId) {
      case 'pool':
        return <PoolGame key={instanceKey} config={activeLaunch} onExit={exitToLobby} />;
      case 'tawla31':
        return <Tawla31Game key={instanceKey} config={activeLaunch} onExit={exitToLobby} />;
      case 'tawlaRegular':
        return <TawlaRegularGame key={instanceKey} config={activeLaunch} onExit={exitToLobby} />;
      case 'ludo':
        return <LudoGame key={instanceKey} config={activeLaunch} onExit={exitToLobby} />;
      case 'domino':
        return <DominoGame key={instanceKey} config={activeLaunch} onExit={exitToLobby} />;
      case 'chess':
        return <ChessGame key={instanceKey} config={activeLaunch} onExit={exitToLobby} />;
    }
  }

  return (
    <div
      className="w-screen h-[100dvh] safe-area-shell flex flex-col overflow-hidden relative"
      style={{
        background:
          'radial-gradient(ellipse at 50% -10%, rgba(15, 81, 50, 0.34) 0%, rgba(11, 17, 32, 0.96) 55%, #070B14 100%)',
      }}
    >
      {/* Top Bar (3-Zone Contract: Brand · Live Clock · Profile & Actions) */}
      <header className="shrink-0 h-14 sm:h-16 px-2.5 sm:px-6 flex items-center justify-between gap-2 sm:gap-6 border-b border-amber-400/15 bg-slate-950/60 backdrop-blur-md">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
          }}
          className="font-display text-base sm:text-xl font-bold tracking-wide gold-gradient-text whitespace-nowrap shrink-0"
        >
          Majlis Royale
        </a>

        <div className="hidden md:flex items-center gap-2 text-xs font-mono-tabular text-slate-300 whitespace-nowrap shrink-0">
          <span className="text-amber-200 font-semibold">{timeStr}</span>
          <span aria-hidden="true" className="text-slate-500">·</span>
          <span className="text-slate-400">{dateStr}</span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 min-w-0">
          {/* Player Level Badge & XP Progress Button */}
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setShowProfileModal(true);
            }}
            aria-label={`Player Profile: ${profile.nickname}, Level ${levelProgress.level}`}
            className="min-h-[44px] px-2 sm:px-3 rounded-xl border border-amber-400/35 bg-slate-900/80 hover:border-amber-400/65 flex items-center gap-2 cursor-pointer max-w-[148px] sm:max-w-[200px]"
          >
            <span className="text-base sm:text-lg leading-none shrink-0">{profile.avatar}</span>
            <div className="flex flex-col items-start min-w-0 flex-1">
              <div className="flex items-center gap-1.5 w-full min-w-0">
                <span className="text-[11px] sm:text-xs font-bold text-amber-200 font-mono-tabular shrink-0">
                  Lv.{levelProgress.level}
                </span>
                <span className="text-[11px] sm:text-xs font-medium text-slate-200 truncate">
                  {profile.nickname}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-950 overflow-hidden mt-0.5 border border-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-300"
                  style={{ width: `${Math.max(6, levelProgress.progressPct)}%` }}
                />
              </div>
            </div>
          </button>

          {!firebaseConfigured && (
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                setShowFirebaseModal(true);
              }}
              aria-label="Server Settings"
              className="min-h-[44px] px-2.5 sm:px-3 rounded-xl border border-slate-700/80 bg-slate-900/70 text-xs font-medium text-slate-200 hover:border-amber-400/45 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Settings className="w-4 h-4 text-amber-300" />
              <span className="hidden md:inline">Server Settings</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'Unmute Sound' : 'Mute Sound'}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-700/80 bg-slate-900/70 flex items-center justify-center text-slate-200 hover:border-amber-400/45 cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-300" />}
          </button>

          <PWAInstallButton />
        </div>
      </header>

      {/* Main Content: Strict 100dvh Fit 6-Game Showcase */}
      <main className="flex-1 min-h-0 w-full max-w-6xl mx-auto px-3 sm:px-6 py-2.5 sm:py-4 flex flex-col gap-2.5 sm:gap-3 overflow-hidden">
        {/* Compact Mobile Clock + Subtle Headline */}
        <div className="shrink-0 flex items-baseline justify-between gap-3">
          <h1 className="font-display text-base sm:text-2xl font-bold text-slate-100 tracking-tight truncate">
            Tabletop &amp; Parlor Suite
          </h1>
          <div className="sm:hidden text-[11px] font-mono-tabular text-amber-200/90 whitespace-nowrap shrink-0">
            {timeStr} · {dateStr}
          </div>
          <p className="hidden sm:block text-xs text-slate-400 whitespace-nowrap shrink-0">
            Smart AI · Pass &amp; Play · Live Multiplayer Rooms
          </p>
        </div>

        {/* 6-Game Grid (2x3 on mobile, 3x2 on tablet/desktop) fitting strictly inside remaining viewport */}
        <div className="flex-1 min-h-0 grid grid-cols-2 sm:grid-cols-3 grid-rows-3 sm:grid-rows-2 gap-2.5 sm:gap-4">
          {GAME_CATALOG.map((game) => {
            const imgFailed = brokenImages[game.id];
            return (
              <button
                key={game.id}
                type="button"
                onClick={() => {
                  soundEngine.uiClick();
                  setSelectedCatalogGame(game);
                }}
                className="glass-card rounded-2xl overflow-hidden text-left flex flex-col group cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400 h-full min-h-0"
              >
                {/* Artwork Area */}
                <div className="relative flex-1 min-h-0 w-full overflow-hidden bg-slate-900">
                  {!imgFailed ? (
                    <img
                      src={game.coverImage}
                      alt={game.title}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setBrokenImages((prev) => ({ ...prev, [game.id]: true }))
                      }
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div
                      className="w-full h-full flex items-center justify-center p-4"
                      style={{
                        background: `radial-gradient(circle at 30% 30%, ${game.accentColor}33, #0B1120 80%)`,
                      }}
                    >
                      <span className="font-display text-lg font-bold text-amber-200 text-center">
                        {game.title}
                      </span>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B1120] via-[#0B1120]/25 to-transparent pointer-events-none" />
                </div>

                {/* Card Copy (Zero-pill metadata, crisp title + tagline) */}
                <div className="shrink-0 px-2.5 sm:px-4 py-2 sm:py-3 flex flex-col gap-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="font-display text-xs sm:text-base font-bold text-amber-100 group-hover:text-amber-200 truncate">
                      {game.title}
                    </h2>
                    {game.arabicSubtitle && (
                      <span className="hidden sm:inline text-xs text-amber-300/80 shrink-0">
                        {game.arabicSubtitle}
                      </span>
                    )}
                  </div>
                  <p className="hidden md:block text-xs text-slate-300 truncate">
                    {game.tagline}
                  </p>
                  <div className="text-[10px] sm:text-xs text-slate-400 truncate">
                    {game.playersLabel}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </main>

      {/* Clean Footer */}
      <footer className="shrink-0 h-8 sm:h-9 px-4 border-t border-amber-400/10 bg-slate-950/70 flex items-center justify-center text-[11px] sm:text-xs text-slate-400">
        <span>Developed by Amir Lamay</span>
      </footer>

      {/* Modals */}
      <ModeSelectorModal
        game={selectedCatalogGame}
        defaultPlayerName={profile.nickname}
        onClose={() => setSelectedCatalogGame(null)}
        onLaunch={(cfg) => {
          setSelectedCatalogGame(null);
          setActiveLaunch(cfg);
        }}
        onOpenFirebaseModal={() => setShowFirebaseModal(true)}
      />

      {inviteModal && (
        <MultiplayerModal
          game={inviteModal.game}
          initialAction="join"
          initialRoomCode={inviteModal.roomCode}
          initialNickname={profile.nickname}
          onClose={() => setInviteModal(null)}
          onLaunch={(cfg) => {
            setInviteModal(null);
            setActiveLaunch(cfg);
          }}
          onOpenServerSettings={() => setShowFirebaseModal(true)}
        />
      )}

      <FirebaseConfigModal
        isOpen={showFirebaseModal}
        onClose={() => setShowFirebaseModal(false)}
        onSaved={(connected) => setFirebaseReady(connected)}
      />

      <PlayerProfileModal
        isOpen={showProfileModal}
        profile={profile}
        onClose={() => setShowProfileModal(false)}
      />

      <OfflineIndicator />
    </div>
  );
}
