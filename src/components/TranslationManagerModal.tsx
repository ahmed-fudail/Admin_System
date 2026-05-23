import React, { useState, useEffect } from 'react';
import { X, Save, AlertCircle, RefreshCw, CheckCircle2, Trash2 } from 'lucide-react';
import { db } from '../lib/firebase';
import { collection, doc, setDoc, getDocs, writeBatch, deleteDoc } from 'firebase/firestore';
import { handleFirestoreError, OperationType } from '../lib/firestore-errors';
import { ConfirmDialog } from './ConfirmDialog';

interface TranslationManagerModalProps {
  onClose: () => void;
  availableKeys: string[];
  currentTranslations: Record<string, string>;
}

export default function TranslationManagerModal({ onClose, availableKeys, currentTranslations }: TranslationManagerModalProps) {
  const [localMap, setLocalMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [keyToDelete, setKeyToDelete] = useState<string | null>(null);

  useEffect(() => {
    setLocalMap({ ...currentTranslations });
  }, [currentTranslations]);

  const handleSave = async () => {
    setLoading(true);
    setError(null);
    setSuccess(false);
    try {
      const batch = writeBatch(db);
      Object.entries(localMap).forEach(([key, val]) => {
        const label_ar = String(val || '');
        if (label_ar.trim() !== '') {
          const docRef = doc(db, 'field_translations', key);
          batch.set(docRef, { label_ar: label_ar.trim() }, { merge: true });
        }
      });
      await batch.commit();
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    } catch (err) {
      console.error(err);
      setError('حدث خطأ أثناء حفظ التسميات');
      handleFirestoreError(err, OperationType.WRITE, 'field_translations');
    } finally {
      setLoading(false);
    }
  };

  const confirmDeleteKey = async () => {
    if (!keyToDelete) return;
    setLoading(true);
    try {
      await setDoc(doc(db, 'field_translations', keyToDelete), {
        label_ar: '',
        ignored: true
      }, { merge: true });
      
      const updatedMap = { ...localMap };
      delete updatedMap[keyToDelete];
      setLocalMap(updatedMap);
      
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    } catch (err) {
      console.error(err);
      setError('حدث خطأ أثناء إزالة التسمية');
      handleFirestoreError(err, OperationType.DELETE, `field_translations/${keyToDelete}`);
    } finally {
      setLoading(false);
      setKeyToDelete(null);
    }
  };

  const handleInputChange = (key: string, val: string) => {
    setLocalMap(prev => ({ ...prev, [key]: val }));
  };

  // Keys that don't have a translation yet
  const untranslatedKeys = availableKeys.filter(k => !localMap[k]?.trim());

  // Show all keys (both translated and untranslated) so users can add translations for new DB fields
  const keysToShow = Array.from(new Set([...Object.keys(localMap), ...untranslatedKeys])).sort();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm rtl font-sans">
      <div className="bg-[#0f172a] rounded-2xl w-full max-w-3xl mx-4 border border-white/5 flex flex-col max-h-[85vh] shadow-2xl overflow-hidden">
        <div className="flex justify-between items-center p-6 border-b border-white/5 shrink-0">
          <div>
            <h2 className="text-lg font-bold text-white mb-1">إدارة تسميات الحقول (Translations)</h2>
            <p className="text-xs text-[#94a3b8]">البيانات الموجودة في قاموس الترجمات فقط.</p>
          </div>
          <button 
            onClick={onClose}
            className="flex items-center gap-2 text-white bg-red-500 hover:bg-red-600 px-4 py-2 rounded-lg transition-colors font-bold shadow-md"
          >
            <span className="text-sm">إغلاق</span>
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
          {error && (
            <div className="bg-red-500/10 border border-red-500/20 text-red-400 p-3 rounded-lg text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}
          
          {success && (
            <div className="bg-green-500/10 border border-green-500/20 text-green-400 p-3 rounded-lg text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              تم العملية بنجاح
            </div>
          )}

          {untranslatedKeys.length > 0 && (
            <div className="bg-amber-500/10 border border-amber-500/20 text-amber-500/80 p-3 rounded-lg text-xs flex items-start gap-2 mb-4">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold mb-1">تنبيه: حقول غير مُترجمة</p>
                <p>يوجد {untranslatedKeys.length} حقل إضافي من قاعدة البيانات غير مسجل هنا.</p>
              </div>
            </div>
          )}

          <div className="bg-black/20 border border-white/5 rounded-xl overflow-hidden">
            <table className="w-full text-xs text-right">
              <thead className="bg-white/5 border-b border-white/5 text-[#94a3b8]">
                <tr>
                  <th className="py-3 px-4 font-medium w-1/3">مفتاح النظام الذكي (English Key)</th>
                  <th className="py-3 px-4 font-medium w-1/2">التسمية العربية (UI Label)</th>
                  <th className="py-3 px-4 font-medium w-[100px] text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {keysToShow.map(key => {
                  const isNew = !localMap[key]?.trim();
                  return (
                    <tr key={key} className={isNew ? "bg-amber-500/5 hover:bg-amber-500/10" : "hover:bg-white/2"}>
                      <td className="py-2.5 px-4 font-mono text-[#38bdf8] flex items-center gap-2">
                        {key}
                        {isNew && <span className="bg-amber-500/20 text-amber-500 px-1.5 py-0.5 rounded text-[9px] font-sans">جديد</span>}
                      </td>
                      <td className="py-2.5 px-4 text-left">
                        <input
                          type="text"
                          className="w-full bg-black/20 border border-white/10 rounded-lg py-1.5 px-3 text-white outline-none focus:border-[#38bdf8] transition-colors"
                          placeholder="مثال: المسمى الوظيفي..."
                          value={localMap[key] || ''}
                          onChange={(e) => handleInputChange(key, e.target.value)}
                        />
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        <button
                          onClick={() => setKeyToDelete(key)}
                          className="p-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-md transition-colors"
                          title="إزالة الحقل من القاموس"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {keysToShow.length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-[#94a3b8]">لا توجد حقول متاحة. سيتم جلب الحقول ديناميكياً من الموظفين.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="p-4 border-t border-white/5 shrink-0 bg-[#0f172a] rounded-b-2xl">
          <div className="flex justify-end gap-3">
            <button
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 rounded-lg text-xs font-bold text-white bg-white/5 hover:bg-white/10 transition-colors"
            >
              إلغاء
            </button>
            <button
              onClick={handleSave}
              disabled={loading}
              className="flex items-center gap-2 px-5 py-2 rounded-lg text-xs font-bold text-white bg-[#38bdf8] hover:bg-[#38bdf8]/90 transition-colors disabled:opacity-50"
            >
              {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              حفظ التعديلات
            </button>
          </div>
        </div>
      </div>

      {keyToDelete && (
        <ConfirmDialog 
          message="هل أنت متأكد من إزالة هذا الحقل من القاموس؟ لن يظهر في القوائم المنسدلة بعد الآن."
          onConfirm={confirmDeleteKey}
          onCancel={() => setKeyToDelete(null)}
          danger={true}
        />
      )}
    </div>
  );
}
