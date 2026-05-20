import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';

type ThemePreference = 'dark' | 'light';
type FontSizePreference = 'small' | 'medium' | 'large';
type LabelFontSizePreference = 'small' | 'medium' | 'large';
type NavLayoutPreference = 'horizontal' | 'vertical';

interface UserPreferences {
  theme: ThemePreference;
  fontSize: FontSizePreference;
  labelFontSize: LabelFontSizePreference;
  navLayout: NavLayoutPreference;
}

interface PreferencesContextType extends UserPreferences {
  setTheme: (t: ThemePreference) => void;
  setFontSize: (s: FontSizePreference) => void;
  setLabelFontSize: (s: LabelFontSizePreference) => void;
  setNavLayout: (n: NavLayoutPreference) => void;
}

const defaultPrefs: UserPreferences = {
  theme: 'dark',
  fontSize: 'medium',
  labelFontSize: 'small', // small is default for labels (text-[10px] mostly today)
  navLayout: 'horizontal',
};

const PreferencesContext = createContext<PreferencesContextType | undefined>(undefined);

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const user = useAuthStore(state => state.user);
  const [prefs, setPrefs] = useState<UserPreferences>(defaultPrefs);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!user) {
      setPrefs(defaultPrefs);
      return;
    }

    const loadPrefs = () => {
      const stored = localStorage.getItem(`sirteflow_user_prefs_${user.uid}`);
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          setPrefs({ ...defaultPrefs, ...parsed });
        } catch (e) {
          console.error("Failed to parse preferences", e);
        }
      }
      setLoaded(true);
    };

    loadPrefs();
  }, [user?.uid]);

  // Apply preferences
  useEffect(() => {
    // 1. Apply Theme
    if (prefs.theme === 'light') {
      document.documentElement.classList.add('light-theme');
      document.documentElement.classList.remove('dark-theme');
    } else {
      document.documentElement.classList.add('dark-theme');
      document.documentElement.classList.remove('light-theme');
    }

    // 2. Apply Font Size to HTML element
    const htmlEl = document.documentElement;
    if (prefs.fontSize === 'small') {
      htmlEl.style.fontSize = '14px';
    } else if (prefs.fontSize === 'large') {
      htmlEl.style.fontSize = '18px';
    } else {
      htmlEl.style.fontSize = '16px';
    }

    // 3. Apply Label Font Size via CSS variable
    if (prefs.labelFontSize === 'medium') {
      htmlEl.style.setProperty('--label-font-size', '0.75rem'); // text-xs equivalent
    } else if (prefs.labelFontSize === 'large') {
      htmlEl.style.setProperty('--label-font-size', '0.875rem'); // text-sm equivalent
    } else {
      htmlEl.style.setProperty('--label-font-size', '0.625rem'); // original text-[10px]
    }
  }, [prefs]);

  const savePrefs = (newPrefs: UserPreferences) => {
    setPrefs(newPrefs);
    if (user) {
      localStorage.setItem(`sirteflow_user_prefs_${user.uid}`, JSON.stringify(newPrefs));
    }
  };

  const setTheme = (theme: ThemePreference) => savePrefs({ ...prefs, theme });
  const setFontSize = (fontSize: FontSizePreference) => savePrefs({ ...prefs, fontSize });
  const setLabelFontSize = (labelFontSize: LabelFontSizePreference) => savePrefs({ ...prefs, labelFontSize });
  const setNavLayout = (navLayout: NavLayoutPreference) => savePrefs({ ...prefs, navLayout });

  return (
    <PreferencesContext.Provider value={{ ...prefs, setTheme, setFontSize, setLabelFontSize, setNavLayout }}>
      {children}
    </PreferencesContext.Provider>
  );
};

export const usePreferences = () => {
  const context = useContext(PreferencesContext);
  if (context === undefined) {
    throw new Error('usePreferences must be used within a PreferencesProvider');
  }
  return context;
};
