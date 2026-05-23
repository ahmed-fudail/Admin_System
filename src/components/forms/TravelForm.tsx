import React, { useState, useEffect } from 'react';
import { db } from '../../lib/firebase';
import { collection, getDocs, doc, getDoc, addDoc, serverTimestamp, setDoc, query, where } from 'firebase/firestore';
import { handleFirestoreError, OperationType } from '../../lib/firestore-errors';
import { useAuthStore } from '../../store/authStore';
import { sendPushNotification } from '../../lib/notificationService';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { Plane, CalendarDays, Users, Briefcase, Signature, AlertCircle, FileText, Send, Download, Save } from 'lucide-react';
import { Employee } from '../../types';

interface TravelFormProps {
  empId?: string | null;
  isFillerOnly?: boolean;
}

export default function TravelForm({ empId, isFillerOnly }: TravelFormProps) {
  const { user } = useAuthStore();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selectedEmpId, setSelectedEmpId] = useState(empId || '');
  
  // Method and type
  const [travelMethod, setTravelMethod] = useState('طيران');
  const [travelerType, setTravelerType] = useState('الموظف فقط');

  const [costCenter, setCostCenter] = useState('');
  
  // Passengers (Companions)
  const [comps, setComps] = useState([{ name: '', relation: 'زوجة' }, { name: '', relation: 'ابن' }]);

  const RELATIONS = ['زوجة', 'ابن', 'ابنة', 'أب', 'أم'];
  const CITIES = ['طرابلس', 'البريقة', 'مصراته', 'سبها', 'سرت', 'قمينس', 'بنغازي', 'أجدابيا'];

  // Flights
  const [depDate, setDepDate] = useState('');
  const [depFrom, setDepFrom] = useState(CITIES[0]);
  const [depTo, setDepTo] = useState(CITIES[1]);
  
  const [hasReturnFlight, setHasReturnFlight] = useState(true);
  const [retDate, setRetDate] = useState('');
  const [retFrom, setRetFrom] = useState(CITIES[1]);
  const [retTo, setRetTo] = useState(CITIES[0]);

  // Signer
  const [signerData, setSignerData] = useState<{
    SignerName?: string;
    SignerJob?: string;
    SignerSignatureBase64?: string;
  }>({});
  
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [targetManagerId, setTargetManagerId] = useState('');
  const [status, setStatus] = useState<{ type: 'success' | 'error', msg: string } | null>(null);
  const [isDrafting, setIsDrafting] = useState(false);

  useEffect(() => {
    if (status) {
      const timer = setTimeout(() => setStatus(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [status]);

  useEffect(() => {
    fetchEmployees();
    if (user?.uid) {
      fetchSigner();
    }
  }, [user?.uid, user?.section, JSON.stringify(user?.role)]);

  useEffect(() => {
    if (empId) {
      setSelectedEmpId(empId);
    }
  }, [empId]);

  useEffect(() => {
    if (user) {
      fetchDraft();
    }
  }, [selectedEmpId, user?.empId]);

  const fetchDraft = async () => {
    try {
      const empIdForDraft = selectedEmpId || user?.empId;
      if (!empIdForDraft) return;
      const draftSnap = await getDoc(doc(db, 'employee_form_data', String(empIdForDraft)));
      if (draftSnap.exists()) {
        const data = draftSnap.data();
        if (data.travelMethod) setTravelMethod(data.travelMethod);
        if (data.travelerType) setTravelerType(data.travelerType);
        if (data.costCenter) setCostCenter(data.costCenter);
        if (data.comps) setComps(data.comps);
        if (data.depFrom) setDepFrom(data.depFrom);
        if (data.depTo) setDepTo(data.depTo);
        if (data.depDate) setDepDate(data.depDate);
        if (data.retDate) setRetDate(data.retDate);
        if (data.retFrom) setRetFrom(data.retFrom);
        if (data.retTo) setRetTo(data.retTo);
        if (data.hasReturnFlight !== undefined) setHasReturnFlight(data.hasReturnFlight);
      } else {
        // Clear fields if no draft exists
        setTravelMethod('رحلة عمل');
        setTravelerType('عزوبية');
        setCostCenter('');
        setComps([{ name: '', relation: '', idNumber: '', note: '' }]);
        setDepFrom('');
        setDepTo('');
        setDepDate('');
        setRetDate('');
        setRetFrom('');
        setRetTo('');
        setHasReturnFlight(false);
      }
    } catch (err) {
      console.warn("Draft fetch failed", err);
    }
  };

  const saveDraft = async () => {
    const empIdForDraft = selectedEmpId || user?.empId;
    if (!empIdForDraft) return;

    setIsDrafting(true);
    setStatus(null);
    try {
      await setDoc(doc(db, 'employee_form_data', String(empIdForDraft)), {
        travelMethod,
        travelerType,
        costCenter,
        comps,
        depDate,
        depFrom,
        depTo,
        hasReturnFlight,
        retDate,
        retFrom,
        retTo,
        updatedAt: serverTimestamp()
      }, { merge: true });
      setStatus({ type: 'success', msg: 'تم حفظ المسودة بنجاح (سيتم التعبئة تلقائياً في المرة القادمة)' });
    } catch (err) {
      setStatus({ type: 'error', msg: 'فشل حفظ المسودة' });
    } finally {
      setIsDrafting(false);
    }
  };

  const fetchEmployees = async () => {
    try {
      const isGlobal = user?.role === 'Super Admin' || user?.empId === '8842' || user?.email === 'blurship@gmail.com' || user?.role?.includes('مدير إدارة') || user?.role === 'مدير';
      const isDeptStaff = user?.role?.includes('وحدة إدارية') || user?.role?.includes('مراقب') || user?.role?.includes('رئيس قسم');
      
      const employeesCol = collection(db, 'employees');
      
      if (isFillerOnly && (empId || user?.empId)) {
        // Individual fetch for speed and to avoid list permissions issues
        const targetId = empId || user?.empId || 'none';
        const docSnap = await getDoc(doc(db, 'employees', String(targetId)));
        if (docSnap.exists()) {
          const emp = docSnap.data() as Employee;
          setEmployees([emp]);
          setSelectedEmpId(emp.EmpID);
        }
      } else if (isGlobal) {
        const snap = await getDocs(employeesCol);
        setEmployees(snap.docs.map(doc => doc.data() as Employee));
      } else if (isDeptStaff && user?.section) {
        const q = query(employeesCol, where('EmpSection', '==', user.section));
        const snap = await getDocs(q);
        setEmployees(snap.docs.map(doc => doc.data() as Employee));
      } else {
        // Fallback or regular employee view
        const targetId = user?.empId || 'none';
        const docSnap = await getDoc(doc(db, 'employees', String(targetId)));
        if (docSnap.exists()) {
          setEmployees([docSnap.data() as Employee]);
          setSelectedEmpId(targetId);
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'employees');
    }
  };

  const fetchSigner = async () => {
    try {
      let docRef = doc(db, 'user_signer_profiles', String(user!.uid));
      let snap = await getDoc(docRef);
      if (!snap.exists() && user?.empId) {
         docRef = doc(db, 'user_signer_profiles', String(user.empId));
         snap = await getDoc(docRef);
      }
      if (snap.exists()) {
         setSignerData(snap.data());
      }
    } catch (e) {}
  };

  const sendRoutedRequest = async (routeType: 'admin' | 'supervisor' | 'manager' | 'manual') => {
    setIsGenerating(true);
    setErrorMsg('');
    setStatus(null);

    // Explicitly auto-save draft without interfering with saveDraft UI states
    const empIdForDraft = selectedEmpId || user?.empId;
    if (empIdForDraft) {
      try {
        await setDoc(doc(db, 'employee_form_data', String(empIdForDraft)), {
          travelMethod,
          travelerType,
          costCenter,
          comps,
          depDate,
          depFrom,
          depTo,
          hasReturnFlight,
          retDate,
          retFrom,
          retTo,
          updatedAt: serverTimestamp()
        }, { merge: true });
      } catch (err) {
        console.warn('Auto-save failed:', err);
      }
    }

    let finalManagerId = '';
    let targetRole = '';
    
    try {
      if (routeType === 'manual') {
        if (!targetManagerId) throw new Error('الرجاء إدخال رقم المسؤول المستهدف');
        finalManagerId = targetManagerId;
      } else if (routeType === 'manager') {
        finalManagerId = '5564';
        targetRole = 'مدير';
      } else {
        targetRole = routeType === 'admin' ? 'موظف وحدة إدارية' : 'مراقب';
        // Fallback for form requests not fully mapped
        finalManagerId = ''; 
      }

      const activeEmp = employees.find(e => e.EmpID === selectedEmpId);
      if (!activeEmp) throw new Error("الرجاء اختيار موظف أولاً");

      const snap = await getDocs(collection(db, 'document_templates'));
      const template = snap.docs.find(d => d.data().name.includes('حجز جوي') || d.data().name.includes('TravelForm') || d.data().name.includes('نموذج'));
      if (!template) throw new Error('لم يتم العثور على قالب حجز جوي.');

      const fullDept = user?.section ? "التصنيع / " + user.section : "التصنيع";

      const dataObj: Record<string, any> = {
        C5: travelMethod === 'طيران' ? 'X' : '',
        H5: travelMethod === 'الباص' ? 'X' : '',
        B8: travelerType.includes('الموظف') ? activeEmp.EmpName : '',
        L8: activeEmp.EmpID || '',
        B9: comps[0]?.name || '',
        T9: comps[0]?.relation || '',
        B10: comps[1]?.name || '',
        T10: comps[1]?.relation || '',
        B24: depFrom,
        G24: depTo,
        K24: depDate,
        A33: costCenter,
        P33: user?.empId || '',
        K33: signerData?.SignerJob || '',
        A35: fullDept,
        SignerName: signerData?.SignerName || '',
        SignerJob: signerData?.SignerJob || '',
        SignerSignatureBase64: signerData?.SignerSignatureBase64 || ''
      };

      if (hasReturnFlight) {
        dataObj.B25 = retFrom;
        dataObj.G25 = retTo;
        dataObj.K25 = retDate;
      }

      let targetDepartment = '';
      if (routeType === 'manual' && targetManagerId) {
        const tManager = employees.find(e => e.EmpID === targetManagerId);
        if (tManager) targetDepartment = tManager.EmpSection || '';
      } else {
        targetDepartment = activeEmp.EmpSection || '';
      }

      if (user?.role === 'مدير' || user?.role?.includes('مدير')) {
        if (targetRole === 'موظف وحدة إدارية' || targetRole === 'مراقب') {
          targetDepartment = 'ALL';
        }
      }

      const formDataObj: Record<string, string> = {
        'وسيلة السفر': travelMethod,
        'المسافرون': travelerType,
        'جهة المغادرة': depFrom,
        'جهة الوصول': depTo,
        'تاريخ المغادرة': depDate,
        'مركز التكلفة': costCenter
      };
      if (hasReturnFlight) {
        formDataObj['تاريخ العودة'] = retDate;
        formDataObj['من (عودة)'] = retFrom;
        formDataObj['إلى (عودة)'] = retTo;
      }
      if (comps[0]?.name) formDataObj['المرافق الأول'] = comps[0].name + ' (' + comps[0].relation + ')';
      if (comps[1]?.name) formDataObj['المرافق الثاني'] = comps[1].name + ' (' + comps[1].relation + ')';

      await addDoc(collection(db, 'form_requests'), {
        templateId: template.id,
        templateName: template.data().name,
        employeeId: activeEmp.EmpID,
        employeeName: activeEmp.EmpName,
        requesterId: user?.empId || 'Unknown',
        requesterName: user?.empId === '8842' ? 'مصمم النظام' : ((user?.employeeData as any)?.EmpName || user?.empName || 'Unknown'),
        managerId: finalManagerId,
        targetRole,
        targetSection: activeEmp.EmpSection || '',
        targetUid: finalManagerId,
        targetDepartment: targetDepartment,
        data: dataObj,
        formData: formDataObj,
        status: 'pending',
        handledByUid: null,
        handledByName: null,
        createdAt: serverTimestamp()
      });

      // Trigger workflow push notification
      if (finalManagerId) {
        sendPushNotification({
          targetEmpId: String(finalManagerId),
          title: "طلب تفويض سفر بانتظار اعتمادك",
          body: `نموذج تفويض سفر من الموظف (${activeEmp.EmpName || 'زميل'}) بانتظار موافقتك واعتمادك.`,
          actionUrl: "/approvals"
        }).catch(err => console.warn("FCM travel form notification failed:", err));
      }

      let targetMsg = finalManagerId ? `للرقم: ${finalManagerId}` : `إلى: ${routeType === 'admin' ? 'موظفي الوحدة الإدارية' : 'مراقبي القسم'}`;
      setStatus({ type: 'success', msg: `تم توجيه النموذج للمصادقة ${targetMsg}` });
    } catch (err: any) {
      if (err.message.includes('لم يتم العثور') || err.message.includes('قالب') || err.message.includes('موظف')) {
        setErrorMsg(err.message);
      } else {
        handleFirestoreError(err, OperationType.CREATE, 'form_requests');
      }
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="space-y-8 font-sans animate-in fade-in" dir="rtl">
      
      {errorMsg && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 p-4 rounded-xl flex items-center gap-3 text-sm">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <p>{errorMsg}</p>
        </div>
      )}

      {/* Employee Selector */}
      {!isFillerOnly && (
        <div className="space-y-2">
          <label className="text-[10px] font-bold text-[#94a3b8] uppercase tracking-widest block pr-1">الموظف المعني بالرحلة</label>
          <select 
            value={selectedEmpId} 
            onChange={e => setSelectedEmpId(e.target.value)}
            className="w-full bg-[#0f172a] border border-white/10 rounded-xl py-3 px-4 text-xs outline-none focus:border-[#38bdf8] text-white"
          >
            {employees.map(e => <option key={e.EmpID} value={e.EmpID}>{e.EmpName}</option>)}
          </select>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Settings blocks */}
        <div className="space-y-2 bg-[#0f172a]/50 p-4 rounded-xl border border-white/5">
           <label className="text-xs text-[#94a3b8]">وسيلة السفر</label>
           <div className="flex items-center gap-4 mt-2">
             <label className="flex items-center gap-2 text-white text-xs cursor-pointer">
               <input type="radio" value="طيران" checked={travelMethod === 'طيران'} onChange={e=>setTravelMethod(e.target.value)} className="w-4 h-4 accent-[#38bdf8]" />
               طيران
             </label>
             <label className="flex items-center gap-2 text-white text-xs cursor-pointer">
               <input type="radio" value="الباص" checked={travelMethod === 'الباص'} onChange={e=>setTravelMethod(e.target.value)} className="w-4 h-4 accent-[#38bdf8]" />
               الباص
             </label>
           </div>
        </div>
        
        <div className="space-y-2 bg-[#0f172a]/50 p-4 rounded-xl border border-white/5">
           <label className="text-xs text-[#94a3b8]">نوع المسافر</label>
           <div className="flex flex-col gap-2 mt-2">
             <label className="flex items-center gap-2 text-white text-xs cursor-pointer">
               <input type="radio" value="الموظف فقط" checked={travelerType === 'الموظف فقط'} onChange={e=>setTravelerType(e.target.value)} className="w-4 h-4 accent-[#38bdf8]" />
               الموظف فقط
             </label>
             <label className="flex items-center gap-2 text-white text-xs cursor-pointer">
               <input type="radio" value="المرافقون فقط" checked={travelerType === 'المرافقون فقط'} onChange={e=>setTravelerType(e.target.value)} className="w-4 h-4 accent-[#38bdf8]" />
               المرافقون فقط
             </label>
             <label className="flex items-center gap-2 text-white text-xs cursor-pointer">
               <input type="radio" value="الموظف والمرافقون" checked={travelerType === 'الموظف والمرافقون'} onChange={e=>setTravelerType(e.target.value)} className="w-4 h-4 accent-[#38bdf8]" />
               الموظف والمرافقون
             </label>
           </div>
        </div>
        
        <div className="space-y-2 bg-[#0f172a]/50 p-4 rounded-xl border border-white/5 md:col-span-2">
           <label className="text-xs text-[#94a3b8]">مركز التكلفة (Cost Center)</label>
           <input type="text" value={costCenter} onChange={e=>setCostCenter(e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-lg p-2 text-xs text-white" placeholder="مثال: 56711200" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8">
        
        {/* Itinerary */}
        <div className="space-y-4">
           <div className="flex items-center gap-2 text-[#38bdf8] border-b border-[#38bdf8]/20 pb-2 mb-4">
             <Plane className="w-5 h-5" /> <span className="font-bold text-sm">خط السير والرحلات</span>
           </div>
           
           <div className="space-y-3 bg-[#0f172a] p-4 rounded-xl border border-white/5">
             <p className="text-xs text-[#94a3b8] font-bold">الذهاب</p>
             <div className="grid grid-cols-3 gap-2">
               <div className="space-y-1">
                 <label className="text-[10px] text-[#94a3b8]">من</label>
                 <select value={depFrom} onChange={e=>setDepFrom(e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-md px-3 py-2 text-xs text-white outline-none focus:border-[#38bdf8]">
                   {CITIES.map(c => <option key={c} value={c}>{c}</option>)}
                 </select>
               </div>
               <div className="space-y-1">
                 <label className="text-[10px] text-[#94a3b8]">إلى</label>
                 <select value={depTo} onChange={e=>setDepTo(e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-md px-3 py-2 text-xs text-white outline-none focus:border-[#38bdf8]">
                   {CITIES.map(c => <option key={c} value={c}>{c}</option>)}
                 </select>
               </div>
               <div className="space-y-1">
                 <label className="text-[10px] text-[#94a3b8]">التاريخ</label>
                 <input type="date" value={depDate} onChange={e=>setDepDate(e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-md px-3 py-2 text-xs text-white outline-none focus:border-[#38bdf8]" />
               </div>
             </div>
           </div>

           <div className="flex items-center mt-4">
             <label className="flex items-center gap-2 text-white text-xs cursor-pointer hover:text-[#38bdf8]">
               <input type="checkbox" checked={hasReturnFlight} onChange={e=>setHasReturnFlight(e.target.checked)} className="w-4 h-4 accent-[#38bdf8]" />
               تضمين رحلة عودة
             </label>
           </div>

           {hasReturnFlight && (
             <div className="space-y-3 bg-[#0f172a] p-4 rounded-xl border border-white/5 relative">
               <p className="text-xs text-[#94a3b8] font-bold">العودة</p>
               <div className="grid grid-cols-3 gap-2">
                 <div className="space-y-1">
                   <label className="text-[10px] text-[#94a3b8]">من</label>
                   <select value={retFrom} onChange={e=>setRetFrom(e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-md px-3 py-2 text-xs text-white outline-none focus:border-[#38bdf8]">
                     {CITIES.map(c => <option key={c} value={c}>{c}</option>)}
                   </select>
                 </div>
                 <div className="space-y-1">
                   <label className="text-[10px] text-[#94a3b8]">إلى</label>
                   <select value={retTo} onChange={e=>setRetTo(e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-md px-3 py-2 text-xs text-white outline-none focus:border-[#38bdf8]">
                     {CITIES.map(c => <option key={c} value={c}>{c}</option>)}
                   </select>
                 </div>
                 <div className="space-y-1">
                   <label className="text-[10px] text-[#94a3b8]">التاريخ</label>
                   <input type="date" value={retDate} onChange={e=>setRetDate(e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-md px-3 py-2 text-xs text-white outline-none focus:border-[#38bdf8]" />
                 </div>
               </div>
             </div>
           )}
        </div>

        {/* Companions */}
        {travelerType !== 'الموظف فقط' && (
          <div className="space-y-4">
             <div className="flex items-center gap-2 pr-1 text-[#fbbf24] border-b border-[#fbbf24]/20 pb-2 mb-4">
               <Users className="w-5 h-5" /> <span className="font-bold text-sm">المرافقون (حد أقصى 2)</span>
             </div>
             
             <div className="space-y-4">
               {comps.map((c, i) => (
                 <div key={i} className="flex gap-4">
                   <div className="flex-1 space-y-1">
                     <label className="text-[10px] text-[#94a3b8]">المرافق {i + 1}</label>
                     <input type="text" placeholder="الاسم الرباعي" value={c.name} onChange={e=>{let n=[...comps]; n[i].name=e.target.value; setComps(n);}} className="w-full bg-[#0f172a] border border-white/10 rounded-md px-3 py-2 text-xs text-white outline-none focus:border-[#fbbf24]" />
                   </div>
                   <div className="w-[150px] space-y-1">
                     <label className="text-[10px] text-[#94a3b8]">صلة القرابة</label>
                     <select value={c.relation} onChange={e=>{let n=[...comps]; n[i].relation=e.target.value; setComps(n);}} className="w-full bg-[#0f172a] border border-white/10 rounded-md px-3 py-2 text-xs text-white outline-none focus:border-[#fbbf24]">
                       {RELATIONS.map(r => <option key={r} value={r}>{r}</option>)}
                     </select>
                   </div>
                 </div>
               ))}
             </div>
          </div>
        )}
      </div>

      <div className="pt-6 border-t border-white/10 flex flex-col items-center justify-center gap-4">
        <label className="text-xs font-bold text-[#f8fafc] mb-1">توجيه طلب المصادقة (إلكتروني تلقائي)</label>
        <div className="flex flex-wrap gap-3 justify-center mb-2">
          <button
            onClick={() => sendRoutedRequest('admin')}
            disabled={isGenerating}
            className="bg-[#38bdf8]/10 text-[#38bdf8] hover:bg-[#38bdf8]/20 border border-[#38bdf8]/20 px-6 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2"
          >
            <Send className="w-4 h-4" />
            إلى موظف الوحدة الإدارية
          </button>
          <button
            onClick={() => sendRoutedRequest('supervisor')}
            disabled={isGenerating}
            className="bg-[#fbbf24]/10 text-[#fbbf24] hover:bg-[#fbbf24]/20 border border-[#fbbf24]/20 px-6 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2"
          >
            <Send className="w-4 h-4" />
            إلى مراقب القسم
          </button>
          <button
            onClick={() => sendRoutedRequest('manager')}
            disabled={isGenerating}
            className="bg-purple-500/10 text-purple-400 hover:bg-purple-500/20 border border-purple-500/20 px-6 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2"
          >
            <Send className="w-4 h-4" />
            إلى مدير التصنيع
          </button>
        </div>

        {user?.role !== 'موظف' && (
        <div className="flex flex-col gap-2 w-full md:w-auto mt-4 text-center items-center">
           <label className="text-[10px] text-[#94a3b8]">أو التوجيه يدوياً (أدخل الرقم الوظيفي):</label>
           <div className="flex gap-2">
             <input 
               type="text" 
               value={targetManagerId} 
               onChange={e=>setTargetManagerId(e.target.value)} 
               className="bg-black/40 border border-white/10 rounded-lg py-2 px-3 text-xs text-white focus:border-[#fbbf24] outline-none"
               placeholder="رقم الموظف (مثلا 5564)"
             />
             <button
               onClick={() => sendRoutedRequest('manual')}
               disabled={isGenerating || !targetManagerId}
               className="bg-[#fbbf24]/10 text-[#fbbf24] hover:bg-[#fbbf24]/20 border border-[#fbbf24]/20 px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2"
             >
               <Send className="w-4 h-4" />
               إرسال
             </button>
           </div>
        </div>
        )}
        
        <div className="flex gap-4 mt-4 bg-black/40 p-4 rounded-xl border border-white/5 w-full md:w-auto justify-center">
          {user?.role !== 'موظف' && (
          <button 
            onClick={saveDraft}
            disabled={isDrafting}
            className="bg-blue-600 text-white font-bold py-4 px-8 rounded-xl transition-all shadow-xl shadow-blue-900/20 flex items-center gap-2 text-sm disabled:opacity-50"
          >
            <Save className="w-5 h-5" />
            {isDrafting ? 'جاري الحفظ...' : 'حفظ كمسودة'}
          </button>
          )}

          <button 
            onClick={async () => {
              const activeEmp = employees.find(e => e.EmpID === selectedEmpId);
              if (!activeEmp) return;
              setErrorMsg('');
              setIsGenerating(true);
              try {
                const snap = await getDocs(collection(db, 'document_templates'));
                const templateDoc = snap.docs.find(d => d.data().name.includes('حجاز جوي') || d.data().name.includes('TravelForm'));
                if (!templateDoc) throw new Error('قالب غير موجود');
                
                const workbook = new ExcelJS.Workbook();
                const base64 = templateDoc.data().content;
                const binaryString = window.atob(base64);
                const len = binaryString.length;
                const bytes = new Uint8Array(len);
                for (let i = 0; i < len; i++) bytes[i] = binaryString.charCodeAt(i);
                
                await workbook.xlsx.load(bytes.buffer);
                const sheet = workbook.worksheets[0];
                const write = (cellRef: string, val: any) => {
                  const cell = sheet.getCell(cellRef);
                  if (cell) cell.value = val;
                };

                const fullDept = user?.section ? "التصنيع / " + user.section : "التصنيع";

                write('C5', travelMethod === 'طيران' ? 'X' : '');
                write('H5', travelMethod === 'الباص' ? 'X' : '');
                write('B8', travelerType.includes('الموظف') ? activeEmp.EmpName : '');
                write('L8', activeEmp.EmpID || '');
                write('B9', comps[0]?.name || '');
                write('T9', comps[0]?.relation || '');
                write('B10', comps[1]?.name || '');
                write('T10', comps[1]?.relation || '');
                write('B24', depFrom);
                write('G24', depTo);
                write('K24', depDate);
                if (hasReturnFlight) {
                  write('B25', retFrom);
                  write('G25', retTo);
                  write('K25', retDate);
                }
                write('A33', costCenter);
                write('K33', signerData?.SignerJob || '');
                write('P33', user?.empId || '');
                write('A35', fullDept);

                if (signerData?.SignerSignatureBase64) {
                   const imageId = workbook.addImage({
                    base64: signerData.SignerSignatureBase64.split(',')[1],
                    extension: 'png',
                  });
                  sheet.addImage(imageId, { tl: { col: 19, row: 32 }, ext: { width: 140, height: 60 } });
                }

                if (workbook.calcProperties) {
                  workbook.calcProperties.fullCalcOnLoad = true;
                }

                const outBuffer = await workbook.xlsx.writeBuffer();
                saveAs(new Blob([outBuffer]), `Form_${activeEmp.EmpName}.xlsx`);
              } catch (err: any) {
                setErrorMsg(err.message);
              } finally {
                setIsGenerating(false);
              }
            }}
            disabled={isGenerating}
            className="bg-white/5 border border-white/10 hover:bg-white/10 text-white font-bold py-4 px-8 rounded-xl transition-all flex items-center gap-2 text-sm disabled:opacity-50"
          >
            <Download className="w-5 h-5" />
            تحميل نسخة مباشرة
          </button>
        </div>
      </div>

      {status && (
        <div className={`fixed top-8 mt-4 left-1/2 w-full max-w-md -translate-x-1/2 z-[100] shadow-2xl flex items-center justify-center p-4 rounded-xl text-center text-sm font-bold animate-in slide-in-from-top-5 duration-300 border-2 backdrop-blur-md ${
          status.type === 'success' ? 'bg-[#22c55e]/90 text-white border-[#22c55e]' : 'bg-red-500/90 text-white border-red-500'
        }`}>
          {status.msg}
        </div>
      )}

    </div>
  );
}

