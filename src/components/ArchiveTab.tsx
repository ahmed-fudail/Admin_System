import React, { useState, useEffect } from 'react';
import { db } from '../lib/firebase';
import { collection, getDocs, query, where, orderBy, limit, or, doc, deleteDoc, writeBatch, onSnapshot } from 'firebase/firestore';
import { handleFirestoreError, OperationType } from '../lib/firestore-errors';
import { Archive, Search, Filter, Calendar, User, FileText, Building2, History, Trash2, AlertTriangle } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { ArchiveEntry } from '../types';
import { ConfirmDialog } from './ConfirmDialog';

export default function ArchiveTab() {
  const { user } = useAuthStore();
  const [entries, setEntries] = useState<ArchiveEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'archive' | 'audit_logs'>('archive');
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [logsLoading, setLogsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [confirmAction, setConfirmAction] = useState<{ type: 'single' | 'all'; id?: string; targetType?: 'archive' | 'audit_log' } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [employees, setEmployees] = useState<any[]>([]);
  
  const isGlobalAdmin = user?.role?.includes('Super Admin') || user?.empId === '8842' || user?.email === 'blurship@gmail.com' || user?.role?.includes('مدير');
  const isDeptAdmin = user?.role?.includes('department_admin') || user?.role?.includes('وحدة إدارية') || user?.role?.includes('رئيس قسم');
  const isDeptSupervisor = user?.role?.includes('department_supervisor') || user?.role?.includes('مراقب');

  useEffect(() => {
    fetchArchive();
    if (isGlobalAdmin) fetchAuditLogs();
    
    // Fetch employees for name mapping
    const unsub = onSnapshot(collection(db, 'employees'), (snap) => {
      setEmployees(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    return () => unsub();
  }, [JSON.stringify(user?.role)]);

  const fetchAuditLogs = async () => {
    if (!user || !isGlobalAdmin) { setLogsLoading(false); return; }
    setLogsLoading(true);
    try {
      const q = query(collection(db, 'system_audit_logs'), orderBy('timestamp', 'desc'), limit(150));
      const snap = await getDocs(q);
      setAuditLogs(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    } catch (err: any) {
      console.error('Fetch Audit Logs Error:', err);
      if (err?.code === 'permission-denied') {
         handleFirestoreError(err, OperationType.LIST, 'system_audit_logs');
      }
    } finally {
      setLogsLoading(false);
    }
  };

  const fetchArchive = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const archiveRef = collection(db, 'system_archive');
      
      // Derive departmental filter from Role as the primary standard
      const userRoleFullStr = user?.role || '';
      let roleDeptKeyword = '';
      if (userRoleFullStr.includes('مصفا')) roleDeptKeyword = 'المصفاة';
      else if (userRoleFullStr.includes('ميثانول')) roleDeptKeyword = 'الميثانول';
      else if (userRoleFullStr.includes('غاز')) roleDeptKeyword = 'معمل الغاز';
      else if (userRoleFullStr.includes('تصنيع')) roleDeptKeyword = 'التصنيع';
      
      const userSection = user?.section || roleDeptKeyword || '';

      console.log('[Archive] Session Info:', { 
        email: user?.email, 
        role: userRoleFullStr, 
        userSection, 
        isGlobal: isGlobalAdmin 
      });

      let q;
      if (isGlobalAdmin) {
        // Global view
        q = query(archiveRef, orderBy('timestamp', 'desc'), limit(100));
      } else if (userSection && userSection !== 'none') {
        console.log('[Archive] Applying Dept OR Filter:', userSection);
        // Robust query matching both standard fields to satisfy rule flexibility
        
        let targetSections = [userSection];
        if (userRoleFullStr.includes('مراقب') || isDeptSupervisor) {
           if (userSection === 'التصنيع' || userRoleFullStr.includes('التصنيع')) {
              targetSections = ['التصنيع', 'المصفاة', 'معمل الغاز', 'الميثانول'];
           }
        }

        q = query(
          archiveRef, 
          or(
            where('department', 'in', targetSections), 
            where('القسم', 'in', targetSections)
          ),
          orderBy('timestamp', 'desc'),
          limit(100)
        );
      } else {
        // Fallback for users with no clear section/role link
        q = query(
          archiveRef,
          where('uploaderId', '==', user?.empId || 'none'),
          orderBy('timestamp', 'desc'),
          limit(100)
        );
      }

      const snap = await getDocs(q);
      const fetchedEntries = snap.docs.map(doc => {
        const data = doc.data() as any;
        return { ...data, id: doc.id } as ArchiveEntry;
      });
      setEntries(fetchedEntries);
    } catch (err: any) {
      console.error('Fetch Archive Error:', err);
      if (err?.code === 'permission-denied') {
         handleFirestoreError(err, OperationType.LIST, 'system_archive');
      }
    } finally {
      setLoading(false);
    }
  };

  const filteredEntries = entries.filter(e => 
    e.uploaderName?.includes(searchTerm) || 
    e.recipientName?.includes(searchTerm) || 
    e.actionType?.includes(searchTerm) ||
    e.fileName?.includes(searchTerm) ||
    e.formName?.includes(searchTerm) ||
    (e as any).docTemplate?.includes(searchTerm) ||
    (e as any).userName?.includes(searchTerm)
  );

  const filteredLogs = auditLogs.filter(e => 
    e.userName?.includes(searchTerm) || 
    e.userEmail?.includes(searchTerm) || 
    e.action?.includes(searchTerm) ||
    e.description?.includes(searchTerm) ||
    e.templateName?.includes(searchTerm)
  );

  const handleDelete = async () => {
    if (!confirmAction || !isGlobalAdmin) return;
    setIsDeleting(true);
    try {
      const collectionName = confirmAction.targetType === 'audit_log' ? 'system_audit_logs' : 'system_archive';
      if (confirmAction.type === 'single' && confirmAction.id) {
        await deleteDoc(doc(db, collectionName, String(confirmAction.id)));
        if (collectionName === 'system_archive') {
          setEntries(prev => prev.filter(e => e.id !== confirmAction.id));
        } else {
          setAuditLogs(prev => prev.filter(e => e.id !== confirmAction.id));
        }
      } else if (confirmAction.type === 'all') {
        const snap = await getDocs(collection(db, collectionName));
        const batch = writeBatch(db);
        snap.docs.forEach(d => {
          batch.delete(d.ref);
        });
        await batch.commit();
        if (collectionName === 'system_archive') {
          setEntries([]);
        } else {
          setAuditLogs([]);
        }
      }
    } catch (err) {
      console.error('Delete Archive Error:', err);
    } finally {
      setIsDeleting(false);
      setConfirmAction(null);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-700 font-sans" dir="rtl">
      
      {/* Header & Search */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 bg-[#1e293b]/50 p-6 rounded-2xl border border-white/5">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-amber-500/10 rounded-2xl border border-amber-500/20">
              <Archive className="w-6 h-6 text-amber-500" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-[#f8fafc]">الأرشيف الإداري (Audit Trail)</h2>
              <p className="text-[10px] text-[#94a3b8] uppercase tracking-wider font-mono">
                {isGlobalAdmin ? 'عرض كامل المنظومة' : `أرشيف القسم: ${user?.section || user?.department}`}
              </p>
            </div>
          </div>

          {isGlobalAdmin && (
            <div className="flex bg-black/20 rounded-lg p-1 border border-white/5 mr-4">
              <button 
                onClick={() => setViewMode('archive')}
                className={`px-4 py-1.5 rounded-md text-sm font-bold transition-colors ${viewMode === 'archive' ? 'bg-[#38bdf8] text-white' : 'text-slate-400 hover:text-white'}`}
              >
                الأرشيف الإداري
              </button>
              <button 
                onClick={() => setViewMode('audit_logs')}
                className={`px-4 py-1.5 rounded-md text-sm font-bold transition-colors ${viewMode === 'audit_logs' ? 'bg-[#38bdf8] text-white' : 'text-slate-400 hover:text-white'}`}
              >
                سجل العمليات
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 w-full xl:w-auto">
          <div className="relative w-full md:w-96">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94a3b8]" />
            <input 
              type="text"
              placeholder="البحث في الأرشيف (بالاسم، الحركة، أو الملف)..."
              className="w-full bg-black/40 border border-white/10 rounded-xl py-3 pr-10 pl-4 text-xs outline-none focus:border-amber-500 transition-all text-[#f8fafc]"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          {isGlobalAdmin && (
            <button
              onClick={() => setConfirmAction({ type: 'all', targetType: viewMode === 'archive' ? 'archive' : 'audit_log' })}
              className="bg-red-500/10 text-red-500 hover:bg-red-500/20 border border-red-500/20 p-3 rounded-xl transition-all"
              title={viewMode === 'archive' ? "تفريغ الأرشيف" : "تفريغ سجل العمليات"}
            >
              <AlertTriangle className="w-5 h-5 mx-1" />
            </button>
          )}
        </div>
      </div>

      {viewMode === 'archive' ? (
        <div className="bento-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="text-[#94a3b8] border-b border-white/5 bg-black/20">
                  <th className="py-4 px-4 font-bold">التاريخ والوقت</th>
                  <th className="py-4 px-4 font-bold">نوع الحركة</th>
                  <th className="py-4 px-4 font-bold text-center">بواسطة</th>
                  <th className="py-4 px-4 font-bold">البيان (ملف / مستلم)</th>
                  <th className="py-4 px-4 font-bold">القسم</th>
                  {isGlobalAdmin && <th className="py-4 px-4 font-bold">إجراءات</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {loading ? (
                  <tr><td colSpan={isGlobalAdmin ? 6 : 5} className="py-12 text-center text-[#94a3b8]">جاري تحميل سجلات الأرشيف...</td></tr>
                ) : filteredEntries.length === 0 ? (
                  <tr><td colSpan={isGlobalAdmin ? 6 : 5} className="py-12 text-center text-[#94a3b8] italic">لا توجد حركات مسجلة حالياً.</td></tr>
                ) : (
                  filteredEntries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-white/2 transition-colors border-b border-white/5 last:border-0 group">
                      <td className="py-4 px-4">
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[#f8fafc] font-mono">
                            {entry.timestamp?.toDate ? entry.timestamp.toDate().toLocaleDateString('ar-SA') : '---'}
                          </span>
                          <span className="text-[10px] text-[#475569] font-mono">
                            {entry.timestamp?.toDate ? entry.timestamp.toDate().toLocaleTimeString('ar-SA') : '---'}
                          </span>
                        </div>
                      </td>
                      <td className="py-4 px-4">
                        <span className={`px-2 py-1 rounded-md text-[10px] font-bold ${
                          entry.actionType === 'رفع بيانات' ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' :
                          entry.actionType === 'إصدار نموذج' ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20' :
                          entry.actionType === 'حذف مستخدم' ? 'bg-red-500/10 text-red-500 border border-red-500/20' :
                          'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                        }`}>
                          {entry.actionType}
                        </span>
                      </td>
                      <td className="py-4 px-4 text-center">
                         <div className="flex items-center justify-center gap-2">
                            <User className="w-3 h-3 text-[#94a3b8]" />
                            <span className="font-semibold text-[#f8fafc]">{entry.uploaderName || (entry as any).userName || 'غير معروف'}</span>
                         </div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex flex-col gap-1">
                          {entry.fileName && (
                            <div className="flex items-center gap-1.5 text-[11px] text-[#f8fafc]">
                              <FileText className="w-3.5 h-3.5 text-blue-400" />
                              <span>الملف: {entry.fileName}</span>
                            </div>
                          )}
                          {(entry.formName || (entry as any).docTemplate) && (
                            <div className="flex items-center gap-1.5 text-[11px] text-amber-500">
                               <History className="w-3.5 h-3.5" />
                               <span>النموذج: {entry.formName || (entry as any).docTemplate}</span>
                            </div>
                          )}
                          {entry.recipientName && (
                            <div className="text-[10px] text-[#94a3b8] flex items-center gap-1">
                              <Filter className="w-3 h-3" />
                              <span>المستهدف: {entry.recipientName} ({entry.recipientId})</span>
                            </div>
                          )}
                          {(!entry.fileName && !entry.formName && !(entry as any).docTemplate && !entry.recipientName) && (
                             <span className="text-[10px] text-slate-500">لا يوجد بيان</span>
                          )}
                        </div>
                      </td>
                      <td className="py-4 px-4">
                         <div className="flex items-center gap-1.5 text-[#94a3b8]">
                            <Building2 className="w-3.5 h-3.5" />
                            <span>{entry.department || (entry as any).userSection || 'غير متوفر'}</span>
                         </div>
                      </td>
                      {isGlobalAdmin && (
                        <td className="py-4 px-4 text-left">
                          <button
                            onClick={() => setConfirmAction({ type: 'single', id: entry.id, targetType: 'archive' })}
                            className="p-1.5 bg-red-500/10 text-red-500 hover:bg-red-500/20 rounded-lg transition-colors border border-red-500/20 opacity-0 group-hover:opacity-100 focus:opacity-100"
                            title="حذف السجل"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-black/20 rounded-xl border border-white/5 overflow-hidden">
          <table className="w-full text-right text-sm">
            <thead className="bg-black/40 text-slate-300">
              <tr>
                <th className="p-4">التاريخ والوقت</th>
                <th className="p-4">اسم المستخدم</th>
                <th className="p-4">الدور</th>
                <th className="p-4">القسم</th>
                <th className="p-4">الإجراء</th>
                <th className="p-4">الوصف</th>
                <th className="p-4 text-center">حذف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {logsLoading ? (
                <tr><td colSpan={7} className="p-8 text-center text-slate-400">جاري التحميل...</td></tr>
              ) : filteredLogs.length === 0 ? (
                 <tr><td colSpan={7} className="p-8 text-center text-slate-400">لا يوجد سجل عمليات يطابق البحث.</td></tr>
              ) : (
                filteredLogs.map((log) => {
                  let resolvedName = log.userName && log.userName !== 'Unknown' ? log.userName : null;
                  if (!resolvedName) {
                     const extractedEmpId = (log.userId && log.userId !== 'Unknown') ? log.userId : (log.userEmail ? log.userEmail.split('@')[0] : null);
                     
                    const emp = employees.find(e => 
                      (extractedEmpId && String(e.EmpID) === String(extractedEmpId)) || 
                      (log.userEmail && log.userEmail !== 'Unknown' && (e.Email?.toLowerCase() === log.userEmail?.toLowerCase() || e.officialEmail?.toLowerCase() === log.userEmail?.toLowerCase()))
                    );
                    resolvedName = emp?.EmpName || emp?.Name || emp?.empName;
                  }
                  
                  // Default strictly to Arabic 'غير معروف' if Name could not be resolved
                  if (!resolvedName) {
                    resolvedName = 'غير معروف';
                  }

                  return (
                  <tr key={log.id} className="hover:bg-white/5 transition-colors border-t border-white/5 group">
                    <td className="p-4 text-slate-400">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[#f8fafc] font-mono whitespace-nowrap">
                          {log.timestamp?.toDate ? new Date(log.timestamp.toDate()).toLocaleDateString('ar-LY') : 'غير متوفر'}
                        </span>
                        <span className="text-[10px] text-[#475569] font-mono">
                          {log.timestamp?.toDate ? new Date(log.timestamp.toDate()).toLocaleTimeString('ar-LY') : ''}
                        </span>
                      </div>
                    </td>
                    <td className="p-4 text-white font-bold">{resolvedName}</td>
                    <td className="p-4 text-slate-300">{log.userRole}</td>
                    <td className="p-4 text-slate-300">{log.userSection}</td>
                    <td className="p-4 text-[#38bdf8] font-bold">{log.action || log.templateName}</td>
                    <td className="p-4 text-slate-300 max-w-xs truncate" title={log.description || log.action}>{log.description || '-'}</td>
                    <td className="p-4 text-center text-left">
                      <button 
                        onClick={() => setConfirmAction({ type: 'single', id: log.id, targetType: 'audit_log' })}
                        className="p-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-lg transition-colors border border-red-500/20 inline-flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100"
                        title="حذف السجل"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {confirmAction && (
        <ConfirmDialog
          message={
            confirmAction.type === 'all' 
              ? (confirmAction.targetType === 'audit_log' ? "هل أنت متأكد من رغبتك في تفريغ سجل العمليات بالكامل؟ لا يمكن التراجع." : "هل أنت متأكد من رغبتك في تفريغ الأرشيف بالكامل؟ لا يمكن التراجع عن هذا الإجراء.")
              : (confirmAction.targetType === 'audit_log' ? "هل أنت متأكد من حذف هذا السجل من العمليات؟" : "هل أنت متأكد من حذف هذا السجل من الأرشيف؟")
          }
          onConfirm={handleDelete}
          onCancel={() => setConfirmAction(null)}
          danger
        />
      )}
    </div>
  );
}
