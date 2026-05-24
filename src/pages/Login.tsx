import React, { useState, useEffect, useRef } from 'react';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { auth, db } from '../lib/firebase';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { User, Lock, AlertCircle, Database, CheckCircle2, Eye, EyeOff, Send, X } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';

export default function Login() {
  const { error: storeError, setError: setStoreError } = useAuthStore();
  const [empId, setEmpId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [isBootstrapping, setIsBootstrapping] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [showDeveloperInfo, setShowDeveloperInfo] = useState(false);

  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  // Clear polling interval on unmount to guarantee component unmount safety and prevent memory leaks
  useEffect(() => {
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        console.log("[Login FCM Sync] Component unmounted. Active polling interval cleared successfully.");
      }
    };
  }, []);

  const triggerFcmTokenSync = (id: string) => {
    const cleanId = id.trim();
    
    // Define the single attempt function checking window or local
    const attemptSync = async (): Promise<boolean> => {
      console.log("[Login FCM Sync] Attempting to pull FCM token...");
      
      const sessionCacheKey = `fcm_synced_this_session_${cleanId}`;
      const lastSynced = sessionStorage.getItem(sessionCacheKey);

      // Check current token from native interface if available
      const currentNativeToken = window.AndroidInterface?.getFcmToken?.();
      if (currentNativeToken !== undefined) {
        if (!currentNativeToken || currentNativeToken.trim() === "") {
          console.log("[Login FCM Sync] Polling... No new token or token is empty. Skipping DB and server calls.");
          return false;
        }
        if (lastSynced === currentNativeToken.trim()) {
          console.log("[Login FCM Sync] Polling... Token already synced during this session. Skipping DB and server calls.");
          return true;
        }
      }

      // 1. Try pulling dynamically through window.syncNativeToken
      if (window.syncNativeToken) {
        const success = await window.syncNativeToken(cleanId);
        if (success) {
          console.log("[Login FCM Sync] Grabbed and synced token via window.syncNativeToken!");
          return true;
        }
      }

      // 2. Direct fallback to window.AndroidInterface if window.syncNativeToken is not bound yet
      if (window.AndroidInterface && typeof window.AndroidInterface.getFcmToken === 'function') {
        const token = window.AndroidInterface.getFcmToken();
        if (token && token.trim() !== "") {
          const cleanToken = token.trim();
          if (lastSynced === cleanToken) {
            console.log("[Login FCM Sync] Direct interface token already synced. Skipping.");
            return true;
          }

          console.log("[Login FCM Sync] Grabbed token directly from AndroidInterface:", cleanToken);
          
          localStorage.setItem("androidFcmToken", cleanToken);
          localStorage.removeItem("pending_fcm_token");

          try {
            const systemRoleRef = doc(db, "system_roles", String(cleanId));
            await setDoc(systemRoleRef, {
              fcmToken: cleanToken,
              fcmTokenUpdatedAt: new Date().toISOString()
            }, { merge: true });

            const employeeRef = doc(db, "employees", String(cleanId));
            try {
              await setDoc(employeeRef, {
                fcmToken: cleanToken,
                fcmTokenUpdatedAt: new Date().toISOString()
              }, { merge: true });
            } catch (empErr) {
              console.warn("[Login FCM Sync] Employee doc update omitted (might not exist):", empErr);
            }

            const res = await fetch('/api/notifications/register-token', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ empId: cleanId, fcmToken: cleanToken })
            });

            if (res.ok) {
              console.log("[Login FCM Sync] Backend registration completed successfully.");
              sessionStorage.setItem(sessionCacheKey, cleanToken);
              localStorage.setItem(`lastSyncedFcmToken_${cleanId}`, cleanToken);
              return true;
            }
          } catch (err) {
            console.error("[Login FCM Sync] Error performing direct fallback registration:", err);
          }
        }
      }

      // 3. Fallback to localStorage caching if the bridge remains unavailable
      const legacyToken = localStorage.getItem('pending_fcm_token') || localStorage.getItem('androidFcmToken');
      if (legacyToken && legacyToken.trim() !== "") {
        const cleanToken = legacyToken.trim();
        if (lastSynced === cleanToken) {
          console.log("[Login FCM Sync] Cached legacy token already synced. Skipping.");
          return true;
        }

        console.log("[Login FCM Sync] Grabbed cached fallback token from localStorage:", cleanToken);
        try {
          const res = await fetch('/api/notifications/register-token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ empId: cleanId, fcmToken: cleanToken })
          });
          if (res.ok) {
            sessionStorage.setItem(sessionCacheKey, cleanToken);
            localStorage.removeItem('pending_fcm_token');
            return true;
          }
        } catch (err) {
          console.warn("[Login FCM Sync] Capped fallback sync failed:", err);
        }
      }

      return false;
    };

    // Run immediately
    attemptSync().then((success) => {
      if (!success) {
        console.log("[Login FCM Sync] AndroidInterface not fully loaded or token empty, starting infinite safe polling queue...");
        const interval = setInterval(async () => {
          const currentNativeToken = window.AndroidInterface?.getFcmToken?.();
          
          if (!currentNativeToken || currentNativeToken.trim() === "") {
            // Just log locally. DO NOT make any API calls or Firestore reads. Cost = 0 reads.
            console.log("[Login FCM Sync] Waiting for Android Firebase to initialize token... Retrying in 3s.");
            return;
          }
          
          // If a real token is found, execute sync and completely clear the interval!
          if (currentNativeToken && currentNativeToken.trim() !== "") {
            const done = window.syncNativeToken 
              ? await window.syncNativeToken(cleanId)
              : await attemptSync();
            if (done) {
              clearInterval(interval);
              intervalRef.current = null;
              console.log("[Login FCM Sync] Safe Polling interval stopped (Success: true)");
            }
          }
        }, 3000); // 3000ms safe interval
        intervalRef.current = interval;
      }
    });
  };

  // Combine errors for display
  const displayError = localError || storeError;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setLocalError(null);
    setStoreError(null);
    setSuccessMsg(null);

    const cleanId = empId.trim();
    if (!cleanId) {
      setLocalError('يرجى إدخال رقم التوظيف');
      setIsLoading(false);
      return;
    }

    const email = `${cleanId}@sirte.com`;
    try {
      await signInWithEmailAndPassword(auth, email, password);
      triggerFcmTokenSync(cleanId);
    } catch (err: any) {
      console.error('Login error detail:', {
        code: err.code,
        message: err.message,
        email
      });

      // --- First Time Activation Flow ---
      // If the user doesn't exist in Auth, but exists in Firestore roles, treat this as account setup.
      // Since Firestore denies unauthenticated reads, we attempt creation first, check role, then rollback if invalid.
      if (err.code === 'auth/invalid-credential' || err.code === 'auth/user-not-found' || err.code === 'auth/invalid-email') {
        try {
           if (password !== 'sirte@1234') {
             setLocalError('لتفعيل الحساب لأول مرة، استخدم كلمة المرور الافتراضية (sirte@1234). سيُطلب منك تغييرها فور الدخول.');
             return;
           }

           let newUserCredential;
           try {
             newUserCredential = await createUserWithEmailAndPassword(auth, email, password);
             // Now authenticated, query Firestore
             const roleSnap = await getDoc(doc(db, 'system_roles', String(cleanId)));
             
             if (roleSnap.exists() && roleSnap.data().needsPasswordChange) {
                // Activation legitimately successful
                triggerFcmTokenSync(cleanId);
                // Note: We DO NOT turn off needsPasswordChange here because they are using the default password.
                // The Main Layout will notice needsPasswordChange runs the change password dialog.
                setSuccessMsg('تم الدخول بنجاح. يرجى تغيير كلمة المرور الافتراضية الخاصة بك الآن.');
                return;
             } else {
                // Not authorized to self-activate. Rollback creation.
                await newUserCredential.user.delete();
             }
           } catch (createErr: any) {
             if (createErr.code === 'auth/email-already-in-use') {
                 setLocalError('البيانات غير صحيحة. تم تفعيل هذا الحساب مسبقاً، استخدم كلمة مرورك.');
                 return;
             } else if (createErr.code === 'auth/weak-password') {
                 setLocalError('كلمة المرور يجب أن تكون 6 أحرف أو أرقام على الأقل.');
                 return;
             }
             throw createErr;
           }
        } catch (fsErr) {
          console.error('Activation lookup error:', fsErr);
        }
      }
      
      let message = 'حدث خطأ أثناء تسجيل الدخول';
      
      if (err.code === 'auth/operation-not-allowed') {
        message = 'خطأ حرج: ميزة Email/Password غير مفعلة في Firebase Console.';
      } else if (err.code === 'auth/user-not-found' || err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential' || err.code === 'auth/invalid-email') {
        message = 'رقم التوظيف أو كلمة المرور غير صحيحة. يرجى التأكد من تنشيط الحساب.';
      } else if (err.code === 'auth/too-many-requests') {
        message = 'تم حظر الحساب مؤقتاً بسبب محاولات فاشلة كثيرة. حاول لاحقاً.';
      }
      setLocalError(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    const cleanId = empId.trim();
    if (!cleanId) {
      setLocalError('يرجى إدخال رقم التوظيف أولاً لإرسال طلب استعادة كلمة المرور.');
      return;
    }

    setIsLoading(true);
    setLocalError(null);
    setSuccessMsg(null);

    try {
      await addDoc(collection(db, 'password_reset_requests'), {
        empId: cleanId,
        email: `${cleanId}@sirte.com`,
        status: 'pending',
        createdAt: serverTimestamp(),
        type: 'reset_request'
      });
      setSuccessMsg('تم إرسال طلب استعادة كلمة المرور إلى مدير النظام ومدير التصنيع بنجاح. سيتم إكمال الإجراء قريباً.');
      setIsForgotPassword(false);
    } catch (err) {
      setLocalError('فشل في إرسال الطلب. يرجى المحاولة لاحقاً.');
    } finally {
      setIsLoading(false);
    }
  };

  const bootstrapSystem = async () => {
    setIsBootstrapping(true);
    setLocalError(null);
    setStoreError(null);
    try {
      const testEmpId = '8842';
      const testEmail = `${testEmpId}@sirte.com`;
      const testPass = 'Sirte@1234';

      let uid = '';
      try {
        // Try password from input if provided, otherwise default
        const passToUse = password || testPass;
        const userCredential = await createUserWithEmailAndPassword(auth, testEmail, passToUse);
        uid = userCredential.user.uid;
      } catch (authErr: any) {
        if (authErr.code === 'auth/email-already-in-use' || authErr.code === 'auth/admin-restricted-operation') {
          try {
            const passToUse = password || testPass;
            const signinRes = await signInWithEmailAndPassword(auth, testEmail, passToUse);
            uid = signinRes.user.uid;
          } catch (signInErr: any) {
            if (signInErr.code === 'auth/invalid-credential') {
              throw new Error('الحساب موجود مسبقاً بكلمة مرور مختلفة. يرجى إدخال كلمة المرور الحالية في حقل كلمة المرور ثم محاولة التهيئة مجدداً.');
            }
            throw signInErr;
          }
        } else if (authErr.code === 'auth/operation-not-allowed') {
          throw new Error('يرجى تفعيل البريد الإلكتروني وكلمة المرور في Firebase Console أولاً.');
        } else {
          throw authErr;
        }
      }

      await setDoc(doc(db, 'employees', String(testEmpId)), {
        EmpID: testEmpId,
        EmpName: 'Ahmed Fadeel',
        EmpSection: 'مراقب المصفاة',
        EmpDept: 'إدارة العمليات',
        EmpJob: 'مهندس أول',
        Email: testEmail
      }, { merge: true });

      await setDoc(doc(db, 'system_roles', String(testEmpId)), {
        empId: testEmpId,
        empName: 'Ahmed Fadeel',
        role: 'Super Admin',
        department: 'إدارة العمليات',
        section: 'مراقب المصفاة',
        needsPasswordChange: true
      }, { merge: true });

      alert('🚀 تم إنجاز المهمة! الحساب جاهز الآن للدخول.');
    } catch (err: any) {
      console.error('Bootstrap error:', err);
      setLocalError(err.message || 'فشل غير متوقع في التهيئة');
    } finally {
      setIsBootstrapping(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0f172a] flex items-center justify-center p-4 font-sans selection:bg-[#38bdf8] selection:text-[#0f172a]">
      <div className="w-full max-w-md bg-[#1e293b] border border-[rgba(148,163,184,0.2)] rounded-2xl p-8 shadow-2xl relative overflow-hidden">
        {/* Background Accents */}
        <div className="absolute top-0 left-0 w-full h-1 bg-[#38bdf8]"></div>
        
        <div className="text-center mb-8">
          <img src="/soc-logo.png" alt="Sirte Oil Company Logo" className="w-20 h-20 object-contain mx-auto mb-4" />
          <h1 className="text-3xl font-black text-white tracking-tight italic">SirteFlow</h1>
          <p className="text-slate-400 mt-2 text-xs uppercase tracking-widest font-mono">منظومة الإدارة الرقمية لعمليات التصنيع • SOC</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-6">
          <div className="space-y-2">
            <label className="text-xs font-bold text-[#94a3b8] block uppercase tracking-tighter">رقم التوظيف (EmpID)</label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-[#94a3b8]" />
              <input
                type="text"
                required
                id="username"
                name="username"
                autoComplete="username"
                value={empId}
                onChange={(e) => setEmpId(e.target.value)}
                className="w-full bg-[#0f172a] border border-[rgba(148,163,184,0.2)] text-[#f8fafc] rounded-xl pl-10 pr-4 py-3 focus:ring-2 focus:ring-[#38bdf8] focus:border-transparent outline-none transition-all placeholder:text-[#94a3b8]/30"
                placeholder="EmpID"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold text-[#94a3b8] block uppercase tracking-tighter">كلمة المرور</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-[#94a3b8]" />
              <input
                type={showPassword ? "text" : "password"}
                required
                id="password"
                name="password"
                value={password}
                autoComplete="current-password"
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-[#0f172a] border border-[rgba(148,163,184,0.2)] text-[#f8fafc] rounded-xl pl-10 pr-12 py-3 focus:ring-2 focus:ring-[#38bdf8] focus:border-transparent outline-none transition-all placeholder:text-[#94a3b8]/30"
                placeholder="••••••••"
              />
              <button 
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-[#94a3b8] hover:text-[#38bdf8] transition-colors"
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {(displayError || successMsg) && (
            <div className={`flex items-center gap-2 px-4 py-3 rounded-xl text-xs ${successMsg ? 'bg-green-500/10 border border-green-500/20 text-green-500' : 'bg-red-500/10 border border-red-500/20 text-red-500'}`}>
              {successMsg ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              <span>{successMsg || displayError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full bg-[#38bdf8] hover:bg-[#38bdf8]/90 disabled:bg-slate-700 text-[#0f172a] font-black py-4 rounded-xl transition-all transform active:scale-[0.98] shadow-lg shadow-[#38bdf8]/20"
          >
            {isLoading ? 'جاري المحاولة...' : 'تسجيل الدخول للنظام'}
          </button>
        </form>

        <div className="mt-8 text-center space-y-4">
          <button 
            type="button"
            onClick={handleForgotPassword}
            className="text-[#38bdf8] hover:text-[#38bdf8]/80 text-xs font-bold transition-colors uppercase tracking-widest font-mono block w-full flex items-center justify-center gap-2"
          >
            <Send className="w-3 h-3" /> نسيت كلمة المرور؟ إرسال طلب للمدير
          </button>
          
          <div className="pt-6 border-t border-[rgba(148,163,184,0.1)] flex flex-col items-center justify-center gap-1.5 group cursor-default">
            <span className="text-[9px] text-[#94a3b8] font-mono tracking-widest uppercase">System Developer</span>
            <div 
              className="flex items-center gap-1.5 opacity-90 hover:opacity-100 transition-opacity cursor-pointer"
              onClick={() => setShowDeveloperInfo(true)}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#38bdf8] animate-pulse"></span>
              <span className="text-xs font-black text-transparent bg-clip-text bg-gradient-to-r from-[#38bdf8] to-[#818cf8]">Ahmed Fadeel</span>
            </div>
            {/* hidden bootstrap trigger for emergency reset/setup */}
            <button 
              type="button" 
              onClick={bootstrapSystem} 
              disabled={isBootstrapping}
              className="absolute bottom-2 right-2 w-4 h-4 opacity-0"
              title="Bootstrap Settings"
            />
          </div>
        </div>
      </div>

      {showDeveloperInfo && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#1e293b] border border-slate-700 rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 direction-rtl">
            <div className="flex items-center justify-between p-4 border-b border-slate-700 bg-slate-800/50">
              <h3 className="font-bold text-white flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#38bdf8] animate-pulse"></span>
                بيانات مطور النظام
              </h3>
              <button 
                onClick={() => setShowDeveloperInfo(false)}
                className="text-slate-400 hover:text-white transition-colors p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="p-6 space-y-4 text-sm">
              <div className="bg-slate-900/50 p-4 rounded-xl space-y-3 shadow-inner border border-slate-800/50">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400 font-medium">الاسم:</span>
                  <span className="text-white font-bold text-left flex-1 mr-4">أحمد فضيل المبروك عبدالمولى</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400 font-medium">رقم التوظيف:</span>
                  <span className="text-sky-400 font-mono font-bold">15730</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400 font-medium">القسم:</span>
                  <span className="text-white font-bold">المصفاة</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400 font-medium">رقم الهاتف:</span>
                  <span className="text-emerald-400 font-mono font-bold" dir="ltr">0917703901</span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-700 pt-3 mt-1">
                  <span className="text-slate-400 font-medium whitespace-nowrap ml-2">الإيميل:</span>
                  <span className="text-[#38bdf8] font-mono text-[11px] sm:text-xs font-bold" dir="ltr">a.abdulmola@sirteoil.com.ly</span>
                </div>
              </div>
            </div>
            <div className="p-4 border-t border-slate-700 bg-slate-800/30 flex justify-center">
              <button
                onClick={() => setShowDeveloperInfo(false)}
                className="bg-slate-700 hover:bg-slate-600 active:bg-slate-500 text-white px-8 py-2.5 rounded-lg font-bold transition-colors text-sm w-full shadow-lg"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
