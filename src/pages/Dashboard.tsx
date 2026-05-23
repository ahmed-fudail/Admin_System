import React, { useState, useEffect, Suspense, lazy } from 'react';
import { useAuthStore } from '../store/authStore';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { BroadcastManager } from '../components/BroadcastManager';
import { LogOut, Search, FileText, Users, Settings, Database, Activity, Shield, User as UserIcon, LayoutDashboard, Database as DbIcon, ChevronLeft, Info, X, Settings2, Eye, EyeOff, AlertCircle, Archive, Clock, PencilLine, Trash2, Download, Filter, ShieldAlert, Bell, Megaphone, Plus } from 'lucide-react';
import { db } from '../lib/firebase';
import { collection, getDocs, query, where, or, and, onSnapshot, doc, getDoc, deleteDoc, limit, getCountFromServer, updateDoc } from 'firebase/firestore';
import { handleFirestoreError, OperationType } from '../lib/firestore-errors';
import { parseDynamicDate } from '../lib/dateUtils';
import { getPendingInboxQuery } from '../lib/inboxHelpers';
import { usePreferences } from '../context/PreferencesContext';

import type { DocumentTemplate } from '../components/AdminDataTools';
const AdminDataTools = lazy(() => import('../components/AdminDataTools'));
const RoleManager = lazy(() => import('../components/RoleManager'));
const ArchiveTab = lazy(() => import('../components/ArchiveTab'));
const ManagerApprovalsTab = lazy(() => import('../components/ManagerApprovalsTab'));
const BulkPermitsTab = lazy(() => import('../components/BulkPermitsTab'));
const AppraisalsTab = lazy(() => import('../components/AppraisalsTab'));
const ESignTab = lazy(() => import('../components/ESignTab'));
const BroadcastMessage = lazy(() => import('../components/BroadcastMessage'));
import SettingsModal from '../components/SettingsModal';
import { Employee } from '../types';
import { UserProfileModal } from '../components/UserProfileModal';
import { formatIfExcelDate } from '../lib/dateUtils';
import { isTemplateVisible } from '../lib/permissions';
import { useTranslationMap } from '../hooks/useTranslationMap';
import TranslationManagerModal from '../components/TranslationManagerModal';
import ExecutiveDashboard from '../components/ExecutiveDashboard';

const safeIncludes = (target: any, searchString: string): boolean => {
  if (typeof target !== 'string' || typeof searchString !== 'string') return false;
  return target.toLowerCase().includes(searchString.toLowerCase());
};

