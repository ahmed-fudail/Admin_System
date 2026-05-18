import React, { useState, useEffect } from 'react';
import { updatePassword, EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { useAuthStore } from '../store/authStore';
import { Lock, Shuffle, AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';

export default function UpdatePassword() {
  const { user, restoreSession } = useAuthStore();
  const [empId, setEmpId] = useState(user?.empId || '');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showOldPass, setShowOldPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState<{ type: 'success' | 'error', msg: string } | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (status) {
      const timer = setTimeout(() => setStatus(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [status]);

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = empId.trim();
    setIsLoading(true);
    setStatus(null);

    if (newPassword !== confirmPassword) {
      setStatus({ type: 'error', msg: 'كلمتا المرور غير متطابقتين' });
      setIsLoading(false);
      return;
    }

    if (!user?.isTempPassword && newPassword === oldPassword) {
      setStatus({ type: 'error', msg: 'كلمة المرور الجديدة لا يمكن أن تكون مثل القديمة' });
      setIsLoading(false);
      return;
    }

    if (!auth.currentUser) {
      setStatus({ type: 'error', msg: 'انتهت صلاحية الجلسة. يرجى تسجيل الدخول مجدداً.' });
      setIsLoading(false);
      return;
    }

    try {
      // 1. Re-authenticate User
      // If temporary password, we use the known 'sirte@1234' automatically
      const actualOldPassword = user?.isTempPassword ? 'sirte@1234' : oldPassword;
      const email = auth.currentUser.email || `${cleanId}@sirte.com`;
      const credential = EmailAuthProvider.credential(email, actualOldPassword);
      
      try {
        await reauthenticateWithCredential(auth.currentUser, credential);
      } catch (authErr: any) {
        if (authErr.code === 'auth/invalid-credential' || authErr.code === 'auth/wrong-password') {
          throw new Error('كلمة المرور الحالية (أو المؤقتة) غير صحيحة. يرجى التأكد من الرمز المُستخدم.');
        }
        throw authErr;
      }
      
      // 2. Perform the update
      await updatePassword(auth.currentUser, newPassword);
      
      // 3. Update flags in Firestore
      const roleRef = doc(db, 'system_roles', String(cleanId));
      await updateDoc(roleRef, { 
        needsPasswordChange: false,
        isTempPassword: false 
      });

      // Sync local state immediately without unmounting router context
      if (user) {
        useAuthStore.setState({
          user: {
            ...user,
            needsPasswordChange: false,
            isTempPassword: false
          }
        });
      }

      setStatus({ type: 'success', msg: 'تم تغيير كلمة المرور بنجاح. جاري التحويل...' });
      
      setTimeout(() => {
        navigate('/', { replace: true });
      }, 1500);
    } catch (err: any) {
      console.error('Password update error:', err);
      setStatus({ type: 'error', msg: err.message || 'فشل تحديث كلمة المرور. تحقق من البيانات.' });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0f172a] flex items-center justify-center p-4 font-sans">
      <div className="w-full max-w-lg bg-[#1e293b] border border-[rgba(148,163,184,0.2)] rounded-3xl p-10 shadow-3xl relative overflow-hidden">
        {/* Sky Accent */}
        <div className="absolute top-0 left-0 w-full h-1 bg-[#38bdf8]"></div>

        <div className="text-center mb-10">
          <div className="inline-flex items-center justify-center w-20 h-20 bg-[#38bdf8]/10 rounded-2xl mb-6 border border-[#38bdf8]/20">
            <Shuffle className="w-10 h-10 text-[#38bdf8]" />
          </div>
          <h1 className="text-3xl font-extrabold text-[#f8fafc] tracking-tight italic uppercase">Industrial Security Compliance</h1>
          <p className="text-[#94a3b8] mt-3 text-lg font-mono">Mandatory Password Update Sequence</p>
        </div>

        <form onSubmit={handleUpdate} className="space-y-6 text-right" dir="rtl">
          {/* We hide the EmpID confirmation and Old Password fields COMPLETELY if isTempPassword is true */}
          {!user?.isTempPassword && (
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#94a3b8] block uppercase tracking-tighter">تأكيد رقم التوظيف</label>
              <input
                type="text"
                required={!user?.isTempPassword}
                value={empId}
                onChange={(e) => setEmpId(e.target.value)}
                className="w-full bg-white border border-[rgba(148,163,184,0.2)] text-black font-bold text-lg rounded-xl px-6 py-4 focus:ring-2 focus:ring-[#38bdf8] outline-none transition-all placeholder:text-[#94a3b8]/50"
                placeholder="EmpID"
              />
            </div>
          )}

          {!user?.isTempPassword && (
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#94a3b8] block uppercase tracking-tighter">كلمة المرور الحالية</label>
              <div className="relative">
                <input
                  type={showOldPass ? "text" : "password"}
                  required={!user?.isTempPassword}
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  className="w-full bg-white border border-[rgba(148,163,184,0.2)] text-black font-bold text-lg rounded-xl pl-12 pr-6 py-4 focus:ring-2 focus:ring-[#38bdf8] outline-none transition-all placeholder:text-[#94a3b8]/50"
                  placeholder="••••••••"
                />
                <button 
                  type="button" 
                  onClick={() => setShowOldPass(!showOldPass)}
                  className="absolute left-4 top-1/2 -translate-y-1/2 text-[#94a3b8] hover:text-[#38bdf8]"
                >
                  {showOldPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-xs font-bold text-[#94a3b8] block uppercase tracking-tighter">كلمة المرور الجديدة</label>
            <div className="relative">
              <input
                type={showNewPass ? "text" : "password"}
                required
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full bg-white border border-[rgba(148,163,184,0.2)] text-black font-bold text-lg rounded-xl pl-12 pr-6 py-4 focus:ring-2 focus:ring-[#38bdf8] outline-none transition-all placeholder:text-[#94a3b8]/50"
                placeholder="Password"
              />
              <button 
                type="button" 
                onClick={() => setShowNewPass(!showNewPass)}
                className="absolute left-4 top-1/2 -translate-y-1/2 text-[#94a3b8] hover:text-[#38bdf8]"
              >
                {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold text-[#94a3b8] block uppercase tracking-tighter">تأكيد كلمة المرور الجديدة</label>
            <div className="relative">
              <input
                type={showConfirmPass ? "text" : "password"}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full bg-white border border-[rgba(148,163,184,0.2)] text-black font-bold text-lg rounded-xl pl-12 pr-6 py-4 focus:ring-2 focus:ring-[#38bdf8] outline-none transition-all placeholder:text-[#94a3b8]/50"
                placeholder="Confirm Password"
              />
              <button 
                type="button" 
                onClick={() => setShowConfirmPass(!showConfirmPass)}
                className="absolute left-4 top-1/2 -translate-y-1/2 text-[#94a3b8] hover:text-[#38bdf8]"
              >
                {showConfirmPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {status && (
            <div className={`fixed top-8 mt-4 left-1/2 w-full max-w-md -translate-x-1/2 z-[100] shadow-2xl flex items-center justify-center gap-3 px-6 py-4 rounded-xl text-sm font-bold animate-in slide-in-from-top-5 duration-300 border-2 backdrop-blur-md ${
              status.type === 'success' ? 'bg-[#22c55e]/90 text-white border-[#22c55e]' : 'bg-red-500/90 text-white border-red-500'
            }`}>
              {status.type === 'success' ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertCircle className="w-5 h-5 shrink-0" />}
              <span>{status.msg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full bg-[#38bdf8] hover:bg-[#38bdf8]/90 disabled:bg-slate-700 text-[#0f172a] font-black py-5 rounded-xl transition-all shadow-xl shadow-[#38bdf8]/10 flex items-center justify-center gap-2 uppercase text-sm tracking-widest"
          >
            <Lock className="w-4 h-4" />
            {isLoading ? 'Updating Security...' : 'Sync & Update Password'}
          </button>
        </form>
      </div>
    </div>
  );
}
