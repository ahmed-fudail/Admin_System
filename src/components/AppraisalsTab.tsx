import React, { useState, useEffect, useMemo } from 'react';
import { collection, onSnapshot, doc, setDoc, getDocs, query, where, deleteDoc, addDoc, serverTimestamp, orderBy } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestore-errors';
import { Employee } from '../types';
import { Search, Plus, Trash2, CheckCircle, FileText, User, Settings, BookOpen, FileSpreadsheet } from 'lucide-react';
import { AppraisalConfig, AppraisalCriterion } from '../types/appraisal';
import { AppraisalSettingsModal, MappingDictionaryModal } from './AppraisalSubcomponents';
import { formatExcelDate } from '../lib/dateUtils';
import { useAuthStore } from '../store/authStore';

export const appraisalCriteriaConfig = {
  supervisoryCriteria: [
    'القيادة والقدرة على التوجيه',
    'التخطيط والتنظيم',
    'القدرة على اتخاذ القرارات',
    'الابتكار وتطوير أساليب العمل',
    'بناء فريق العمل وتطوير الأفراد',
    'تحمل المسؤولية في الظروف الصعبة',
    'جودة العمل والإنتاجية',
    'تحقيق الأهداف المطلوبة',
    'الالتزام بلوائح الشركة',
    'التعاون مع الإدارات الأخرى'
  ],
  nonSupervisoryCriteria: [
    'جودة وإتقان العمل',
    'كمية العمل وسرعة الإنجاز',
    'المواظبة والالتزام بالمواعيد',
    'التعاون مع الزملاء والرؤساء',
    'المبادرة والحرص على العمل',
    'القدرة على التعلم واكتساب مهارات جديدة',
    'المحافظة على أدوات وممتلكات الشركة',
    'اتباع تعليمات السلامة',
    'اللباقة وحسن التصرف',
    'الاعتماد على النفس'
  ]
};


