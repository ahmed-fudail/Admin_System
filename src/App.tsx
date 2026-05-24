import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDocFromServer, updateDoc } from 'firebase/firestore';
import { auth, db } from './lib/firebase';
import { useAuthStore } from './store/authStore';

// Declare global types to support Android Web Bridge
declare global {
  interface Window {
    syncNativeToken?: (empId: string) => Promise<boolean>;
    AndroidInterface?: {
      getFcmToken?: () => string;
      onUserLoginSuccess?: (empId: string) => void;
    };
    __nativeFcmToken?: string;
    __nativeEmpId?: string;
    __onNativeTokenReady?: (token: string) => void;
    executeFcmWebSync?: (empId: string, token: string) => Promise<void>;
    __executeFcmDirectSync?: (empId: string, token: string) => Promise<void>;
  }
}

// Expose direct parameter-driven sync endpoint to window object immediately
window.__executeFcmDirectSync = async function(empId: string, token: string) {
  if (!empId || !token) return;
  console.log(`[FCM Direct Sync] Invoking backend network pipeline for Emp: ${empId}`);
  
  try {
    const response = await fetch("https://soc-admin.onrender.com/api/notifications/register-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ empId: String(empId), fcmToken: token })
    });
    if (response.ok) {
      console.log("[FCM Direct Sync] Success! Token committed to Firebase via parameter route.");
    }
  } catch (error) {
    console.error("[FCM Direct Sync] Network crash:", error);
  }
};

// Shared Fetch Worker to register token via Web Route
export async function executeFcmWebSync(empId: string, token: string) {
  try {
    const res = await fetch("https://soc-admin.onrender.com/api/notifications/register-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ empId: String(empId), fcmToken: token })
    });
    if (res.ok) {
      console.log("[FCM Registration] Successfully committed to DB via Global Web Route!");
    }
  } catch (err) {
    console.error("[FCM Registration] Web sync network crash:", err);
  }
}

// Define the global catcher immediately on script execution to avoid mounting race conditions
window.__nativeFcmToken = window.__nativeFcmToken || "";

window.__onNativeTokenReady = function(token: string) {
  window.__nativeFcmToken = token;
  console.log("[Global FCM Native Bridge] Token planted successfully via direct inject:", token.substring(0, 10));
  // If an active logged-in employee ID exists in localStorage or context, trigger sync instantly
  const savedEmpId = localStorage.getItem("empId") || window.localStorage?.getItem("user_empId");
  if (savedEmpId) {
    executeFcmWebSync(savedEmpId, token);
  }
};

window.executeFcmWebSync = executeFcmWebSync;

// Fail-safe in case Android loads faster than this script evaluation
if (window.__nativeFcmToken && window.__nativeEmpId && window.__executeFcmDirectSync) {
  window.__executeFcmDirectSync(window.__nativeEmpId, window.__nativeFcmToken);
}

// Components
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import UpdatePassword from './pages/UpdatePassword';
import ProtectedRoute from './components/ProtectedRoute';

// Safe Pull-based Native FCM sync function
export const syncNativeToken = async (empId: string): Promise<boolean> => {
  const currentToken = window.AndroidInterface?.getFcmToken?.();
  const sessionCacheKey = `fcm_synced_this_session_${empId}`;
  const lastSynced = sessionStorage.getItem(sessionCacheKey);

  if (!currentToken || currentToken.trim() === "") {
    console.log("[FCM Bridge] Sync check: No new token or token is empty. Skipping DB and server calls.");
    return false;
  }

  if (lastSynced === currentToken.trim()) {
    console.log("[FCM Bridge] Sync check: Token already synced during this session. Skipping DB and server calls.");
    return true;
  }

  const cleanToken = currentToken.trim();
  console.log("[FCM Bridge] Pull-based FCM sync found new token in AndroidInterface:", cleanToken);

  // Save locally
  localStorage.setItem("androidFcmToken", cleanToken);
  localStorage.removeItem("pending_fcm_token");

  try {
    // Enforce absolute paths (Rule 1)
    const systemRoleRef = doc(db, "system_roles", String(empId));
    await updateDoc(systemRoleRef, {
      fcmToken: cleanToken,
      fcmTokenUpdatedAt: new Date().toISOString()
    });

    const employeeRef = doc(db, "employees", String(empId));
    try {
      await updateDoc(employeeRef, {
        fcmToken: cleanToken,
        fcmTokenUpdatedAt: new Date().toISOString()
      });
    } catch (empErr) {
      console.warn("[FCM Bridge] Failed to update in employees collection (might not exist):", empErr);
    }

    // Backend Sync
    const res = await fetch('/api/notifications/register-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ empId, fcmToken: cleanToken })
    });

    if (res.ok) {
      console.log("[FCM Bridge] Backend FCM registration succeeded.");
      sessionStorage.setItem(sessionCacheKey, cleanToken);
      
      // Update local storage and app store to prevent repeated syncs
      const { updateUser, user } = useAuthStore.getState();
      const lastSyncedKey = `lastSyncedFcmToken_${empId}`;
      localStorage.setItem(lastSyncedKey, cleanToken);
      if (user && user.empId === empId) {
        updateUser({ ...user, fcmToken: cleanToken });
      }
      return true;
    } else {
      console.warn("[FCM Bridge] Backend FCM registration endpoint returned non-OK status:", res.status);
    }
  } catch (err) {
    console.error("[FCM Bridge] Failed to store or register pulled FCM token:", err);
  }
  return false;
};

export default function App() {
  const { restoreSession, isRestoringSession, isAuthenticated, user, setError } = useAuthStore();

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      restoreSession(firebaseUser);
    });
    return () => unsubscribe();
  }, [restoreSession]);

  // Bind the pull function to window so Login page can access it easily too
  useEffect(() => {
    window.syncNativeToken = syncNativeToken;
    return () => {
      delete window.syncNativeToken;
    };
  }, []);

  // Trigger post-auth sync when user is restored/successful login
  useEffect(() => {
    if (isAuthenticated && user?.empId) {
      // Right after updating auth state/session
      const currentEmpId = String(user.empId);
      localStorage.setItem("empId", currentEmpId); // Cache it for the global listener

      // Check if Android already planted the token while login was processing
      const alreadyInjectedToken = window.__nativeFcmToken;
      if (alreadyInjectedToken && alreadyInjectedToken.trim() !== "") {
        console.log("[Login Sync] Found pre-injected token in window object. Syncing immediately.");
        executeFcmWebSync(currentEmpId, alreadyInjectedToken);
      }

      // 1. Fallback Sync: Try to sync from standard AndroidInterface immediately
      syncNativeToken(user.empId);

      // 2. Also handle custom pending_fcm_token cached earlier (if any)
      const pendingToken = localStorage.getItem("pending_fcm_token");
      if (pendingToken) {
        console.log("[FCM Bridge] Found unsynced pending FCM token, initiating fallback push:", pendingToken);
        fetch('/api/notifications/register-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ empId: user.empId, fcmToken: pendingToken })
        }).then(res => {
          if (res.ok) {
            console.log("[FCM Bridge] Fallback pending FCM registered successfully.");
            localStorage.removeItem("pending_fcm_token");
          }
        }).catch(err => {
          console.warn("[FCM Bridge] Fallback pending FCM registration request failed:", err);
        });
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
