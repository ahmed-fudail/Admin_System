import React, { useState } from 'react';
import { X, Megaphone, Send, Save } from 'lucide-react';
import { db } from '../lib/firebase';
import { collection, addDoc, updateDoc, doc, serverTimestamp } from 'firebase/firestore';
import { useAuthStore } from '../store/authStore';

export function BroadcastManager({ onClose, editData }: { onClose: () => void, editData?: any }) {
  const { user } = useAuthStore();
  const [message, setMessage] = useState(editData?.message || '');
  const [targetAudience, setTargetAudience] = useState(editData?.targetAudience || 'الجميع');
  const [expiresAt, setExpiresAt] = useState(editData?.expiresAt || '');
  const [isPublishing, setIsPublishing] = useState(false);
  const [success, setSuccess] = useState('');

  const handlePublish = async () => {
    if (!message.trim() || !expiresAt) return;
    setIsPublishing(true);
    setSuccess('');
    try {
      if (editData?.id) {
        await updateDoc(doc(db, 'system_announcements', editData.id), {
          message: message.trim(),
          targetAudience,
          expiresAt
        });
        setSuccess('تم تحديث التعميم بنجاح.');
      } else {
        await addDoc(collection(db, 'system_announcements'), {
          message: message.trim(),
          targetAudience,
          expiresAt,
          createdBy: user?.empId === '8842' ? 'مصمم النظام' : (user?.empName || 'الإدارة'),
          createdAt: serverTimestamp()
        });
        setSuccess('تم النشر بنجاح.');
      }
      setTimeout(() => {
        onClose();
      }, 1500);
    } catch (err) {
      console.error(err);
      alert('حدث خطأ أثناء حفظ التعميم.');
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#0f172a] border border-white/10 rounded-2xl shadow-2xl w-full max-w-lg mx-4 overflow-hidden flex flex-col max-h-[85vh]">
        <div className="p-4 border-b border-white/5 flex justify-between items-center bg-white/5 shrink-0">
           <div className="flex items-center gap-2 text-emerald-400">
             <Megaphone className="w-5 h-5" />
             <h3 className="font-bold text-sm">نظام التعاميم والإعلانات الذكي</h3>
           </div>
           <button onClick={onClose} className="p-1 hover:bg-white/10 rounded-lg transition-colors text-slate-400">
             <X className="w-5 h-5" />
           </button>
        </div>

        <div className="p-6 flex-1 overflow-y-auto">
          <div className="space-y-4">
             <div>
                <label className="text-xs text-slate-400 block mb-1">نص التعميم</label>
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="نص التعميم..."
                  className="w-full h-32 bg-black/40 border border-emerald-500/20 rounded-xl p-3 text-sm resize-none focus:border-emerald-400 outline-none text-white transition-colors"
                />
             </div>
             <div>
                <label className="text-xs text-slate-400 block mb-1">الجمهور المستهدف</label>
                <select
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value)}
                  className="w-full bg-black/40 border border-emerald-500/20 rounded-xl p-3 text-sm focus:border-emerald-400 outline-none text-white transition-colors appearance-none"
                >
                  <option value="الجميع">الجميع</option>
                  <option value="المصفاة">المصفاة</option>
                  <option value="معمل الغاز">معمل الغاز</option>
                  <option value="المراقبين">المراقبين</option>
                </select>
             </div>
             <div>
                <label className="text-xs text-slate-400 block mb-1">تاريخ الانتهاء</label>
                <input
                  type="date"
                  value={expiresAt}
                  min={new Date().toISOString().split('T')[0]}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="w-full bg-black/40 border border-emerald-500/20 rounded-xl p-3 text-sm focus:border-emerald-400 outline-none text-white transition-colors"
                  style={{ colorScheme: 'dark' }}
                />
             </div>
             {success && <p className="text-xs text-emerald-400">{success}</p>}
          </div>
        </div>

        <div className="p-4 bg-black/20 border-t border-white/5 flex gap-2 justify-end">
           <button onClick={onClose} className="px-4 py-2 rounded-lg text-xs font-bold text-slate-400 hover:bg-white/5 transition-colors">إلغاء</button>
           <button 
             onClick={handlePublish}
             disabled={isPublishing || !message.trim() || !expiresAt}
             className="px-6 py-2 rounded-lg text-xs font-bold text-emerald-950 bg-emerald-400 hover:bg-emerald-300 transition-colors flex items-center gap-2 disabled:opacity-50"
           >
             {editData ? <Save className="w-4 h-4" /> : <Send className="w-4 h-4" />}
             {editData ? 'حفظ التحديث' : 'نشر التعميم'}
           </button>
        </div>
      </div>
    </div>
  );
}
