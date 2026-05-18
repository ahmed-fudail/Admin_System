import { create } from 'zustand';
import { UserSession, UserRole, Employee, SystemRole } from '../types';
import { auth, db } from '../lib/firebase';
import { doc, getDoc } from 'firebase/firestore';
import { User as FirebaseUser } from 'firebase/auth';
import { handleFirestoreError, OperationType } from '../lib/firestore-errors';

interface AuthState {
  user: UserSession | null;
  isAuthenticated: boolean;
  isRestoringSession: boolean;
  error: string | null;
  
  restoreSession: (firebaseUser: FirebaseUser | null) => Promise<void>;
  updateUser: (updates: Partial<UserSession>) => void;
  logout: () => Promise<void>;
  setError: (error: string | null) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  isRestoringSession: true,
  error: null,

  setError: (error) => set({ error }),
  
  updateUser: (updates) => set((state) => ({
    user: state.user ? { ...state.user, ...updates } : null
  })),

  restoreSession: async (firebaseUser) => {
    set({ isRestoringSession: true });
    
    if (!firebaseUser) {
      set({ user: null, isAuthenticated: false, isRestoringSession: false });
      return;
    }

    try {
      // 1. Derive EmpID from Email (Case-insensitive)
      const emailLower = (firebaseUser.email || '').toLowerCase().trim();
      let empId = emailLower.split('@')[0];
      
      // Special: Map developer email to master ID '8842'
      if (emailLower === 'blurship@gmail.com') {
        empId = '8842';
      }
      
      // Helper to retry fetching documents transient network delays
      const fetchWithRetry = async (docRef: any, retries = 3): Promise<any> => {
        for (let i = 0; i < retries; i++) {
          try {
            return await getDoc(docRef);
          } catch (err: any) {
            if (i === retries - 1) throw err;
            if (!err?.message?.includes('offline') && !err?.message?.includes('network') && !err?.message?.includes('unavailable')) throw err;
            // Wait 1.5 seconds before retrying
            await new Promise(r => setTimeout(r, 1500));
          }
        }
      };

      // 2. Get Security Role from system_roles using EmpID as the Key
      const roleRef = doc(db, 'system_roles', String(empId));
      let roleSnap;
      try {
        roleSnap = await fetchWithRetry(roleRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `system_roles/${empId}`);
      }
      
      let roleData: any = null;

      if (!roleSnap.exists()) {
        // Fallback for missing role document
        const isDefaultSuper = emailLower === 'blurship@gmail.com' || emailLower === '8842@sirte.com' || empId === '8842';
        roleData = {
          role: isDefaultSuper ? 'Super Admin' : 'موظف',
          section: isDefaultSuper ? 'IT/Developer' : 'none',
          empName: isDefaultSuper ? 'Ahmed Fadeel' : 'موظف جديد',
          isTempPassword: false
        };
      } else {
        roleData = roleSnap.data();
      }

      // 3. Get Employee Data from Master for profile details
      const empRef = doc(db, 'employees', String(empId));
      let empSnap;
      try {
        empSnap = await fetchWithRetry(empRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `employees/${empId}`);
      }
      const employeeData = empSnap.exists() ? (empSnap.data() as Employee) : undefined;

      const session: UserSession = {
        uid: firebaseUser.uid,
        empId,
        empName: roleData.empName || employeeData?.EmpName || 'مستخدم غير مسجل',
        email: firebaseUser.email || '',
        role: roleData.role,
        department: roleData.department || employeeData?.EmpDept || roleData.section,
        section: roleData.section || employeeData?.EmpSection || roleData.section,
        employeeData,
        needsPasswordChange: roleData.needsPasswordChange,
        isTempPassword: roleData.isTempPassword,
        signatureBase64: roleData.signatureBase64,
        phoneNumber: roleData.phoneNumber,
        officialEmail: roleData.officialEmail,
        delegation: roleData.delegation
      };

      set({ 
        user: session, 
        isAuthenticated: true, 
        isRestoringSession: false,
        error: null
      });
    } catch (error: any) {
      console.error('Session restoration failed:', error);
      
      const strMsg = error?.message || '';
      const isOfflineError = strMsg.includes('offline') || strMsg.includes('network') || strMsg.includes('unavailable');

      let displayError = strMsg || 'فشل في استعادة الجلسة';
      if (isOfflineError) {
        displayError = 'تعذر الاتصال بقاعدة البيانات. يرجى التحقق من اتصالك بالإنترنت.';
      } else {
        try {
           const parsed = JSON.parse(strMsg);
           if (parsed.error) displayError = parsed.error;
        } catch(e){}
      }

      set({ 
        user: null, 
        isAuthenticated: false, 
        isRestoringSession: isOfflineError, // Keep true for offline to show the retry screen
        error: displayError
      });
      
      if (!isOfflineError) {
        await auth.signOut();
      }
    }
  },

  logout: async () => {
    set({ user: null, isAuthenticated: false });
    try {
      await auth.signOut();
    } catch (e) {
      console.error('Logout error:', e);
    }
  }
}));
