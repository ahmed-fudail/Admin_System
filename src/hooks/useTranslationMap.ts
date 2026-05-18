import { useState, useEffect, useCallback } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';

export function useTranslationMap() {
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [ignoredKeys, setIgnoredKeys] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'field_translations'), (snapshot) => {
      const newTranslations: Record<string, string> = {};
      const newIgnored: string[] = [];
      snapshot.forEach(doc => {
        const data = doc.data();
        if (data.ignored) {
          newIgnored.push(doc.id);
        } else {
          newTranslations[doc.id] = data.label_ar;
        }
      });
      setTranslations(newTranslations);
      setIgnoredKeys(newIgnored);
      setLoading(false);
    }, (error) => {
      console.error("Error fetching translations:", error);
      setLoading(false);
    });

    return () => unsub();
  }, []);

  const t = useCallback((key: string) => {
    const defaults: Record<string, string> = {
      EmpID: 'رقم التوظيف',
      EmpName: 'اسم الموظف',
      EmpJob: 'المسمى الوظيفي',
      EmpDept: 'الإدارة',
      EmpSection: 'القسم',
      EmpStatus: 'حالة الموظف'
    };
    return translations[key] || defaults[key] || key;
  }, [translations]);

  return { t, translations, ignoredKeys, isLoadingTranslations: loading };
}