export default function Dashboard() {
  const { user, logout } = useAuthStore();
  const [showForm, setShowForm] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [currentTab, setCurrentTab] = useState<'overview' | 'executive' | 'admin' | 'users' | 'archive' | 'requests' | 'bulk_permits' | 'drafts' | 'appraisals' | 'esign' | 'broadcast'>('overview');
  
  // Real Data State
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [totalEmployeesCount, setTotalEmployeesCount] = useState<number | null>(null);
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState<Employee | null>(null);
  const [draftToDelete, setDraftToDelete] = useState<string | null>(null);
  const [showFieldSelector, setShowFieldSelector] = useState(false);
  const [visibleFields, setVisibleFields] = useState<string[]>(['EmpID', 'EmpName', 'EmpDept', 'EmpJob']);
  
  // Dynamic Filters State
  type DynamicFilterRule = { id: string; field: string; value: string };
  const [dynamicFilters, setDynamicFilters] = useState<DynamicFilterRule[]>([]);
  
  // Announcements State
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [showBroadcastModal, setShowBroadcastModal] = useState(false);
  const [editAnnouncementData, setEditAnnouncementData] = useState<any>(null);
  const [announcementToDelete, setAnnouncementToDelete] = useState<string | null>(null);
  
  // Heartbeat Effect
  useEffect(() => {
    if (!user?.empId) return;
    
    const updatePresence = async () => {
      try {
        await updateDoc(doc(db, "system_roles", user.empId), {
          lastSeen: new Date().toISOString(),
          isOnline: true
        });
      } catch (e) {
        // Silent catch for presence
      }
    };
    
    updatePresence();
    const interval = setInterval(updatePresence, 5 * 60 * 1000); // every 5 mins
    return () => clearInterval(interval);
  }, [user?.empId]);

  useEffect(() => {
    let active = true;
    const q = query(collection(db, 'system_announcements'));
    const unsubAnnouncements = onSnapshot(q, (snap) => {
      if (!active) return;
      const today = new Date().toISOString().split('T')[0];
      const items = snap.docs.map(d => ({ id: d.id, ...d.data() }) as any);
      
      const activeAnnouncements = items.filter(a => {
        if (a.expiresAt < today) return false;
        
        const isSysAdmin = safeIncludes(user?.role, 'Super Admin') || user?.empId === '8842' || user?.email === 'blurship@gmail.com';
        const isManager = safeIncludes(user?.role, 'مدير') || safeIncludes(user?.role, 'المدير') || safeIncludes(user?.role, 'مدير التصنيع');
        
        return isSysAdmin || isManager ||
          a.targetAudience === 'الجميع' || 
          (a.targetAudience === 'المراقبين' && safeIncludes(user?.role, 'مراقب')) ||
          (user?.section && safeIncludes(user.section, a.targetAudience)) ||
          (user?.department && safeIncludes(user.department, a.targetAudience)) ||
          a.createdBy === user?.empName;
      });
      
      setAnnouncements(activeAnnouncements);
    });

    return () => {
      active = false;
      unsubAnnouncements();
    };
  }, [JSON.stringify(user?.role), user?.section, user?.department]);

  interface FilterRule {
    id: string;
    columnKey: string;
    operator: string;
    value: string;
  }

  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [pendingPasswordResetsCount, setPendingPasswordResetsCount] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);
  const [myRequests, setMyRequests] = useState<any[]>([]);

  const [fillerTemplateId, setFillerTemplateId] = useState<string | null>(null);
  const [showMyRequestsPanel, setShowMyRequestsPanel] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showTranslationModal, setShowTranslationModal] = useState(false);
  const [moduleRbac, setModuleRbac] = useState<Record<string, string[]>>({});

  const { navLayout } = usePreferences();
  const { t, translations, ignoredKeys } = useTranslationMap();

  const [resumingDraftId, setResumingDraftId] = useState<string | null>(null);

  const handleResume = (req: any) => {
    setResumingDraftId(req.id);
    setFillerTemplateId(req.templateId);
    setCurrentTab('overview');
    setShowMyRequestsPanel(false);
  };

  const handleDeleteDraft = (id: string) => {
    setDraftToDelete(id);
  };

  const confirmDeleteDraft = async () => {
    if (!draftToDelete) return;
    try {
      await deleteDoc(doc(db, 'form_requests', String(draftToDelete)));
      setDraftToDelete(null);
    } catch (e) {
      console.error(e);
      setDraftToDelete(null);
    }
  };

  const confirmDeleteAnnouncement = async () => {
    if (!announcementToDelete) return;
    try {
      await deleteDoc(doc(db, 'system_announcements', String(announcementToDelete)));
      setAnnouncementToDelete(null);
    } catch (e) {
      console.error(e);
      setAnnouncementToDelete(null);
    }
  };

  const renderDraftsTab = () => {
    const drafts = myRequests.filter(r => r.status === 'draft');

    if (drafts.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center py-20 bg-white/5 rounded-3xl border border-white/10 border-dashed">
           <PencilLine className="w-12 h-12 text-slate-700 mb-4" />
           <p className="text-slate-400 font-bold">لا يوجد مسودات حالياً</p>
           <p className="text-slate-500 text-xs mt-1">المسودات التي تحفظها ستظهر هنا</p>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {drafts.map(draft => (
          <div key={draft.id} className="bento-card border-amber-500/20 bg-amber-500/5 hover:bg-amber-500/10 transition-all group">
            <div className="flex justify-between items-start mb-4">
              <div className="bg-amber-500/20 p-2 rounded-lg">
                <FileText className="w-5 h-5 text-amber-500" />
              </div>
              <button 
                type="button"
                onClick={() => handleDeleteDraft(draft.id)}
                className="p-1.5 hover:bg-red-500/20 text-slate-500 hover:text-red-400 rounded-md transition-colors"
                style={{ position: 'relative', zIndex: 10 }}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            
            <h3 className="text-white font-bold text-sm mb-1">{draft.templateName}</h3>
            <p className="text-[10px] text-slate-400 mb-4">موجه لـ: {draft.employeeName}</p>
            
            <div className="flex items-center justify-between pt-4 border-t border-white/5 mt-auto">
              <div className="flex items-center gap-1.5 text-slate-500">
                <Clock className="w-3 h-3" />
                <span className="text-[9px]">{draft.createdAt?.toDate?.()?.toLocaleDateString('ar-SA') || 'قيد المعالجة'}</span>
              </div>
              <button 
                type="button"
                onClick={() => handleResume(draft)}
                className="px-4 py-1.5 bg-amber-500 text-slate-900 rounded-lg text-[10px] font-bold hover:bg-amber-400 transition-colors shadow-lg shadow-amber-500/20 pointer-events-auto"
                style={{ position: 'relative', zIndex: 10 }}
              >
                استكمال
              </button>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const isGlobalAdmin = safeIncludes(user?.role, 'Super Admin') || user?.empId === '8842' || user?.email === 'blurship@gmail.com' || safeIncludes(user?.role, 'مدير');
  const isDeptAdmin = safeIncludes(user?.role, 'department_admin') || safeIncludes(user?.role, 'وحدة إدارية') || safeIncludes(user?.role, 'رئيس قسم');
  const isDeptSupervisor = safeIncludes(user?.role, 'department_supervisor') || safeIncludes(user?.role, 'مراقب');
  const safeRole: any = user?.role;
  const isEmployee = typeof safeRole === 'string' ? safeRole === 'موظف' : (Array.isArray(safeRole) && safeRole.length === 1 && safeRole[0] === 'موظف');

  const checkAccess = (moduleKey: string, defaultAccess: boolean) => {
    if (isGlobalAdmin) return true;
    if (moduleRbac[moduleKey]) {
      return moduleRbac[moduleKey].some((role: string) => safeIncludes(user?.role, role));
    }
    return defaultAccess;
  };

  const canManageData = checkAccess('manage_data', (isGlobalAdmin || isDeptAdmin || isDeptSupervisor) && !isEmployee);
  const canManageUsers = checkAccess('manage_users', (isGlobalAdmin || user?.empId === '5564') && !isEmployee);
  const canViewArchive = checkAccess('archive_tab', (isGlobalAdmin || isDeptAdmin || isDeptSupervisor) && !isEmployee);
  const canManageRequests = checkAccess('requests_tab', (user?.empId === '5564' || isGlobalAdmin || isDeptSupervisor || isDeptAdmin) && !isEmployee);
  const canViewBulkPermits = checkAccess('bulk_permits_tab', isGlobalAdmin || isDeptAdmin);
  const canViewAppraisals = checkAccess('appraisal_tab', isGlobalAdmin || isDeptSupervisor || safeIncludes(user?.role, 'منسق') || isDeptAdmin);
  const canSendBroadcast = isGlobalAdmin || (() => {
    const allowedBroadcastRoles = ['admin', 'super admin', 'مدير', 'مدير النظام', 'مسؤول'];
    const userRoleLower = user?.role ? String(user.role).toLowerCase() : '';
    return allowedBroadcastRoles.some(r => userRoleLower.includes(r));
  })();

  useEffect(() => {
    let unsubscribeRbac: ReturnType<typeof onSnapshot> | undefined;

    unsubscribeRbac = onSnapshot(doc(db, 'system_settings', 'modules_rbac'), (docSnap) => {
      if (docSnap.exists()) {
        setModuleRbac(docSnap.data() as Record<string, string[]>);
      }
    }, (err) => {
      handleFirestoreError(err, OperationType.GET, 'system_settings/modules_rbac');
    });

    fetchDashboardData();
    fetchTemplates();
    
    let active = true;
    let unsubRequests: (() => void) | undefined;
    let unsubPasswordResets: (() => void) | undefined;
    
    if (canManageRequests) {
      fetchPendingRequestsCount().then(u => {
        if (active) {
          unsubRequests = u;
        } else {
          u?.();
        }
      });
    }

    if (canManageUsers) {
      fetchPendingPasswordResetsCount().then(u => {
        if (active) {
          unsubPasswordResets = u;
        } else {
          u?.();
        }
      });
    }

    if (user?.empId) {
      const q = query(
        collection(db, 'form_requests'),
        where('requesterId', '==', user.empId)
      );
      const unsub = onSnapshot(q, (snap) => {
        const reqs = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        reqs.sort((a: any, b: any) => (b.createdAt?.toDate?.()?.getTime() || 0) - (a.createdAt?.toDate?.()?.getTime() || 0));
        if (active) setMyRequests(reqs);
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, 'form_requests');
      });
      return () => {
        active = false;
        unsubRequests?.();
        unsubPasswordResets?.();
        unsub();
        unsubscribeRbac?.();
      }
    }

    return () => {
      active = false;
      unsubRequests?.();
      unsubPasswordResets?.();
      unsubscribeRbac?.();
    };
  }, [currentTab, user?.empId, JSON.stringify(user?.role), user?.section, canManageRequests, canManageUsers]);

  const fetchPendingPasswordResetsCount = async () => {
    try {
      if (!canManageUsers) return;
      const q = query(
        collection(db, 'password_reset_requests'),
        where('status', '==', 'pending')
      );
      const unsub = onSnapshot(q, (snap) => {
        setPendingPasswordResetsCount(snap.size);
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, 'password_reset_requests');
      });
      return unsub;
    } catch (err) {
      console.error(err);
    }
  };

  const fetchPendingRequestsCount = async () => {
    let active = true;
    let unsub: any;
    
    try {
      const q = getPendingInboxQuery(db, user, isGlobalAdmin || false);
      if (!q) return;

      unsub = onSnapshot(q, (snap) => {
        if (active) setPendingRequestsCount(snap.size);
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, 'form_requests');
      });
      return () => {
          active = false;
          unsub?.();
      };
    } catch (err) {
      console.error(err);
    }
  };

  const fetchDashboardData = async () => {
    setLoading(true);
    setLocalError(null);
    try {
      const userRoleFullStr = user?.role || '';
      const isGlobal = userRoleFullStr === 'Super Admin' || user?.empId === '8842' || user?.email === 'blurship@gmail.com' || safeIncludes(userRoleFullStr, 'مدير إدارة') || userRoleFullStr === 'مدير';
      const isDeptAdminOrSupervisor = safeIncludes(userRoleFullStr, 'وحدة إدارية') || safeIncludes(userRoleFullStr, 'مراقب') || safeIncludes(userRoleFullStr, 'رئيس قسم');
      
      let roleDeptKeyword = '';
      if (safeIncludes(userRoleFullStr, 'مصفا')) roleDeptKeyword = 'المصفاة';
      else if (safeIncludes(userRoleFullStr, 'ميثانول')) roleDeptKeyword = 'الميثانول';
      else if (safeIncludes(userRoleFullStr, 'غاز')) roleDeptKeyword = 'معمل الغاز';

      const userSection = user?.section || roleDeptKeyword || '';

      console.log('[Dashboard] Fetch Context:', { email: user?.email, role: userRoleFullStr, userSection, isGlobal });

      const employeesCol = collection(db, 'employees');
      
      try {
        if (isGlobal) {
          const countSnap = await getCountFromServer(employeesCol);
          setTotalEmployeesCount(countSnap.data().count);
        } else if (isDeptAdminOrSupervisor && userSection) {
          const countSnap = await getCountFromServer(query(employeesCol, where('EmpSection', '==', userSection)));
          setTotalEmployeesCount(countSnap.data().count);
        } else {
          setTotalEmployeesCount(1);
        }
      } catch (countErr) {
        console.error('Error fetching dashboard count:', countErr);
        setTotalEmployeesCount(null);
      }

      let emps: Employee[] = [];
      if (isEmployee) {
        // 1. Regular Employee: Use getDoc (avoid list permissions issues)
        console.log('[Dashboard] Employee Fetch (Single Document)');
        try {
          const empId = user?.empId || 'none';
          const docSnap = await getDoc(doc(db, 'employees', String(empId)));
          if (docSnap.exists()) {
            emps = [docSnap.data() as Employee];
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `employees/${user?.empId}`);
        }
      } else if (isGlobal || user?.email === 'blurship@gmail.com' || user?.empId === '8842') {
        // 2. Global Admin: Fetch all
        console.log('[Dashboard] Global Fetch (Admin)');
        try {
          const snap = await getDocs(query(employeesCol, limit(50)));
          emps = snap.docs.map(d => d.data() as Employee);
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, 'employees');
        }
      } else if (isDeptAdminOrSupervisor && userSection && userSection !== 'none') {
        // 3. Department Admin/Supervisor: Fetch via filter
        console.log('[Dashboard] Section Filtered Fetch:', userSection);
        const filteredQ = query(employeesCol, where('EmpSection', '==', userSection), limit(50));
        try {
          const snap = await getDocs(filteredQ);
          emps = snap.docs.map(d => d.data() as Employee);
        } catch (err: any) {
          console.warn('[Dashboard] Filtered fetch failed, trying individual fallback.', err);
          try {
            const empId = user?.empId || 'none';
            const docSnap = await getDoc(doc(db, 'employees', String(empId)));
            if (docSnap.exists()) {
              emps = [docSnap.data() as Employee];
            }
          } catch (fbErr) {
            handleFirestoreError(fbErr, OperationType.GET, `employees/${user?.empId}/fallback`);
          }
        }
      } else {
        // 4. Default: fetch self
        console.log('[Dashboard] Default Fetch (Self Only)');
        try {
          const empId = user?.empId || 'none';
          const docSnap = await getDoc(doc(db, 'employees', String(empId)));
          if (docSnap.exists()) {
            emps = [docSnap.data() as Employee];
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `employees/${user?.empId}/default`);
        }
      }
      
      setEmployees(emps);
    } catch (error: any) {
      console.error('Dashboard Data Fetch Critical:', error);
      if (error?.message?.includes('permissions')) {
        setLocalError('⚠️ خطأ في الصلاحيات المتطابقة مع قواعد الخادم.');
      }
    } finally {
      setLoading(false);
    }
  };

  const fetchTemplates = async () => {
    try {
      const q = collection(db, 'document_templates');
      const snap = await getDocs(q);
      
      const fetchedTemplates = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as DocumentTemplate));
      const rawTemplates = fetchedTemplates.filter(t => {
        // 1. Hide appraisals
        if (t.name.includes('تقييم') || t.name.includes('Appraisal') || t.name.includes('appraisal')) {
          return false;
        }
        return true;
      });
      setTemplates(rawTemplates);
    } catch (err) {
      console.error('Templates fetch error:', err);
    }
  };

  const executeDBSearch = async (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) {
      await fetchDashboardData();
      return;
    }
    
    setLoading(true);
    setLocalError(null);
    console.log("[Dashboard Search DB] Term:", term);
    
    try {
      let results: Employee[] = [];
      const employeesCol = collection(db, "employees");
      const isNumeric = /^\d+$/.test(trimmed);

      if (isNumeric) {
        const queriesToTry = [
          query(employeesCol, where('EmpID', '==', Number(trimmed))),
          query(employeesCol, where('empId', '==', Number(trimmed))),
          query(employeesCol, where('EmpID', '==', String(trimmed))),
          query(employeesCol, where('empId', '==', String(trimmed)))
        ];

        for (const q of queriesToTry) {
          const snap = await getDocs(q);
          if (!snap.empty) {
            results = snap.docs.map(d => d.data() as Employee);
            break; 
          }
        }
      } else {
        const nameQ = query(
          employeesCol,
          where("EmpName", ">=", trimmed),
          where("EmpName", "<=", trimmed + '\uf8ff'),
          limit(50)
        );
        const nameSnap = await getDocs(nameQ);
        results = nameSnap.docs.map((doc) => doc.data() as Employee);
      }

      if (results.length === 0) {
        alert("لم يتم العثور على بيانات.");
      }

      const userRoleFullStr = String(user?.role || "");
      const isGlobalOrManager = userRoleFullStr === 'Super Admin' || user?.empId === '8842' || user?.email === 'blurship@gmail.com' || safeIncludes(userRoleFullStr, 'مدير إدارة') || safeIncludes(userRoleFullStr, 'مدير');
      
      let roleDeptKeyword = "";
      if (safeIncludes(userRoleFullStr, "مصفا")) roleDeptKeyword = "المصفاة";
      else if (safeIncludes(userRoleFullStr, "ميثانول")) roleDeptKeyword = "الميثانول";
      else if (safeIncludes(userRoleFullStr, "غاز")) roleDeptKeyword = "معمل الغاز";
      const userSection = user?.section || roleDeptKeyword || "";

      // Post filter to enforce RBAC if not global admin
      if (!isGlobalOrManager) {
        results = results.filter(e => e.EmpSection === userSection || e.EmpDept === userSection || e.EmpSection === user?.department);
      }
      
      setEmployees(results);
    } catch (err: any) {
      console.error("Dashboard Search DB error:", err);
      setLocalError("حدث خطأ أثناء البحث في قاعدة البيانات.");
    } finally {
      setLoading(false);
    }
  };

  const allAvailableKeys = React.useMemo(() => {
    const keys = new Set<string>();
    employees.forEach(emp => {
      Object.keys(emp).forEach(key => {
        if (!['id', 'createdAt', 'updatedAt', 'userId', '_lastUpdated'].includes(key) && !ignoredKeys.includes(key)) {
          keys.add(key);
        }
      });
    });
    return Array.from(keys).sort();
  }, [employees, ignoredKeys]);

  const filteredEmployees = React.useMemo(() => {
    return employees.filter(emp => {
      for (const rule of dynamicFilters) {
        if (!rule.field || !rule.value) continue;
        const empVal = String(emp[rule.field as keyof Employee] || "").toLowerCase();
        const ruleVal = rule.value.toLowerCase();
        if (!empVal.includes(ruleVal)) {
          return false;
        }
      }
      return true;
    });
  }, [employees, dynamicFilters]);

  const allAvailableFields = employees.length > 0 ? Object.keys(employees[0]) : [];

  const toggleField = (field: string) => {
    setVisibleFields(prev => 
      prev.includes(field) ? prev.filter(f => f !== field) : [...prev, field]
    );
  };

  const handleExportExcel = async () => {
    try {
      const ExcelJS = await import('exceljs');
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('موظفين');
      
      // Set headers specifically based on visible fields or all available if user desires. But user said:
      // "Set the headers based on the currently visible (toggled) columns from the user's view"
      const columns = ['EmpID', 'EmpName', ...visibleFields.filter(f => f !== 'EmpID' && f !== 'EmpName')];
      
      worksheet.columns = columns.map(key => ({
        header: t(key),
        key: key,
        width: 20
      }));

      filteredEmployees.forEach(emp => {
        const rowData: Record<string, any> = {};
        columns.forEach(key => {
          rowData[key] = emp[key as keyof Employee] || '';
        });
        worksheet.addRow(rowData);
      });

      // Style header row
      worksheet.getRow(1).font = { bold: true };
      
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Employee_Report_${new Date().toISOString().split('T')[0]}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to export to excel:', err);
      alert('حدث خطأ أثناء تصدير الملف');
    }
  };

  const today = new Date().toISOString().split('T')[0];
  const hasActiveDelegation = Boolean(user?.delegation && user.delegation.expiresAt >= today);

  const visibleTemplates = templates.filter(template => 
    isTemplateVisible(template, user?.role || '')
  );

  return (
    <div className="min-h-screen flex flex-col">
      {user?.isQuotaFallback && (
        <div className="bg-amber-950/90 border-b border-amber-500/20 px-4 py-3 sm:px-6 w-full text-center flex items-center justify-center gap-2 text-amber-200 text-xs sm:text-xs sticky top-0 z-[100] backdrop-blur font-sans">
          <AlertCircle className="w-4 h-4 text-amber-500 animate-pulse shrink-0" />
          <span>تنبيه الحصة اليومية: تم الوصول للحد الأقصى لعمليات القراءة لـ Firebase اليوم. تم تفعيل وضع التشغيل الاحتياطي لضمان استمرارية عمل التطبيق بشكل طبيعي دون انقطاع.</span>
        </div>
      )}
      <div className={`flex-1 flex ${navLayout === 'vertical' ? 'flex-col lg:flex-row' : 'flex-col'} font-sans`}>
        {/* Bento Header */}
        <header className={`sticky top-0 z-50 border-[rgba(148,163,184,0.2)] bg-[#0f172a]/80 backdrop-blur-md w-full h-auto min-h-[70px] px-4 py-3 sm:px-6 flex flex-col gap-4 border-b mb-4 lg:mb-0 ${
          navLayout === 'vertical' 
            ? 'lg:w-[260px] lg:h-screen lg:flex-col lg:items-stretch lg:px-5 lg:py-6 lg:border-l lg:border-b-0 lg:shrink-0 lg:justify-between' 
            : 'lg:h-[70px] lg:flex-row lg:items-center lg:justify-between'
        }`}>
        <div className={`flex items-center justify-between w-full min-w-0 flex-row gap-4 ${
          navLayout === 'vertical' 
            ? 'lg:flex-col lg:items-stretch lg:gap-10' 
            : 'lg:flex-row lg:items-center lg:gap-6'
        }`}>
          <div className="flex items-center gap-3 shrink-0">
            <div className="w-8 h-8 bg-amber-500 rounded-md flex items-center justify-center font-bold text-slate-900 shadow-lg shadow-amber-500/20">S</div>
            <div className="hidden sm:block">
              <h1 className="text-[18px] font-black text-white leading-none tracking-tight">SirteFlow</h1>
              <p className="text-[10px] text-slate-400 mt-1 tracking-tighter uppercase font-mono">Sirte Oil Company</p>
            </div>
          </div>

          <nav className={`flex min-w-0 ${
            navLayout === 'vertical' 
              ? 'flex-row items-center gap-1 overflow-x-auto whitespace-nowrap custom-scrollbar flex-nowrap pb-1 lg:flex-col lg:gap-3 lg:items-stretch lg:overflow-visible lg:whitespace-normal' 
              : 'items-center gap-1 overflow-x-auto whitespace-nowrap custom-scrollbar flex-nowrap pb-1'
          }`}>
            <TabButton 
              active={currentTab === 'overview'} 
              onClick={() => setCurrentTab('overview')} 
              icon={<LayoutDashboard className="w-4 h-4" />} 
              label="نظرة عامة"
              isVertical={navLayout === 'vertical'}
            />
            {(isGlobalAdmin || safeIncludes(user?.role, 'مدير التصنيع')) && (
              <TabButton 
                active={currentTab === 'executive'} 
                onClick={() => setCurrentTab('executive')} 
                icon={<Activity className="w-4 h-4" />} 
                label="اللوحة التنفيذية"
                isVertical={navLayout === 'vertical'}
              />
            )}
            <div className="relative">
              <TabButton 
                active={currentTab === 'drafts'} 
                onClick={() => setCurrentTab('drafts')} 
                icon={<PencilLine className="w-4 h-4" />} 
                label="مسوداتي"
                isVertical={navLayout === 'vertical'}
              />
              {myRequests.filter(r => r.status === 'draft').length > 0 && (
                <span className={`absolute bg-amber-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center border-2 border-[#0f172a] animate-pulse ${navLayout === 'vertical' ? 'left-2 top-1/2 -translate-y-1/2 px-1.5 py-0.5 min-w-5 h-5' : '-top-1 -right-1 w-4 h-4'}`}>
                  {myRequests.filter(r => r.status === 'draft').length}
                </span>
              )}
            </div>
            {canManageData && (
              <TabButton 
                active={currentTab === 'admin'} 
                onClick={() => setCurrentTab('admin')} 
                icon={<DbIcon className="w-4 h-4" />} 
                label="إدارة البيانات والقوالب"
                isVertical={navLayout === 'vertical'}
              />
            )}
            {canViewArchive && (
              <TabButton 
                active={currentTab === 'archive'} 
                onClick={() => setCurrentTab('archive')} 
                icon={<Archive className="w-4 h-4" />} 
                label="الأرشيف الإداري"
                isVertical={navLayout === 'vertical'}
              />
            )}
            {canManageRequests && (
              <div className="relative">
                <TabButton 
                  active={currentTab === 'requests'} 
                  onClick={() => setCurrentTab('requests')} 
                  icon={<FileText className="w-4 h-4" />} 
                  label="طلبات النماذج الواردة"
                  isVertical={navLayout === 'vertical'}
                />
                {pendingRequestsCount > 0 && (
                  <span className={`absolute bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center border-2 border-[#0f172a] animate-bounce ${navLayout === 'vertical' ? 'left-2 top-1/2 -translate-y-1/2 px-1.5 py-0.5 min-w-5 h-5' : '-top-1 -right-1 w-4 h-4'}`}>
                    {pendingRequestsCount}
                  </span>
                )}
              </div>
            )}
            {canManageUsers && (
              <div className="relative">
                <TabButton 
                  active={currentTab === 'users'} 
                  onClick={() => setCurrentTab('users')} 
                  icon={<Users className="w-4 h-4" />} 
                  label="إدارة المستخدمين"
                  isVertical={navLayout === 'vertical'}
                />
                {pendingPasswordResetsCount > 0 && (
                  <span className={`absolute bg-orange-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center border-2 border-[#0f172a] animate-bounce ${navLayout === 'vertical' ? 'left-2 top-1/2 -translate-y-1/2 px-1.5 py-0.5 min-w-5 h-5' : '-top-1 -right-1 w-4 h-4'}`}>
                    {pendingPasswordResetsCount}
                  </span>
                )}
              </div>
            )}
            {canViewBulkPermits && (
              <TabButton 
                active={currentTab === 'bulk_permits'} 
                onClick={() => setCurrentTab('bulk_permits')} 
                icon={<FileText className="w-4 h-4" />} 
                label="إصدار التصاريح الجماعية"
                isVertical={navLayout === 'vertical'}
              />
            )}
            {canViewAppraisals && (
              <TabButton 
                active={currentTab === 'appraisals'} 
                onClick={() => setCurrentTab('appraisals')} 
                icon={<FileText className="w-4 h-4" />} 
                label="التقييم السنوي"
                isVertical={navLayout === 'vertical'}
              />
            )}
            <TabButton 
              active={currentTab === 'esign'} 
              onClick={() => setCurrentTab('esign')} 
              icon={<Download className="w-4 h-4" />} 
              label="E-Sign توقيع"
              isVertical={navLayout === 'vertical'}
            />
            {canSendBroadcast && (
              <TabButton 
                active={currentTab === 'broadcast'} 
                onClick={() => setCurrentTab('broadcast')} 
                icon={<Megaphone className="w-4 h-4" />} 
                label="بث الإشعارات الفورية"
                isVertical={navLayout === 'vertical'}
              />
            )}
          </nav>
        </div>

        <div className={`flex flex-col gap-3 w-full lg:w-auto ${
          navLayout === 'vertical' 
            ? 'lg:mt-auto lg:flex-col lg:gap-4 lg:bg-[#1e293b]/50 lg:p-4 lg:border lg:border-white/5 lg:rounded-xl lg:text-right' 
            : 'lg:flex-row lg:items-center lg:gap-4'
        }`}>
          {/* Row 1 on mobile: Control Icons */}
          <div className="order-1 lg:order-2 flex items-center gap-1 justify-center bg-white/[0.03] p-1 rounded-xl border border-white/5 lg:bg-transparent lg:p-0 lg:border-0 shrink-0">
            {(isGlobalAdmin || safeIncludes(user?.role, 'مدير التصنيع')) && (
              <button 
                onClick={() => setShowBroadcastModal(true)}
                className="p-2 hover:bg-emerald-500/10 text-[#94a3b8] hover:text-emerald-400 rounded-lg transition-all"
                title="نظام التعاميم والإعلانات الذكي"
              >
                <Megaphone className="w-4 h-4" />
              </button>
            )}
            {isGlobalAdmin && (
              <button 
              onClick={() => setShowTranslationModal(true)}
              className="p-2 hover:bg-[#38bdf8]/10 text-emerald-400 hover:text-emerald-300 rounded-lg transition-all"
              title="إدارة التسميات والترجمة"
              >
                <FileText className="w-4 h-4" />
              </button>
            )}
            <button 
              onClick={() => setShowSettingsModal(true)}
              className="p-2 hover:bg-[#38bdf8]/10 text-[#94a3b8] hover:text-[#38bdf8] rounded-lg transition-all"
              title="إعدادات العرض والتفضيلات"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button 
              onClick={() => setShowProfileModal(true)}
              className="p-2 hover:bg-[#fbbf24]/10 text-[#94a3b8] hover:text-[#fbbf24] rounded-lg transition-all"
              title="الملف الشخصي"
            >
              <UserIcon className="w-4 h-4" />
            </button>
            <button 
              onClick={logout}
              className="p-2 hover:bg-red-500/10 text-red-400/70 hover:text-red-400 rounded-lg transition-all"
              title="تسجيل الخروج"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>

          {/* Desktop divider */}
          {navLayout === 'horizontal' && <div className="hidden lg:block w-[1px] h-6 bg-[rgba(148,163,184,0.2)] mx-2"></div>}

          {/* Row 2 on mobile: User Info & Badge */}
          <div className="order-2 lg:order-1 flex flex-col sm:flex-row items-center gap-2 sm:gap-3 text-center lg:text-right w-full lg:w-auto">
            <div className="flex justify-center shrink-0">
              <span className="status-badge py-1 px-2.5 text-[10px] font-bold text-[#fbbf24] border border-[#fbbf24]/30 bg-[#fbbf24]/5 rounded-lg whitespace-nowrap">Role: {user?.role}</span>
            </div>
            
            <div className={navLayout === 'vertical' ? 'block lg:hidden xl:block' : 'block'}>
              <p className="text-xs sm:text-sm font-bold text-[#f8fafc] max-w-[280px] sm:max-w-none truncate sm:whitespace-normal">
                {user?.empId === '8842' ? 'مصمم النظام' : (user?.employeeData?.EmpName || user?.empName || 'مستخدم النظام')}
              </p>
              <p className="text-[10px] text-[#94a3b8] font-mono leading-none mt-1">ID: {user?.empId}</p>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 p-5 max-w-[1600px] mx-auto w-full">
        {announcements.length > 0 && (
          <div className="mb-4 flex flex-col gap-2">
            {announcements.map(announcement => (
              <div key={announcement.id} className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 px-4 py-3 rounded-xl text-xs flex items-center justify-between gap-3 group">
                <div className="flex items-center gap-3">
                  <Megaphone className="w-5 h-5 shrink-0 text-emerald-400 animate-pulse" />
                  <div>
                    <p className="font-bold mb-0.5">📢 إشعار هام ({(announcement.createdBy === 'أحمد المصراتي' || announcement.createdBy === 'Ahmed Fadeel' || announcement.createdBy === '8842') ? 'مصمم النظام' : announcement.createdBy})</p>
                    <p className="text-[11px] opacity-90 text-[#a7f3d0]">{announcement.message}</p>
                  </div>
                </div>
                {(isGlobalAdmin || safeIncludes(user?.role, 'مدير التصنيع')) && (
                  <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button 
                      onClick={() => { setEditAnnouncementData(announcement); setShowBroadcastModal(true); }}
                      className="p-1.5 hover:bg-emerald-500/20 text-emerald-500 hover:text-emerald-300 rounded-md transition-colors"
                      title="تعديل التعميم"
                    >
                      <PencilLine className="w-4 h-4" />
                    </button>
                    <button 
                      onClick={() => setAnnouncementToDelete(announcement.id)}
                      className="p-1.5 hover:bg-red-500/20 text-red-500 hover:text-red-400 rounded-md transition-colors"
                      title="حذف التعميم"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        
        {hasActiveDelegation && (
          <div className="mb-4 bg-blue-500/10 border border-blue-500/30 text-blue-400 px-4 py-3 rounded-xl text-xs flex items-center gap-3">
            <Bell className="w-6 h-6 shrink-0 text-blue-400 animate-pulse" />
            <div>
              <p className="font-bold mb-0.5">إشعار تفويض نشط</p>
              <p className="text-[11px] opacity-90 text-[#bae6fd]">لقد تم تفويضك بصلاحيات <span className="font-bold text-white">{user?.delegation?.grantedRole}</span> نيابةً عن <span className="font-bold text-white">{user?.delegation?.grantedByName}</span>، ويسري هذا التفويض حتى تاريخ <span className="font-bold text-white">{user?.delegation?.expiresAt}</span>.</p>
            </div>
          </div>
        )}
        
        {localError && (
          <div className="mb-4 bg-red-500/10 border border-red-500/20 text-red-500 px-4 py-3 rounded-xl text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            <span>{localError}</span>
            <button onClick={() => setLocalError(null)} className="mr-auto text-[10px] hover:underline">إخفاء</button>
          </div>
        )}
        {currentTab === 'overview' && !fillerTemplateId ? (
          <main className={isEmployee ? "grid grid-cols-1 md:grid-cols-3 gap-6 max-w-6xl mx-auto" : "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4"}>
            
            {/* Profile & My Requests Column */}
            <div className="flex flex-col gap-6 col-span-1">
              {/* Profile Card */}
              <div className="bento-card bg-gradient-to-br from-slate-800 to-slate-900 border-white/5">
                <div className="bento-title text-amber-500 mb-4 border-b border-amber-500/20 pb-2">
                  <UserIcon className="w-4 h-4" /> {isEmployee ? 'بيانات الموظف' : 'بيانات الجلسة'}
                </div>
                <div className="flex flex-col gap-2 text-right">
                  <h2 className="text-2xl font-black text-white leading-tight">
                    {user?.empId === '8842' ? 'مصمم النظام' : (user?.employeeData?.EmpName || user?.empName || 'مستخدم النظام')}
                  </h2>
                  <div className="flex items-center justify-between mt-2 p-2 bg-black/40 rounded-lg border border-white/5">
                     <span className="text-[10px] text-slate-400">رقم التوظيف</span>
                     <span className="text-xs font-bold text-slate-200">{user?.empId}</span>
                  </div>
                  <div className="flex items-center justify-between mt-1 p-2 bg-black/40 rounded-lg border border-white/5">
                     <span className="text-[10px] text-slate-400">القسم / الإدارة</span>
                     <span className="text-xs font-bold text-amber-400">{user?.section || 'غير محدد'}</span>
                  </div>
                </div>
                {!isEmployee && (
                   <div className="mt-3 px-2 py-1 bg-[#38bdf8]/10 text-[#38bdf8] text-[10px] rounded text-center font-medium">
                     ✓ نطاق الوصول: {isGlobalAdmin ? 'كامل المنظومة' : 'مقيد بالقسم'}
                   </div>
                )}
              </div>

              {/* My Requests (Outbox) - Moved to left sidebar */}

              {/* Stats Card (for non-employees) */}
              {!isEmployee && (
                <div className="bento-card">
                  <div className="bento-title"><Activity className="w-4 h-4" /> إحصائيات القسم</div>
                  <div className="mt-2 text-right">
                    <div className="text-4xl font-black text-[#38bdf8]">{loading || totalEmployeesCount === null ? '...' : totalEmployeesCount}</div>
                    <p className="text-[11px] text-[#94a3b8] mt-1 font-medium italic">إجمالي الموظفين في النطاق الحالي</p>
                  </div>
                </div>
              )}
            </div>

            {/* Forms Card */}
            <div className={`bento-card overflow-y-auto ${isEmployee ? 'col-span-1 md:col-span-2' : 'md:col-span-2 md:row-span-2 min-h-[400px]'}`}>
              <div className="bento-title"><FileText className="w-4 h-4" /> النماذج الإدارية المؤتمتة</div>
              
              <div className="space-y-4">
                {visibleTemplates.length === 0 ? (
                  <div className="py-12 text-center text-[#94a3b8] italic text-[11px] border border-dashed border-white/5 rounded-xl">
                    لا توجد نماذج مرفوعة حالياً. يرجى التوجه لتبويب الإدارة لرفع النماذج.
                  </div>
                ) : (
                  visibleTemplates
                    .filter(t => !t.name.includes('تصريح') && !t.name.includes('التصاريح') && !t.name.includes('جماعي'))
                    .map(t => (
                      <FormItem 
                        key={t.id}
                        title={t.name.split('.')[0]} 
                        sub={`نموذج الكتروني مؤتمت ${!t.allowSelfService ? '(مخصص)' : ''}`} 
                        onClick={() => {
                          setFillerTemplateId(t.id);
                          setSelectedEmp(null);
                        }}
                      />
                    ))
                )}
                
                {/* Legacy / Special Hardcoded Forms removed to strictly use Dynamic Engine */}
              </div>
            </div>

            {!isEmployee && (
              <>
            <div className="bento-card md:col-span-2 md:row-span-2 flex flex-col relative">
              <div className="flex justify-between items-center mb-4">
                <div className="bento-title mb-0"><Search className="w-4 h-4" /> استعلام الموظفين (فلترة ديناميكية)</div>
                <button 
                  onClick={() => setShowFieldSelector(!showFieldSelector)}
                  className={`p-2 rounded-lg transition-all ${showFieldSelector ? 'bg-[#38bdf8] text-[#0f172a]' : 'bg-white/5 text-[#94a3b8] hover:bg-white/10'}`}
                  title="اختيار البيانات المطلوب إظهارها"
                >
                  <Settings2 className="w-4 h-4" />
                </button>
              </div>
              
              {showFieldSelector && (
                <div className="absolute top-14 left-6 right-6 z-20 bg-[#1e293b] border border-[#38bdf8]/30 rounded-xl p-4 shadow-2xl animate-in slide-in-from-top-2 duration-300">
                  <div className="flex justify-between items-center mb-3">
                    <span className="text-[10px] font-bold text-[#38bdf8] uppercase">تخصيص البيانات المعروضة</span>
                    <button onClick={() => setShowFieldSelector(false)}><X className="w-3 h-3 text-[#94a3b8]" /></button>
                  </div>
                  <div className="flex flex-wrap gap-2 max-h-[120px] overflow-y-auto pr-2 custom-scrollbar">
                    {allAvailableFields.map((field, fieldIdx) => (
                      <button 
                        key={`aaf-${fieldIdx}-${field}`}
                        onClick={() => toggleField(field)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-medium transition-all ${
                          visibleFields.includes(field) 
                          ? 'bg-[#38bdf8]/20 text-[#38bdf8] border border-[#38bdf8]/30' 
                          : 'bg-black/20 text-[#94a3b8] border border-white/5 hover:border-white/10'
                        }`}
                      >
                        {visibleFields.includes(field) ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        {t(field)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-3 mb-4 relative z-10">
                 <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full">
                   <div className="relative flex-1">
                     <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94a3b8]" />
                     <input 
                       type="text" 
                       placeholder="ابحث بالاسم أو رقم التوظيف..." 
                       className="w-full bg-[#0f172a] border border-[rgba(148,163,184,0.2)] rounded-lg py-3 pr-10 pl-4 text-xs outline-none focus:border-[#38bdf8] transition-all text-[#f8fafc]"
                       value={searchTerm}
                       onChange={(e) => setSearchTerm(e.target.value)}
                       onKeyDown={(e) => {
                         if (e.key === 'Enter') {
                           e.preventDefault();
                           executeDBSearch(searchTerm);
                         }
                       }}
                     />
                   </div>
                   <button
                     onClick={(e) => {
                       e.preventDefault();
                       executeDBSearch(searchTerm);
                     }}
                     className="bg-[#38bdf8] text-black hover:bg-[#38bdf8]/90 px-6 py-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 w-full sm:w-auto"
                     title="بحث تفصيلي في قاعدة البيانات"
                   >
                     <Search className="w-4 h-4" /> بحث
                   </button>
                   <button
                     onClick={handleExportExcel}
                     className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/50 hover:bg-emerald-500/30 px-4 py-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 w-full sm:w-auto"
                     title="تصدير النتائج إلى ملف Excel"
                   >
                     <Download className="w-4 h-4" /> تصدير Excel
                   </button>
                 </div>
               </div>

               {/* Dynamic Filter Builder */}
               <div className="mb-4 bg-black/20 border border-white/5 p-4 rounded-xl">
                 <div className="flex justify-between items-center mb-3">
                   <span className="text-xs font-bold text-[#f8fafc] flex items-center gap-2">
                     <Filter className="w-4 h-4" /> تصفية متقدمة (الفلاتر الديناميكية)
                   </span>
                   <button
                     onClick={() => setDynamicFilters(prev => [...prev, { id: Math.random().toString(36).substring(7), field: '', value: '' }])}
                     className="bg-[#38bdf8]/10 text-[#38bdf8] hover:bg-[#38bdf8]/20 px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1"
                   >
                     <Plus className="w-3 h-3" /> إضافة تصفية
                   </button>
                 </div>
                 
                 {dynamicFilters.length === 0 ? (
                   <div className="text-[10px] text-[#94a3b8] italic text-center py-2">لا توجد فلاتر نشطة. اضغط "إضافة تصفية" لتخصيص النتائج بناءً على الحقول المتاحة.</div>
                 ) : (
                   <div className="flex flex-col gap-2">
                     {dynamicFilters.map((rule, idx) => {
                       const uniqueValuesForField = rule.field 
                         ? Array.from(new Set(employees.map(e => String(e[rule.field as keyof Employee] || '')).filter(Boolean))).sort()
                         : [];
                       
                       return (
                         <div key={rule.id} className="flex gap-2 items-center bg-[#0f172a] p-2 rounded-lg border border-white/5">
                           <select
                             className="flex-1 bg-transparent border border-white/10 rounded-md py-1.5 px-3 text-xs text-white outline-none cursor-pointer"
                             value={rule.field}
                             onChange={(e) => {
                               const newFilters = [...dynamicFilters];
                               newFilters[idx].field = e.target.value;
                               newFilters[idx].value = ''; // reset value on field change
                               setDynamicFilters(newFilters);
                             }}
                           >
                             <option value="" className="bg-slate-900">-- اختر الحقل --</option>
                             {allAvailableKeys.map((k, kIdx) => (
                               <option key={`k-${kIdx}-${k}`} value={k} className="bg-slate-900">{t(k)}</option>
                             ))}
                           </select>
                           
                           {rule.field ? (
                             <div className="flex-1 relative">
                               <input
                                 className="w-full bg-transparent border border-white/10 rounded-md py-1.5 px-3 text-xs text-white outline-none focus:border-[#38bdf8]"
                                 placeholder="أدخل قيمة البحث أو اختر..."
                                 value={rule.value}
                                 onChange={(e) => {
                                   const newFilters = [...dynamicFilters];
                                   newFilters[idx].value = e.target.value;
                                   setDynamicFilters(newFilters);
                                 }}
                                 list={`datalist-${rule.id}`}
                               />
                               <datalist id={`datalist-${rule.id}`}>
                                 {uniqueValuesForField.map((val, vIdx) => (
                                   <option key={`op-${vIdx}-${val}`} value={val} />
                                 ))}
                               </datalist>
                             </div>
                           ) : (
                             <div className="flex-1 border border-white/5 rounded-md py-1.5 px-2 bg-white/5 text-[10px] text-[#94a3b8]">اختر حقلاً أولاً...</div>
                           )}
                           
                           <button
                             onClick={() => setDynamicFilters(prev => prev.filter(f => f.id !== rule.id))}
                             className="text-red-400 hover:bg-red-400/10 p-1.5 rounded-md transition-all shrink-0"
                             title="حذف هذه التصفية"
                           >
                             <Trash2 className="w-4 h-4" />
                           </button>
                         </div>
                       )
                     })}
                   </div>
                 )}
               </div>

               {/* Constrained scrollable table area */}
               <div className="flex-1 min-h-[300px] max-h-[500px] overflow-y-auto overflow-x-auto custom-scrollbar border border-white/5 rounded-xl bg-black/10">
                 <table className="w-full text-xs text-right border-collapse">
                   <thead>
                     <tr className="text-[#94a3b8] border-b border-[rgba(148,163,184,0.1)] sticky top-0 bg-[#0f172a] z-10">
                       <th className="py-4 px-3 font-medium">رقم التوظيف</th>
                       <th className="py-4 px-3 font-medium">الاسم</th>
                       {visibleFields.filter(f => f !== 'EmpID' && f !== 'EmpName').map((field, fIdx) => (
                         <th key={`th-${fIdx}-${field}`} className="py-4 px-3 font-medium">{t(field)}</th>
                       ))}
                       <th className="py-4 px-3 font-medium text-left">التفاصيل</th>
                     </tr>
                   </thead>
                   <tbody className="divide-y divide-[rgba(255,255,255,0.05)]">
                     {loading ? (
                        <tr><td colSpan={visibleFields.length + 1} className="py-10 text-center text-[#94a3b8]">جاري تحميل البيانات...</td></tr>
                     ) : filteredEmployees.length === 0 ? (
                        <tr><td colSpan={visibleFields.length + 1} className="py-10 text-center text-[#94a3b8]">لا توجد بيانات تطابق البحث</td></tr>
                     ) : (
                       filteredEmployees.map((emp, idx) => (
                         <tr key={`emp-${emp.EmpID}-${idx}`} className="hover:bg-white/2 cursor-default group transition-all text-[#f8fafc] border-b border-white/5 last:border-0 font-sans">
                           <td className="py-3 px-3 font-mono text-[#38bdf8]">{emp.EmpID}</td>
                           <td className="py-3 px-3 font-medium">{emp.EmpName}</td>
                           {visibleFields.filter(f => f !== 'EmpID' && f !== 'EmpName').map((field, fIdx) => (
                             <td key={`${field}-${fIdx}`} className="py-3 px-3 text-[#94a3b8]">{parseDynamicDate(emp[field as keyof typeof emp] || '---', field)}</td>
                           ))}
                           <td className="py-3 px-3 text-left">
                             <button 
                               onClick={() => setSelectedEmp(emp)}
                               className="text-[#38bdf8] hover:bg-[#38bdf8]/10 px-3 py-1 rounded-md text-[10px] font-bold transition-all border border-[#38bdf8]/20 flex items-center gap-1"
                             >
                               <Database className="w-3 h-3" />
                               كامل الملف
                             </button>
                           </td>
                         </tr>
                       ))
                     )}
                   </tbody>
                 </table>
               </div>
            </div>

            {/* System Logs (2x1) */}
            {/* Removed per user request */}

            {/* Access Rights Note (2x1) */}
            <div className="bento-card md:col-span-2 md:row-span-1 bg-[#38bdf8]/5 border-[#38bdf8]/20 group hover:bg-[#38bdf8]/10 transition-all cursor-pointer">
               <div className="flex items-start gap-4">
                  <ShieldIcon className="w-6 h-6 text-[#38bdf8] shrink-0 mt-1" />
                  <div>
                    <h4 className="text-[#38bdf8] font-bold text-sm mb-1 uppercase tracking-tight">صلاحيات الوصول المقيدة (RBAC)</h4>
                    <p className="text-[11px] text-[#94a3b8] leading-relaxed">
                      النظام يقوم بتطبيق الفلترة المعيارية تلقائياً. الموظف [ {user?.empId} ] يتبع لقسم [ {user?.section} ].
                      أنت ترى الآن البيانات المسموح بها فقط وفقاً لقوانين الأمن السيبراني لشركة سرت.
                    </p>
                  </div>
               </div>
            </div>
              </>
            )}

          </main>
        ) : currentTab === 'drafts' ? (
          renderDraftsTab()
        ) : currentTab === 'executive' ? (
          <Suspense fallback={<div className="p-8 text-center text-gray-500 font-bold animate-pulse">جاري تحميل الوحدة التنفيذية...</div>}>
             <ExecutiveDashboard totalTemplates={templates.length} onNavigate={setCurrentTab} />
          </Suspense>
        ) : currentTab === 'admin' ? (
          <Suspense fallback={<div className="p-8 text-center text-gray-500 font-bold animate-pulse">جاري تحميل الوحدة...</div>}>
            <AdminDataTools 
              initialTemplateId={fillerTemplateId} 
              resumeRequestId={resumingDraftId}
            />
          </Suspense>
        ) : fillerTemplateId ? (
          <div className="space-y-6">
             <button 
               onClick={() => {
                 setFillerTemplateId(null);
                 setResumingDraftId(null);
               }}
               className="bg-white/5 hover:bg-white/10 text-white px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-all"
             >
               <ChevronLeft className="w-4 h-4" /> العودة للرئيسية
             </button>
             <Suspense fallback={<div className="p-8 text-center text-gray-500 font-bold animate-pulse">جاري تحميل الوحدة...</div>}>
               <AdminDataTools 
                 initialTemplateId={fillerTemplateId} 
                 forcedEmpId={isEmployee ? user?.empId : null} 
                 isFillerOnly={true} 
                 resumeRequestId={resumingDraftId}
               />
             </Suspense>
          </div>
        ) : currentTab === 'archive' ? (
          <Suspense fallback={<div className="p-8 text-center text-gray-500 font-bold animate-pulse">جاري تحميل الوحدة...</div>}>
            <ArchiveTab />
          </Suspense>
        ) : currentTab === 'requests' ? (
          <Suspense fallback={<div className="p-8 text-center text-gray-500 font-bold animate-pulse">جاري تحميل الوحدة...</div>}>
            <ManagerApprovalsTab isGlobalAdmin={isGlobalAdmin} />
          </Suspense>
        ) : currentTab === 'bulk_permits' ? (
          <Suspense fallback={<div className="p-8 text-center text-gray-500 font-bold animate-pulse">جاري تحميل الوحدة...</div>}>
            <BulkPermitsTab isGlobalAdmin={isGlobalAdmin} />
          </Suspense>
        ) : currentTab === 'appraisals' ? (
          <Suspense fallback={<div className="p-8 text-center text-gray-500 font-bold animate-pulse">جاري تحميل الوحدة...</div>}>
            <AppraisalsTab isGlobalAdmin={isGlobalAdmin} userSection={user?.section || ''} />
          </Suspense>
        ) : currentTab === 'esign' ? (
          <Suspense fallback={<div className="p-8 text-center text-gray-500 font-bold animate-pulse">جاري تحميل الوحدة...</div>}>
            <ESignTab />
          </Suspense>
        ) : currentTab === 'broadcast' ? (
          <Suspense fallback={<div className="p-8 text-center text-gray-500 font-bold animate-pulse">جاري تحميل الوحدة...</div>}>
            <BroadcastMessage />
          </Suspense>
        ) : (
          <Suspense fallback={<div className="p-8 text-center text-gray-500 font-bold animate-pulse">جاري تحميل الوحدة...</div>}>
            <RoleManager />
          </Suspense>
        )}
      </div>

      {draftToDelete && (
        <ConfirmDialog 
          message="هل أنت متأكد من حذف هذه المسودة؟"
          onConfirm={confirmDeleteDraft}
          onCancel={() => setDraftToDelete(null)}
          danger={true}
        />
      )}

      {announcementToDelete && (
        <ConfirmDialog 
          message="هل أنت متأكد من حذف هذا التعميم؟"
          onConfirm={confirmDeleteAnnouncement}
          onCancel={() => setAnnouncementToDelete(null)}
          danger={true}
        />
      )}

      {/* Detail Modal */}
      {selectedEmp && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-300" dir="rtl">
           <div className="bg-[#1e293b] w-full max-w-2xl rounded-2xl border-4 border-double border-white/20 shadow-2xl overflow-hidden animate-in zoom-in duration-300 flex flex-col max-h-[90vh]">
              <div className="px-6 py-4 border-b border-white/5 flex justify-between items-center bg-[#0f172a]/50 shrink-0">
                 <div className="flex items-center gap-3">
                    <Info className="w-5 h-5 text-[#38bdf8]" />
                    <h3 className="text-lg font-bold text-[#f8fafc]">تفاصيل الموظف: {selectedEmp.EmpName}</h3>
                 </div>
                 <button onClick={() => setSelectedEmp(null)} className="p-2 hover:bg-white/5 rounded-full text-[#94a3b8] transition-colors">
                    <X className="w-5 h-5" />
                 </button>
              </div>
              <div className="p-6 overflow-y-auto">
                 <div className="grid grid-cols-1 md:grid-cols-2 gap-y-4 gap-x-8">
                    {Object.entries(selectedEmp)
                      .filter(([key]) => {
                        const label = translations?.[key];
                        return label && typeof label === 'string' && label.trim() !== '';
                      })
                      .map(([key, value]) => {
                      const displayLabel = translations[key];
                      let displayValue = formatIfExcelDate(value, key);
                      
                      // Convert YYYY-MM-DD back to DD/MM/YYYY for nicer user display if it was parsed
                      if (typeof displayValue === 'string' && displayValue.match(/^\d{4}-\d{2}-\d{2}$/)) {
                          const pts = displayValue.split('-');
                          displayValue = `${pts[2]}/${pts[1]}/${pts[0]}`;
                      }

                      return (
                      <div key={key} className="flex flex-col border-b border-white/5 pb-2 pl-[10px] pt-[4px]">
                        <span className="text-[10px] text-[#38bdf8] font-mono uppercase tracking-widest">
                          {displayLabel}
                        </span>
                        <span className="text-sm font-medium text-[#f8fafc]">{String(displayValue || '---')}</span>
                        {translations[key] && (
                          <span className="text-[9px] text-[#475569] font-mono mt-0.5">DB Key: {key}</span>
                        )}
                      </div>
                    )})}
                 </div>
              </div>
              <div className="p-4 bg-black/20 text-center shrink-0">
                 <p className="text-[10px] text-[#94a3b8] italic tracking-tight italic">جميع البيانات مسحوبة بجودة عالية من قاعدة بيانات ERP Industrial OS</p>
              </div>
           </div>
        </div>
      )}

      {showSettingsModal && <SettingsModal onClose={() => setShowSettingsModal(false)} />}
      {showTranslationModal && <TranslationManagerModal onClose={() => setShowTranslationModal(false)} availableKeys={allAvailableKeys} currentTranslations={translations} />}
      {showProfileModal && <UserProfileModal onClose={() => setShowProfileModal(false)} employees={employees} />}
      {showBroadcastModal && <BroadcastManager onClose={() => { setShowBroadcastModal(false); setEditAnnouncementData(null); }} editData={editAnnouncementData} />}

      {/* Left Sidebar Drawer - My Requests */}
      <div 
        className={`fixed left-0 top-0 h-full w-[320px] bg-[#0f172a]/90 backdrop-blur-md border-r border-[#38bdf8]/20 z-[60] shadow-2xl flex flex-col transform transition-all duration-300 ease-in-out hover:bg-[#0f172a] ${
          showMyRequestsPanel ? 'translate-x-0' : '-translate-x-full'
        }`}
        dir="rtl"
      >
        <div className="p-4 border-b border-white/10 flex justify-between items-center bg-[#1e293b]/50 cursor-pointer" onClick={() => setShowMyRequestsPanel(false)}>
           <div className="flex items-center gap-2 text-amber-500 font-bold">
             <Clock className="w-5 h-5" />
             حالة طلباتي المرسلة
           </div>
           <button className="p-1 hover:bg-white/10 rounded-lg">
             <X className="w-4 h-4 text-slate-400" />
           </button>
        </div>
        <div className="p-4 overflow-y-auto flex-1 space-y-3 custom-scrollbar">
          {myRequests.length === 0 ? (
            <div className="py-8 text-center text-slate-500 italic text-[11px] border border-dashed border-white/5 rounded-xl bg-black/20">لا توجد طلبات سابقة.</div>
          ) : (
            myRequests.map(req => (
              <div key={req.id} className="p-3 bg-slate-900/50 hover:bg-slate-800/50 transition-colors border border-white/5 rounded-xl text-right">
                <div className="flex justify-between items-start mb-2">
                  <span className="text-[10px] text-slate-400">{req.createdAt?.toDate?.()?.toLocaleString('ar-LY')}</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                    req.status === 'approved' ? 'bg-green-500/20 text-green-400 border border-green-500/20' : 
                    req.status === 'rejected' ? 'bg-red-500/20 text-red-400 border border-red-500/20' :
                    'bg-amber-500/20 text-amber-400 border border-amber-500/20'
                  }`}>
                    {req.status === 'approved' || (req.status === 'completed' && req.originalActionResult === 'approved') ? 'اعتمد ✅' : 
                     req.status === 'rejected' || (req.status === 'completed' && req.originalActionResult === 'rejected') ? 'رُفض ❌' : 
                     'قيد الانتظار ⏳'}
                  </span>
                </div>
                <h4 className="text-xs font-bold text-slate-300 mb-2 truncate" title={req.templateName}>{req.templateName || 'نموذج إداري'}</h4>
                
                {(req.status === 'completed' || req.handledByName) && (
                  <div className="mb-2 text-[10px] text-blue-400 flex items-center gap-1 justify-end">
                    <span>معالج بواسطة: {req.handledByName || 'المسؤول المختص'}</span>
                    <div className="w-1 h-1 bg-blue-500 rounded-full"></div>
                  </div>
                )}

                {req.managerComment && (
                  <div className="mt-2 p-2 bg-black/40 rounded border-r-2 border-amber-500/50">
                    <p className="text-[9px] text-amber-500/80 mb-0.5 font-bold">تعليق الإدارة:</p>
                    <p className="text-[11px] text-slate-300 font-medium leading-relaxed">{req.managerComment}</p>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Toggle Button for the Drawer - Only show if they have requests or are an employee */}
      {(myRequests.length > 0 || isEmployee) && (
        <button
          onClick={() => setShowMyRequestsPanel(!showMyRequestsPanel)}
          className={`fixed left-0 top-1/2 -translate-y-1/2 bg-[#1e293b] text-amber-500 p-2 rounded-r-xl border border-l-0 border-[#38bdf8]/30 shadow-xl z-[55] transition-all duration-300 ease-in-out ${
            showMyRequestsPanel ? 'translate-x-[320px] opacity-100' : 'translate-x-0 opacity-30 hover:opacity-100'
          } focus:outline-none`}
        >
          <div className="flex flex-col items-center gap-2">
            <Clock className="w-4 h-4" />
            <span style={{ writingMode: 'vertical-rl' }} className="text-[10px] font-bold pb-2 pt-2">طلباتي</span>
          </div>
        </button>
      )}
      </div>
    </div>
  );
}

function TabButton({ active, onClick, icon, label, isVertical = false }: { active: boolean, onClick: () => void, icon: any, label: string, isVertical?: boolean }) {
  return (
    <button 
      onClick={onClick}
      className={`flex items-center gap-2 md:gap-1.5 px-3 md:px-4 py-2.5 md:py-2 rounded-lg text-xs md:text-[11px] font-bold transition-all shrink-0 ${isVertical ? 'w-full justify-start' : ''} ${
        active 
        ? 'bg-[#38bdf8] text-[#0f172a]' 
        : 'text-[#94a3b8] hover:text-[#f8fafc] hover:bg-white/5'
      }`}
    >
      {icon}
      <span className={active || isVertical ? 'inline' : 'hidden sm:inline'}>{label}</span>
    </button>
  );
}

function FormItem({ title, sub, onClick, disabled = false }: { title: string, sub: string, onClick?: () => void, disabled?: boolean, key?: any }) {
  return (
    <div className="flex justify-between items-center p-3 border-b border-[rgba(148,163,184,0.1)] last:border-0 hover:bg-white/5 rounded-lg transition-all group">
      <div>
        <p className="text-xs font-bold text-[#f8fafc]">{title}</p>
        <p className="text-[10px] text-[#94a3b8] font-mono mt-0.5">{sub}</p>
      </div>
      <button 
        onClick={onClick}
        disabled={disabled}
        className={`px-3 py-1.5 rounded-md text-[10px] font-bold transition-all ${
          disabled 
          ? 'bg-slate-800 text-[#94a3b8] cursor-not-allowed opacity-50' 
          : 'bg-[#38bdf8] text-[#0f172a] hover:bg-[#38bdf8]/90 active:scale-95'
        }`}
      >
        {disabled ? 'قريباً' : 'بدء النموذج'}
      </button>
    </div>
  );
}

function LogEntry({ ts, msg }: { ts: string, msg: string }) {
  return (
    <div className="flex gap-2">
      <span className="text-[#38bdf8] shrink-0">[{ts}]</span>
      <span className="text-[#94a3b8] break-all">{msg}</span>
    </div>
  );
}

function ShieldIcon({ className }: { className?: string }) {
  return (
    <svg 
      className={className} 
      xmlns="http://www.w3.org/2000/svg" 
      width="24" height="24" viewBox="0 0 24 24" 
      fill="none" stroke="currentColor" strokeWidth="2" 
      strokeLinecap="round" strokeLinejoin="round"
    >
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
    </svg>
  );
}
