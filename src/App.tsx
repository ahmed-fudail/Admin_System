import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDocFromServer, updateDoc } from 'firebase/firestore';
import { auth, db } from './lib/firebase';
import { useAuthStore } from './store/authStore';

// Declare global types to support Android Web Bridge
declare global {
  interface Window {
    setAndroidFcmToken?: (token: string) => Promise<void>;
  }
}

// Components
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import UpdatePassword from './pages/UpdatePassword';
import ProtectedRoute from './components/ProtectedRoute';

export default function App() {
  const { restoreSession, isRestoringSession, isAuthenticated, user, setError } = useAuthStore();

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      restoreSession(firebaseUser);
    });
    return () => unsubscribe();
  }, [restoreSession]);

  // Register the global FCM token receiver for Android wrapper
  useEffect(() => {
    window.setAndroidFcmToken = async (token: string) => {
      console.log("[FCM Bridge] Received token from Android Wrapper:", token);
      if (!token || typeof token !== "string") return;

      const cleanToken = token.trim();
      if (!cleanToken) return;

      // 1. Save token locally in localStorage to track changes
      localStorage.setItem("androidFcmToken", cleanToken);

      // Check current user state
      const { user, updateUser } = useAuthStore.getState();

      if (user && user.empId) {
        try {
          // Rule 1: Always enforce absolute Firestore path coercion (String for ID)
          const systemRoleRef = doc(db, "system_roles", String(user.empId));
          const employeeRef = doc(db, "employees", String(user.empId));

          console.log(`[FCM Bridge] Syncing FCM token to system_roles and employees for empId ${user.empId}`);
          
          await updateDoc(systemRoleRef, {
            fcmToken: cleanToken,
            fcmTokenUpdatedAt: new Date().toISOString()
          });

          try {
            await updateDoc(employeeRef, {
              fcmToken: cleanToken,
              fcmTokenUpdatedAt: new Date().toISOString()
            });
          } catch (empErr) {
            console.warn("[FCM Bridge] Failed to update in employees collection (might not exist):", empErr);
          }

          // Register in backend to subscribe to 'all_employees' topic
          try {
            await fetch('/api/notifications/register-token', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ empId: user.empId, token: cleanToken })
            });
            console.log("[FCM Bridge] FCM registered with server successfully.");
          } catch (apiErr) {
            console.warn("[FCM Bridge] Backend register-token endpoint call failed:", apiErr);
          }

          // Force local storage and state update to prevent repeated writes
          const lastSyncedKey = `lastSyncedFcmToken_${user.empId}`;
          localStorage.setItem(lastSyncedKey, cleanToken);
          updateUser({ ...user, fcmToken: cleanToken });
          console.log("[FCM Bridge] FCM token synchronized successfully.");
        } catch (error) {
          console.error("[FCM Bridge] Failed to store FCM token in Firestore:", error);
        }
      } else {
        console.log("[FCM Bridge] No active authenticated session. Token cached for post-login sync.");
      }
    };

    // Clean up
    return () => {
      delete window.setAndroidFcmToken;
    };
  }, []);

  // Trigger post-auth sync when user is restored/successful login
  useEffect(() => {
    if (isAuthenticated && user?.empId) {
      // Fallback Sync: If there is a pending FCM token in localStorage, sync it immediately
      const pendingToken = localStorage.getItem("pending_fcm_token");
      if (pendingToken) {
        console.log("[FCM Bridge] Found unsynced pending FCM token, initiating fallback push:", pendingToken);
        fetch('/api/notifications/register-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ empId: user.empId, token: pendingToken })
        }).then(res => {
          if (res.ok) {
            console.log("[FCM Bridge] Fallback pending FCM registered successfully.");
            localStorage.removeItem("pending_fcm_token");
          }
        }).catch(err => {
          console.warn("[FCM Bridge] Fallback pending FCM registration request failed:", err);
        });
      }

      const cachedToken = localStorage.getItem("androidFcmToken");
      if (cachedToken) {
        console.log("[FCM Bridge] Post-login sync initiated for:", user.empId);
        if (window.setAndroidFcmToken) {
          window.setAndroidFcmToken(cachedToken);
        }
      }
    }
  }, [isAuthenticated, user?.empId]);

  // Rule 4: Router Blocking - Do not render routes until session is restored
  if (isRestoringSession) {
    const { error } = useAuthStore.getState();
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-900 text-white font-sans px-6">
        <div className="flex flex-col items-center text-center">
          {error ? (
            <div className="space-y-4 animate-in fade-in zoom-in duration-500">
               <div className="w-16 h-16 bg-red-500/20 border border-red-500/40 rounded-2xl flex items-center justify-center mx-auto mb-4">
                 <span className="text-2xl">⚠️</span>
               </div>
               <h2 className="text-xl font-bold text-red-400">خطأ في الاتصال</h2>
               <p className="text-slate-400 text-sm max-w-sm leading-relaxed">{error}</p>
               <button 
                onClick={() => window.location.reload()}
                className="mt-6 px-8 py-2 bg-slate-800 hover:bg-slate-700 rounded-xl text-xs font-bold transition-all border border-slate-700"
               >
                إعادة المحاولة
               </button>
            </div>
          ) : (
            <>
              <div className="w-12 h-12 border-4 border-t-amber-500 border-slate-700 rounded-full animate-spin mb-4"></div>
              <p className="text-lg font-medium tracking-tight">SirteFlow - جاري تهيئة النظام...</p>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={!isAuthenticated ? <Login /> : <Navigate to="/" replace />} />
        
        {/* Force password change if required */}
        <Route 
          path="/update-password" 
          element={
            <ProtectedRoute>
              <UpdatePassword />
            </ProtectedRoute>
          } 
        />

        <Route 
          path="/" 
          element={
            <ProtectedRoute>
              {user?.needsPasswordChange ? <Navigate to="/update-password" replace /> : <Dashboard />}
            </ProtectedRoute>
          } 
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