export default function AppraisalsTab({ isGlobalAdmin, userSection }: { isGlobalAdmin?: boolean, userSection?: string }) {
  const { user } = useAuthStore();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEmp, setSelectedEmp] = useState<Employee | null>(null);
  const [templates, setTemplates] = useState<any[]>([]);

  const [supervisors, setSupervisors] = useState<{ id: string, name: string }[]>([{ id: 'sup1', name: 'مقيم 1' }]);
  const [scores, setScores] = useState<Record<number, Record<string, number | ''>>>({});
  const [archivedAppraisals, setArchivedAppraisals] = useState<any[]>([]);
  const [viewMode, setViewMode] = useState<'new' | 'archive'>('new');
  const [config, setConfig] = useState<AppraisalConfig | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showMapping, setShowMapping] = useState(false);
  const [appraisalToDelete, setAppraisalToDelete] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const [appraisalMeta, setAppraisalMeta] = useState({
    periodFrom: '',
    periodTo: '',
    prepDate: '',
    directManagerName: '',
    directManagerTitle: '',
    approvalName: '',
    approvalTitle: '',
    isPinned: false
  });

  useEffect(() => {
    const saved = localStorage.getItem('sirteflow_appraisal_meta');
    if (saved) {
      try {
        setAppraisalMeta(JSON.parse(saved));
      } catch (e) {
        console.warn('Error parsing appraisal meta', e);
      }
    }
  }, []);

  const handleMetaChange = (field: string, value: any) => {
    setAppraisalMeta(prev => {
      const next = { ...prev, [field]: value };
      if (next.isPinned) {
        localStorage.setItem('sirteflow_appraisal_meta', JSON.stringify(next));
      } else {
        localStorage.removeItem('sirteflow_appraisal_meta');
      }
      return next;
    });
  };

  const togglePinMeta = () => {
    setAppraisalMeta(prev => {
      const next = { ...prev, isPinned: !prev.isPinned };
      if (next.isPinned) {
        localStorage.setItem('sirteflow_appraisal_meta', JSON.stringify(next));
      } else {
        localStorage.removeItem('sirteflow_appraisal_meta');
      }
      return next;
    });
  };

  useEffect(() => {
    const fetchTemplates = async () => {
      try {
        const snap = await getDocs(collection(db, "document_templates"));
        const ts = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setTemplates(ts);
      } catch (e) {
        console.warn('Error fetching templates', e);
      }
    };
    fetchTemplates();

    const unsubConfig = onSnapshot(doc(db, 'system_settings', 'appraisal_config'), (docSnap) => {
      if (docSnap.exists()) {
        setConfig(docSnap.data() as AppraisalConfig);
      } else {
        setConfig({
          supervisoryCriteria: appraisalCriteriaConfig.supervisoryCriteria.map((c, i) => ({ id: 'sup'+i, name: c, maxScore: 10 })),
          nonSupervisoryCriteria: appraisalCriteriaConfig.nonSupervisoryCriteria.map((c, i) => ({ id: 'nsup'+i, name: c, maxScore: 10 }))
        });
      }
    }, (err) => {
      handleFirestoreError(err, OperationType.GET, 'system_settings/appraisal_config');
    });

    let empQuery;
    if (isGlobalAdmin) {
      empQuery = collection(db, 'employees');
    } else if (user?.role !== 'موظف' && userSection && userSection !== 'none') {
      empQuery = query(collection(db, 'employees'), where('EmpSection', '==', userSection));
    } else {
      empQuery = query(collection(db, 'employees'), where('EmpSection', '==', 'NONE_MATCH'));
    }

    const unsubEmp = onSnapshot(empQuery, (snapshot) => {
      setEmployees(snapshot.docs.map(doc => doc.data() as Employee));
    }, (err) => {
      handleFirestoreError(err, OperationType.LIST, 'employees');
    });

    const unsubArchive = onSnapshot(collection(db, 'annual_appraisal_archive'), (snapshot) => {
      setArchivedAppraisals(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (err) => {
      handleFirestoreError(err, OperationType.LIST, 'annual_appraisal_archive');
    });

    return () => { unsubConfig(); unsubEmp(); unsubArchive(); };
  }, [isGlobalAdmin, JSON.stringify(user?.role), userSection]);

  const filteredEmployees = employees.filter(e => 
    String(e.EmpName || "")?.includes(searchTerm) || String(e.EmpID || "")?.includes(searchTerm)
  );

  const normalizeArabic = (text: string) => {
    if (!text) return '';
    return text.replace(/^ال/g, '').replace(/[أإآ]/g, 'ا').trim();
  };

  const { isSupervisory, rawTitle, normalizedTitle } = useMemo(() => {
    if (!selectedEmp) return { isSupervisory: false, rawTitle: '', normalizedTitle: '' };
    
    // Normalized keywords (NO hamzas)
    const supervisoryKeywords = ['مشرف', 'منسق', 'مراقب', 'محلل', 'مدير', 'اخصائي', 'استشاري'];

    // CRITICAL FIX: Map directly to the authentic database field 'EmpJobTitle'
    const raw = selectedEmp.EmpJobTitle || selectedEmp.EmpJob || selectedEmp.job_title || '';
    const normalized = normalizeArabic(raw);
    
    // Check if the title starts with or includes the supervisory keyword
    const isSup = supervisoryKeywords.some(keyword => 
      normalized.startsWith(keyword) || normalized.includes(keyword)
    );

    return { isSupervisory: isSup, rawTitle: raw, normalizedTitle: normalized };
  }, [selectedEmp]);

  const getEvaluatorDisplayName = (arch: any) => {
    if (arch.evaluatorName && !arch.evaluatorName.includes('@') && arch.evaluatorName !== 'غير معروف') {
       return arch.evaluatorName;
    }
    if (arch.evaluatorEmpId && arch.evaluatorEmpId !== 'N/A') {
      const foundEmp = employees.find(e => e.EmpID === arch.evaluatorEmpId);
      if (foundEmp && foundEmp.EmpName) {
         return foundEmp.EmpName;
      }
    }
    return arch.evaluatorName || 'غير متوفر';
  }

  const criteria: AppraisalCriterion[] = config 
    ? (isSupervisory ? config.supervisoryCriteria : config.nonSupervisoryCriteria)
    : (isSupervisory 
      ? appraisalCriteriaConfig.supervisoryCriteria.map((c, i) => ({ id: 'sup'+i, name: c, maxScore: 10 })) 
      : appraisalCriteriaConfig.nonSupervisoryCriteria.map((c, i) => ({ id: 'nsup'+i, name: c, maxScore: 10 })));

  const handleScoreChange = (criteriaIndex: number, supId: string, value: string, maxScore: number) => {
    const num = value === '' ? '' : Math.min(maxScore, Math.max(0, Number(value)));
    setScores(prev => ({
      ...prev,
      [criteriaIndex]: {
        ...(prev[criteriaIndex] || {}),
        [supId]: num
      }
    }));
  };

  const addSupervisor = () => {
    if (supervisors.length < 6) {
      setSupervisors(prev => [...prev, { id: `sup${Math.random().toString(36).substr(2, 9)}`, name: `مقيم ${prev.length + 1}` }]);
    }
  };

  const removeSupervisor = (id: string) => {
    if (supervisors.length > 1) {
      setSupervisors(prev => prev.filter(s => s.id !== id));
      // Cleanup scores
      setScores(prev => {
        const newScores = { ...prev };
        Object.keys(newScores).forEach(critIndex => {
          if (newScores[Number(critIndex)][id] !== undefined) {
             delete newScores[Number(critIndex)][id];
          }
        });
        return newScores;
      });
    }
  };

  // Calculations
  const calculatedCriteriaAverages = useMemo(() => {
    const averages: Record<string, number> = {};
    criteria.forEach((crit, idx) => {
      let sum = 0;
      let count = 0;
      supervisors.forEach(sup => {
        const val = scores[idx]?.[sup.id];
        if (typeof val === 'number') {
          sum += val;
          count++;
        }
      });
      const avg = count > 0 ? (sum / count) : 0;
      averages[crit.name] = avg;
      averages[`criteria_${idx}`] = avg;
      averages[`criteria_${idx + 1}_avg`] = avg;
      averages[`c${idx}`] = avg;
    });
    return averages;
  }, [criteria, supervisors, scores]);

  const finalTotalScore = useMemo(() => {
    let total = 0;
    if (criteria.length === 0) return 0;
    criteria.forEach((crit) => {
      total += calculatedCriteriaAverages[crit.name] || 0;
    });
    return total;
  }, [calculatedCriteriaAverages, criteria]);

  const finalRating = useMemo(() => {
    const t = finalTotalScore;
    if (t >= 90) return 'ممتاز';
    if (t >= 75) return 'جيد جداً';
    if (t >= 60) return 'جيد';
    if (t >= 45) return 'متوسط';
    return 'ضعيف';
  }, [finalTotalScore]);

  const getPayload = () => {
    if (!selectedEmp) return null;
    const year = new Date().getFullYear();
    
    // WORD TEMPLATE MAPPING: Segmented Cost Center Update
    const costCenterInput = (selectedEmp as any).costCenter || (selectedEmp as any).EmpCostCenter || (selectedEmp as any).CostCenter || "";
    const segments = typeof costCenterInput === 'string' ? costCenterInput.split('-') : [];

    return {
      ...selectedEmp,
      hire_date: formatExcelDate((selectedEmp as any).hire_date),
      last_promotion_date: formatExcelDate((selectedEmp as any).last_promotion_date),
      date_born: formatExcelDate((selectedEmp as any).date_born),
      EmpName: selectedEmp.EmpName || (selectedEmp as any).Name || (selectedEmp as any).empName,
      // Map costCenter segments
      cc1: segments[0] || "",
      cc2: segments[1] || "",
      cc3: segments[2] || "",
      cc4: segments[3] || "",
      cc5: segments[4] || "",
      cc6: segments[5] || "",
      cc7: segments[6] || "",
      periodFrom: appraisalMeta.periodFrom || '',
      periodTo: appraisalMeta.periodTo || '',
      prepDate: appraisalMeta.prepDate || '',
      directManagerName: appraisalMeta.directManagerName || '',
      directManagerTitle: appraisalMeta.directManagerTitle || '',
      approvalName: appraisalMeta.approvalName || '',
      approvalTitle: appraisalMeta.approvalTitle || '',
      pF: appraisalMeta.periodFrom || '',
      pT: appraisalMeta.periodTo || '',
      pD: appraisalMeta.prepDate || '',
      dMN: appraisalMeta.directManagerName || '',
      dMT: appraisalMeta.directManagerTitle || '',
      aN: appraisalMeta.approvalName || '',
      aT: appraisalMeta.approvalTitle || '',
      ...calculatedCriteriaAverages,
      finalTotalScore,
      fS: finalTotalScore,
      finalRating,
      fR: finalRating,
      appraisalType: isSupervisory ? 'الإشرافية' : 'الغير إشرافية',
      year,
      supervisorsCount: supervisors.length,
      timestamp: new Date().toISOString(),
      evaluatorName: user?.empName || user?.email || 'غير معروف',
      evaluatorEmpId: user?.empId || 'N/A'
    };
  };

  const handleSaveOnly = async () => {
    const payload = getPayload();
    if (!payload || !selectedEmp) return;
    try {
      const docId = `${selectedEmp.EmpID}_${payload.year}`;
      await setDoc(doc(db, 'annual_appraisal_archive', String(docId)), payload, { merge: true });
      alert('تم حفظ واعتماد التقييم بنجاح في الأرشيف!');
      setSelectedEmp(null);
    } catch (e: any) {
      alert('خطأ أثناء الحفظ: ' + e.message);
    }
  };

  const generateDocument = async (format: 'word' | 'pdf') => {
    const payload = getPayload();
    if (!payload || !selectedEmp) {
      alert('يجب ملء البيانات أولاً');
      return;
    }
    try {
      // Save to archive automatically before generating
      const docId = `${selectedEmp.EmpID}_${payload.year}`;
      await setDoc(doc(db, 'annual_appraisal_archive', String(docId)), payload, { merge: true });

      const supervisoryDbTemplate = templates.find(t => t.id === config?.supervisoryTemplateId);
      const nonSupervisoryDbTemplate = templates.find(t => t.id === config?.nonSupervisoryTemplateId);

      const SUPERVISORY_TEMPLATE_B64 = supervisoryDbTemplate?.content || ''; 
      const NON_SUPERVISORY_TEMPLATE_B64 = nonSupervisoryDbTemplate?.content || ''; 

      const templateBase64 = isSupervisory ? SUPERVISORY_TEMPLATE_B64 : NON_SUPERVISORY_TEMPLATE_B64;
      
      if (!templateBase64) {
        alert('القالب غير متوفر حالياً. تمت عملية الحفظ في الأرشيف المرجعي بنجاح.');
        setSelectedEmp(null);
        return;
      }

      const base64ToArrayBuffer = (b64: string) => {
        const binaryString = window.atob(b64);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        return bytes.buffer;
      };

      const PizZip = (await import('pizzip')).default;
      const zip = new PizZip(base64ToArrayBuffer(templateBase64));

      let finalBlob;
      // Docxtemplater pass
      try {
        const Docxtemplater = (await import('docxtemplater')).default;
        const ImageModule = (await import('docxtemplater-image-module-free')).default;
        
        const imageBase64ToArrayBuffer = (base64: string) => {
          const binaryString = window.atob(base64.replace(/^data:image\/(png|jpg|jpeg);base64,/, ""));
          const len = binaryString.length;
          const bytes = new Uint8Array(len);
          for (let i = 0; i < len; i++) {
              bytes[i] = binaryString.charCodeAt(i);
          }
          return bytes.buffer;
        };

        const imageOptions = {
            centered: false,
            getImage: function(tagValue: any) {
                if (!tagValue || typeof tagValue !== 'string' || !tagValue.includes("base64,")) {
                    return new ArrayBuffer(0); 
                }
                try {
                    return imageBase64ToArrayBuffer(tagValue);
                } catch (e) {
                    console.error("Image conversion failed", e);
                    return new ArrayBuffer(0);
                }
            },
            getSize: function(img: any, tagValue: any, tagName: any) {
                return [150, 50]; 
            }
        };
        const imageModule = new ImageModule(imageOptions);

        const doc = new Docxtemplater(zip, {
          paragraphLoop: true,
          linebreaks: true,
          delimiters: { start: '{', end: '}' },
          modules: [imageModule]
        });
        
        doc.render(payload);
        
        finalBlob = doc.getZip().generate({
          type: "blob",
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        });
      } catch (err: any) {
        console.error("Docxtemplater error:", err);
        alert('خطأ في بناء الملف أو في الأقواس داخل قالب الورد: ' + (err.message || ''));
        return;
      }

      const buffer = await finalBlob.arrayBuffer();
      let binary = '';
      const bytes = new Uint8Array(buffer);
      const len = bytes.byteLength;
      for (let i = 0; i < len; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const finalBase64 = window.btoa(binary);

      if (format === 'word') {
        const { saveAs } = await import('file-saver');
        saveAs(finalBlob, `Appraisal_${selectedEmp.EmpName}.docx`);
        alert('تم التنفيذ والحفظ كمرجع، وتم تحميل الملف.');
        setSelectedEmp(null);
        return;
      }

      // Send the DOCX to MS Graph via the express server to be converted into PDF      
      const targetEmail = selectedEmp.officialEmail;
      if (!targetEmail) {
         // Fallback to downloading
         const { saveAs } = await import('file-saver');
         saveAs(finalBlob, `Appraisal_${selectedEmp.EmpName}.docx`);
         alert('لا يوجد إيميل مسجل للموظف، تم تحميل مسودة بصيغة DOCX.');
         setSelectedEmp(null);
         return;
      }

      const response = await fetch('/api/graph/create-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: `Appraisal_${selectedEmp.EmpName}.docx`,
          attachmentBase64: finalBase64,
          contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          subject: `تقييم الأداء: ${selectedEmp.EmpName}`,
          toEmail: targetEmail,
          convertToPdf: true
        })
      });
      
      const responseData = response.ok ? await response.json() : null;

      if (!response.ok || !responseData || !responseData.success) {
        console.warn('Backend draft creation endpoint failed:', responseData ? responseData.error : await response.text());
        alert('حدث خطأ أثناء الاتصال بالإرسال السحابي (Microsoft Graph API).');
        return;
      }
      
      alert('تم تكوين مسودة PDF في Outlook بنجاح، وتم الأرشفة.');
      setSelectedEmp(null);
    } catch (e) {
      console.warn('Generation error:', e);
      alert('تعذر الإرسال السحابي لكن تم الحفظ والأرشفة.');
      setSelectedEmp(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!appraisalToDelete) return;
    setDeletingId(appraisalToDelete);
    try {
      await deleteDoc(doc(db, 'annual_appraisal_archive', String(appraisalToDelete)));
      setAppraisalToDelete(null);
    } catch (e: any) {
      console.error(e);
      alert('حدث خطأ أثناء الحذف: ' + (e.message || 'Error occurred'));
    } finally {
      setDeletingId(null);
    }
  };

  const handleExportToExcel = async () => {
    if (archivedAppraisals.length === 0) {
      return; // Do nothing if there's no data to avoid native alert
    }

    try {
      await addDoc(collection(db, 'system_audit_logs'), {
          action: 'EXPORT_APPRAISAL_ARCHIVE',
          userName: user?.empName || 'Unknown',
          userEmail: user?.email || 'Unknown',
          userRole: user?.role || 'Unknown',
          userSection: userSection || 'Unknown',
          timestamp: serverTimestamp(),
          description: 'قام المستخدم بتصدير أرشيف التقييمات السنوية كملف Excel'
      });
    } catch (e) {
      console.error('Failed to log export:', e);
    }

    const dataToExport = archivedAppraisals.map((arch) => ({
      'رقم التوظيف': arch.EmpID || '',
      'الاسم': arch.EmpName || '',
      'الوظيفة': arch.EmpJob || '',
      'سنة التقييم': arch.year || '',
      'الدرجة النهائية': Number(arch.finalTotalScore || 0).toFixed(1),
      'التقدير العام': arch.finalRating || '',
      'المُقيّم (الاسم)': getEvaluatorDisplayName(arch),
      'المُقيّم (الرقم)': arch.evaluatorEmpId || ''
    }));

    const XLSX = await import('xlsx');
    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
    
    // Auto-size columns slightly
    const wscols = [
      {wch: 15}, // EmpID
      {wch: 35}, // EmpName
      {wch: 30}, // JobTitle
      {wch: 15}, // Year
      {wch: 15}, // TotalScore
      {wch: 15}, // Rating
    ];
    worksheet['!cols'] = wscols;
    if(!worksheet['!cols']) worksheet['!cols'] = [];
    worksheet['!dir'] = 'rtl'; // Standard way to set RTL for a sheet in xlsx if supported

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "سجل التقييمات");

    const today = new Date();
    const dateStr = `${today.getFullYear()}-${(today.getMonth()+1).toString().padStart(2, '0')}-${today.getDate().toString().padStart(2, '0')}`;
    const fileName = `سجل_التقييمات_السنوي_${dateStr}.xlsx`;

    XLSX.writeFile(workbook, fileName);

    setExportMessage("تم بدء التحميل وتسجيل العملية في الأرشيف...");
    setTimeout(() => {
      setExportMessage(null);
    }, 3000);
  };

  const canExportExcel = isGlobalAdmin || user?.role !== 'موظف';

  if (user?.role === 'موظف') {
    return <div className="p-4 text-red-500">عفواً، غير مصرح لك بالدخول.</div>;
  }

  if (!selectedEmp) {
    return (
      <div className="bg-[#1e293b]/50 border border-white/5 rounded-2xl p-6 min-h-[500px]">
        <div className="flex justify-between items-center mb-6">
          <div className="flex items-center gap-4">
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <FileText className="text-[#38bdf8]" /> التقييم السنوي
            </h2>
            <div className="flex bg-black/20 rounded-lg p-1 border border-white/5">
              <button 
                onClick={() => setViewMode('new')}
                className={`px-4 py-1.5 rounded-md text-sm font-bold transition-colors ${viewMode === 'new' ? 'bg-[#38bdf8] text-white' : 'text-slate-400 hover:text-white'}`}
              >
                إجراء تقييم
              </button>
              <button 
                onClick={() => setViewMode('archive')}
                className={`px-4 py-1.5 rounded-md text-sm font-bold transition-colors ${viewMode === 'archive' ? 'bg-[#38bdf8] text-white' : 'text-slate-400 hover:text-white'}`}
              >
                سجل التقييمات
              </button>
            </div>
          </div>
          <div className="flex gap-2">
            {viewMode === 'archive' && canExportExcel && (
              <div className="flex items-center gap-3">
                {exportMessage && (
                  <span className="text-green-400 text-sm font-bold animate-in fade-in slide-in-from-right-4">
                    {exportMessage}
                  </span>
                )}
                <button 
                  onClick={handleExportToExcel}
                  className="bg-black/20 hover:bg-green-500/10 text-slate-400 hover:text-green-500 border border-white/5 px-4 py-2 rounded-xl flex items-center gap-2 transition-all text-sm font-bold"
                >
                  <FileSpreadsheet className="w-4 h-4" /> تصدير إلى Excel
                </button>
              </div>
            )}
            <button 
              onClick={() => setShowMapping(true)}
              className="bg-black/20 hover:bg-[#38bdf8]/10 text-[#94a3b8] hover:text-[#38bdf8] border border-white/5 px-4 py-2 rounded-xl flex items-center gap-2 transition-all text-sm"
            >
              <BookOpen className="w-4 h-4" /> دليل كلمات الربط
            </button>
            {isGlobalAdmin && (
              <button 
                onClick={() => setShowSettings(true)}
                className="bg-black/20 hover:bg-[#38bdf8]/10 text-[#94a3b8] hover:text-[#38bdf8] border border-white/5 px-4 py-2 rounded-xl flex items-center gap-2 transition-all text-sm"
              >
                <Settings className="w-4 h-4" /> إعدادات التقييم
              </button>
            )}
          </div>
        </div>
        
        {config && (
          <AppraisalSettingsModal 
            isOpen={showSettings} 
            onClose={() => setShowSettings(false)} 
            config={config} 
            templates={templates}
          />
        )}
        
        <MappingDictionaryModal 
          isOpen={showMapping} 
          onClose={() => setShowMapping(false)} 
          criteria={criteria} 
        />
        
        {viewMode === 'new' && (
          <>
            <div className="relative mb-6">
              <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
              <input 
                type="text"
                placeholder="ابحث عن موظف بالاسم أو الرقم لتقييمه..."
                className="w-full bg-black/20 border border-white/10 rounded-xl py-3 pr-10 pl-4 text-white focus:outline-none focus:border-[#38bdf8]"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredEmployees.map((emp, index) => (
                <div 
                  key={`appraisal-emp-${emp.EmpID || emp.id || index}`} 
                  onClick={() => setSelectedEmp(emp)}
                  className="bg-black/20 border border-white/5 p-4 rounded-xl cursor-pointer hover:border-[#38bdf8]/50 hover:bg-[#38bdf8]/5 transition-all"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-[#38bdf8]/10 flex items-center justify-center text-[#38bdf8] font-bold">
                      {emp.EmpName?.charAt(0)}
                    </div>
                    <div>
                      <h3 className="text-white font-bold">{emp.EmpName}</h3>
                      <p className="text-xs text-slate-400">{emp.EmpJob} - {emp.EmpID}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        
        {viewMode === 'archive' && (
          <div className="bg-black/20 rounded-xl border border-white/5 overflow-hidden">
            <table className="w-full text-right text-sm">
              <thead className="bg-black/40 text-slate-300">
                <tr>
                  <th className="p-4">رقم التوظيف</th>
                  <th className="p-4">اسم الموظف</th>
                  <th className="p-4">الوظيفة</th>
                  <th className="p-4 text-center">سنة التقييم</th>
                  <th className="p-4 text-center">الدرجة النهائية</th>
                  <th className="p-4 text-center">التقدير</th>
                  <th className="p-4 text-center">المُقيّم</th>
                  <th className="p-4 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {archivedAppraisals.length === 0 ? (
                   <tr><td colSpan={8} className="p-8 text-center text-slate-400">لا يوجد تقييمات مؤرشفة بعد.</td></tr>
                ) : (
                  archivedAppraisals.map((arch) => (
                  <tr key={arch.id} className="hover:bg-white/5 transition-colors border-t border-white/5">
                    <td className="p-4 text-white">{arch.EmpID}</td>
                    <td className="p-4 text-white font-bold">{arch.EmpName}</td>
                    <td className="p-4 text-slate-300">{arch.EmpJob}</td>
                    <td className="p-4 text-center text-slate-300">{arch.year}</td>
                    <td className="p-4 text-center font-black text-2xl text-[#fbbf24]">
                      {Number(arch.finalTotalScore || 0).toFixed(1)}
                    </td>
                    <td className="p-4 text-center">
                      <span className="bg-[#fbbf24]/20 text-[#fbbf24] px-4 py-1.5 rounded-full text-sm font-bold">
                        {arch.finalRating}
                      </span>
                    </td>
                    <td className="p-4 text-center text-xs text-slate-300">
                      <div className="flex flex-col items-center justify-center gap-1">
                        <span className="font-bold text-white">{getEvaluatorDisplayName(arch)}</span>
                        <span className="opacity-70">{arch.evaluatorEmpId || ''}</span>
                      </div>
                    </td>
                    <td className="p-4 text-center">
                      {(isGlobalAdmin || config?.allowAppraisalArchivalDelete) ? (
                        <button 
                          onClick={() => setAppraisalToDelete(arch.id)}
                          className="p-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-lg transition-colors border border-red-500/20 inline-flex items-center justify-center"
                          title="حذف التقييم"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ) : (
                        <span className="text-slate-500 text-xs">-</span>
                      )}
                    </td>
                  </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
        
        <DeleteConfirmationModal
          itemToDelete={appraisalToDelete}
          onCancel={() => setAppraisalToDelete(null)}
          onConfirm={handleConfirmDelete}
          deletingId={deletingId}
          message="هل أنت متأكد من حذف هذا التقييم نهائياً؟"
        />
      </div>
    );
  }

  return (
    <div className="bg-[#1e293b]/50 border border-white/5 rounded-2xl p-6 relative">
      <div className="absolute left-6 top-6 flex gap-4 items-center">
        <button 
          onClick={() => setShowMapping(true)}
          className="text-sm bg-black/30 border border-white/10 hover:bg-white/5 text-slate-300 px-3 py-1.5 rounded-lg flex items-center gap-2 transition-colors"
        >
          <BookOpen className="w-4 h-4" /> دليل الربط للورد
        </button>
        <button 
          onClick={() => { setSelectedEmp(null); setScores({}); setSupervisors([{ id: 'sup1', name: 'مقيم 1' }]); }}
          className="text-sm text-slate-400 hover:text-white"
        >
          العودة للقائمة
        </button>
      </div>
      <MappingDictionaryModal 
        isOpen={showMapping} 
        onClose={() => setShowMapping(false)} 
        criteria={criteria} 
      />

      <div className="flex items-center gap-4 mb-6 border-b border-white/5 pb-6">
        <div className="w-16 h-16 rounded-2xl bg-[#38bdf8]/10 flex items-center justify-center text-[#38bdf8]">
          <User className="w-8 h-8" />
        </div>
        <div>
          <h2 className="text-2xl font-bold text-white">{selectedEmp.EmpName}</h2>
          <div className="flex gap-4 mt-2">
            <span className="text-sm bg-black/30 px-3 py-1 rounded-full text-slate-300">
              الوظيفة: {selectedEmp.EmpJob}
            </span>
            <span className="text-sm bg-[#38bdf8]/10 px-3 py-1 rounded-full text-[#38bdf8] font-bold">
              نوع التقييم: {isSupervisory ? 'الإشرافية' : 'الغير إشرافية'}
            </span>
          </div>
        </div>
      </div>

      <div className="mb-6 bg-black/20 p-6 rounded-xl border border-white/5">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-white font-bold text-lg">بيانات التقييم العامة</h3>
          <div className="flex items-center gap-2">
            <label className="text-sm text-slate-300 cursor-pointer select-none">تثبيت هذه البيانات للتقييمات القادمة</label>
            <input 
              type="checkbox" 
              checked={appraisalMeta.isPinned}
              onChange={togglePinMeta}
              className="w-4 h-4 cursor-pointer"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1">الفترة من</label>
            <input type="date" value={appraisalMeta.periodFrom} onChange={e => handleMetaChange('periodFrom', e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-lg p-2.5 text-sm text-white focus:border-[#38bdf8] outline-none" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">الفترة إلى</label>
            <input type="date" value={appraisalMeta.periodTo} onChange={e => handleMetaChange('periodTo', e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-lg p-2.5 text-sm text-white focus:border-[#38bdf8] outline-none" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">تاريخ الإعداد</label>
            <input type="date" value={appraisalMeta.prepDate} onChange={e => handleMetaChange('prepDate', e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-lg p-2.5 text-sm text-white focus:border-[#38bdf8] outline-none" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">اسم الرئيس المباشر</label>
            <input type="text" value={appraisalMeta.directManagerName} onChange={e => handleMetaChange('directManagerName', e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-lg p-2.5 text-sm text-white focus:border-[#38bdf8] outline-none" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">وظيفة الرئيس المباشر</label>
            <input type="text" value={appraisalMeta.directManagerTitle} onChange={e => handleMetaChange('directManagerTitle', e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-lg p-2.5 text-sm text-white focus:border-[#38bdf8] outline-none" />
          </div>
          <div className="hidden md:block"></div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">اسم المعتمد</label>
            <input type="text" value={appraisalMeta.approvalName} onChange={e => handleMetaChange('approvalName', e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-lg p-2.5 text-sm text-white focus:border-[#38bdf8] outline-none" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">وظيفة المعتمد</label>
            <input type="text" value={appraisalMeta.approvalTitle} onChange={e => handleMetaChange('approvalTitle', e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-lg p-2.5 text-sm text-white focus:border-[#38bdf8] outline-none" />
          </div>
        </div>
      </div>

      <div className="mb-6 flex justify-between items-center bg-black/20 p-4 rounded-xl border border-white/5">
        <div>
           <h3 className="text-white font-bold">لجنة التقييم ({supervisors.length}/6)</h3>
           <p className="text-xs text-slate-400">يمكنك إضافة حتى 6 مقيمين لاحتساب المتوسط تلقائياً.</p>
        </div>
        <button 
          onClick={addSupervisor}
          disabled={supervisors.length >= 6}
          className="flex items-center gap-2 bg-[#38bdf8]/10 text-[#38bdf8] px-4 py-2 rounded-lg hover:bg-[#38bdf8]/20 disabled:opacity-50 transition-colors"
        >
          <Plus className="w-4 h-4" /> إضافة مقيم
        </button>
      </div>

      <div className="overflow-x-auto mb-8 rounded-xl border border-white/5">
        <table className="w-full text-right text-sm">
          <thead className="bg-black/40 text-slate-300">
            <tr>
              <th className="p-4 w-1/4">معيار التقييم</th>
              {supervisors.map((s, i) => (
                <th key={s.id} className="p-4 min-w-[120px]">
                  <div className="flex items-center justify-between">
                    <input 
                      type="text" 
                      value={s.name}
                      onChange={(e) => setSupervisors(prev => prev.map(x => x.id === s.id ? { ...x, name: e.target.value } : x))}
                      className="bg-transparent border-b border-transparent focus:border-[#38bdf8] outline-none w-20 text-center"
                    />
                    {supervisors.length > 1 && (
                      <button onClick={() => removeSupervisor(s.id)} className="text-red-400 hover:text-red-300 p-1">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </th>
              ))}
              <th className="p-4 w-24 text-center text-[#38bdf8]">المتوسط</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {criteria.map((crit, idx) => {
              const avg = calculatedCriteriaAverages[crit.name] || 0;
              return (
                <tr key={idx} className="hover:bg-white/5 transition-colors">
                  <td className="p-4 text-white font-medium">{crit.name} <span className="text-sm font-bold text-slate-400 block mt-1">الدرجة القصوى: <span className="text-lg text-amber-500">{crit.maxScore}</span></span></td>
                  {supervisors.map(s => (
                    <td key={s.id} className="p-4">
                      <input 
                        type="number"
                        min="0"
                        className="w-full bg-black/20 border border-white/10 rounded-lg p-2.5 text-center text-white font-bold text-xl focus:border-[#38bdf8] outline-none shadow-inner"
                        value={scores[idx]?.[s.id] ?? ''}
                        onChange={(e) => handleScoreChange(idx, s.id, e.target.value, crit.maxScore)}
                        max={crit.maxScore}
                      />
                    </td>
                  ))}
                  <td className="p-4 text-center font-black text-2xl text-[#38bdf8] bg-[#38bdf8]/5">
                    {avg.toFixed(1)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col lg:flex-row gap-6 justify-between items-stretch lg:items-center bg-[#fbbf24]/10 border border-[#fbbf24]/20 p-6 rounded-xl">
        <div className="shrink-0">
          <p className="text-[#fbbf24] text-sm font-bold mb-1">النتيجة النهائية للموظف</p>
          <div className="flex gap-4 items-end">
            <span className="text-4xl font-black text-white">{finalTotalScore.toFixed(1)}<span className="text-xl text-slate-400">/100</span></span>
            <span className="text-xl font-bold bg-[#fbbf24] text-[#0f172a] px-4 py-1 rounded-lg">
              {finalRating}
            </span>
          </div>
        </div>
        
        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3 items-stretch sm:items-center lg:justify-end">
          <button 
            onClick={handleSaveOnly}
            className="flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 to-emerald-600 text-white px-5 py-2.5 sm:px-6 sm:py-3 rounded-xl hover:opacity-90 transition-opacity font-bold shadow-lg whitespace-nowrap text-sm sm:text-base"
          >
            <CheckCircle className="w-5 h-5" /> حفظ واعتماد
          </button>
          
          <button 
            onClick={() => generateDocument('word')}
            className="flex items-center justify-center gap-2 bg-black/30 border border-[#38bdf8]/50 text-[#38bdf8] px-5 py-2.5 sm:px-6 sm:py-3 rounded-xl hover:bg-[#38bdf8]/10 transition-colors font-bold whitespace-nowrap text-sm sm:text-base"
          >
            <FileText className="w-5 h-5" /> تحميل بصيغة Word
          </button>
          
          <button 
            onClick={() => generateDocument('pdf')}
            className="flex items-center justify-center gap-2 bg-[#dc2626] text-white px-5 py-2.5 sm:px-6 sm:py-3 rounded-xl hover:bg-[#ef4444] transition-colors font-bold shadow-lg whitespace-nowrap text-sm sm:text-base"
          >
            <FileText className="w-5 h-5" /> إصدار PDF رسمي
          </button>
        </div>
      </div>
    </div>
  );
}

function DeleteConfirmationModal({ 
  itemToDelete, 
  onCancel, 
  onConfirm, 
  deletingId,
  message = "هل أنت متأكد من حذف هذا التقييم نهائياً؟"
}: { 
  itemToDelete: string | null; 
  onCancel: () => void; 
  onConfirm: () => void; 
  deletingId: string | null;
  message?: string;
}) {
  if (!itemToDelete) return null;
  
  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-[100] p-4 animate-in fade-in duration-300">
      <div className="bg-[#1e293b] border border-white/10 w-full max-w-md rounded-2xl shadow-2xl overflow-hidden scale-in-center">
        <div className="p-6 text-center">
          <div className="w-16 h-16 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
            <Trash2 className="w-8 h-8 text-red-500" />
          </div>
          <h3 className="text-xl font-bold text-white mb-2">تأكيد الحذف</h3>
          <p className="text-slate-400 text-sm leading-relaxed mb-6">
            {message}
            <br />
            لا يمكن التراجع عن هذا الإجراء.
          </p>
          <div className="flex gap-3">
            <button
              disabled={!!deletingId}
              onClick={onConfirm}
              className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold py-3 rounded-xl transition-all shadow-lg shadow-red-600/20 disabled:opacity-50"
            >
              {deletingId ? 'جار الحذف...' : 'تأكيد الحذف'}
            </button>
            <button
              disabled={!!deletingId}
              onClick={onCancel}
              className="flex-1 bg-white/5 hover:bg-white/10 text-white font-bold py-3 rounded-xl transition-all border border-white/10"
            >
              إلغاء
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
