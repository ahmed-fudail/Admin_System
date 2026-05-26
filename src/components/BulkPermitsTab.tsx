import React, { useState, useEffect } from 'react';
import { db } from '../lib/firebase';
import { collection, getDocs, addDoc, serverTimestamp, query, orderBy, where, deleteDoc, doc } from 'firebase/firestore';
import { handleFirestoreError, OperationType } from '../lib/firestore-errors';
import { Employee } from '../types';
import type { DocumentTemplate } from './AdminDataTools';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import { saveAs } from 'file-saver';
import { Search, Loader2, FileDown, CheckSquare, Square, Filter } from 'lucide-react';
import { History, Trash2 } from 'lucide-react';
import { useAuthStore } from '../store/authStore';

export default function BulkPermitsTab({ isGlobalAdmin }: { isGlobalAdmin: boolean }) {
  const { user } = useAuthStore();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [pastPermits, setPastPermits] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [dateInputs, setDateInputs] = useState({ StartDate: '', EndDate: '' });
  
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  
  // Filters
  const [jobTitleFilter, setJobTitleFilter] = useState('');
  const [sectionFilter, setSectionFilter] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  
  const [isGenerating, setIsGenerating] = useState(false);
  const [status, setStatus] = useState<{type: 'success' | 'error', msg: string} | null>(null);

  useEffect(() => {
    if (status) {
      const timer = setTimeout(() => setStatus(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [status]);

  useEffect(() => {
    fetchData();
  }, [JSON.stringify(user?.role), user?.section, isGlobalAdmin]);

  const fetchData = async () => {
    setLoading(true);
    try {
      // Fetch Employees
      let empsQuery = collection(db, 'employees');
      const empSnapshot = await getDocs(empsQuery);
      let emps: Employee[] = [];
      empSnapshot.forEach(doc => {
        emps.push({ id: doc.id, ...doc.data() } as unknown as Employee);
      });
      // Sort alphabetic
      emps.sort((a, b) => (a.EmpName || '').localeCompare(b.EmpName || '', 'ar'));

      // Scoping
      const isManager = isGlobalAdmin || user?.role === 'Super Admin' || user?.role?.includes('مدير');
      if (!isManager && user?.section) {
        emps = emps.filter(emp => emp.EmpSection === user.section);
      }
      setEmployees(emps);
      
      // Fetch Templates
      const tempSnapshot = await getDocs(collection(db, 'document_templates'));
      const temps: DocumentTemplate[] = [];
      tempSnapshot.forEach(doc => {
        temps.push({ id: doc.id, ...doc.data() } as DocumentTemplate);
      });
      // Filter only Bulk Permits templates
      const bulkTemps = temps.filter(t => t.name.includes('التصريح') || t.name.includes('التصاريح'));
      setTemplates(bulkTemps);

      // Fetch Past Permits
      const pastQ = query(
        collection(db, 'permits_archive'),
        where('issuerId', '==', user?.empId || ''),
        orderBy('issueDate', 'desc')
      );
      const pastSnap = await getDocs(pastQ);
      const past: any[] = [];
      pastSnap.forEach(doc => past.push({ id: doc.id, ...doc.data() }));
      setPastPermits(past);

    } catch (e) {
      console.error(e);
      handleFirestoreError(e, OperationType.GET, 'permits_archive');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setDateInputs({ StartDate: '', EndDate: '' });
  }, [selectedTemplateId]);

  const uniqueJobTitles = Array.from(new Set(employees.map(e => e.EmpJob))).filter(Boolean).sort();
  const uniqueSections = Array.from(new Set(employees.map(e => e.EmpDept))).filter(Boolean).sort();

  const filteredEmployees = employees.filter(emp => {
    if (jobTitleFilter && emp.EmpJob !== jobTitleFilter) return false;
    if (sectionFilter && emp.EmpDept !== sectionFilter) return false;
    if (searchFilter && !(String(emp.EmpName || "")?.includes(searchFilter) || String(emp.EmpID || "")?.includes(searchFilter))) return false;
    return true;
  });

  const toggleSelectAllFiltered = () => {
    const filteredIds = filteredEmployees.map(e => e.EmpID);
    const areAllSelected = filteredIds.every(id => selectedEmpIds.includes(id));
    if (areAllSelected) {
      setSelectedEmpIds(prev => prev.filter(id => !filteredIds.includes(id)));
    } else {
      const newSelected = new Set([...selectedEmpIds, ...filteredIds]);
      setSelectedEmpIds(Array.from(newSelected));
    }
  };

  const toggleSelectEmployee = (empId: string) => {
    setSelectedEmpIds(prev => 
      prev.includes(empId) ? prev.filter(id => id !== empId) : [...prev, empId]
    );
  };

  const base64ToArrayBuffer = (base64: string) => {
    const binaryString = window.atob(base64.split(',')[1] || base64);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes.buffer;
  };

  const generateBulk = async () => {
    if (!selectedTemplateId || selectedEmpIds.length === 0) return;
    setIsGenerating(true);
    setStatus(null);
    try {
      const template = templates.find(t => t.id === selectedTemplateId);
      if (!template) throw new Error("Template not found");

      const empsToProcess = selectedEmpIds
        .map(id => employees.find(e => e.EmpID === id))
        .filter(Boolean) as Employee[];

      const chunks = [];
      for (let i = 0; i < empsToProcess.length; i += 11) {
        chunks.push(empsToProcess.slice(i, i + 11));
      }

      const payload = {
        pages: chunks.map((chunk, chunkIndex) => ({
          StartDate: dateInputs.StartDate || "⚠️ لم يتم تحديد تاريخ",
          EndDate: dateInputs.EndDate || "⚠️ لم يتم تحديد تاريخ",
          pageBreak: chunkIndex < chunks.length - 1 ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : '',
          employees: chunk.map((emp: any, i) => ({
            index: String(i + 1),
            EmpName: String(emp.EmpName || emp.name || ""),
            empId: String(emp.EmpID || emp.id || ""),
            nationality: String(emp.Nationality || "ليبي"),
            department: "التصنيع"
          }))
        }))
      };

      const zip = new PizZip(base64ToArrayBuffer(template.content));
      const doc = new Docxtemplater(zip, {
          paragraphLoop: true,
          linebreaks: true,
      });

      console.log("Docxtemplater Payload:", payload);
      doc.render(payload);

      const out = doc.getZip().generate({
        type: "blob",
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      });

      saveAs(out, "Bulk_Permits.docx");

      try {
        await addDoc(collection(db, 'system_archive'), {
          actionType: 'توليد مستند (جماعي)',
          userId: user?.empId || 'Unknown',
          userName: user?.empName || 'Unknown',
          docTemplate: template.name,
          timestamp: serverTimestamp()
        });

        await addDoc(collection(db, 'permits_archive'), {
          permitType: 'تصريح نفطي مؤقت',
          issueDate: serverTimestamp(),
          StartDate: dateInputs.StartDate,
          EndDate: dateInputs.EndDate,
          issuerId: user?.empId || 'Unknown',
          employees: empsToProcess.map(emp => ({
            empId: emp.EmpID || emp.empId || "",
            empName: emp.EmpName || emp.empName || emp.name || ""
          }))
        });
      } catch (e) {
        console.error("Error archiving bulk permit:", e);
        handleFirestoreError(e, OperationType.WRITE, 'permits_archive');
      }

      setStatus({ type: 'success', msg: `تم إعداد وتحميل التصاريح بنجاح لعدد ${empsToProcess.length} موظف.` });
      // Refresh past permits silently
      const pastQ = query(
        collection(db, 'permits_archive'),
        where('issuerId', '==', user?.empId || ''),
        orderBy('issueDate', 'desc')
      );
      const pastSnap = await getDocs(pastQ);
      const past: any[] = [];
      pastSnap.forEach(doc => past.push({ id: doc.id, ...doc.data() }));
      setPastPermits(past);
    } catch (e: any) {
      handleFirestoreError(e, OperationType.GET, 'permits_archive');
      setStatus({ type: 'error', msg: e.message || 'حدث خطأ غير معروف' });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDeleteRecord = async (recordId: string) => {
    console.log("Attempting to delete record with ID:", recordId);
    try {
      await deleteDoc(doc(db, 'permits_archive', String(recordId)));
      setPastPermits(prev => prev.filter(record => record.id !== recordId));
      console.log("Successfully deleted!");
    } catch (error: any) {
      console.error("Error deleting record:", error);
      alert("Detailed Delete Error: " + error.message);
      handleFirestoreError(error, OperationType.DELETE, `permits_archive/${recordId}`);
    }
  };

  if (loading) {
    return <div className="flex justify-center p-12 text-[#94a3b8]"><Loader2 className="w-8 h-8 animate-spin" /></div>;
  }

  return (
    <div className="space-y-6">
      <div className="bento-card border-[#38bdf8]/30">
        <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
          <FileDown className="w-5 h-5 text-[#38bdf8]" />
          إصدار التصاريح المؤقتة
        </h2>

        {status && (
          <div className={`fixed top-8 mt-4 left-1/2 w-full max-w-md -translate-x-1/2 z-[100] shadow-2xl flex items-center gap-3 p-4 rounded-xl text-sm font-bold transition-all animate-in slide-in-from-top-5 duration-300 border-2 backdrop-blur-md ${
            status.type === 'success' ? 'bg-[#22c55e]/90 text-white border-[#22c55e]' : 'bg-red-500/90 text-white border-red-500'
          }`}>
            {status.msg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-1 space-y-6">
            <div className="space-y-2">
              <label className="text-[10px] font-bold text-[#94a3b8] uppercase tracking-widest block pr-1">1. اختيار النموذج الجماعي</label>
              <select 
                className="w-full bg-[#0f172a] border border-white/10 rounded-xl py-3 px-4 text-xs outline-none focus:border-[#38bdf8] transition-all text-[#f8fafc]"
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
              >
                <option value="">-- اختر النموذج --</option>
                {templates.map(t => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>

            {selectedTemplateId && (
               <div className="space-y-4 bg-black/20 p-4 rounded-xl border border-[#fbbf24]/20">
                 <label className="text-[10px] font-bold text-[#fbbf24] uppercase tracking-widest block pr-1 mb-2">تاريخ التصريح</label>
                 
                 <div className="space-y-1 text-right">
                   <label className="text-[9px] text-[#94a3b8] pr-1">تاريخ البداية (StartDate)</label>
                   <input 
                     type="date"
                     value={dateInputs.StartDate}
                     onChange={e => setDateInputs(prev => ({...prev, StartDate: e.target.value}))}
                     className="w-full bg-black/40 border border-[#fbbf24]/20 rounded-lg py-2.5 px-3 text-[11px] outline-none focus:border-[#fbbf24] text-[#f8fafc]"
                   />
                 </div>

                 <div className="space-y-1 text-right">
                   <label className="text-[9px] text-[#94a3b8] pr-1">تاريخ النهاية (EndDate)</label>
                   <input 
                     type="date"
                     value={dateInputs.EndDate}
                     onChange={e => setDateInputs(prev => ({...prev, EndDate: e.target.value}))}
                     className="w-full bg-black/40 border border-[#fbbf24]/20 rounded-lg py-2.5 px-3 text-[11px] outline-none focus:border-[#fbbf24] text-[#f8fafc]"
                   />
                 </div>
               </div>
            )}
            
            <div className="bg-[#0f172a] p-4 rounded-xl border border-white/5 space-y-3">
               <div className="flex justify-between items-center border-b border-white/5 pb-2">
                 <span className="text-xs text-[#94a3b8]">العدد المحدد الكلي:</span>
                 <span className="text-xl font-black text-[#38bdf8]">{selectedEmpIds.length}</span>
               </div>
               <button 
                 onClick={generateBulk}
                 disabled={!selectedTemplateId || selectedEmpIds.length === 0 || isGenerating}
                 className="w-full bg-gradient-to-r from-[#38bdf8] to-[#2563eb] hover:from-[#0ea5e9] hover:to-[#1d4ed8] text-white disabled:opacity-50 disabled:grayscale rounded-xl py-3 px-4 font-bold text-sm shadow-xl shadow-[#38bdf8]/10 transition-all flex justify-center items-center gap-2"
               >
                 {isGenerating ? <Loader2 className="w-5 h-5 animate-spin" /> : <FileDown className="w-5 h-5" />}
                 {isGenerating ? 'جاري التوليد...' : 'توليد المستند الجماعي'}
               </button>
            </div>
          </div>

          <div className="lg:col-span-2 space-y-4">
            <label className="text-[10px] font-bold text-[#94a3b8] uppercase tracking-widest block pr-1">2. فلترة وتحديد الموظفين</label>
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="relative">
                <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-[#94a3b8]" />
                <input 
                  type="text" 
                  placeholder="بحث بالاسم أو الرقم..." 
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  className="w-full bg-[#0f172a] border border-white/5 rounded-xl py-2.5 pr-10 pl-4 text-xs text-white focus:border-[#38bdf8] transition-all outline-none"
                />
              </div>
              <div className="relative border border-white/5 rounded-xl bg-[#0f172a] overflow-hidden">
                <Filter className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-[#94a3b8]" />
                <select 
                  className="w-full bg-transparent py-2.5 pr-9 pl-4 text-xs text-white outline-none appearance-none cursor-pointer"
                  value={sectionFilter}
                  onChange={(e) => setSectionFilter(e.target.value)}
                >
                  <option value="" className="bg-slate-900">-- كل الأقسام --</option>
                  {uniqueSections.map(s => <option key={s} value={s} className="bg-slate-900">{s}</option>)}
                </select>
              </div>
              <div className="relative border border-white/5 rounded-xl bg-[#0f172a] overflow-hidden">
                <Filter className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-[#94a3b8]" />
                <select 
                  className="w-full bg-transparent py-2.5 pr-9 pl-4 text-xs text-white outline-none appearance-none cursor-pointer"
                  value={jobTitleFilter}
                  onChange={(e) => setJobTitleFilter(e.target.value)}
                >
                  <option value="" className="bg-slate-900">-- كل الوظائف --</option>
                  {uniqueJobTitles.map(j => <option key={j} value={j} className="bg-slate-900">{j}</option>)}
                </select>
              </div>
            </div>

            <div className="flex justify-between items-center py-2 px-1">
               <span className="text-xs text-[#94a3b8]">النتائج الحالية: <b className="text-white">{filteredEmployees.length}</b> موظف</span>
               <button 
                 onClick={toggleSelectAllFiltered}
                 className="flex items-center gap-1.5 text-xs text-[#38bdf8] hover:text-white transition-colors"
               >
                 {filteredEmployees.length > 0 && filteredEmployees.every(e => selectedEmpIds.includes(e.EmpID)) ? (
                   <><CheckSquare className="w-4 h-4" /> إلغاء تحديد الكل</>
                 ) : (
                   <><CheckSquare className="w-4 h-4" /> تحديد كل النتائج</>
                 )}
               </button>
            </div>

            <div className="bg-[#0f172a] border border-white/5 rounded-xl overflow-hidden flex flex-col h-[400px]">
              <div className="grid grid-cols-12 gap-2 p-3 bg-white/5 border-b border-white/5 text-[10px] font-bold text-[#94a3b8] sticky top-0 z-10">
                <div className="col-span-1 text-center">تحديد</div>
                <div className="col-span-2">الرقم</div>
                <div className="col-span-4">الاسم</div>
                <div className="col-span-2">القسم</div>
                <div className="col-span-3">الوظيفة</div>
              </div>
              
              <div className="overflow-y-auto flex-1 p-2 space-y-1">
                {filteredEmployees.length === 0 ? (
                  <div className="text-center py-12 text-[#94a3b8] text-xs">لا يوجد موظفين تطابق عوامل التصفية.</div>
                ) : (
                  filteredEmployees.map((emp, index) => {
                    const isSelected = selectedEmpIds.includes(emp.EmpID);
                    return (
                      <div 
                        key={emp.id || emp.EmpID || index} 
                        onClick={() => toggleSelectEmployee(emp.EmpID)}
                        className={`grid grid-cols-12 gap-2 p-2.5 rounded-lg text-xs items-center cursor-pointer transition-all border ${
                          isSelected ? 'bg-[#38bdf8]/10 border-[#38bdf8]/30 hover:bg-[#38bdf8]/20' : 'bg-transparent border-transparent hover:bg-white/5'
                        }`}
                      >
                        <div className="col-span-1 flex justify-center text-[#38bdf8]">
                          {isSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-[#94a3b8]" />}
                        </div>
                        <div className="col-span-2 font-mono text-[#94a3b8]">{emp.EmpID}</div>
                        <div className="col-span-4 font-bold text-white truncate" title={emp.EmpName}>{emp.EmpName}</div>
                        <div className="col-span-2 text-[#94a3b8] text-[10px] truncate" title={emp.EmpDept}>{emp.EmpDept}</div>
                        <div className="col-span-3 text-[#94a3b8] text-[10px] truncate" title={emp.EmpJob}>{emp.EmpJob}</div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

          </div>
        </div>
      </div>

      <div className="bento-card border-[#fbbf24]/30">
        <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
          <History className="w-5 h-5 text-[#fbbf24]" />
          سجل التصاريح السابقة
        </h2>
        {pastPermits.length === 0 ? (
          <div className="py-8 text-center text-[#94a3b8] text-xs">لا يوجد سجلات سابقة.</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {pastPermits.map(permit => (
              <div key={permit.id} className="bg-black/20 border border-white/5 p-4 rounded-xl space-y-3 relative group">
                <div className="flex justify-between items-start">
                  <div>
                    <h3 className="text-sm font-bold text-[#f8fafc]">تصريح يوم {permit.issueDate?.toDate?.().toLocaleDateString('en-GB') || 'Unknown'}</h3>
                    <p className="text-[10px] text-[#94a3b8]">المدة: {permit.StartDate} إلى {permit.EndDate}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <div className="text-[10px] bg-[#fbbf24]/20 text-[#fbbf24] px-2 py-1 rounded font-bold">
                      {permit.employees?.length || 0} موظفاً
                    </div>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteRecord(permit.id);
                      }} 
                      className="p-1 text-red-500 hover:bg-red-500/10 rounded transition-colors" 
                      title="حذف السجل"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <button
                  onClick={() => {
                     const empIds = permit.employees?.map((e: any) => e.empId) || [];
                     setSelectedEmpIds(empIds);
                     setDateInputs({ StartDate: permit.StartDate || '', EndDate: permit.EndDate || '' });
                     window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="w-full py-2 bg-white/5 hover:bg-[#38bdf8]/20 hover:text-[#38bdf8] text-xs font-bold rounded-lg transition-colors border border-white/10 group-hover:border-[#38bdf8]/30"
                >
                  إعادة تحديد وتعبئة
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
