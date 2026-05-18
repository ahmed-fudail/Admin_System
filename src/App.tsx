import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDocFromServer } from 'firebase/firestore';
import { auth, db } from './lib/firebase';
import { useAuthStore } from './store/authStore';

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
