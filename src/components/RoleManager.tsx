import React, { useState, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { db } from '../lib/firebase';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { collection, doc, getDoc, getDocs, setDoc, serverTimestamp, query, where, deleteDoc, writeBatch, updateDoc, onSnapshot } from 'firebase/firestore';
import { handleFirestoreError, OperationType } from '../lib/firestore-errors';
import { auth } from '../lib/firebase';
import { UserPlus, Search, Shield, Save, Trash2, UserCheck, AlertCircle, CheckCircle2, Building2, UploadCloud, FileText, Table, Key, Check, Settings2, X } from 'lucide-react';
import { Employee } from '../types';
import { useAuthStore } from '../store/authStore';
import { ConfirmDialog } from './ConfirmDialog';

import { initializeApp } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword } from 'firebase/auth';
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// Create a secondary app purely for user creation without logging the admin out
const secondaryApp = initializeApp(firebaseConfig, 'SecondaryAuthApp');
const secondaryAuth = getAuth(secondaryApp);

interface PasswordRequest {
  id: string;
  empId: string;
  email: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: any;
}

interface SystemRole {
  uid?: string;
  empId: string;
  empName: string;
  section: string;
  role: string;
  createdAt?: any;
}

export default function RoleManager() {
  const { user: currentUser } = useAuthStore();
  const [empId, setEmpId] = useState('');
  const [empName, setEmpName] = useState('');
  const [section, setSection] = useState('');
  const [selectedRole, setSelectedRole] = useState('موظف');
  const [foundEmp, setFoundEmp] = useState<Employee | null>(null);
  const [systemRoles, setSystemRoles] = useState<SystemRole[]>([]);
  const [passwordRequests, setPasswordRequests] = useState<PasswordRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{current: number, total: number} | null>(null);
  const [status, setStatus] = useState<{ type: 'success' | 'error', msg: string } | null>(null);
  const [isManual, setIsManual] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingRole, setEditingRole] = useState('');

  useEffect(() => {
    if (status) {
      const timer = setTimeout(() => setStatus(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [status]);

  const isSuperAdmin = currentUser?.role === 'Super Admin' || currentUser?.empId === '8842' || currentUser?.email === 'blurship@gmail.com';
  const isDeptManager = currentUser?.role?.includes('مدير') || currentUser?.role?.includes('إدارة');
  const canManageRoles = isSuperAdmin || isDeptManager;
  const canManageResets = isSuperAdmin || currentUser?.empId === '5564';

  useEffect(() => {
    if (currentUser) {
      if (canManageRoles) fetchSystemRoles();
      if (canManageResets) fetchPasswordRequests();
    }
  }, [currentUser]);

  // Real-time Search Effect
  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      if (empId.length >= 3) { // Trigger search when ID is at least 3 chars
        handleSearch();
      } else {
        setFoundEmp(null);
        setIsManual(false);
        setEmpName('');
        setSection('');
      }
    }, 400); // Small debounce to prevent flickering

    return () => clearTimeout(delayDebounceFn);
  }, [empId]);

  const fetchSystemRoles = async () => {
    if (!currentUser) return;
    try {
      const snap = await getDocs(collection(db, 'system_roles'));
      let roles = snap.docs.map(doc => ({ uid: doc.id, ...doc.data() } as SystemRole));
      if (!isSuperAdmin && isDeptManager) {
        const userSection = currentUser.section;
        if (userSection === 'التصنيع') {
          const manufacturingUmbrella = ['التصنيع', 'المصفاة', 'معمل الغاز', 'الميثانول'];
          roles = roles.filter(r => manufacturingUmbrella.includes(r.section));
        } else {
          roles = roles.filter(r => r.section === userSection);
        }
      }
      setSystemRoles(roles);
    } catch (err) {
      console.error('Fetch System Roles Error:', err);
    }
  };

  const fetchPasswordRequests = async () => {
    if (!currentUser) return;
    try {
      const q = query(collection(db, 'password_reset_requests'), where('status', '==', 'pending'));
      const snap = await getDocs(q);
      let reqs = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as PasswordRequest));
      // Optionally filter password requests if section of applicant is known, 
      // but without the section data here, we might just let them see all requests or we'd have to cross reference.
      // We will leave all pending requests for now since the schema for password_reset_requests might not have `section`
      setPasswordRequests(reqs);
    } catch (err) {
      console.error('Fetch Password Requests Error:', err);
    }
  };

  const approveReset = async (requestId: string, targetEmpId: string) => {
    setIsUploading(true);
    
    try {
      const response = await fetch('/api/admin/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          empId: targetEmpId,
          adminEmail: currentUser?.email
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'فشل في الاتصال بالخادم');
      }

      // Mark request as approved in Firestore
      await updateDoc(doc(db, 'password_reset_requests', String(requestId)), {
        status: 'approved',
        updatedAt: serverTimestamp(),
      });
      
      // Update system_roles to require password change
      await updateDoc(doc(db, 'system_roles', String(targetEmpId)), {
        needsPasswordChange: true,
        isTempPassword: true
      });
      
      setStatus({ 
        type: 'success', 
        msg: `✅ تم تصفير كلمة المرور للموظف ${targetEmpId} لتعود وتكون: sirte@1234` 
      });
      fetchPasswordRequests();
    } catch (err: any) {
      console.error(err);
      setStatus({ type: 'error', msg: `❌ فشل إعادة الضبط: ${err.message}` });
    } finally {
      setIsUploading(false);
    }
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setStatus(null);

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        
        let allRows: any[] = [];
        wb.SheetNames.forEach(wsname => {
          const ws = wb.Sheets[wsname];
          const data = XLSX.utils.sheet_to_json(ws) as any[];
          allRows = [...allRows, ...data];
        });

        const CHUNK_SIZE = 15;
        const totalItems = allRows.length;
        const totalBatches = Math.ceil(totalItems / CHUNK_SIZE);
        setUploadProgress({ current: 0, total: totalBatches });

        let count = 0;

        for (let i = 0; i < totalItems; i += CHUNK_SIZE) {
          const chunk = allRows.slice(i, i + CHUNK_SIZE);
          const batch = writeBatch(db);
          setUploadProgress({ current: Math.floor(i / CHUNK_SIZE) + 1, total: totalBatches });

          chunk.forEach((row) => {
            const normalizedRow: any = {};
            Object.keys(row).forEach(key => {
              const normalizedKey = key.trim().toLowerCase();
              normalizedRow[normalizedKey] = row[key];
            });

            const id = String(normalizedRow.empid || normalizedRow['رقم التوظيف'] || '');
            const name = String(normalizedRow.empname || normalizedRow['اسم الموظف'] || '');
            const sect = String(
              normalizedRow.empsection || 
              normalizedRow.section || 
              normalizedRow.empdept || 
              normalizedRow.dept || 
              normalizedRow['القسم'] || 
              normalizedRow['الإدارة'] || 
              ''
            );
            
            if (id && id !== 'undefined' && id.trim() !== '') {
              const extraRef = doc(db, 'manufacturing_extra_master', String(id.trim()));
              batch.set(extraRef, {
                EmpID: id.trim(),
                EmpName: name,
                EmpSection: sect,
                updatedAt: serverTimestamp()
              }, { merge: true });
              count++;
            }
          });

          await batch.commit();
        }

        if (count === 0) throw new Error('لم يتم العثور على بيانات صالحة في جميع صفحات الملف');

        setStatus({ type: 'success', msg: `تم رفع ملف مرجع التصنيع بنجاح. تم استيراد بيانات ${count} موظف عبر ${totalBatches} دفعة.` });
      } catch (err: any) {
        console.error('Excel Import Error:', err);
        setStatus({ type: 'error', msg: 'فشل في استيراد ملف مرجع التصنيع.' });
      } finally {
        setIsUploading(false);
        setUploadProgress(null);
      }
    };
    reader.readAsBinaryString(file);
  };

  const handleSearch = async () => {
    if (!empId) return;
    const cleanId = empId.trim();
    setLoading(true);
    setIsManual(false);
    try {
      // 1. Fetch from both sources in parallel for efficiency
      const [primarySnap, extraSnap] = await Promise.all([
        getDoc(doc(db, 'employees', String(cleanId))),
        getDoc(doc(db, 'manufacturing_extra_master', String(cleanId)))
      ]);
      
      let finalName = '';
      let finalSection = '';
      let foundInPrimary = false;

      if (primarySnap.exists()) {
        const data = primarySnap.data() as Employee;
        finalName = data.EmpName || '';
        finalSection = data.EmpSection || data.EmpDept || '';
        foundInPrimary = true;
      }

      if (extraSnap.exists()) {
        const data = extraSnap.data();
        // Prefer Lookup Table for Section if Primary is empty or if user explicitly wants lookup data
        if (!finalName) finalName = data.EmpName || '';
        if (!finalSection) finalSection = data.EmpSection || '';
      }

      if (finalName) {
        setEmpName(finalName);
        setSection(finalSection);
        setFoundEmp(foundInPrimary ? (primarySnap.data() as Employee) : null);
        setIsManual(!foundInPrimary);
        
        setStatus({ 
          type: 'success', 
          msg: `تم جلب بيانات الموظف [${finalName}] بقسم [${finalSection || 'غير محدد'}].` 
        });
      } else {
        setFoundEmp(null);
        setIsManual(true);
        setEmpName('');
        setSection('');
        setStatus(null);
      }
    } catch (err) {
      console.error('Search Logic Error:', err);
    } finally {
      setLoading(false);
    }
  };

  const grantPermission = async () => {
    const cleanId = empId.trim();
    if (!cleanId || !empName || !section) {
      alert('يرجى إكمال جميع البيانات.');
      return;
    }

    try {
      setLoading(true);
      
      // We will only insert into Firestore roles here, allowing the Login screen activation flow 
      // or the manual auth fetch to create the user with sirte@1234.
      
      // Try to create the user in Auth first with default password 'sirte@1234' via server
      try {
        const response = await fetch('/api/admin/reset-password', {
           method: 'POST',
           headers: { 'Content-Type': 'application/json' },
           body: JSON.stringify({
             empId: cleanId,
             adminEmail: currentUser?.email
           }),
        });

        if (!response.ok) {
           throw new Error("Server API restricted");
        }
      } catch (authErr: any) {
         console.warn("Backend API restricted, attempting fallback via Client SDK secondary app...", authErr);
         try {
            const tempEmail = `${cleanId}@sirte.com`;
            await createUserWithEmailAndPassword(secondaryAuth, tempEmail, 'sirte@1234');
            await secondaryAuth.signOut(); // Ensure we don't hold the secondary session
         } catch (clientErr: any) {
            console.warn("Client SDK fallback creation also failed (User might already exist or weak pass):", clientErr);
         }
      }

      // Use cleanId as the document ID in system_roles
      await setDoc(doc(db, 'system_roles', String(cleanId)), {
        empId: cleanId,
        empName,
        section,
        role: selectedRole,
        createdAt: serverTimestamp(),
        needsPasswordChange: true // Mandatory for first login
      });
      setStatus({ type: 'success', msg: `تم منح صلاحية [${selectedRole}] للموظف بنجاح.` });
      fetchSystemRoles();
      // Reset
      setEmpId('');
      setEmpName('');
      setSection('');
      setFoundEmp(null);
      setIsManual(false);
    } catch (err) {
      setStatus({ type: 'error', msg: 'فشل في حفظ الصلاحية.' });
    } finally {
      setLoading(false);
    }
  };

  const [deletingRole, setDeletingRole] = useState<{uid: string, empId: string, name: string} | null>(null);

  const removeRole = async () => {
    if (!deletingRole) return;
    setLoading(true);
    try {
      
      // Try backend deletion first
      try {
         await fetch('/api/admin/delete-user', {
           method: 'POST',
           headers: { 'Content-Type': 'application/json' },
           body: JSON.stringify({ empId: deletingRole.empId })
         });
      } catch (authErr: any) {
         console.warn("API delete user failed, proceeding.", authErr);
      }

      await deleteDoc(doc(db, 'system_roles', String(deletingRole.uid)));

      setStatus({ type: 'success', msg: '✅ تم مسح الصلاحيات نهائياً بنجاح.' });
      fetchSystemRoles();
    } catch (err: any) {
      console.error('Delete Role Error:', err);
      setStatus({ type: 'error', msg: `فشل الحذف: ${err.message}` });
    } finally {
      setLoading(false);
      setDeletingRole(null);
    }
  };

  const updateRole = async (id: string, newRole: string) => {
    try {
      setLoading(true);
      await updateDoc(doc(db, 'system_roles', String(id)), {
        role: newRole,
        updatedAt: serverTimestamp()
      });
      setEditingId(null);
      fetchSystemRoles();
      setStatus({ type: 'success', msg: 'تم تحديث الصلاحية بنجاح.' });
    } catch (err) {
      console.error(err);
      setStatus({ type: 'error', msg: 'فشل في تحديث الصلاحية.' });
    } finally {
      setLoading(false);
    }
  };

  const ROLE_OPTIONS = [
    "موظف",
    "موظف وحدة إدارية - المصفاة",
    "مراقب المصفاة",
    "موظف وحدة إدارية - الميثانول",
    "مراقب الميثانول",
    "موظف وحدة إدارية - معمل الغاز",
    "مراقب معمل الغاز",
    "مدير",
    "Super Admin"
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-700" dir="rtl">
      {/* Excel Manufacturing Reference Import (NEW) */}
      {isSuperAdmin && (
        <div className="bento-card border-[#38bdf8]/30 bg-[#38bdf8]/5 mb-6">
          {uploadProgress && (
            <div className="mb-4 animate-in fade-in duration-300">
               <div className="flex justify-between items-center mb-1 px-1">
                  <span className="text-[10px] font-bold text-[#38bdf8]">جاري استيراد المرجع... ({uploadProgress.current} / {uploadProgress.total})</span>
                  <span className="text-[10px] font-mono text-[#94a3b8]">{Math.round((uploadProgress.current / uploadProgress.total) * 100)}%</span>
               </div>
               <div className="h-1 w-full bg-black/40 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-[#38bdf8] transition-all duration-300" 
                    style={{ width: `${(uploadProgress.current / uploadProgress.total) * 100}%` }}
                  />
               </div>
            </div>
          )}
          <div className="flex flex-col md:flex-row justify-between items-center gap-4">
            <div className="flex items-center gap-3">
               <div className="p-2 bg-[#38bdf8]/20 rounded-lg"><Table className="w-5 h-5 text-[#38bdf8]" /></div>
               <div>
                 <h3 className="text-sm font-bold text-[#f8fafc]">رفع ملف مرجع التصنيع (Lookup Table)</h3>
                 <p className="text-[10px] text-[#94a3b8]">رفع ملف الإدارة الشامل لاستخدامه كمرجع للبيانات عند إضافة حسابات فردية.</p>
               </div>
            </div>
            <label className="shrink-0 cursor-pointer group">
              <div className="bg-[#38bdf8] hover:bg-[#38bdf8]/90 text-[#0f172a] font-black px-6 py-3 rounded-xl transition-all flex items-center gap-2 shadow-lg shadow-[#38bdf8]/10 text-xs">
                <UploadCloud className="w-4 h-4 group-hover:animate-bounce" />
                {isUploading ? 'جاري الرفع...' : 'رفع ملف مرجع التصنيع'}
              </div>
              <input type="file" className="hidden" accept=".xlsx, .xls" onChange={handleExcelUpload} disabled={isUploading} />
            </label>
          </div>
        </div>
      )}



      {/* Password Reset Requests (NEW) */}
      {canManageResets && passwordRequests.length > 0 && (
        <div className="bento-card border-orange-500/30 bg-orange-500/5 mb-6 animate-pulse">
           <div className="bento-title flex items-center gap-2 text-orange-400">
             <Key className="w-4 h-4" /> طلبات إعادة ضبط كلمة المرور المعلقة
           </div>
           <div className="space-y-3">
             {passwordRequests.map(req => (
               <div key={req.id} className="flex items-center justify-between p-3 bg-black/40 rounded-xl border border-white/5">
                 <div className="flex items-center gap-3">
                   <div className="w-8 h-8 rounded-full bg-orange-500/20 flex items-center justify-center text-orange-400 font-bold text-[10px]">{req.empId}</div>
                   <div>
                     <p className="text-xs font-bold text-[#f8fafc]">طلب إعادة ضبط الحساب</p>
                     <p className="text-[10px] text-[#94a3b8] font-mono" style={{ fontFamily: 'Georgia' }}>{req.empId} • {req.createdAt?.toDate?.().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</p>
                   </div>
                 </div>
                 <div className="flex items-center gap-2">
                   <button 
                     onClick={() => approveReset(req.id, req.empId)}
                     className="px-4 py-1.5 bg-green-500 text-white font-bold rounded-lg text-[10px] flex items-center gap-1 hover:bg-green-600 transition-all"
                   >
                     <Check className="w-3 h-3" /> موافقة
                   </button>
                   <button 
                     onClick={async () => {
                       await updateDoc(doc(db, 'password_reset_requests', String(req.id)), { status: 'rejected' });
                       fetchPasswordRequests();
                     }}
                     className="px-4 py-1.5 bg-white/5 text-red-400 font-bold rounded-lg text-[10px] hover:bg-white/10 transition-all"
                   >
                     رفض
                   </button>
                 </div>
               </div>
             ))}
           </div>
        </div>
      )}

      {/* Adder Section */}
      {canManageRoles && (
        <div className="bento-card border-[#fbbf24]/20 bg-[#fbbf24]/5">
          <div className="bento-title flex items-center gap-2 text-[#fbbf24]"><UserPlus className="w-4 h-4" /> إدارة صلاحيات الوصول (RBAC)</div>
          <p className="text-[10px] text-[#94a3b8] mb-6">يمكنك هنا البحث عن موظف لمنحه صلاحيات محددة، أو تسجيل موظف مسبقاً إذا لم تتوفر بياناته بعد.</p>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div className="space-y-1.5">
              <label className="text-[9px] text-[#94a3b8] pr-1">رقم التوظيف (EmpID)</label>
              <div className="relative">
                <input 
                  value={empId}
                  onChange={e => setEmpId(e.target.value)}
                  className="w-full bg-black/40 border border-white/10 rounded-lg py-2.5 px-3 text-[11px] outline-none focus:border-[#fbbf24] font-mono"
                  placeholder="أدخل الرقم للحث التلقائي..."
                />
                {loading && (
                  <div className="absolute left-3 top-1/2 -translate-y-1/2">
                    <div className="w-3 h-3 border-2 border-[#fbbf24] border-t-transparent rounded-full animate-spin"></div>
                  </div>
                )}
              </div>
            </div>

            {(foundEmp || isManual) && (
              <>
                <div className="space-y-1.5 animate-in slide-in-from-right duration-300">
                  <label className="text-[9px] text-[#94a3b8] pr-1">الاسم الرباعي</label>
                  <input 
                    value={empName}
                    onChange={e => setEmpName(e.target.value)}
                    readOnly={!!foundEmp}
                    className={`w-full bg-black/40 border border-white/10 rounded-lg py-2.5 px-3 text-[11px] outline-none ${!!foundEmp ? 'opacity-60 cursor-not-allowed' : 'focus:border-[#fbbf24]'}`}
                    placeholder="الاسم يدوياً..."
                  />
                </div>
                <div className="space-y-1.5 animate-in slide-in-from-right duration-500">
                  <label className="text-[9px] text-[#94a3b8] pr-1">الإدارة / القسم</label>
                  <input 
                    value={section}
                    onChange={e => setSection(e.target.value)}
                    readOnly={!!foundEmp}
                    className={`w-full bg-black/40 border border-white/10 rounded-lg py-2.5 px-3 text-[11px] outline-none ${!!foundEmp ? 'opacity-60 cursor-not-allowed' : 'focus:border-[#fbbf24]'}`}
                    placeholder="القسم يدوياً..."
                  />
                </div>
                <div className="space-y-1.5 animate-in slide-in-from-right duration-700">
                  <label className="text-[9px] text-[#94a3b8] pr-1">الصلاحية المطلوبة</label>
                    <select 
                      value={selectedRole}
                      onChange={e => setSelectedRole(e.target.value)}
                      className="w-full bg-[#0f172a] border border-white/10 rounded-lg py-2.5 px-3 text-[11px] outline-none focus:border-[#fbbf24]"
                    >
                      {ROLE_OPTIONS.map(opt => (
                        <option key={opt} value={opt}>
                          {opt === 'موظف' ? 'موظف (Regular Employee)' : opt}
                        </option>
                      ))}
                    </select>
                </div>
              </>
            )}
          </div>

          {(foundEmp || isManual) && (
            <button 
              onClick={grantPermission}
              className="mt-6 w-full md:w-auto bg-[#fbbf24] text-black font-black px-8 py-3 rounded-xl text-xs flex items-center justify-center gap-2 hover:scale-[1.02] transition-all shadow-lg shadow-[#fbbf24]/10"
            >
              <Shield className="w-4 h-4" /> منح الصلاحية وحفظ السجل
            </button>
          )}

          {status && (
            <div className={`fixed top-8 mt-4 left-1/2 w-full max-w-md -translate-x-1/2 z-[100] shadow-2xl flex items-center justify-center gap-3 p-4 rounded-xl text-sm font-bold animate-in slide-in-from-top-5 duration-300 border-2 backdrop-blur-md ${status.type === 'success' ? 'bg-[#22c55e]/90 text-white border-[#22c55e]' : 'bg-red-500/90 text-white border-red-500'}`}>
              {status.type === 'success' ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertCircle className="w-5 h-5 shrink-0" />}
              <span>{status.msg}</span>
            </div>
          )}
        </div>
      )}

      {/* Roles List */}
      {canManageRoles && (
        <div className="bento-card border-white/5 bg-black/20">
          <div className="bento-title flex justify-between items-center">
            <div className="flex items-center gap-2"><UserCheck className="w-4 h-4" /> قائمة الصلاحيات الحالية</div>
            <span className="text-[10px] bg-white/5 px-2 py-0.5 rounded text-[#94a3b8]">{systemRoles.length} مستخدم</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="text-[#94a3b8] border-b border-white/5 text-[10px] uppercase">
                  <th className="pb-3 px-3 font-medium">الموظف</th>
                  <th className="pb-3 px-3 font-medium">رقم التوظيف</th>
                  <th className="pb-3 px-3 font-medium">القسم/الإدارة</th>
                  <th className="pb-3 px-3 font-medium">نوع الصلاحية</th>
                  <th className="pb-3 px-3 font-medium text-left">الإجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {systemRoles.map(r => (
                  <tr key={r.uid} className="hover:bg-white/2 transition-colors group">
                    <td className="py-4 px-3 text-[#f8fafc] font-bold">{r.empName}</td>
                    <td className="py-4 px-3 font-mono text-[#fbbf24]/80">{r.empId}</td>
                    <td className="py-4 px-3 text-[#94a3b8]">{r.section}</td>
                    <td className="py-4 px-3">
                      {editingId === r.empId ? (
                        <select 
                          value={editingRole}
                          onChange={e => setEditingRole(e.target.value)}
                          className="bg-slate-900 border border-[#fbbf24]/50 rounded px-1 py-0.5 text-[10px] outline-none focus:border-[#fbbf24]"
                        >
                           {ROLE_OPTIONS.map(opt => (
                             <option key={opt} value={opt}>
                               {opt === 'موظف' ? 'موظف (Regular Employee)' : opt}
                             </option>
                           ))}
                        </select>
                      ) : (
                        <span className="px-2 py-1 bg-[#fbbf24]/10 text-[#fbbf24] text-[9px] rounded-md font-bold border border-[#fbbf24]/20">
                          {r.role}
                        </span>
                      )}
                    </td>
                    <td className="py-4 px-3 text-left">
                      <div className="flex items-center justify-end gap-1">
                        {editingId === r.empId ? (
                          <>
                            <button 
                              onClick={() => updateRole(r.empId, editingRole)}
                              className="p-1.5 bg-green-500/20 text-green-400 rounded-lg hover:bg-green-500/30 transition-all"
                            >
                              <Save className="w-3 h-3" />
                            </button>
                            <button 
                              onClick={() => setEditingId(null)}
                              className="p-1.5 bg-white/5 text-[#94a3b8] rounded-lg hover:bg-white/10 transition-all"
                            >
                               <X className="w-3 h-3" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button 
                              onClick={() => {
                                setEditingId(r.empId);
                                setEditingRole(r.role);
                              }} 
                              className="p-1.5 text-[#38bdf8] hover:bg-[#38bdf8]/10 rounded-lg transition-all opacity-0 group-hover:opacity-100"
                            >
                              <Settings2 className="w-4 h-4" />
                            </button>
                            <button 
                              onClick={() => setDeletingRole({ uid: r.uid!, empId: r.empId, name: r.empName })} 
                              className="p-1.5 text-red-500 hover:bg-red-500/10 rounded-lg transition-all opacity-100 group-hover:opacity-100"
                            >
                              <Trash2 className="w-5 h-5 drop-shadow-md" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {systemRoles.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-[#94a3b8] italic text-[11px]">
                      لا توجد حسابات مخصصة حالياً.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {deletingRole && (
        <ConfirmDialog
          message={`هل أنت متأكد من حذف حساب "${deletingRole.name}" وسحب كافة الصلاحيات؟`}
          onConfirm={removeRole}
          onCancel={() => setDeletingRole(null)}
          danger={true}
        />
      )}
    </div>
  );
}
