import React, { useState } from 'react';
import { Megaphone, Send, AlertCircle, CheckCircle2 } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { sendBroadcastNotification } from '../lib/notificationService';

export default function BroadcastMessage() {
  const { user } = useAuthStore();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [actionUrl, setActionUrl] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [status, setStatus] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  // Check if current user is allowed (Global Admin / Admin / Manager / Super Admin)
  const allowedRoles = ['admin', 'super admin', 'مدير', 'مدير النظام', 'مسؤول'];
  const userRoleLower = user?.role ? String(user.role).toLowerCase() : '';
  const isAuthorized = 
    user?.employeeData?.isSysAdmin || 
    user?.email === 'blurship@gmail.com' ||
    user?.empId === '8842' ||
    allowedRoles.some(r => userRoleLower.includes(r.toLowerCase()));
  
  if (!isAuthorized) {
    return (
      <div className="bg-red-500/10 border border-red-500/20 rounded-2xl p-6 text-center text-red-400 font-sans max-w-lg mx-auto my-6" dir="rtl">
        <AlertCircle className="w-12 h-12 mx-auto mb-4 text-red-500 animate-bounce" />
        <h3 className="text-lg font-bold mb-2">غير مصرح بدخول هذه الصفحة</h3>
        <p className="text-xs text-slate-400">هذه الميزة مخصصة فقط لمدراء النظام والمسؤولين لإرسال إشعارات جماعية لكافة الموظفين.</p>
      </div>
    );
  }

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      setStatus({ type: 'error', msg: 'الرجاء ملء كل من العنوان ومضمون الإشعار.' });
      return;
    }

    setIsSending(true);
    setStatus(null);

    try {
      console.log("[Broadcast UI] Sending public dispatch via FCM topic...");
      const result = await sendBroadcastNotification({
        title: title.trim(),
        body: body.trim(),
        actionUrl: actionUrl.trim() || undefined,
        senderEmpId: user?.empId,
        role: user?.role
      });

      if (result.success) {
        if (result.savedInMemory) {
          setStatus({ 
            type: 'success', 
            msg: `تم حفظ ونشر التعميم بنجاح داخل التطبيق! (تنبيه الهواتف المحمولة تعذر الإرسال الخارجي ومقيد بالمنصة نتيجة: ${result.warning || 'عدم تفعيل الخدمة بالمشروع'})` 
          });
        } else {
          setStatus({ type: 'success', msg: 'تم إرسال الإشعار الجماعي بنجاح لكافة الأجهزة المشتركة.' });
        }
        setTitle('');
        setBody('');
        setActionUrl('');
      } else {
        setStatus({ type: 'error', msg: `فشل الإرسال: ${result.error || 'خطأ مجهول في الخادم'}` });
      }
    } catch (err: any) {
      console.error("[Broadcast UI] Error dispatching:", err);
      setStatus({ type: 'error', msg: `خطأ في الاتصال: ${err.message}` });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto my-8 bg-[#0f172a] border border-white/10 rounded-2xl shadow-xl overflow-hidden font-sans" dir="rtl">
      {/* Header */}
      <div className="p-6 border-b border-white/5 bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-transparent flex items-center gap-3">
        <div className="p-3 bg-emerald-500/20 text-emerald-400 rounded-xl">
          <Megaphone className="w-6 h-6 animate-pulse" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-white">إرسال إشعارات جماعية فورية للموظفين (Push Notification)</h2>
          <p className="text-xs text-slate-400 mt-0.5">سيتم بث هذا الإشعار بشكل مباشر وعبر النوافذ الفورية لكافة الهواتف النشطة.</p>
        </div>
      </div>

      {/* Main Form */}
      <form onSubmit={handleSendBroadcast} className="p-6 space-y-6">
        {status && (
          <div className={`p-4 rounded-xl flex items-start gap-3 border ${
            status.type === 'success' 
              ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' 
              : 'bg-red-500/10 border-red-500/20 text-red-400'
          }`}>
            {status.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            )}
            <span className="text-xs font-semibold leading-relaxed">{status.msg}</span>
          </div>
        )}

        {/* Title Input */}
        <div>
          <label className="text-xs text-slate-300 font-bold block mb-2">عنوان الإشعار (Title)*</label>
          <input
            type="text"
            required
            placeholder="مثال: تعميم هام بخصوص تحديث مواعيد الدوام"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-sm focus:border-emerald-500 outline-none text-white transition-all"
          />
        </div>

        {/* Body Textarea */}
        <div>
          <label className="text-xs text-slate-300 font-bold block mb-2">مضمون الرسالة (Body)*</label>
          <textarea
            required
            rows={4}
            placeholder="اكتب تفاصيل الإعلان هنا باختصار ووضوح لتصل لكافة الهواتف..."
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full bg-black/40 border border-white/10 rounded-xl p-4 text-sm focus:border-emerald-500 outline-none text-white transition-all resize-none"
          />
        </div>

        {/* Action Link (Optional) */}
        <div>
          <label className="text-xs text-slate-300 font-bold block mb-2">رابط الإجراء التفاعلي (رابط توجيهي اختياري)</label>
          <input
            type="text"
            placeholder="مثال: /inbox أو /approvals"
            value={actionUrl}
            onChange={(e) => setActionUrl(e.target.value)}
            className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-sm focus:border-emerald-500 outline-none text-white transition-all text-left"
            dir="ltr"
          />
          <p className="text-[10px] text-slate-500 mt-1">عندما ينقر الموظف على الإشعار من هاتفه، سيتم نقله تلقائياً إلى هذا الرابط داخل التطبيق.</p>
        </div>

        {/* Buttons */}
        <div className="pt-4 border-t border-white/5 flex justify-end">
          <button
            type="submit"
            disabled={isSending || !title.trim() || !body.trim()}
            className="px-8 py-3 bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-bold text-xs rounded-xl flex items-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-emerald-400/10 hover:shadow-emerald-400/20"
          >
            <Send className="w-4 h-4" />
            {isSending ? 'جاري البث والارسال للجميع...' : 'بث الإشعار الفوري للجميع'}
          </button>
        </div>
      </form>
    </div>
  );
}
