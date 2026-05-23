import React, { useState } from 'react';
import { usePreferences } from '../context/PreferencesContext';
import { useAuthStore } from '../store/authStore';
import { auth, db } from '../lib/firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { X, Moon, Sun, Type, LayoutTemplate, MonitorSmartphone } from 'lucide-react';

interface SettingsModalProps {
  onClose: () => void;
}

export default function SettingsModal({ onClose }: SettingsModalProps) {
  const { theme, fontSize, labelFontSize, navLayout, setTheme, setFontSize, setLabelFontSize, setNavLayout } = usePreferences();
  const { user } = useAuthStore();

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[100] p-4 text-right" dir="rtl">
      <div className="bg-[#1e293b] w-full max-w-lg mx-4 rounded-2xl border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[85vh] animate-in zoom-in duration-300">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/5 flex justify-between items-center bg-[#0f172a]/50 shrink-0">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-lg text-white">إعدادات العرض</h3>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-white/10 rounded-lg transition-colors text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-8 flex-1 overflow-y-auto">
          
          {/* Theme Preference */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-slate-300 font-bold mb-2">
              {theme === 'dark' ? <Moon className="w-4 h-4 text-amber-400" /> : <Sun className="w-4 h-4 text-amber-500" />}
              <h4>المظهر (Theme)</h4>
            </div>
            <div className="flex gap-3">
              <button 
                onClick={() => setTheme('dark')}
                className={`flex-1 py-3 px-4 rounded-xl border flex flex-col items-center gap-2 transition-all ${theme === 'dark' ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#38bdf8]' : 'bg-black/20 border-white/10 text-slate-400 hover:bg-white/5'}`}
              >
                <Moon className="w-5 h-5" />
                <span className="text-xs font-bold">داكن (Dark)</span>
              </button>
              <button 
                onClick={() => setTheme('light')}
                className={`flex-1 py-3 px-4 rounded-xl border flex flex-col items-center gap-2 transition-all ${theme === 'light' ? 'bg-amber-500/20 border-amber-500 text-amber-500' : 'bg-black/20 border-white/10 text-slate-400 hover:bg-white/5'}`}
              >
                <Sun className="w-5 h-5" />
                <span className="text-xs font-bold">فاتح (Light)</span>
              </button>
            </div>
          </div>

          {/* Font Size Preference */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-slate-300 font-bold mb-2">
              <Type className="w-4 h-4 text-emerald-400" />
              <h4>حجم الخط العام</h4>
            </div>
            <div className="flex bg-black/40 p-1 rounded-xl border border-white/10">
              <button 
                onClick={() => setFontSize('small')}
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${fontSize === 'small' ? 'bg-emerald-500/20 text-emerald-400' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}
              >
                صغير
              </button>
              <button 
                onClick={() => setFontSize('medium')}
                className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all ${fontSize === 'medium' ? 'bg-emerald-500/20 text-emerald-400 shadow-sm' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}
              >
                متوسط
              </button>
              <button 
                onClick={() => setFontSize('large')}
                className={`flex-1 py-2 text-base font-bold rounded-lg transition-all ${fontSize === 'large' ? 'bg-emerald-500/20 text-emerald-400' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}
              >
                كبير
              </button>
            </div>
          </div>

          {/* Label Font Size Preference */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-slate-300 font-bold mb-2">
              <Type className="w-4 h-4 text-emerald-400 opacity-70" />
              <h4>حجم خط التسميات (Labels)</h4>
            </div>
            <div className="flex bg-black/40 p-1 rounded-xl border border-white/10">
              <button 
                onClick={() => setLabelFontSize('small')}
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${labelFontSize === 'small' ? 'bg-emerald-500/20 text-emerald-400' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}
              >
                صغير
              </button>
              <button 
                onClick={() => setLabelFontSize('medium')}
                className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all ${labelFontSize === 'medium' ? 'bg-emerald-500/20 text-emerald-400 shadow-sm' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}
              >
                متوسط
              </button>
              <button 
                onClick={() => setLabelFontSize('large')}
                className={`flex-1 py-2 text-base font-bold rounded-lg transition-all ${labelFontSize === 'large' ? 'bg-emerald-500/20 text-emerald-400' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}
              >
                كبير
              </button>
            </div>
          </div>

          {/* Navigation Layout Preference */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-slate-300 font-bold mb-2">
              <MonitorSmartphone className="w-4 h-4 text-purple-400" />
              <h4>نمط شريط التنقل</h4>
            </div>
            <div className="flex gap-3">
              <button 
                onClick={() => setNavLayout('horizontal')}
                className={`flex-1 py-3 px-4 rounded-xl border flex flex-col items-center gap-2 transition-all ${navLayout === 'horizontal' ? 'bg-purple-500/20 border-purple-500 text-purple-400' : 'bg-black/20 border-white/10 text-slate-400 hover:bg-white/5'}`}
              >
                <LayoutTemplate className="w-5 h-5 rotate-90" />
                <span className="text-xs font-bold">أفقي (أعلى)</span>
              </button>
              <button 
                onClick={() => setNavLayout('vertical')}
                className={`flex-1 py-3 px-4 rounded-xl border flex flex-col items-center gap-2 transition-all ${navLayout === 'vertical' ? 'bg-purple-500/20 border-purple-500 text-purple-400' : 'bg-black/20 border-white/10 text-slate-400 hover:bg-white/5'}`}
              >
                <LayoutTemplate className="w-5 h-5" />
                <span className="text-xs font-bold">عمودي (جانبي)</span>
              </button>
            </div>
          </div>

        </div>

        {/* Footer */}
        <div className="p-4 bg-black/20 border-t border-white/5 text-center">
          <p className="text-[10px] text-slate-500 mb-3 block">يتم حفظ هذه التفضيلات تلقائياً لمتصفحك الحالي</p>
          <button 
            onClick={onClose}
            className="w-full bg-[#f8fafc] text-[#0f172a] font-bold py-3 rounded-xl hover:bg-white transition-colors text-sm"
          >
            حفظ وإغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
