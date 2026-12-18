import React from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import {
  DICE_SKIN_PRESETS,
  TABLE_FELT_PRESETS,
  VICTORY_FX_PRESETS,
  useCosmeticsPreferences,
} from '../services/cosmeticsService';
import { soundEngine } from '../utils/soundEngine';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  showTableFelt?: boolean;
  showDiceSkin?: boolean;
  showVictoryFx?: boolean;
  titleAr?: string;
}

export const TableCustomizerPopover: React.FC<Props> = ({
  isOpen,
  onClose,
  showTableFelt = false,
  showDiceSkin = false,
  showVictoryFx = true,
  titleAr = 'تخصيص المظهر',
}) => {
  const {
    tableFeltId,
    setTableFeltId,
    diceSkinId,
    setDiceSkinId,
    victoryFxId,
    setVictoryFxId,
  } = useCosmeticsPreferences();

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/65 backdrop-blur-xs p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="glass-panel rounded-2xl w-full max-w-md max-h-[88%] flex flex-col overflow-hidden border border-amber-400/40 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        dir="rtl"
      >
        <div className="px-4 py-3 border-b border-amber-400/15 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
            <h3 className="font-display text-base font-bold text-amber-100 truncate">
              {titleAr}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3.5 sm:p-4 space-y-4 overflow-y-auto custom-scroll">
          {showTableFelt && (
            <section className="space-y-2">
              <div className="text-xs font-bold text-amber-200">
                لون الطاولة · Table Felt
              </div>
              <div className="grid grid-cols-2 gap-2">
                {TABLE_FELT_PRESETS.map((felt) => {
                  const active = tableFeltId === felt.id;
                  return (
                    <button
                      key={felt.id}
                      type="button"
                      onClick={() => {
                        soundEngine.uiClick();
                        setTableFeltId(felt.id);
                      }}
                      className={`min-h-[56px] rounded-xl p-2 border flex items-center gap-2.5 text-right cursor-pointer transition ${
                        active
                          ? 'bg-amber-500/15 border-amber-400 shadow-[0_0_14px_rgba(251,191,36,0.2)]'
                          : 'bg-slate-900/75 border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <span
                        className="w-9 h-9 rounded-lg shrink-0 border shadow-inner"
                        style={{
                          background: felt.previewCss,
                          borderColor: felt.id === 'obsidian' ? '#d4af37' : 'rgba(255,255,255,0.2)',
                        }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-100 truncate">
                          {felt.nameAr}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {felt.nameEn}
                        </div>
                      </div>
                      {active && <Check className="w-4 h-4 text-amber-300 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {showDiceSkin && (
            <section className="space-y-2">
              <div className="text-xs font-bold text-amber-200">
                شكل الزهر · 5 أشكال هندسية متناسقة مع الطاولات
              </div>
              <div className="space-y-2">
                {DICE_SKIN_PRESETS.map((skin) => {
                  const active = diceSkinId === skin.id;
                  return (
                    <button
                      key={skin.id}
                      type="button"
                      onClick={() => {
                        soundEngine.uiClick();
                        setDiceSkinId(skin.id);
                      }}
                      className={`w-full min-h-[54px] rounded-xl p-2.5 border flex items-center gap-3 text-right cursor-pointer transition ${
                        active
                          ? 'bg-amber-500/15 border-amber-400 shadow-[0_0_14px_rgba(251,191,36,0.2)]'
                          : 'bg-slate-900/75 border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <span
                        className="w-9 h-9 shrink-0 flex items-center justify-center shadow relative"
                        style={{
                          background: skin.swatchCss,
                          border: `1.5px solid ${skin.swatchBorderColor}`,
                          borderRadius: skin.clipPath ? undefined : skin.shapeRadius,
                          clipPath: skin.clipPath,
                          boxShadow: skin.faceShadow,
                        }}
                      >
                        {skin.hasCornerStuds && (
                          <>
                            <span
                              className="w-1 h-1 rounded-full absolute top-0.5 left-0.5"
                              style={{ background: skin.cornerStudColor }}
                            />
                            <span
                              className="w-1 h-1 rounded-full absolute top-0.5 right-0.5"
                              style={{ background: skin.cornerStudColor }}
                            />
                            <span
                              className="w-1 h-1 rounded-full absolute bottom-0.5 left-0.5"
                              style={{ background: skin.cornerStudColor }}
                            />
                            <span
                              className="w-1 h-1 rounded-full absolute bottom-0.5 right-0.5"
                              style={{ background: skin.cornerStudColor }}
                            />
                          </>
                        )}
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{
                            background: skin.swatchPipColor,
                            boxShadow: skin.pipShadow,
                          }}
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-100 truncate">
                          {skin.nameAr} · {skin.nameEn}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {skin.subtitle}
                        </div>
                      </div>
                      {active && <Check className="w-4 h-4 text-amber-300 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {showVictoryFx && (
            <section className="space-y-2">
              <div className="text-xs font-bold text-amber-200">
                تأثير الفوز · Victory FX
              </div>
              <div className="grid grid-cols-3 gap-2">
                {VICTORY_FX_PRESETS.map((fx) => {
                  const active = victoryFxId === fx.id;
                  return (
                    <button
                      key={fx.id}
                      type="button"
                      onClick={() => {
                        soundEngine.uiClick();
                        setVictoryFxId(fx.id);
                      }}
                      className={`min-h-[60px] rounded-xl p-2 border flex flex-col items-center justify-center gap-1 text-center cursor-pointer transition ${
                        active
                          ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                          : 'bg-slate-900/75 border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <span className="text-lg leading-none">{fx.icon}</span>
                      <span className="text-[11px] font-bold truncate max-w-full">
                        {fx.nameAr}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
