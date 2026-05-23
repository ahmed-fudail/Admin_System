import React, { useState, useEffect, useRef } from "react";
import { db, functions } from "../lib/firebase";
import {
  collection,
  getDocs,
  doc,
  setDoc,
  writeBatch,
  addDoc,
  serverTimestamp,
  getDoc,
  deleteDoc,
  updateDoc,
  query,
  where,
  or,
  arrayUnion,
  onSnapshot,
  limit,
  getCountFromServer,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { handleFirestoreError, OperationType } from "../lib/firestore-errors";
import { parseDynamicDate, formatIfExcelDate } from "../lib/dateUtils";
import { playSound } from '../lib/soundUtils';
import { sendPushNotification } from "../lib/notificationService";
import {
  Menu,
  FileUp,
  FileText,
  Download,
  UploadCloud,
  AlertCircle,
  CheckCircle2,
  Search,
  Table,
  Trash2,
  Save,
  UserCheck,
  ChevronDown,
  ChevronUp,
  Settings2,
  Send,
  ToggleLeft,
  ToggleRight,
} from "lucide-react";
import { Employee } from "../types";
import { isTemplateVisible } from "../lib/permissions";
import { useAuthStore } from "../store/authStore";
import { useTranslationMap } from "../hooks/useTranslationMap";
import { ConfirmDialog } from "./ConfirmDialog";
import { normalizeDept } from "../constants/departments";

import TravelForm from "./forms/TravelForm";

import html2pdf from "html2pdf.js";
import ExportFormatModal, { ExportFormat } from "./ExportFormatModal";
import DatabaseBackupButton from "./DatabaseBackupButton";
import DatabaseImportButton from "./DatabaseImportButton";

export interface TemplateField {
  id: string;
  label: string;
  targetRef: string; // Bookmark or Cell Ref e.g. 'traveldate', 'A5'
  sourceType: "db" | "system_date" | "manual";
  dbKey?: string;
  manualType?:
    | "text"
    | "number"
    | "date"
    | "select"
    | "signature"
    | "checkbox_group"
    | "arrayField"
    | "checkbox"
    | "header";
  options?: string; // comma separated for select or checkbox_group, or columns for arrayField
  dependsOnFieldId?: string;
  showIfValue?: string;
  dataType?: "String" | "Number";
}

export interface DocumentTemplate {
  id: string;
  name: string;
  content: string; // Base64
  schema?: TemplateField[];
  formType?: "dynamic" | "engine";
  allowSelfService?: boolean;
  masterVisibility?: boolean;
  visibleToRoles?: string[];
  allowedRoles?: string[];
  mappingEngine?: 'bookmarks' | 'tags';
}

const safeIncludes = (target: any, searchString: string): boolean => {
  if (target === undefined || target === null) return false;
  if (typeof target === "string") return target.includes(searchString);
  if (Array.isArray(target)) return target.some(item => typeof item === "string" && item.includes(searchString));
  return false;
};

interface AdminDataToolsProps {
  initialTemplateId?: string | null;
  forcedEmpId?: string | null;
  isFillerOnly?: boolean;
  resumeRequestId?: string | null;
}

const assignMappedValue = (valsObj: Record<string, any>, targetRef: string, value: any) => {
  valsObj[targetRef] = value;
};

export default function AdminDataTools({
  initialTemplateId,
  forcedEmpId,
  isFillerOnly,
  resumeRequestId,
}: AdminDataToolsProps) {
  const { user } = useAuthStore();
  const { translations } = useTranslationMap();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [totalSectionEmployees, setTotalSectionEmployees] = useState<number | null>(null);
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState(
    initialTemplateId || "",
  );
  const [targetManagerId, setTargetManagerId] = useState("");
  const [selectedEmpId, setSelectedEmpId] = useState(forcedEmpId || "");
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [isBulkMode, setIsBulkMode] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isDrafting, setIsDrafting] = useState(false);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    msg: string;
  } | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [detectedColumns, setDetectedColumns] = useState<string[]>([]);
  const [dataPreview, setDataPreview] = useState<any[]>([]);

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  const [dynamicDbOptions, setDynamicDbOptions] = useState<{label: string, value: string}[]>([]);

  const selectedTemplate = templates.find((t) => t.id === selectedTemplateId);
  const isExceptionTemplate = 
    (selectedTemplate?.name && String(selectedTemplate.name).includes("تخويل بالعمل الاضافي")) || 
    (selectedTemplate?.fileName && String(selectedTemplate.fileName).includes("تخويل بالعمل الاضافي")) ||
    ((selectedTemplate as any)?.title && String((selectedTemplate as any).title).includes("تخويل بالعمل الاضافي"));

  useEffect(() => {
    if (status) {
      if (status.type === 'success') {
        playSound.success();
      } else if (status.type === 'error') {
        playSound.error();
      }
    }
  }, [status]);

  useEffect(() => {
    try {
      const savedLocal = localStorage.getItem('local_form_prefs');
      const savedPinned = localStorage.getItem('pinned_fields');
      
      if (savedLocal && savedPinned) {
        const parsedPrefs = JSON.parse(savedLocal);
        const parsedPinned = JSON.parse(savedPinned);
        
        setDynamicFieldValues(prev => ({ ...prev, ...parsedPrefs }));
        setPinnedFields(Array.isArray(parsedPinned) ? parsedPinned : Object.keys(parsedPinned));
      } else if (savedLocal) {
        // Fallback for old data
        const parsed = JSON.parse(savedLocal);
        setDynamicFieldValues(prev => ({ ...prev, ...parsed }));
        setPinnedFields(Object.keys(parsed));
      }
    } catch (e) {
      console.error("Failed to parse local storage", e);
    }
  }, []);

  useEffect(() => {
    if (translations && Object.keys(translations).length > 0) {
      const options = Object.keys(translations).map(key => {
        const label = translations[key] || key;
        
        return {
          label: `${label} (${key})`,
          value: key
        };
      });

      const existingKeys = new Set(options.map(o => o.value));
      const systemFields = [
        { label: 'رقم الموظف (EmpID)', value: 'EmpID' },
        { label: 'اسم الموظف (EmpName)', value: 'EmpName' },
        { label: 'الإدارة (EmpDept)', value: 'EmpDept' },
        { label: 'القسم (EmpSection)', value: 'EmpSection' },
        { label: 'المسمى الوظيفي (EmpJobTitle)', value: 'EmpJobTitle' },
        { label: 'الاسم المخول (SignerName)', value: 'SignerName' },
        { label: 'وظيفة المخول (SignerJob)', value: 'SignerJob' },
        { label: 'توقيع المخول (صورة مسحوبة)', value: 'SignerSignatureBase64' },
        { label: 'قسم المستخدم الحالي (النظام)', value: 'CurrentUserDept' },
        { label: 'دور المستخدم الحالي (النظام)', value: 'CurrentUserRole' },
        { label: 'رقم هاتف مُصدر النموذج (Issuer Phone)', value: 'issuerPhone' },
        { label: 'مركز التكلفة (costCenter)', value: 'costCenter' },
      ];
      
      systemFields.forEach(sf => {
        if (!existingKeys.has(sf.value)) {
          options.push(sf);
        }
      });

      options.sort((a, b) => a.label.localeCompare(b.label));
      options.unshift({ label: '- اختر الحقل - Select Field -', value: '' });

      setDynamicDbOptions(options);
    } else {
      setDynamicDbOptions([{ label: '- اختر الحقل - Select Field -', value: '' }]);
    }
  }, [translations]);

  useEffect(() => {
    if (status) {
      const timer = setTimeout(() => setStatus(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [status]);

  const isGlobalAdmin =
    user?.role === "Super Admin" ||
    user?.empId === "8842" ||
    user?.email === "blurship@gmail.com" ||
    safeIncludes(user?.role, "مدير إدارة") ||
    user?.role === "مدير";
  const isSystemAdmin =
    user?.role === "Super Admin" ||
    user?.empId === "8842" ||
    user?.email === "blurship@gmail.com";
  const isDeptAdmin =
    safeIncludes(user?.role, "department_admin") ||
    safeIncludes(user?.role, "وحدة إدارية") ||
    safeIncludes(user?.role, "رئيس قسم");
  const isDeptSupervisor =
    safeIncludes(user?.role, "department_supervisor") ||
    safeIncludes(user?.role, "مراقب");

  const [isDeletingDb, setIsDeletingDb] = useState(false);
  const [showDeleteDbConfirm, setShowDeleteDbConfirm] = useState(false);
  const [deletingTemplate, setDeletingTemplate] =
    useState<DocumentTemplate | null>(null);
  const [overwriteConfirm, setOverwriteConfirm] = useState<{
    file: File;
    type: "dynamic" | "engine";
  } | null>(null);

  // Extra Data
  const [customMessage, setCustomMessage] = useState("");

  // Dynamic Bookmarks/Mapping
  const [dynamicFields, setDynamicFields] = useState<string[]>([]);
  const [dynamicFieldValues, setDynamicFieldValues] = useState<
    Record<string, any>
  >({});
  const [pinnedFields, setPinnedFields] = useState<string[]>([]);

  // Template Schema Builder State
  const [configuringTemplate, setConfiguringTemplate] =
    useState<DocumentTemplate | null>(null);
  const [schemaFields, setSchemaFields] = useState<TemplateField[]>([]);
  const [saveToProfile, setSaveToProfile] = useState(false);

  const [globalSettings, setGlobalSettings] = useState<{
    showPermitsTab: boolean;
    isAppraisalModuleEnabled: boolean;
  }>({ showPermitsTab: false, isAppraisalModuleEnabled: false });

  const [moduleRbac, setModuleRbac] = useState<Record<string, string[]>>({});

  const BOOKMARK_LABELS: Record<string, string> = {
    cancelingreason: "سبب الإلغاء",
    from: "من (جهة المغادرة)",
    to: "إلى (جهة الوصول)",
    traveldate: "تاريخ السفر",
    CustomMessage: "تفاصيل إضافية",
  };

  useEffect(() => {
    if (!user?.uid) return;
    fetchEmployees();
    fetchTemplates();
    fetchSettings();
  }, [user?.empId, JSON.stringify(user?.role), user?.section]);

  useEffect(() => {
    if (initialTemplateId) setSelectedTemplateId(initialTemplateId);
  }, [initialTemplateId]);

  useEffect(() => {
    if (forcedEmpId) {
      setSelectedEmpId(forcedEmpId);
      const emp = employees.find((e) => e.EmpID === forcedEmpId);
      if (emp) setSearchTerm(emp.EmpName);
    }
  }, [forcedEmpId, employees]);

  const getPinnedCache = () => {
    try {
      const savedLocal = localStorage.getItem('local_form_prefs');
      const savedPinnedStr = localStorage.getItem('pinned_fields');
      const values = savedLocal ? JSON.parse(savedLocal) : {};
      
      let pinned: Record<string, boolean> = {};
      if (savedPinnedStr) {
        const arr = JSON.parse(savedPinnedStr);
        if (Array.isArray(arr)) {
          arr.forEach((k: string) => pinned[k] = true);
        }
      } else {
        Object.keys(values).forEach(k => pinned[k] = true);
      }
      return { values, pinned };
    } catch (e) {
      return { values: {}, pinned: {} };
    }
  };

  const persistPinnedData = (pinned: string[], data: any) => {
    const prefsToSave: Record<string, string> = {};
    pinned.forEach(id => {
      if (data[id] !== undefined && data[id] !== null) prefsToSave[id] = data[id];
    });
    localStorage.setItem('local_form_prefs', JSON.stringify(prefsToSave));
  };

  const handlePinToggle = (fieldId: string, isPinned: boolean) => {
    let updatedPinned: string[] = [];
    if (isPinned) {
      updatedPinned = [...pinnedFields, fieldId];
    } else {
      updatedPinned = pinnedFields.filter((id: string) => id !== fieldId);
    }
    
    setPinnedFields(updatedPinned);
    localStorage.setItem('pinned_fields', JSON.stringify(updatedPinned));
    persistPinnedData(updatedPinned, dynamicFieldValues);
  };

  const resumingFlagRef = useRef(!!resumeRequestId);

  useEffect(() => {
    let cancelled = false;

    if (selectedTemplateId && selectedEmpId) {
      if (resumingFlagRef.current) return;
      if (!isBulkMode) {
        setDynamicFieldValues(prev => prev); // relying on useEffect [] to load
      }
      
      const fetchDraftAndProfile = async () => {
        try {
          const dbRef = doc(db, "employee_form_data", String(selectedEmpId));
          const draftSnap = await getDoc(dbRef);
          
          let fetchedVals: Record<string, any> = {};
          let draftTargetManagerId = "";

          if (draftSnap.exists()) {
            const rootData = draftSnap.data() || {};
            const data =
              rootData[selectedTemplateId] ||
              (rootData.templateId === selectedTemplateId ? rootData : null);
            if (data) {
              fetchedVals = data.fieldValues || {};
              Object.keys(fetchedVals).forEach(key => {
                 const val = fetchedVals[key];
                 if (val !== null && val !== undefined) {
                   fetchedVals[key] = String(val);
                 }
              });
              draftTargetManagerId = data.targetManagerId || "";
            }
          }

          // 🐛 BUG 1 FIX: Cancel update if component unmounted/changed
          if (cancelled) return;

          const emp = employees.find(e => String(e.EmpID) === String(selectedEmpId));
          const activeTmpl = templates.find(t => t.id === selectedTemplateId);
          
          setDynamicFieldValues((_prev) => {
            const nextState = { ...fetchedVals, ..._prev };
            
            if (activeTmpl?.schema) {
              activeTmpl.schema.forEach(field => {
                if (field.sourceType === "database" && field.dbField) {
                  let val = emp ? (emp as any)[field.dbField] : undefined;
                  
                  if (val !== undefined && val !== null) {
                    val = formatIfExcelDate(val, field.dbField);
                  }
                  
                  nextState[field.id] = (val !== undefined && val !== null) ? String(val) : "";
                }
              });
              
              // Also re-apply local storage pinned preferences just to be absolutely safe
              try {
                const savedPrefs = JSON.parse(localStorage.getItem('local_form_prefs') || '{}');
                Object.keys(savedPrefs).forEach(key => {
                  const fieldConfig = activeTmpl.schema?.find(f => f.id === key || f.targetRef === key);
                  // Only overwrite if it's not a database auto-inject field
                  if (!fieldConfig || fieldConfig.sourceType !== 'database') {
                       nextState[key] = savedPrefs[key] || nextState[key];
                  }
                });
              } catch (e) { console.error(e); }
            } else {
              const cached = getPinnedCache();
              Object.keys(cached.pinned).forEach((id) => {
                if (cached.pinned[id] && cached.values[id] !== undefined && nextState[id] === undefined) {
                  nextState[id] = cached.values[id];
                }
              });
            }
            
            return nextState;
          });
          
          if (draftTargetManagerId) setTargetManagerId(String(draftTargetManagerId));
        } catch (error) {
          console.error("🔥 CRASH IN fetchDraftAndProfile:", error);
        }
      };

      fetchDraftAndProfile();
    }
    
    // 🐛 BUG 1 FIX: Cleanup flag to prevent setting old state
    return () => {
      cancelled = true;
    };
  }, [selectedTemplateId, selectedEmpId, isBulkMode, employees, templates]);

  const saveDraft = async () => {
    if (!selectedTemplateId || !selectedEmpId) return;
    setIsDrafting(true);
    setStatus(null);
    try {
      const template = templates.find((t) => t.id === selectedTemplateId);
      const activeEmp = employees.find((e) => e.EmpID === selectedEmpId);
      
      if (!template || !activeEmp) throw new Error("بيانات القالب أو الموظف ناقصة.");

      const sanitizedDynamicValues: Record<string, any> = {};
      if (dynamicFieldValues && typeof dynamicFieldValues === "object") {
        Object.keys(dynamicFieldValues).forEach((key) => {
          const trimmedKey = key ? key.trim() : "";
          if (trimmedKey !== "" && dynamicFieldValues[key] !== undefined) {
            sanitizedDynamicValues[trimmedKey] = dynamicFieldValues[key];
          }
        });
      }

      const userName = user?.empId === '8842' ? 'مصمم النظام' : ((user?.employeeData as any)?.EmpName || user?.empName || "Unknown");

      const draftPayload = {
        templateId: template.id || "",
        templateName: template.name || "",
        employeeId: activeEmp.EmpID || "Unknown",
        employeeName: activeEmp.EmpName || "Unknown",
        requesterId: user?.empId || "Unknown",
        requesterName: userName,
        managerId: targetManagerId || "",
        targetRole: "",
        targetSection: activeEmp.EmpSection || "",
        targetUid: targetManagerId || "",
        targetDepartment: activeEmp.EmpSection || "",
        data: sanitizedDynamicValues,
        status: "draft",
        updatedAt: serverTimestamp(),
      };

      if (resumeRequestId) {
        await updateDoc(doc(db, "form_requests", String(resumeRequestId)), {
          ...draftPayload,
          auditTrail: arrayUnion({
            action: "تعديل مسودة",
            timestamp: new Date().toISOString(),
            userName: userName,
            role: user?.role || "مستخدم",
            details: "تم تعديل بيانات المسودة وحفظ التغييرات"
          })
        });
      } else {
        await addDoc(collection(db, "form_requests"), {
          ...draftPayload,
          createdAt: serverTimestamp(),
          auditTrail: [
            {
              action: "إنشاء مسودة",
              timestamp: new Date().toISOString(),
              userName: userName,
              role: user?.role || "مستخدم",
              details: "تم حفظ الطلب كمسودة للمراجعة لاحقاً"
            }
          ]
        });
      }

      setStatus({ type: "success", msg: "تم حفظ المسودة في قائمة طلباتك بنجاح." });
    } catch (err: any) {
      setStatus({ type: "error", msg: "فشل حفظ المسودة: " + err.message });
    } finally {
      setIsDrafting(false);
    }
  };

  // Signature logic removed

  // Restrict Template Editing / Deletion to System Admins ONLY
  const canManageTemplates = isSystemAdmin;

  const updateDynamicFieldValue = (field: any, val: any) => {
    const fieldId = field.id;
    setDynamicFieldValues((prev) => {
      const nextValues = { ...prev, [fieldId]: val };
      
      // Update local storage if this field is pinned
      if (pinnedFields.includes(fieldId)) {
        try {
          const currentPrefs = JSON.parse(localStorage.getItem('local_form_prefs') || '{}');
          currentPrefs[fieldId] = val;
          localStorage.setItem('local_form_prefs', JSON.stringify(currentPrefs));
        } catch (e) {}
      }
      
      return nextValues;
    });
  };

  // Removed problematic auto-save useEffect because it overwrites pinned values with undefined during React state transitions.
  // Saving to localStorage is already handled synchronously in updateDynamicFieldValue and the checkbox onChange event.

  useEffect(() => {
    const template = templates.find((t) => t.id === selectedTemplateId);
    if (!template || !template.name.toLowerCase().endsWith(".docx")) {
      setDynamicFields([]);
      const cached = getPinnedCache();
      setDynamicFieldValues(cached.values || {});
      return;
    }

    (async () => {
      try {
        const binaryString = window.atob(template.content);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }

        const PizZip = (await import('pizzip')).default;
        const zip = new PizZip(bytes.buffer);
        const xmlFiles = [
          "word/document.xml",
          "word/header1.xml",
          "word/header2.xml",
          "word/header3.xml",
          "word/footer1.xml",
          "word/footer2.xml",
          "word/footer3.xml",
        ];

        const knownKeys = new Set([
          "EmpID",
          "EmpName",
          "EmpDept",
          "EmpJobTitle",
          "EmpPhone",
          "EmpEmail",
          "SignerName",
          "SignerJob",
          "SignerPhone",
          "SignerSignatureBase64",
          "GenerationDate",
          "CurrentUserRole",
          "CurrentUserDept",
        ]);

        const extractedBookmarks = new Set<string>();

        xmlFiles.forEach((path) => {
          let xml = zip.file(path)?.asText();
          if (!xml) return;

          const startRegex = /<w:bookmarkStart\s+[^>]*w:name="([^"]+)"[^>]*\/>/g;
          let match;
          while ((match = startRegex.exec(xml)) !== null) {
            const name = match[1];
            if (!name.startsWith("_") && !knownKeys.has(name)) {
              extractedBookmarks.add(name);
            }
          }
        });

        const hasSchema = template.schema && template.schema.length > 0;
        const refsToCheck = hasSchema
          ? template
              .schema!.filter((f) => f.sourceType === "manual")
              .map((f) => f.targetRef || f.id)
          : Array.from(extractedBookmarks);

        const cached = getPinnedCache();
        const loadedPinned = cached.pinned || {};
        let initialVals: Record<string, any> = { ...cached.values };

        refsToCheck.forEach((ref) => {
          if (initialVals[ref] === undefined) {
            const mem = localStorage.getItem(
              `form_memory_${selectedTemplateId}_${ref}`,
            );
            if (mem) initialVals[ref] = mem;
          }
        });

        if (template.schema) {
          template.schema.forEach((field) => {
            if (field.manualType === "header" || field.type === "header") return;
            if (field.id && initialVals[field.id] !== undefined) {
              if (field.targetRef)
                initialVals[field.targetRef] = initialVals[field.id];
            }
          });
        }

        const applyPinnedValues = (currentValues: any) => {
          const cached = getPinnedCache();
          const mergedValues = { ...currentValues };
          Object.keys(cached.pinned).forEach((fieldId) => {
            if (cached.pinned[fieldId] && cached.values[fieldId] !== undefined) {
              mergedValues[fieldId] = cached.values[fieldId];
            }
          });
          return mergedValues;
        };

        initialVals = applyPinnedValues(initialVals);

        setDynamicFields(Array.from(extractedBookmarks));
        setDynamicFieldValues((_prev) => {
          const nextState = { ...initialVals, ..._prev };
          const cached = getPinnedCache();
          const emp = employees.find((e) => e.EmpID === selectedEmpId);
          
          if (template.schema) {
            template.schema.forEach((field) => {
               if (field.manualType === "header" || field.type === "header") return;
               if (field.sourceType === "manual") {
                 const profileValue = emp?.customProfileData?.[field.targetRef];
                 const pinnedValue = cached.pinned[field.id] ? cached.values[field.id] : undefined;
                 if (profileValue !== undefined && profileValue !== null && profileValue !== "") {
                   nextState[field.id] = String(profileValue); // Priority 1
                 } else if (pinnedValue !== undefined && pinnedValue !== null && pinnedValue !== "") {
                   nextState[field.id] = String(pinnedValue);  // Priority 2
                 }
               }
            });
          } else {
            Object.keys(cached.pinned).forEach((id) => {
               if (cached.pinned[id] && cached.values[id] !== undefined && nextState[id] === undefined) {
                 nextState[id] = cached.values[id];
               }
            });
          }
          
          return nextState;
        });
        setPinnedFields(Object.keys(loadedPinned));
        setCustomMessage("");
      } catch (err) {
        console.error("Error extracting bookmarks", err);
      }
    })();
  }, [selectedTemplateId, templates]);

  useEffect(() => {
    if (resumeRequestId) {
      const fetchResumeData = async () => {
        try {
          const snap = await getDoc(doc(db, "form_requests", String(resumeRequestId)));
          if (snap.exists()) {
            const reqData = snap.data();
            if (reqData.templateId) setSelectedTemplateId(reqData.templateId);
            if (reqData.employeeId) {
              setSelectedEmpId(reqData.employeeId);
              const emp = employees.find(e => e.EmpID === reqData.employeeId);
              if (emp) setSearchTerm(emp.EmpName);
            }
            if (reqData.data) setDynamicFieldValues(reqData.data);
            if (reqData.managerId) setTargetManagerId(reqData.managerId);
          }
        } catch (e) {
          console.error("Failed to resume draft:", e);
        } finally {
          setTimeout(() => {
            resumingFlagRef.current = false;
          }, 100);
        }
      };
      fetchResumeData();
    }
  }, [resumeRequestId, employees]);

  const fetchEmployees = async (force = false) => {
    if (!force && employees.length > 0) return;
    try {
      const userRoleFullStr = String(user?.role || "");

      let roleDeptKeyword = "";
      if (safeIncludes(userRoleFullStr, "مصفا")) roleDeptKeyword = "المصفاة";
      else if (safeIncludes(userRoleFullStr, "ميثانول"))
        roleDeptKeyword = "الميثانول";
      else if (safeIncludes(userRoleFullStr, "غاز")) roleDeptKeyword = "معمل الغاز";

      const userSection = user?.section || roleDeptKeyword || "";

      console.log("[AdminTools] Fetch Context:", {
        email: user?.email,
        role: userRoleFullStr,
        userSection,
        isGlobal: isGlobalAdmin,
      });

      const employeesCol = collection(db, "employees");
      let emps: Employee[] = [];
      let totalCount: number | null = null;
      
      const isSuperUser = isGlobalAdmin || user?.email === "blurship@gmail.com" || user?.empId === "8842";

      if (isSuperUser) {
        console.log("[AdminTools] Global Fetch (Admin)");
        const baseQuery = query(employeesCol);
        try {
          try {
            const countSnap = await getCountFromServer(baseQuery);
            totalCount = countSnap.data().count;
          } catch (e) {
            console.error(e);
          }
          const fetchQuery = query(baseQuery, limit(50));
          const snap = await getDocs(fetchQuery);
          emps = snap.docs.map((doc) => doc.data() as Employee);
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, "employees");
        }
      } else if (user?.role === 'موظف') {
        console.log("[AdminTools] Employee Fetch (Self Only)");
        try {
          const empId = user?.empId || "none";
          const docSnap = await getDoc(doc(db, "employees", String(empId)));
          if (docSnap.exists()) {
            emps = [docSnap.data() as Employee];
          }
          totalCount = emps.length;
        } catch (fbErr) {
          handleFirestoreError(
            fbErr,
            OperationType.GET,
            `employees/${user?.empId}/fallback`
          );
        }
      } else if (userSection && userSection !== "none") {
        console.log("[AdminTools] Section Filtered Fetch:", userSection);
        const baseQuery = query(employeesCol, where("EmpSection", "==", userSection));
        try {
          try {
            const countSnap = await getCountFromServer(baseQuery);
            totalCount = countSnap.data().count;
          } catch (e) {
            console.error(e);
          }
          const fetchQuery = query(baseQuery, limit(50));
          const snap = await getDocs(fetchQuery);
          emps = snap.docs.map((doc) => doc.data() as Employee);
        } catch (e: any) {
          console.warn("[AdminTools] Filtered fetch failed", e);
          throw e;
        }
      } else {
        console.log("[AdminTools] Default Fetch (Self Only)");
        try {
          const empId = user?.empId || "none";
          const docSnap = await getDoc(doc(db, "employees", String(empId)));
          if (docSnap.exists()) {
            emps = [docSnap.data() as Employee];
          }
          totalCount = emps.length > 0 ? 1 : 0;
        } catch (err) {
          handleFirestoreError(
            err,
            OperationType.GET,
            `employees/${user?.empId}/default`,
          );
        }
      }

      if (totalCount !== null) {
        setTotalSectionEmployees(totalCount);
      }

      setEmployees(emps);
    } catch (err: any) {
      console.error("AdminTools Employees Fetch Error:", err);
      setStatus({ type: "error", msg: err?.message || "فشل جلب بيانات الموظفين. الرجاء التأكد من الصلاحيات أو الفهارس." });
    }
  };

  const executeDBSearch = async (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) {
      await fetchEmployees(true);
      return;
    }
    
    console.log("[Search DB] Term:", term);
    console.log("[Search DB] Is Numeric?", /^\d+$/.test(term));

    setStatus({ type: "info", msg: "جاري البحث..." });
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
            console.log("[Search DB] Match found using query:", q);
            results = snap.docs.map(d => d.data() as Employee);
            break; // Stop searching once found
          } else {
            console.log("[Search DB] Query Empty?", true, "for query:", q);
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
        console.log("[Search DB] String Query Empty?", nameSnap.empty);
        results = nameSnap.docs.map((doc) => doc.data() as Employee);
      }
      
      if (results.length === 0) {
        alert("لم يتم العثور على بيانات. يرجى مراجعة الـ Console (F12) لمعرفة سبب الفشل.");
      }

      const userRoleFullStr = String(user?.role || "");
      const isGlobalOrManager = isGlobalAdmin || safeIncludes(userRoleFullStr, 'مدير') || safeIncludes(userRoleFullStr, 'Super Admin');
      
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
      setStatus(null);
    } catch (err: any) {
      console.error("Search DB error:", err);
      setStatus({ type: "error", msg: "حدث خطأ أثناء البحث في قاعدة البيانات." });
    }
  };

  const fetchSettings = async (force = false) => {
    if (!force && Object.keys(moduleRbac || {}).length > 0) return;
    try {
      const docSnap = await getDoc(doc(db, "system_settings", "features"));
      if (docSnap.exists()) {
        setGlobalSettings(docSnap.data() as any);
      }
      const rbacSnap = await getDoc(doc(db, "system_settings", "modules_rbac"));
      if (rbacSnap.exists()) {
        setModuleRbac(rbacSnap.data() as any);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, "system_settings/features");
    }
  };

  const fetchTemplates = async (force = false) => {
    if (!force && templates.length > 0) return;
    try {
      const snap = await getDocs(collection(db, "document_templates"));
      const ts = snap.docs.map(
        (doc) => ({ id: doc.id, ...doc.data() }) as DocumentTemplate,
      );
      setTemplates(ts);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "document_templates");
    }
  };

  const moveField = (idx: number, dir: "up" | "down") => {
    const newArr = [...schemaFields];
    if (dir === "up" && idx > 0) {
      [newArr[idx - 1], newArr[idx]] = [newArr[idx], newArr[idx - 1]];
    } else if (dir === "down" && idx < newArr.length - 1) {
      [newArr[idx + 1], newArr[idx]] = [newArr[idx], newArr[idx + 1]];
    }
    setSchemaFields(newArr);
  };

  const saveTemplateSchema = async () => {
    if (!configuringTemplate) return;
    try {
      const updateData: any = {
        schema: schemaFields,
        // Replace isPublicForEmployees with allowSelfService
        allowSelfService: configuringTemplate.allowSelfService || false,
        mappingEngine: configuringTemplate.mappingEngine || 'bookmarks',
      };

      if (user?.role === "Super Admin") {
        if (configuringTemplate.masterVisibility !== undefined) {
          updateData.masterVisibility = configuringTemplate.masterVisibility;
        }
        if (configuringTemplate.visibleToRoles !== undefined) {
          updateData.visibleToRoles = configuringTemplate.visibleToRoles;
        }
      }

      await setDoc(
        doc(db, "document_templates", String(configuringTemplate.id)),
        updateData,
        { merge: true },
      );
      // Keep in schema bank even if document gets deleted
      await setDoc(
        doc(db, "schema_bank", String(configuringTemplate.name)),
        { schema: schemaFields },
        { merge: true },
      );

      setTemplates(
        templates.map((t) =>
          t.id === configuringTemplate.id ? { ...t, ...updateData } : t,
        ),
      );
      setConfiguringTemplate(null);
      setStatus({ type: "success", msg: "تم حفظ إعدادات النموذج بنجاح." });
    } catch (e) {
      console.error(e);
      setStatus({ type: "error", msg: "فشل حفظ الإعدادات." });
    }
  };

  const deleteEmployeesDatabase = async () => {
    setIsDeletingDb(true);
    setStatus(null);
    try {
      const snap = await getDocs(collection(db, "employees"));
      const total = snap.size;
      if (total === 0) {
        setStatus({ type: "success", msg: "قاعدة البيانات فارغة بالفعل." });
        return;
      }

      const docs = snap.docs;
      const CHUNK_SIZE = 500;
      for (let i = 0; i < docs.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        const chunk = docs.slice(i, i + CHUNK_SIZE);
        chunk.forEach((doc) => batch.delete(doc.ref));
        await batch.commit();
      }

      setStatus({
        type: "success",
        msg: `تم تصفير قاعدة بيانات الموظفين بنجاح (${total} سجل).`,
      });
      setEmployees([]);

      // Archive logging
      try {
        await addDoc(collection(db, "system_archive"), {
          actionType: "حذف قاعدة بيانات الموظفين",
          uploaderName: user?.empName || user?.empId || "Unknown",
          uploaderId: user?.empId || "Unknown",
          department: user?.section || user?.department || "System",
          timestamp: serverTimestamp(),
        });
      } catch (logErr) {}
    } catch (e: any) {
      setStatus({ type: "error", msg: "فشل تصفير القاعدة." });
    } finally {
      setIsDeletingDb(false);
      setShowDeleteDbConfirm(false);
    }
  };

  const processFileUpload = async (
    file: File,
    formType: "dynamic" | "engine",
  ) => {
    setIsUploading(true);
    setStatus(null);
    try {
      const base64 = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = (e) =>
          resolve((e.target?.result as string).split(",")[1]);
        reader.readAsDataURL(file);
      });

      let savedSchema: any[] = [];
      try {
        const schemaSnap = await getDoc(doc(db, "schema_bank", String(file.name)));
        if (schemaSnap.exists()) {
          savedSchema = schemaSnap.data().schema || [];
        }
      } catch (err) {}

      const existing = templates.find((t) => t.name === file.name);

      if (existing) {
        await setDoc(
          doc(db, "document_templates", String(existing.id)),
          {
            name: file.name,
            content: base64,
            updatedAt: serverTimestamp(),
            schema: existing.schema?.length ? existing.schema : savedSchema,
            formType: formType,
          },
          { merge: true },
        );
      } else {
        await addDoc(collection(db, "document_templates"), {
          name: file.name,
          content: base64,
          createdAt: serverTimestamp(),
          schema: savedSchema,
          formType: formType,
        });
      }

      try {
        await addDoc(collection(db, "system_archive"), {
          actionType: "رفع نموذج",
          uploaderName: user?.empName || user?.empId || "Unknown",
          fileName: file.name,
          timestamp: serverTimestamp(),
        });
      } catch (logErr) {}

      setStatus({ type: "success", msg: "تم إدراج النموذج بنجاح." });
      fetchTemplates(true);
    } catch (err) {
      setStatus({ type: "error", msg: "فشل في حفظ القالب." });
    } finally {
      setIsUploading(false);
      setOverwriteConfirm(null);
      if (
        document.getElementById("template_upload_input") as HTMLInputElement
      ) {
        (
          document.getElementById("template_upload_input") as HTMLInputElement
        ).value = "";
      }
      if (
        document.getElementById(
          "engine_template_upload_input",
        ) as HTMLInputElement
      ) {
        (
          document.getElementById(
            "engine_template_upload_input",
          ) as HTMLInputElement
        ).value = "";
      }
    }
  };

  const handleTemplateUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    type: "dynamic" | "engine" = "dynamic",
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const existing = templates.find((t) => t.name === file.name);
    if (existing) {
      setOverwriteConfirm({ file, type });
      return;
    }

    processFileUpload(file, type);
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setStatus(null);
    setUploadProgress({ current: 0, total: 0 });

    try {
      const XLSX = await import('xlsx');
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as any[][];
      
      if (rows.length < 3) {
        throw new Error("الملف يجب أن يحتوي على الأقل على صفين للعناوين وصف للبيانات (Double Header format required).");
      }

      // Row 1 is Arabic labels (ignored)
      // Row 2 is English mapping keys (Source of Truth)
      const mappingHeader = rows[1]; 
      
      // Sanitizer for Arabic numerals
      const sanitizeValue = (val: any) => {
        if (typeof val === 'string') {
          const arabicNumbers = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
          let result = val;
          arabicNumbers.forEach((num, i) => {
            result = result.split(num).join(i.toString());
          });
          const persianNumbers = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
          persianNumbers.forEach((num, i) => {
            result = result.split(num).join(i.toString());
          });
          return result.trim();
        }
        return val;
      };

      const headers = mappingHeader.filter(h => typeof h === 'string').map(h => String(h).trim());

       // Safely check required columns against headers
      const requiredColumns = ["EmpID", "EmpName"];
      const missingColumns = requiredColumns.filter(
        (c) => !headers.includes(c)
      );

      if (missingColumns.length > 0) {
        throw new Error(`أعمدة مفقودة في صف المفاتيح (الصف الثاني): ${missingColumns.join(", ")}`);
      }

      const json = rows.slice(2).map(row => {
        const obj: any = {};
        mappingHeader.forEach((key, index) => {
          if (key && typeof key === 'string') {
            const val = row[index];
            const trimmedKey = key.trim();
            obj[trimmedKey] = parseDynamicDate(val !== undefined ? sanitizeValue(val) : '', trimmedKey);
          }
        });
        return obj;
      }).filter(obj => obj.EmpID && String(obj.EmpID).trim() !== ''); // Ensure row has EmpID

      if (json.length === 0) throw new Error("لا توجد بيانات صالحة للموظفين في الملف");

      if (!isGlobalAdmin) {
        const userRoleFullStr = String(user?.role || "");
        let roleDeptKeyword = "";
        if (safeIncludes(userRoleFullStr, "مصفا")) roleDeptKeyword = "المصفاة";
        else if (safeIncludes(userRoleFullStr, "ميثانول")) roleDeptKeyword = "الميثانول";
        else if (safeIncludes(userRoleFullStr, "غاز")) roleDeptKeyword = "معمل الغاز";
        const userSection = user?.section || roleDeptKeyword || "";

        const sectionKeys = ["القسم", "الإدارة", "EmpSection", "EmpDept", "الإدارة/القسم", "Department"];
        const sectionKey = sectionKeys.find(k => headers.includes(k));

        if (sectionKey) {
          const cleanUserSection = String(userSection).trim().replace(/\s+/g, ' ');
          
          const invalidRows = json.filter(row => {
            const rawSection = String(row[sectionKey] || "");
            const rowSection = rawSection.trim().replace(/\s+/g, ' ');
            
            if (rowSection === "") return false; // Allow empty
            if (cleanUserSection === "") return false; // If we couldn't determine their section, we can't restrict

            // It's valid if it matches exactly or includes the keyword
            const isMatch = rowSection === cleanUserSection || rowSection.includes(cleanUserSection);
            return !isMatch;
          });

          if (invalidRows.length > 0) {
            const exampleInvalid = invalidRows[0][sectionKey];
            throw new Error(`عفواً، تم إيقاف العملية. الملف يحتوي على بيانات تخص أقسام أخرى (مثل: ${exampleInvalid}). صلاحياتك تقتصر على تحديث بيانات قسم: ${userSection}`);
          }
        }
      }

      setDetectedColumns(headers.filter((h) => !h.startsWith("_")));
      setDataPreview(json.slice(0, 3));

      // Batch Upload
      const BATCH_SIZE = 500;
      setUploadProgress({ current: 0, total: json.length });

      for (let i = 0; i < json.length; i += BATCH_SIZE) {
        const batch = writeBatch(db);
        const chunk = json.slice(i, i + BATCH_SIZE);

        chunk.forEach((emp) => {
          // If we want to use the existing id, maybe it's in the data. Or just let firestore generate the ID and it's fine.
          // Wait, employees usually have EmpID as document ID? Let's use EmpID as doc index if possible, otherwise just use addDoc / new doc.
          // Oh, original code might have used doc(db, 'employees', String(emp.EmpID))
          const empIdStr = String(emp.EmpID).trim();
          const docRef = doc(db, "employees", String(empIdStr));
          batch.set(
            docRef,
            {
              ...emp,
              updatedAt: serverTimestamp(),
              uploadedBy: user?.empId || "system",
            },
            { merge: true },
          );
        });

        await batch.commit();
        setUploadProgress({
          current: Math.min(i + BATCH_SIZE, json.length),
          total: json.length,
        });
      }

      try {
        await addDoc(collection(db, "system_archive"), {
          actionType: "رفع بيانات",
          uploaderName: user?.empName || user?.empId || "Unknown",
          uploaderId: user?.empId || "Unknown",
          fileName: file.name,
          department: user?.section || user?.department || "General",
          timestamp: serverTimestamp(),
        });
      } catch (logErr) {}

      setStatus({ type: "success", msg: `تم رفع ${json.length} سجل بنجاح.` });
      fetchEmployees(true);
    } catch (err: any) {
      console.error(err);
      setStatus({
        type: "error",
        msg: err?.message || "فشل في قراءة ومعالجة الملف.",
      });
    } finally {
      setIsUploading(false);
      setUploadProgress(null);
      e.target.value = "";
    }
  };

  const deleteTemplate = async () => {
    if (!deletingTemplate) return;
    try {
      await deleteDoc(doc(db, "document_templates", String(deletingTemplate.id)));
      setTemplates(templates.filter((t) => t.id !== deletingTemplate.id));
      setDeletingTemplate(null);
      setStatus({ type: "success", msg: "تم الحذف بنجاح." });
    } catch (e) {
      setStatus({ type: "error", msg: "فشل الحذف." });
    }
  };



  const dispatchToGraphApi = async (
    buffer: ArrayBuffer,
    template: DocumentTemplate,
    selectedEmpId: string,
    blob: Blob,
    format: string
  ) => {
    try {
      const targetEmail = user?.officialEmail;
      
      if (!targetEmail) {
        setStatus({
          type: "error",
          msg: "يرجى إضافة بريدك الإلكتروني الرسمي في شاشة الإعدادات الشخصية أولاً.",
        });
        return;
      }

      const isExcel = template.name.toLowerCase().endsWith(".xlsx");
      const originalExtension = isExcel ? ".xlsx" : ".docx";
      const extension = format === 'pdf' ? '.pdf' : originalExtension;
      let finalFileName = `SirteFlow_${selectedEmpId}${originalExtension}`;

      const tokenRes = await fetch('/api/graph/token');
      if (!tokenRes.ok) throw new Error("فشل الحصول على تصريح النظام السحابي");
      const tokenData = await tokenRes.json();
      const accessToken = tokenData.access_token;
      
      let finalAttachmentBase64 = "";
      
      if (format === 'pdf') {
        const driveFileName = `temp_${Date.now()}${originalExtension}`;
        const driveBaseUrl = 'https://graph.microsoft.com/v1.0/sites/root/drive';
        
        // Upload to OneDrive
        const uploadRes = await fetch(`${driveBaseUrl}/root:/${driveFileName}:/content`, {
          method: 'PUT',
          headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/octet-stream' },
          body: blob
        });
        if (!uploadRes.ok) throw new Error(`OneDrive upload failed: ${await uploadRes.text()}`);
        
        const uploadData = await uploadRes.json();
        const fileId = uploadData.id;
        
        // Download as PDF
        const pdfRes = await fetch(`${driveBaseUrl}/items/${fileId}/content?format=pdf`, {
          headers: { 'Authorization': `Bearer ${accessToken}` }
        });
        if (!pdfRes.ok) throw new Error(`PDF download failed: ${await pdfRes.text()}`);
        
        const pdfBlob = await pdfRes.blob();
        
        // Cleanup
        await fetch(`${driveBaseUrl}/items/${fileId}`, {
          method: 'DELETE',
          headers: { 'Authorization': `Bearer ${accessToken}` }
        });
        
        finalAttachmentBase64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve((reader.result as string).split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(pdfBlob);
        });
        finalFileName = finalFileName.replace(/\.[^/.]+$/, "") + ".pdf";
      } else {
        finalAttachmentBase64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve((reader.result as string).split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      }

      const contentTypeMap: Record<string, string> = {
        '.xlsx': "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        '.docx': "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        '.pdf': "application/pdf"
      };

      const finalContentType = format === 'pdf' ? "application/pdf" : (contentTypeMap[originalExtension] || "application/octet-stream");

      const payload = {
        subject: `مسودة: ${template.name}`,
        body: { contentType: "HTML", content: "تم إنشاء هذه المسودة تلقائياً عبر نظام SirteFlow." },
        toRecipients: [{ emailAddress: { address: targetEmail } }],
        attachments: [{
          "@odata.type": "#microsoft.graph.fileAttachment",
          name: finalFileName,
          contentType: finalContentType,
          contentBytes: finalAttachmentBase64
        }]
      };

      const createRes = await fetch(`https://graph.microsoft.com/v1.0/users/${targetEmail}/messages`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (createRes.ok) {
        setStatus({
          type: "success",
          msg: "✅ تم إنشاء مسودة في Outlook بنجاح!",
        });
      } else {
        const errorText = await createRes.text();
        console.warn("Graph API returned an error:", errorText);
        setStatus({
          type: "error",
          msg: "❌ فشل الإرسال السحابي.",
        });
      }
    } catch (err: any) {
      console.error("Graph API dispatch Error:", err);
      setStatus({
        type: "error",
        msg: "حدث خطأ أثناء الاتصال. يرجى مراجعة إعدادات Microsoft Graph.",
      });
    }
  };

  const generateDoc = async (
    format: ExportFormat = "word",
    sendEmail: boolean = false
  ) => {
    console.log('[GEN-1] Handler started');
    console.log('[GEN-1] Template:', selectedTemplateId);
    console.log('[GEN-1] FormData:', JSON.stringify(dynamicFieldValues, null, 2));

    setIsGenerating(true);
    setStatus(null);
    setIsExportModalOpen(false);
    try {
      if (!selectedTemplateId) throw new Error("لم يتم تحديد القالب.");
      const template = templates.find((t) => t.id === selectedTemplateId);
      if (!template) throw new Error("القالب غير موجود.");

      let empsToProcess = isBulkMode
        ? employees.filter((e) => Array.isArray(selectedEmpIds) && selectedEmpIds.includes(e.EmpID))
        : employees.filter((e) => e.EmpID === selectedEmpId);

      if (empsToProcess.length === 0 && !isExceptionTemplate) {
        throw new Error("الرجاء اختيار موظف من القائمة لإصدار هذا النموذج.");
      }

      if (empsToProcess.length === 0 && isExceptionTemplate) {
        empsToProcess = [{
          id: "dummy",
          EmpID: "0000",
          EmpName: "",
          EmpDept: "",
          EmpSection: "",
          EmpJobTitle: "",
          role: "موظف"
        } as unknown as Employee];
      }

      if (saveToProfile && template.schema) {
        const manualFieldsToSave = template.schema.filter(
          f => f.sourceType === "manual" && 
               f.manualType !== "signature" && 
               dynamicFieldValues[f.id] &&
               !f.id.toLowerCase().includes('message') &&
               !f.id.toLowerCase().includes('reason') &&
               !f.id.toLowerCase().includes('amount') &&
               !f.id.toLowerCase().includes('date')
        );

        if (manualFieldsToSave.length > 0) {
          for (const empToProcess of empsToProcess) {
            const fieldsUpdates: Record<string, string> = {};
            manualFieldsToSave.forEach(field => {
              fieldsUpdates[field.targetRef] = String(dynamicFieldValues[field.id] || "");
            });
            try {
              // 🐛 BUG 1 FIX: Use setDoc with { merge: true } targeting customProfileData.fields
              await setDoc(doc(db, "employees", String(empToProcess.EmpID)), {
                customProfileData: {
                  fields: fieldsUpdates,
                  _lastUpdated: serverTimestamp()
                }
              }, { merge: true });
            } catch (err) {
              console.warn("Failed to save profile data", err);
            }
          }
        }
      }

      console.log('[GEN-2] Passed validation');

      const schemaValuesArray = empsToProcess.map((emp) => {
        const vals: Record<string, string> = {
          ...(emp as any),
          ...(emp.customProfileData || {}),
          ...dynamicFieldValues,
          CurrentUserDept: normalizeDept(
            user?.section || user?.department || "System",
          ),
          CurrentUserRole: user?.role || "",
        };
        if (template.schema) {
          template.schema.forEach((field) => {
            if (field.manualType === "header" || field.type === "header") return;
            if (field.sourceType === "system_date") {
              assignMappedValue(vals, field.targetRef, new Date().toLocaleDateString("en-GB"));
            } else if (field.sourceType === "manual") {
              if (field.manualType === "signature") {
                assignMappedValue(vals, field.targetRef, user?.signatureBase64 || "");
              } else {
                assignMappedValue(vals, field.targetRef, dynamicFieldValues[field.id] || "");
              }
            } else if (field.sourceType === "db" && field.dbKey) {
              if (field.dbKey === "CurrentUserDept")
                assignMappedValue(vals, field.targetRef, normalizeDept(user?.section || user?.department || "System"));
              else if (field.dbKey === "CurrentUserRole")
                assignMappedValue(vals, field.targetRef, user?.role || "");
              else if (field.dbKey === "issuerPhone")
                assignMappedValue(vals, field.targetRef, user?.phoneNumber || "");
              else {
                const rootVal = emp[field.dbKey as keyof Employee];
                const profileVal = emp.customProfileData ? emp.customProfileData[field.dbKey] : undefined;
                assignMappedValue(vals, field.targetRef, (rootVal !== undefined && rootVal !== null ? rootVal : (profileVal !== undefined && profileVal !== null ? profileVal : ""))?.toString() || "");
              }
            }
          });
        }
        return { emp, vals };
      });

      const base64ToArrayBuffer = (b64: string) => {
        const s = window.atob(b64);
        const ba = new Uint8Array(s.length);
        for (let i = 0; i < s.length; i++) ba[i] = s.charCodeAt(i);
        return ba;
      };

      if (
        typeof template.name === "string" &&
        (safeIncludes(template.name, "التصريح") ||
        safeIncludes(template.name, "التصاريح"))
      ) {
        const chunks = [];
        for (let i = 0; i < empsToProcess.length; i += 11) {
          chunks.push(empsToProcess.slice(i, i + 11));
        }

        const formatForDoc = (d: any) => {
          const str = String(d || '');
          if (str.match(/^\d{4}-\d{2}-\d{2}$/)) {
            const pts = str.split('-'); return `${pts[2]}/${pts[1]}/${pts[0]}`;
          }
          return str;
        };

        const payload = {
          pages: chunks.map((chunk) => ({
            StartDate: formatForDoc(dynamicFieldValues["StartDate"]),
            EndDate: formatForDoc(dynamicFieldValues["EndDate"]),
            employees: chunk.map((emp, i) => ({
              index: i + 1,
              EmpName: emp.EmpName || emp.empName || emp.name || "",
              empId: emp.EmpID || emp.empId || "",
              nationality: emp.Nationality || emp.nationality || "ليبي",
              department: "التصنيع",
            })),
          })),
        };

        const PizZip = (await import('pizzip')).default;
        const Docxtemplater = (await import('docxtemplater')).default;
        const zip = new PizZip(base64ToArrayBuffer(template.content));
        const doc = new Docxtemplater(zip, {
          paragraphLoop: true,
          linebreaks: true,
          delimiters: { start: '{', end: '}' }
        });

        console.log('[DOCX RENDER] Final payload to be rendered:', JSON.stringify(payload, null, 2));
        doc.render(payload);

        const out = doc.getZip().generate({
          type: "blob",
          mimeType:
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        });

        const { saveAs } = await import('file-saver');
        saveAs(out, "Bulk_Permits.docx");

        try {
          await addDoc(collection(db, "system_archive"), {
            actionType: "توليد مستند (جماعي)",
            userId: user?.empId || "Unknown",
            userName: user?.empName || "Unknown",
            docTemplate: template.name,
            timestamp: serverTimestamp(),
          });

          await addDoc(collection(db, "permits_archive"), {
            permitType: "تصريح نفطي مؤقت",
            issueDate: serverTimestamp(),
            StartDate: dynamicFieldValues["StartDate"] || "",
            EndDate: dynamicFieldValues["EndDate"] || "",
            issuerId: user?.empId || "Unknown",
            employees: empsToProcess.map((emp) => ({
              empId: emp.EmpID || emp.empId || "",
              empName: emp.EmpName || emp.empName || emp.name || "",
            })),
          });
        } catch (e) {
          console.error("Error archiving bulk permit:", e);
        }

        setStatus({
          type: "success",
          msg: `تمت معالجة المستند الجماعي بنجاح.`,
        });
        setIsGenerating(false);
        return;
      }

      for (let i = 0; i < schemaValuesArray.length; i++) {
        const { emp, vals } = schemaValuesArray[i];
        let finalBlob: Blob;

        if (template.name.toLowerCase().endsWith(".xlsx")) {
          const ExcelJS = await import('exceljs');
          const workbook = new ExcelJS.Workbook();
          await workbook.xlsx.load(base64ToArrayBuffer(template.content));
          const worksheet = workbook.worksheets[0];

          Object.keys(vals).forEach((ref) => {
            let valToSet = vals[ref];
            let parsedVal = valToSet;

            // If it's a string that might be JSON from arrayField
            if (
              typeof valToSet === "string" &&
              valToSet.startsWith("[") &&
              valToSet.endsWith("]")
            ) {
              try {
                parsedVal = JSON.parse(valToSet);
              } catch (e) {}
            }

            const field = template.schema?.find(
              (f: any) => f.targetRef === ref,
            );

            if (
              field &&
              (field.manualType === "checkbox_group" ||
                field.manualType === "checkboxes" ||
                field.manualType === "select" ||
                field.manualType === "radio") &&
              field.options &&
              typeof ref === "string" &&
              ref.includes(",")
            ) {
              const targetCellsArray = ref
                .split(",")
                .map((s: string) => s.trim());
              const optionsArray = field.options
                .split(",")
                .map((s: string) => s.trim());

              // Explicitly clear all target cells first to prevent lingering 'X's from templates
              targetCellsArray.forEach((cellRef) => {
                if (/^[A-Z]+[0-9]+$/i.test(cellRef)) {
                  try {
                    const cell = worksheet.getCell(cellRef);
                    cell.value = "";
                  } catch (e) {}
                }
              });

              // Convert single strings to array for uniform processing
              const valsToProcess = Array.isArray(parsedVal) ? parsedVal : (typeof parsedVal === "string" ? [parsedVal] : []);

              valsToProcess.forEach((selectedVal: string) => {
                const optionIndex = Array.isArray(optionsArray) ? optionsArray.indexOf(selectedVal) : -1;
                if (optionIndex !== -1 && targetCellsArray[optionIndex]) {
                  const cellRef = targetCellsArray[optionIndex];
                  if (/^[A-Z]+[0-9]+$/i.test(cellRef)) {
                    try {
                      worksheet.getCell(cellRef).value = "X";
                    } catch (e) {}
                  }
                }
              });
            } else if (
              Array.isArray(parsedVal) &&
              (!field ||
                field.manualType === "arrayField" ||
                typeof parsedVal[0] === "object")
            ) {
              // Split the target cells (e.g., "B9,T9" -> ["B9", "T9"])
              const targetCols = ref.split(",").map((s: string) => s.trim());

              let totalValue = 0;
              let totalCount = 0;

              parsedVal.forEach((row: any) => {
                  // 1. Calculate Value (قيمة الفواتير)
                  const rawValue = String(row['قيمة الفواتير'] ?? '0').replace(/[٠-٩]/g, (d: string) => String(d.charCodeAt(0) - 1632)).trim();
                  const numValue = parseFloat(rawValue);
                  if (!isNaN(numValue)) totalValue += numValue;

                  // 2. Calculate Count (عدد الفواتير)
                  const rawCount = String(row['عدد الفواتير'] ?? '0').replace(/[٠-٩]/g, (d: string) => String(d.charCodeAt(0) - 1632)).trim();
                  const numCount = parseFloat(rawCount);
                  if (!isNaN(numCount)) totalCount += numCount;
              });

              parsedVal.forEach((rowObject: any, rowIndex: number) => {
                // Convert object values to an array (maintaining the schema column order)
                const isObj = typeof rowObject === "object";
                const rowValues = isObj ? Object.values(rowObject) : [rowObject];
                const rowKeys = isObj ? Object.keys(rowObject) : [];

                rowValues.forEach((subVal: any, colIndex: number) => {
                  // Get the corresponding starting cell for this column (e.g., "B9" for Name, "T9" for Relationship)
                  const startCell = targetCols[colIndex];

                  if (startCell) {
                    // Extract the letter(s) and the number (e.g., "B" and 9)
                    const cellMatch = startCell.match(/^([A-Z]+)([0-9]+)$/i);
                    if (cellMatch) {
                      const colLetter = cellMatch[1].toUpperCase();
                      const startRowNum = parseInt(cellMatch[2], 10);

                      // Calculate the new cell reference by adding the current row index
                      const targetRef = `${colLetter}${startRowNum + rowIndex}`;
                      try {
                        const targetCell = worksheet.getCell(targetRef);
                        const valToSet = subVal !== undefined && subVal !== null ? String(subVal) : "";
                        const fieldKey = rowKeys[colIndex] || "";

                        // 🐛 BUG 2 FIX: DATA TYPE SANITIZATION for ArrayFields
                        const numericColumns = ['قيمة الفواتير', 'عدد الفواتير'];
                        
                        let cellValue: string | number = valToSet;
                        if (numericColumns.includes(fieldKey)) {
                            const rawStr = String(rowObject[fieldKey] || '0')
                                .replace(/[٠-٩]/g, (d: string) => String(d.charCodeAt(0) - 1632))
                                .trim();
                            const parsedNum = parseFloat(rawStr);
                            cellValue = isNaN(parsedNum) ? 0 : parsedNum;
                        } else if (typeof valToSet === 'string') {
                            const cleanStr = valToSet.trim();
                            const westernStr = cleanStr.replace(/[٠-٩]/g, (d: string) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
                            if (cleanStr !== '' && !isNaN(Number(westernStr)) && field?.dataType !== 'String') {
                                const parsedFallback = parseFloat(westernStr);
                                cellValue = isNaN(parsedFallback) ? 0 : parsedFallback;
                            }
                        }
                        
                        targetCell.value = cellValue;
                      } catch (e) {
                        console.warn(`Could not set cell ${targetRef}`, e);
                      }
                    }
                  }
                });
              });

              // FIXED Cell for Invoice VALUE Total
              // WARNING: Ensure 'O24' matches the exact cell in the template for the value sum.
              try {
                const valueTotalCell = worksheet.getCell('O24');
                valueTotalCell.value = {
                    formula: 'SUM(O14:O23)',
                    result: totalValue
                };
                
                // FIXED Cell for Invoice COUNT Total
                // WARNING: Ensure 'M24' matches the exact cell in the template for the count sum. (Adjust column if needed)
                const countTotalCell = worksheet.getCell('M24'); 
                countTotalCell.value = {
                    formula: 'SUM(M14:M23)',
                    result: totalCount
                };
              } catch (e) {
                console.warn('Could not set total cells', e);
              }

            } else if (
              field &&
              field.manualType === "signature" &&
              typeof valToSet === "string" &&
              valToSet.startsWith("data:image")
            ) {
              try {
                const base64Data = valToSet.split(",")[1];
                const extMatch = valToSet.match(/data:image\/(.*);base64/);
                const extension = extMatch ? extMatch[1] : "png";

                const imageId = workbook.addImage({
                  base64: base64Data,
                  extension: extension as any,
                });

                if (/^[A-Z]+[0-9]+$/i.test(ref)) {
                  const cellTarget = worksheet.getCell(ref);
                  worksheet.addImage(imageId, {
                    tl: { col: (cellTarget.col as unknown as number) - 1, row: (cellTarget.row as unknown as number) - 1 },
                    ext: { width: 160, height: 60 },
                  });
                  cellTarget.value = "";
                }
              } catch (e) {
                console.warn(`Could not set signature cell ${ref}`, e);
              }
            } else {
              if (/^[A-Z]+[0-9]+$/i.test(ref)) {
                try {
                  const cell = worksheet.getCell(ref);
                  const valToSetStr = valToSet !== undefined && valToSet !== null ? String(valToSet) : "";
                  if (typeof valToSetStr === 'string') {
                      const cleanStr = valToSetStr.trim();
                      // 🐛 BUG 2 FIX: DATA TYPE SANITIZATION
                      const westernStr = cleanStr.replace(/[٠-٩]/g, (d: string) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
                      
                      if (cleanStr !== '' && !isNaN(Number(westernStr)) && field?.dataType !== 'String') {
                          const parsedNum = parseFloat(westernStr);
                          cell.value = isNaN(parsedNum) ? 0 : parsedNum; // Always Number
                      } else {
                          cell.value = valToSetStr;
                      }
                  } else {
                      cell.value = valToSet;
                  }
                } catch (e) {
                  console.warn(`Could not set cell ${ref}`, e);
                }
              }
            }
          });

          // Inject Signature if available
          if (
            typeof vals["SignerSignatureBase64"] === "string" &&
            safeIncludes(vals["SignerSignatureBase64"], "base64,")
          ) {
            try {
              const imageId = workbook.addImage({
                base64: vals["SignerSignatureBase64"].split(",")[1],
                extension: "png",
              });
              worksheet.addImage(imageId, {
                tl: { col: 19, row: 32 },
                ext: { width: 140, height: 60 },
              });
            } catch (imgErr) {
              console.warn("Excel Image Injection Error", imgErr);
            }
          }



          if (workbook.calcProperties) {
            workbook.calcProperties.fullCalcOnLoad = true;
          }
          const buf = await workbook.xlsx.writeBuffer();
          finalBlob = new Blob([buf], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          });
        } else {
          console.log('[GEN-3] About to load PizZip');
          const PizZip = (await import('pizzip')).default;
          const zip = new PizZip(base64ToArrayBuffer(template.content));
          console.log('[GEN-4] PizZip loaded OK');

          const engine = template.mappingEngine || 'bookmarks';

          if (engine === 'tags') {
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

            // --- Docxtemplater Pass for advanced tags and arrays ---
            const buildFinalPayload = (combinedData: Record<string, any>) => {
              const finalPayload: Record<string, any> = {};

              Object.keys(combinedData).forEach((k) => {
                const rawData = combinedData[k];
                let rawValue = String(rawData || '');
                
                // Convert YYYY-MM-DD back to DD/MM/YYYY for nicer document presentation
                if (rawValue.match(/^\d{4}-\d{2}-\d{2}$/)) {
                    const parts = rawValue.split('-');
                    rawValue = `${parts[2]}/${parts[1]}/${parts[0]}`;
                }

                if (k.includes('=')) {
                  // SMART CHECKBOX MAPPING: "chk1=حقلية chk2=سنوية"
                  const pairs = k.trim().split(/\s+/);
                  
                  // 1. Normalize the form data into an array of selected strings
                  let selectedValues: string[] = [];
                  if (Array.isArray(rawData)) {
                    selectedValues = rawData.map(v => String(v).trim());
                  } else if (rawData && typeof rawData === 'object') {
                    // Handle boolean Objects: { "حقلية": true, "سنوية": false }
                    selectedValues = Object.entries(rawData)
                      .filter(([_, isChecked]) => isChecked === true)
                      .map(([key]) => key.trim());
                  } else if (typeof rawData === 'string') {
                    selectedValues = rawData.split(',').map(v => v.trim());
                  } else if (rawData) {
                    selectedValues = [String(rawData).trim()];
                  }

                  // 2. Loop through the mapping pairs
                  pairs.forEach(pair => {
                    const [placeholder, triggerValue] = pair.split('=');
                    if (placeholder && triggerValue) {
                      const cleanTrigger = triggerValue.replace(/_/g, ' ').trim();
                      const isSelected = selectedValues.some(val => val === cleanTrigger || val.includes(cleanTrigger));
                      finalPayload[placeholder.trim()] = isSelected ? '☒' : '☐';
                    }
                  });
                } else if (k.includes(' ')) {
                  const keys = k.trim().split(/\s+/);
                  const segments = rawValue.split('-');
                  keys.forEach((subKey, idx) => {
                    finalPayload[subKey] = (segments[idx] !== undefined && segments[idx] !== null) ? String(segments[idx]) : "";
                  });
                } else {
                  finalPayload[k] = rawValue;
                }
              });

              return finalPayload;
            };

            // 1. COMBINE ALL DATA: Ensure Employee Profile data and Manual Form data are merged!
            const combinedData = vals; // `vals` already safely contains `emp` and `dynamicFieldValues`

            // 2. Build the final payload using our robust function
            const finalDataForDocx = buildFinalPayload(combinedData);

            // Convert JSON string arrayFields to actual arrays for docxtemplater
            if (template.schema) {
              template.schema.forEach((field) => {
                if (field.manualType === "header" || field.type === "header") return;
                if (
                  field.manualType === "arrayField" &&
                  finalDataForDocx[field.targetRef]
                ) {
                  try {
                    finalDataForDocx[field.targetRef] = JSON.parse(
                      finalDataForDocx[field.targetRef]
                    );
                  } catch (e) {}
                }
              });
            }

            try {
              const doc = new Docxtemplater(zip, {
                paragraphLoop: true,
                linebreaks: true,
                delimiters: { start: '{', end: '}' },
                modules: [imageModule]
              });
              console.log('[GEN-5] Docxtemplater created');
              
              // 3. LOG IT SO WE CAN PROVE IT EXECUTED
              console.log("[DOCX GENERATE] Final Payload being passed to docxtemplater:", finalDataForDocx);
              console.log('[GEN-6] Payload built:', finalDataForDocx);
              
              // 4. Render the document
              doc.render(finalDataForDocx);
              console.log('[GEN-7] Render completed');
            } catch (err: any) {
              console.warn(
                "Docxtemplater non-fatal error or no tags found:",
                err,
              );
              console.error('[GEN-ERR] Caught error:', err);
              console.error('[GEN-ERR] Error type:', err?.name);
              console.error('[GEN-ERR] Error msg:', err?.message);
              console.error('[GEN-ERR] Stack:', err?.stack);
            }
            // --- End Docxtemplater Pass ---
          } else {
            // --- Bookmarks Pass (Case Insensitive) for legacy/simple injection ---
          // Precompute lowercase mapping of values payload
          const lowerVals: Record<string, any> = {};
          Object.keys(vals).forEach((k) => {
            const rawValue = vals[k] || "";
            if (k.includes(' ')) {
              const keys = k.split(' ');
              const segments = (typeof rawValue === 'string' ? rawValue : String(rawValue || "")).split('-');
              keys.forEach((subKey, idx) => {
                lowerVals[subKey.toLowerCase()] = segments[idx] || "";
              });
            } else {
              lowerVals[k.toLowerCase()] = rawValue;
            }
          });

          let imageCounter = 1;

          Object.keys(zip.files).forEach((path) => {
            if (!path.endsWith(".xml")) return;
            let xml = zip.files[path].asText();

            const bookmarkRegex =
              /<w:bookmarkStart[^>]*w:name="([^"]+)"[^>]*\/>/g;
            const endRegex = /<w:bookmarkEnd[^>]*\/>/g;

            const replacements = [];
            let match;
            while ((match = bookmarkRegex.exec(xml)) !== null) {
              const bName = match[1].toLowerCase();
              const val = lowerVals[bName];
              if (val === undefined || val === null || val === "") continue;

              endRegex.lastIndex = bookmarkRegex.lastIndex;
              const endMatch = endRegex.exec(xml);
              if (endMatch) {
                const isSignature =
                  typeof val === "string" && val.startsWith("data:image/");
                if (isSignature) {
                  try {
                    const base64Data = (typeof val === "string" && val.includes(","))
                      ? val.split(",")[1]
                      : val;
                    const rId = `rIdSig${imageCounter++}_${Math.floor(Math.random() * 10000)}`;
                    const imgPath = `word/media/image_sig_${rId}.png`;

                    zip.file(imgPath, base64Data, { base64: true });

                    const relsPath = typeof path === "string" && path.includes("/")
                      ? path.substring(0, path.lastIndexOf("/")) +
                        "/_rels/" +
                        path.substring(path.lastIndexOf("/") + 1) +
                        ".rels"
                      : "word/_rels/document.xml.rels";

                    if (zip.files[relsPath]) {
                      let relsXml = zip.files[relsPath].asText();
                      if (typeof relsXml === "string" && !relsXml.includes(rId)) {
                        relsXml = relsXml.replace(
                          "</Relationships>",
                          `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image_sig_${rId}.png"/></Relationships>`,
                        );
                        zip.file(relsPath, relsXml);
                      }
                    }

                    const drawingXml = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1524000" cy="762000"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${imageCounter * 1000}" name="Signature ${imageCounter}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${imageCounter * 1000}" name="Signature ${imageCounter}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:ext cx="1524000" cy="762000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

                    replacements.push({
                      start: match.index + match[0].length,
                      end: endMatch.index,
                      text: drawingXml,
                    });
                  } catch (err) {
                    console.warn("Failed to inject signature", err);
                    replacements.push({
                      start: match.index + match[0].length,
                      end: endMatch.index,
                      text: `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:lang w:val="ar-SA"/></w:rPr><w:t></w:t></w:r>`,
                    });
                  }
                } else if (typeof val === "string" || typeof val === "number") {
                  replacements.push({
                    start: match.index + match[0].length,
                    end: endMatch.index,
                    text: `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:lang w:val="ar-SA"/></w:rPr><w:t>${val}</w:t></w:r>`,
                  });
                }
              }
            }

            for (let j = replacements.length - 1; j >= 0; j--) {
              const r = replacements[j];
              xml = xml.slice(0, r.start) + r.text + xml.slice(r.end);
            }
            zip.file(path, xml);
          });
          }

          try {
            finalBlob = zip.generate({
              type: "blob",
              mimeType:
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            });
          } catch (e) {
            console.error("ZIP Generation Error", e);
            throw new Error(
              "Failed to generate DOCX file. The template might be corrupted or incompatible.",
            );
          }
        }

        const originalExtension = template.name.toLowerCase().endsWith(".xlsx") ? ".xlsx" : ".docx";
        const extension =
          format === "excel" ? "xlsx" : format === "pdf" ? "pdf" : "docx";

        if (sendEmail) {
          // If sending via email, use MS Graph backend
          const buffer = await finalBlob.arrayBuffer();
          await dispatchToGraphApi(buffer, template, String(emp.EmpID), finalBlob, format);
        } else {
          // Normal Flow: Trigger Browser Download
          let downloadBlob = finalBlob;
          
          if (format === "pdf") {
            const targetEmail = user?.officialEmail;
            if (!targetEmail) {
              throw new Error("يرجى التأكد من إضافة بريدك الإلكتروني الرسمي في شاشة الإعدادات لاستخدام ميزة تصدير PDF.");
            }
            
            const tokenRes = await fetch('/api/graph/token');
            if (!tokenRes.ok) throw new Error("فشل الحصول على تصريح النظام السحابي");
            const tokenData = await tokenRes.json();
            const accessToken = tokenData.access_token;
            
            const driveFileName = `temp_${Date.now()}${originalExtension ? `.${originalExtension}` : '.docx'}`;
            const driveBaseUrl = 'https://graph.microsoft.com/v1.0/sites/root/drive';
            
            // Upload to OneDrive using BLOB directly (no Base64 proxy overhead)
            const uploadRes = await fetch(`${driveBaseUrl}/root:/${driveFileName}:/content`, {
              method: 'PUT',
              headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/octet-stream' },
              body: finalBlob
            });
            if (!uploadRes.ok) throw new Error(`OneDrive upload failed: ${await uploadRes.text()}`);
            
            const uploadData = await uploadRes.json();
            const fileId = uploadData.id;
            
            // Download as PDF Blob
            const pdfRes = await fetch(`${driveBaseUrl}/items/${fileId}/content?format=pdf`, {
              headers: { 'Authorization': `Bearer ${accessToken}` }
            });
            if (!pdfRes.ok) throw new Error(`PDF download failed: ${await pdfRes.text()}`);
            
            downloadBlob = await pdfRes.blob();
            
            // Cleanup
            await fetch(`${driveBaseUrl}/items/${fileId}`, {
              method: 'DELETE',
              headers: { 'Authorization': `Bearer ${accessToken}` }
            });
          }

          const { saveAs } = await import('file-saver');
          saveAs(
            downloadBlob,
            `SirteFlow_${emp.EmpName}_${template.name.split(".")[0]}.${extension}`,
          );
        }

        if (schemaValuesArray.length > 1 && i < schemaValuesArray.length - 1) {
          await new Promise((r) => setTimeout(r, 800));
        }
      }

      try {
        await addDoc(collection(db, "system_archive"), {
          actionType: "توليد مستند",
          userId: user?.empId || "Unknown",
          userName: user?.empName || "Unknown",
          docTemplate: template.name,
          timestamp: serverTimestamp(),
        });
      } catch (e) {}

      setStatus({
        type: "success",
        msg: `تمت معالجة ${schemaValuesArray.length} مستند(ات) بنجاح.`,
      });
    } catch (err: any) {
      console.error('[GEN-ERR] Caught error:', err);
      console.error('[GEN-ERR] Error type:', err?.name);
      console.error('[GEN-ERR] Error msg:', err?.message);
      console.error('[GEN-ERR] Stack:', err?.stack);
      setStatus({
        type: "error",
        msg: err?.message || "حدث خطأ غير متوقع أثناء المعالجة",
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const sendForApproval = async () => {
    setIsGenerating(true);
    setStatus(null);
    try {
      if (!selectedTemplateId) throw new Error("لم يتم تحديد القالب.");
      if (!targetManagerId)
        throw new Error("الرجاء تحديد المسؤول المستهدف للمصادقة.");
      const template = templates.find((t) => t.id === selectedTemplateId);
      if (!template) throw new Error("القالب غير موجود.");

      const activeEmp = employees.find((e) => e.EmpID === selectedEmpId);
      if (!activeEmp) throw new Error("لم يتم تحديد موظف.");

      // Sanitize dynamicFieldValues to remove undefined and empty keys
      const sanitizedDynamicValues: Record<string, any> = {};
      if (dynamicFieldValues && typeof dynamicFieldValues === "object") {
        Object.keys(dynamicFieldValues).forEach((key) => {
          const trimmedKey = key ? key.trim() : "";
          if (trimmedKey !== "" && dynamicFieldValues[key] !== undefined) {
            sanitizedDynamicValues[trimmedKey] = dynamicFieldValues[key];
          }
        });
      }

      // Auto-save explicitly before creating the form request
      if (selectedEmpId) {
        try {
          await setDoc(
            doc(db, "employee_form_data", String(selectedEmpId)),
            {
              [selectedTemplateId]: {
                templateId: selectedTemplateId,
                empId: selectedEmpId,
                fieldValues: sanitizedDynamicValues,
                targetManagerId,
                updatedAt: serverTimestamp(),
              },
            },
            { merge: true },
          );
        } catch (autoSaveErr) {
          console.warn("Auto-save failed", autoSaveErr);
        }
      }

      const previewSummary: Record<string, any> = {};
      if (template.schema) {
        template.schema.forEach((field) => {
          if (field.manualType === "header" || field.type === "header") return;
          if (field.sourceType === "manual" && field.manualType !== "signature") {
             const val = dynamicFieldValues[field.id];
             if (val !== undefined && val !== null && val !== "") {
               previewSummary[field.label || field.placeholder || field.targetRef] = val;
             }
          }
        });
      }

      const vals: Record<string, any> = {
        ...activeEmp,
        ...dynamicFieldValues,
        CurrentUserDept: normalizeDept(
          user?.section || user?.department || "System",
        ),
        CurrentUserRole: user?.role || "",
      };
      if (template.schema) {
        template.schema.forEach((field) => {
          if (field.manualType === "header" || field.type === "header") return;
          if (field.sourceType === "system_date") {
            assignMappedValue(vals, field.targetRef, new Date().toLocaleDateString("en-GB"));
          } else if (field.sourceType === "manual") {
            if (field.manualType === "signature") {
              assignMappedValue(vals, field.targetRef, user?.signatureBase64 || "");
            } else {
              assignMappedValue(vals, field.targetRef, dynamicFieldValues[field.id] || "");
            }
          } else if (field.sourceType === "db" && field.dbKey) {
            if (field.dbKey === "CurrentUserDept")
              assignMappedValue(vals, field.targetRef, normalizeDept(user?.section || user?.department || "System"));
            else if (field.dbKey === "CurrentUserRole")
              assignMappedValue(vals, field.targetRef, user?.role || "");
            else if (field.dbKey === "issuerPhone")
              assignMappedValue(vals, field.targetRef, user?.phoneNumber || "");
            else {
              const rootVal = activeEmp[field.dbKey as keyof Employee];
              const profileVal = activeEmp.customProfileData ? activeEmp.customProfileData[field.dbKey] : undefined;
              assignMappedValue(vals, field.targetRef, (rootVal !== undefined && rootVal !== null ? rootVal : (profileVal !== undefined && profileVal !== null ? profileVal : ""))?.toString() || "");
            }
          }
        });
      }

      const sanitizedVals: Record<string, any> = {};
      if (vals && typeof vals === "object") {
        Object.keys(vals).forEach((key) => {
          const trimmedKey = key ? key.trim() : "";
          if (trimmedKey !== "" && vals[key] !== undefined) {
            sanitizedVals[trimmedKey] = vals[key];
          }
        });
      }

      let tDept = "";
      if (targetManagerId) {
        const tManager = employees.find(e => e.EmpID === targetManagerId);
        if (tManager) tDept = tManager.EmpSection || "";
      } else {
        tDept = activeEmp.EmpSection || "";
      }

      if (user?.role === 'مدير' || safeIncludes(user?.role, 'مدير')) {
        // Broadcast logic doesn't apply cleanly here because targetRole isn't explicitly set for this manual send.
        // But since we use targetUid, the recipient will fetch it safely.
      }

      await addDoc(collection(db, "form_requests"), {
        templateId: template.id || "",
        templateName: template.name || "",
        employeeId: activeEmp.EmpID || "Unknown",
        employeeName: activeEmp.EmpName || "Unknown",
        requesterId: user?.empId || "Unknown",
        requesterName: user?.empId === '8842' ? 'مصمم النظام' : ((user?.employeeData as any)?.EmpName || user?.empName || "Unknown"),
        managerId: targetManagerId || "",
        targetRole: "",
        targetSection: tDept,
        targetUid: targetManagerId || "",
        targetDepartment: tDept,
        data: sanitizedVals,
        previewSummary,
        status: "pending",
        handledByUid: null,
        handledByName: null,
        createdAt: serverTimestamp(),
        auditTrail: [
          {
            action: "إرسال طلب",
            timestamp: new Date().toISOString(),
            userName: user?.empId === '8842' ? 'مصمم النظام' : ((user?.employeeData as any)?.EmpName || user?.empName || "Unknown"),
            role: user?.role || "مستخدم",
            details: "تم إنشاء الطلب وإرساله للمصادقة"
          }
        ]
      });

      try {
        await addDoc(collection(db, 'system_audit_logs'), {
          action: 'SUBMIT_FORM_REQUEST',
          userName: user?.empName || 'Unknown',
          userEmail: user?.email || 'Unknown',
          userRole: user?.role || 'Unknown',
          userId: user?.empId || 'Unknown',
          templateName: template.name || '',
          timestamp: serverTimestamp(),
          description: `قام المستخدم بتقديم طلب نموذج (${template.name || ''})`
        });
      } catch (err) {}

      // Trigger work flow notification for reviewer/approver
      if (targetManagerId) {
        sendPushNotification({
          targetEmpId: String(targetManagerId),
          title: "طلب جديد بانتظار اعتمادك",
          body: `نموذج (${template.name || ''}) بانتظار موافقتك واعتمادك.`,
          actionUrl: "/approvals"
        }).catch(err => console.warn("FCM submission notification failed:", err));
      }

      setStatus({ type: "success", msg: "تم إرسال طلب المصادقة بنجاح." });
    } catch (e: any) {
      handleFirestoreError(e, OperationType.CREATE, "form_requests");
    } finally {
      setIsGenerating(false);
    }
  };

  const generateBatchDocs = async () => {
    // Stub for generateBatchDocs
    setStatus({
      type: "error",
      msg: "Bulk generation is not currently supported in this updated version.",
    });
  };

  const sendDynamicRoutedRequest = async (
    routeType: "admin" | "supervisor" | "manager" | "manual",
  ) => {
    try {
      setIsGenerating(true);
      setStatus(null);

      if (!selectedTemplateId) throw new Error("لم يتم تحديد القالب.");
      const template = templates.find((t) => t.id === selectedTemplateId);
      if (!template) throw new Error("القالب غير موجود.");

      let empsToProcess = isBulkMode
        ? employees.filter((e) => Array.isArray(selectedEmpIds) && selectedEmpIds.some(item => String(item) === String(e.EmpID)))
        : employees.filter((e) => String(e.EmpID) === String(selectedEmpId));
      if (empsToProcess.length === 0 && !isExceptionTemplate) {
        throw new Error("الرجاء اختيار موظف من القائمة لإصدار هذا النموذج.");
      }
      if (empsToProcess.length === 0 && isExceptionTemplate) {
        empsToProcess = [{
          id: "dummy",
          EmpID: "0000",
          EmpName: "",
          EmpDept: "",
          EmpSection: "",
          EmpJobTitle: "",
          role: "موظف"
        } as unknown as Employee];
      }

      let finalManagerId = "";
      let targetRole = "";

      if (routeType === "manual") {
        if (!targetManagerId)
          throw new Error("الرجاء إدخال رقم المسؤول المستهدف");
        finalManagerId = targetManagerId;
      } else if (routeType === "manager") {
        finalManagerId = "5564";
        targetRole = "مدير";
      } else {
        targetRole = routeType === "admin" ? "موظف وحدة إدارية" : "مراقب";
        finalManagerId = ""; // Clear fallback so we just rely on broadcast if possible
      }

      // Sanitize dynamicFieldValues to remove undefined and empty keys
      const sanitizedDynamicValues: Record<string, any> = {};
      if (dynamicFieldValues && typeof dynamicFieldValues === "object") {
        Object.keys(dynamicFieldValues).forEach((key) => {
          const trimmedKey = key ? String(key).trim() : "";
          if (trimmedKey !== "" && dynamicFieldValues[key] !== undefined && dynamicFieldValues[key] !== null) {
             const val = dynamicFieldValues[key];
             sanitizedDynamicValues[trimmedKey] = String(val);
          }
        });
      }

      // Auto-save draft explicitly before creating form requests
      if (!isBulkMode && selectedEmpId) {
        try {
          await setDoc(
            doc(db, "employee_form_data", String(selectedEmpId)),
            {
              [selectedTemplateId]: {
                templateId: String(selectedTemplateId),
                empId: String(selectedEmpId),
                fieldValues: sanitizedDynamicValues,
                targetManagerId: String(finalManagerId),
                updatedAt: serverTimestamp(),
              },
            },
            { merge: true },
          );
        } catch (autoSaveErr) {
          console.warn("Auto-save failed", autoSaveErr);
        }
      }

      // Save manual fields to profile if requested
      if (saveToProfile && template.schema) {
        const manualFieldsToSave = template.schema.filter(
          f => f.sourceType === "manual" && 
               f.manualType !== "signature" && 
               dynamicFieldValues[f.id] &&
               !f.id.toLowerCase().includes('message') &&
               !f.id.toLowerCase().includes('reason') &&
               !f.id.toLowerCase().includes('amount') &&
               !f.id.toLowerCase().includes('date')
        );

        if (manualFieldsToSave.length > 0) {
          for (const empToProcess of empsToProcess) {
            const fieldsUpdates: Record<string, string> = {};
            manualFieldsToSave.forEach(field => {
              fieldsUpdates[field.targetRef] = String(dynamicFieldValues[field.id] || "");
            });
            try {
              // 🐛 BUG 1 FIX: Use setDoc with { merge: true } targeting customProfileData.fields
              await setDoc(doc(db, "employees", String(empToProcess.EmpID)), {
                customProfileData: {
                  fields: fieldsUpdates,
                  _lastUpdated: serverTimestamp()
                }
              }, { merge: true });
            } catch (err) {
              console.warn("Failed to save profile data", err);
            }
          }
        }
      }

      for (const emp of empsToProcess) {
        const previewSummary: Record<string, any> = {};
        if (template.schema) {
          template.schema.forEach((field) => {
            if (field.manualType === "header" || field.type === "header") return;
            if (field.sourceType === "manual" && field.manualType !== "signature") {
               const val = dynamicFieldValues[field.id];
               if (val !== undefined && val !== null && val !== "") {
                 previewSummary[field.label || field.placeholder || field.targetRef] = String(val);
               }
            }
          });
        }

        const vals: Record<string, string> = {
          ...(emp as any),
          ...(emp.customProfileData || {}),
          ...sanitizedDynamicValues,
          CurrentUserDept: String(user?.section || user?.department || "System"),
          CurrentUserRole: String(user?.role || ""),
        };
        if (template.schema) {
          template.schema.forEach((field) => {
            if (field.manualType === "header" || field.type === "header") return;
            if (field.sourceType === "system_date") {
              assignMappedValue(vals, field.targetRef, new Date().toLocaleDateString("en-GB"));
            } else if (field.sourceType === "manual") {
              if (field.manualType === "signature") {
                assignMappedValue(vals, field.targetRef, String(user?.signatureBase64 || ""));
              } else {
                assignMappedValue(vals, field.targetRef, String(dynamicFieldValues[field.id] || ""));
              }
            } else if (field.sourceType === "db" && field.dbKey) {
              if (field.dbKey === "CurrentUserDept")
                assignMappedValue(vals, field.targetRef, String(user?.section || user?.department || "System"));
              else if (field.dbKey === "CurrentUserRole")
                assignMappedValue(vals, field.targetRef, String(user?.role || ""));
              else if (field.dbKey === "issuerPhone")
                assignMappedValue(vals, field.targetRef, String(user?.phoneNumber || ""));
              else {
                const rootVal = emp[field.dbKey as keyof Employee];
                const profileVal = emp.customProfileData ? emp.customProfileData[field.dbKey] : undefined;
                assignMappedValue(vals, field.targetRef, String(rootVal !== undefined && rootVal !== null ? rootVal : (profileVal !== undefined && profileVal !== null ? profileVal : "")));
              }
            }
          });
        }

        const sanitizedVals: Record<string, any> = {};
        if (vals && typeof vals === "object") {
          Object.keys(vals).forEach((key) => {
            const trimmedKey = key ? String(key).trim() : "";
            if (trimmedKey !== "" && vals[key] !== undefined && vals[key] !== null) {
              sanitizedVals[trimmedKey] = String(vals[key]);
            }
          });
        }

        let tDept = String(emp.EmpSection || "");
        if (routeType === "manual" && targetManagerId) {
          const tManager = employees.find(e => String(e.EmpID) === String(targetManagerId));
          if (tManager) tDept = String(tManager.EmpSection || "");
        }

        const rle = typeof user?.role === 'string' ? user.role : String(user?.role || '');
        if (rle === 'مدير' || rle.indexOf('مدير') !== -1) {
          if (targetRole === 'موظف وحدة إدارية' || targetRole === 'مراقب') {
            tDept = 'ALL';
          }
        }

        await addDoc(collection(db, "form_requests"), {
          templateId: String(template.id || ""),
          templateName: String(template.name || ""),
          employeeId: String(emp.EmpID || "Unknown"),
          employeeName: String(emp.EmpName || "Unknown"),
          requesterId: String(user?.empId || "Unknown"),
          requesterName: user?.empId === '8842' ? 'مصمم النظام' : String((user?.employeeData as any)?.EmpName || user?.empName || "Unknown"),
          managerId: String(finalManagerId || ""),
          targetRole: String(targetRole || ""),
          targetSection: String(emp.EmpSection || ""),
          targetUid: String(finalManagerId || ""),
          targetDepartment: String(tDept),
          data: sanitizedVals,
          previewSummary,
          status: "pending",
          handledByUid: null,
          handledByName: null,
          createdAt: serverTimestamp(),
          auditTrail: [
            {
              action: "إرسال طلب",
              timestamp: new Date().toISOString(),
              userName: user?.empId === '8842' ? 'مصمم النظام' : String((user?.employeeData as any)?.EmpName || user?.empName || "Unknown"),
              role: String(user?.role || "مستخدم"),
              details: "تم إنشاء الطلب وإرساله للمصادقة"
            }
          ]
        });
      }

      // Trigger work flow notification for reviewer/approver
      if (finalManagerId) {
        sendPushNotification({
          targetEmpId: String(finalManagerId),
          title: "طلبات جماعية جديدة بانتظار اعتمادك",
          body: `تم توجيه عدد (${empsToProcess.length}) نموذج (${template.name || ''}) بانتظار موافقتك واعتمادك.`,
          actionUrl: "/approvals"
        }).catch(err => console.warn("FCM bulk submission notification failed:", err));
      }

      try {
        await addDoc(collection(db, 'system_audit_logs'), {
          action: 'SUBMIT_BULK_FORM_REQUESTS',
          userName: String(user?.empName || 'Unknown'),
          userEmail: String(user?.email || 'Unknown'),
          userRole: String(user?.role || 'Unknown'),
          userId: String(user?.empId || 'Unknown'),
          templateName: String(template.name || ''),
          count: empsToProcess.length,
          timestamp: serverTimestamp(),
          description: `قام المستخدم بتقديم ${empsToProcess.length} طلب/طلبات جماعية لنموذج (${template.name || ''})`
        });
      } catch (err) {}

      let targetMsg = finalManagerId
        ? `للرقم: ${finalManagerId}`
        : `إلى: ${routeType === "admin" ? "موظفي الوحدة الإدارية" : "مراقبي القسم"}`;
      setStatus({
        type: "success",
        msg: `تم إرسال النموذج بنجاح توجيه ${targetMsg}`,
      });
    } catch (error: any) {
      console.error("🔥 CRASH IN sendDynamicRoutedRequest:", error);
      alert("حدث خطأ أثناء الإرسال. راجع الـ Console.");
      setStatus({ type: "error", msg: error?.message || "خطأ أثناء الإرسال" });
    } finally {
      setIsGenerating(false);
    }
  };


  const selectedTemplateData = templates.find(t => t.id === selectedTemplateId);
  const isAuthorizedForTemplate = () => {
    if (isGlobalAdmin) return true;
    if (!selectedTemplateData) return true; // If no template is selected yet, we show the selector or wait

    // Self service overrides role restrictions for normal employees
    if (selectedTemplateData.isPublicForEmployees === true) {
      return true;
    }

    if (selectedTemplateData.allowedRoles && selectedTemplateData.allowedRoles.some((r: string) => safeIncludes(user?.role, r))) return true;
    if (selectedTemplateData.visibleToRoles && selectedTemplateData.visibleToRoles.some((r: string) => safeIncludes(user?.role, r))) return true;

    return false; // HIDE by default (must explicitly match allowedRoles or public flag)
  };

  if (!isAuthorizedForTemplate()) {
    return <div className="text-red-500 font-bold p-4">عفواً، غير مصرح لك بالدخول إلى هذا النموذج أو أن النموذج مخفي.</div>;
  }

  return (
    <div
      className="space-y-6 animate-in fade-in duration-700 font-sans"
      dir="rtl"
    >
      {/* 0. System Settings (Global Admins Only) */}
      {isGlobalAdmin && !isFillerOnly && (
        <div className="bento-card border-[#fbbf24]/30 bg-[#fbbf24]/5">
          <div className="bento-title flex justify-between items-center w-full">
            <div className="flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-[#fbbf24]" /> إعدادات النظام
              العامة (System Settings)
            </div>
          </div>
          <div className="p-4 bg-black/20 rounded-xl border border-white/5 flex flex-col gap-4">
            <div>
              <h3 className="text-sm font-bold text-white mb-4">صلاحيات تبويبات النظام (RBAC)</h3>
              <p className="text-[10px] text-[#94a3b8] mb-4">
                حدد الأدوار المسموح لها بالوصول لكل تبويب رئيسي. (المدير العام لديه وصول كامل دائماً)
              </p>
              
              <div className="space-y-4">
                {[
                  { key: 'appraisal_tab', label: 'التقييم السنوي' },
                  { key: 'requests_tab', label: 'صندوق الطلبات الواردة' },
                  { key: 'archive_tab', label: 'الأرشيف الإداري' },
                  { key: 'bulk_permits_tab', label: 'إصدار التصاريح الجماعية' },
                  { key: 'manage_data', label: 'إدارة البيانات والقوالب' }
                ].map(module => (
                  <div key={module.key} className="bg-[#0f172a] p-4 rounded-xl border border-white/10">
                    <p className="text-xs font-bold text-[#f8fafc] mb-3">{module.label}</p>
                    <div className="flex flex-wrap gap-2">
                      {['وحدة إدارية', 'مراقب', 'منسق', 'رئيس قسم', 'مدير'].map(role => {
                        const isSelected = safeIncludes(moduleRbac[module.key], role);
                        return (
                          <button
                            key={role}
                            onClick={async () => {
                              const currentRoles = moduleRbac[module.key] || [];
                              const newRoles = isSelected 
                                ? currentRoles.filter(r => r !== role)
                                : [...currentRoles, role];
                              
                              const newRbac = { ...moduleRbac, [module.key]: newRoles };
                              setModuleRbac(newRbac);
                              try {
                                await setDoc(doc(db, "system_settings", "modules_rbac"), newRbac, { merge: true });
                              } catch (e) {
                                console.error(e);
                              }
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs transition-colors border ${
                              isSelected 
                                ? 'bg-[#38bdf8]/20 border-[#38bdf8]/50 text-[#38bdf8]' 
                                : 'bg-white/5 border-white/10 text-[#94a3b8] hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            {role}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-8 space-y-4">
              <DatabaseBackupButton onStatusChange={setStatus} />
              <DatabaseImportButton onStatusChange={setStatus} />
            </div>
          </div>
        </div>
      )}

      {/* 1. Template Repository (NEW) */}
      {canManageTemplates && !isFillerOnly && (
        <div className="bento-card border-[#38bdf8]/20 bg-[#38bdf8]/5 shadow-xl shadow-[#38bdf8]/5">
          <div className="bento-title flex justify-between items-center w-full">
            <div className="flex items-center gap-2">
              <FileUp className="w-4 h-4" /> مستودع النماذج الإدارية (Templates)
            </div>
            <span className="text-[10px] bg-[#38bdf8]/20 px-2 py-0.5 rounded text-[#38bdf8] font-bold">
              Stored at Firestore
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-1 border-l border-white/5 pr-2 flex flex-col gap-4">
              <div>
                <label className="text-[10px] font-bold text-[#38bdf8] uppercase tracking-widest block mb-2">
                  قوالب النماذج العامة (Dynamic)
                </label>
                <label className="block">
                  <div className="bg-[#38bdf8] hover:bg-[#38bdf8]/90 text-[#0f172a] font-black px-6 py-4 rounded-xl cursor-pointer transition-all flex items-center justify-center gap-2 shadow-lg shadow-[#38bdf8]/10 text-xs">
                    <UploadCloud className="w-4 h-4" />
                    إضافة قالب ديناميكي
                  </div>
                  <input
                    id="template_upload_input"
                    type="file"
                    className="hidden"
                    accept=".docx,.xlsx"
                    onChange={(e) => handleTemplateUpload(e, "dynamic")}
                  />
                </label>
              </div>

              {/* Legacy Special Engine completely removed
              <div>
                <label className="text-[10px] font-bold text-[#fbbf24] uppercase tracking-widest block mb-2 mt-2">الأنظمة المخصصة (Special Engine)</label>
                <label className="block">
                   <div className="bg-[#fbbf24] hover:bg-[#fbbf24]/90 text-[#0f172a] font-black px-6 py-4 rounded-xl cursor-pointer transition-all flex items-center justify-center gap-2 shadow-lg shadow-[#fbbf24]/10 text-xs">
                     <Settings2 className="w-4 h-4" />
                     إضافة قالب Engine (مثال: حجز جوي)
                   </div>
                   <input id="engine_template_upload_input" type="file" className="hidden" accept=".docx,.xlsx" onChange={e => handleTemplateUpload(e, 'engine')} />
                </label>
              </div>
              */}

              <p className="text-[#94a3b8] text-[10px] leading-relaxed mt-2 p-2 bg-black/20 rounded-lg">
                يستخدم النظام واجهة مولدات تلقائية فقط كجزء من التحديث الجديد لـ
                Dynamic Engine.
              </p>
            </div>

            <div className="md:col-span-2">
              <div className="space-y-2 max-h-[160px] overflow-y-auto pr-2 custom-scrollbar">
                {templates.length === 0 ? (
                  <div className="text-center py-8 border-2 border-dashed border-white/5 rounded-xl text-[#94a3b8] text-xs italic">
                    لا توجد نماذج مخزنة حالياً.
                  </div>
                ) : (
                  templates.map((t) => (
                    <div
                      key={t.id}
                      className="bg-black/20 border border-white/5 p-3 rounded-xl flex items-center justify-between group hover:border-[#38bdf8]/30 transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-[#38bdf8]/10 rounded-lg">
                          <FileText className="w-4 h-4 text-[#38bdf8]" />
                        </div>
                        <span className="text-xs text-[#f8fafc] font-medium">
                          {t.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            setConfiguringTemplate(t);
                            setSchemaFields(t.schema || []);
                          }}
                          className="p-2 text-[#fbbf24] hover:bg-[#fbbf24]/10 rounded-lg transition-colors"
                        >
                          <Settings2 className="w-5 h-5 drop-shadow-md" />
                        </button>
                        <button
                          onClick={() => setDeletingTemplate(t)}
                          className="p-2 text-red-500 hover:bg-red-500/10 rounded-lg transition-colors"
                        >
                          <Trash2 className="w-5 h-5 drop-shadow-md" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. Excel Import (Remains mostly same but improved UX) */}
      {!isFillerOnly && (
        <div className="bento-card bg-[#1e293b]/50">
          <div className="bento-title">
            <Table className="w-4 h-4" /> استيراد قاعدة بيانات الموظفين
          </div>

          {uploadProgress && (
            <div className="mb-4 animate-in fade-in slide-in-from-top duration-300">
              <div className="flex justify-between items-center mb-1.5 px-1">
                <span className="text-[10px] font-bold text-[#38bdf8]">
                  جاري رفع البيانات... ({uploadProgress.current} من{" "}
                  {uploadProgress.total})
                </span>
                <span className="text-[10px] font-mono text-[#94a3b8]">
                  {Math.round(
                    (uploadProgress.current / uploadProgress.total) * 100,
                  )}
                  %
                </span>
              </div>
              <div className="h-1.5 w-full bg-black/40 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#38bdf8] to-[#60a5fa] transition-all duration-500 ease-out"
                  style={{
                    width: `${(uploadProgress.current / uploadProgress.total) * 100}%`,
                  }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-col md:flex-row gap-6 items-center">
            <div className="flex-1">
              <p className="text-[#94a3b8] text-xs leading-relaxed">
                ارفع ملف Excel لتحديث بيانات الموظفين. أي عمود جديد تضقه سيتم
                ربطه تلقائياً بالعلامة المرجعية المطابقة في الوورد.
              </p>
            </div>

            <div className="flex gap-2">
              {dataPreview.length > 0 && (
                <button
                  onClick={() => {
                    setDataPreview([]);
                    setDetectedColumns([]);
                  }}
                  className="bg-red-500/10 text-red-400 border border-red-500/20 px-4 py-3 rounded-xl text-xs font-bold hover:bg-red-500/20 transition-all"
                >
                  مسح المعاينة
                </button>
              )}

              {isGlobalAdmin && (
                <button
                  onClick={() => setShowDeleteDbConfirm(true)}
                  className="bg-red-500/10 text-red-400 border border-red-500/20 px-4 py-3 rounded-xl text-xs font-bold hover:bg-red-500/20 transition-all flex items-center gap-2"
                  disabled={isDeletingDb}
                >
                  <Trash2 className="w-4 h-4" />
                  {isDeletingDb ? "جاري الحذف..." : "تفريغ قاعدة البيانات"}
                </button>
              )}

              <label className="shrink-0">
                <div className="bg-[#f8fafc]/10 hover:bg-[#f8fafc]/20 text-[#f8fafc] border border-white/10 px-6 py-3 rounded-xl cursor-pointer transition-all flex items-center gap-2 text-xs font-bold">
                  <UploadCloud className="w-4 h-4" />
                  {isUploading ? "جاري الاستيراد..." : "تحديث البيانات من إكسل"}
                </div>
                <input
                  type="file"
                  className="hidden"
                  accept=".xlsx, .xls"
                  onChange={handleExcelUpload}
                  disabled={isUploading}
                />
              </label>
            </div>
          </div>

          {/* Dynamic Column Helper */}
          {detectedColumns.length > 0 && (
            <div className="mt-6 pt-6 border-t border-[rgba(148,163,184,0.1)] animate-in slide-in-from-top duration-500">
              <label className="text-[10px] font-bold text-[#38bdf8] uppercase tracking-widest block mb-3">
                الحقول المكتشفة ديناميكياً (يمكنك استخدامها في الوورد كـ
                Bookmark)
              </label>
              <div className="flex flex-wrap gap-2">
                {detectedColumns.map((col) => (
                  <div
                    key={col}
                    className="bg-[#0f172a] border border-[#38bdf8]/30 px-3 py-1.5 rounded-lg flex items-center gap-2 group cursor-help"
                  >
                    <code className="text-[#38bdf8] text-[10px] font-mono">
                      {col}
                    </code>
                    <span className="text-[9px] text-[#94a3b8] group-hover:text-white transition-colors tracking-tight">
                      جاهز للحقن
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. Generation Core */}
      <div className="bento-card border-[#38bdf8]/40 bg-[#38bdf8]/10 shadow-2xl shadow-[#38bdf8]/5">
        <div className="bento-title">
          <FileText className="w-4 h-4" /> إصدار مستند جديد
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-[10px] font-bold text-[#94a3b8] uppercase tracking-widest block pr-1">
                1. اختيار النموذج المخزن
              </label>
              <select
                className="w-full bg-[#0f172a] border border-white/10 rounded-xl py-3 px-4 text-xs outline-none focus:border-[#38bdf8] transition-all text-[#f8fafc]"
                value={selectedTemplateId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedTemplateId(val);
                  // Synchronous wipe of fields on template switch to prevent leaks
                  setDynamicFieldValues({});
                  const activeT = templates.find((t) => t.id === val);
                  if (
                    activeT &&
                    typeof activeT.name === "string" &&
                    (safeIncludes(activeT.name, "التصريح") ||
                      safeIncludes(activeT.name, "التصاريح"))
                  ) {
                    setIsBulkMode(true);
                  } else {
                    setIsBulkMode(false);
                  }
                }}
              >
                <option value="">-- اختر النموذج من المستودع --</option>
                {templates
                  .filter((t) => {
                    if (!isTemplateVisible(t, user?.role || '')) return false;

                    if (!isBulkMode) {
                      return (
                        typeof t.name === "string" && !t.name.includes("تصريح") && !t.name.includes("جماعي")
                      );
                    }
                    return true;
                  })
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </select>
            </div>

            {/* Conditional Extra Fields */}
            {(() => {
              const activeT = templates.find(
                (t) => t.id === selectedTemplateId,
              );
              if (!activeT) return null;

              const hasSchema = activeT.schema && activeT.schema.length > 0;
              // If schema exists, use ONLY manual fields. If not, use legacy auto-extracted dynamicFields
              const fieldsToRender = hasSchema
                ? activeT
                    .schema!.filter((f) => f.sourceType === "manual" || f.manualType === "header" || f.type === "header")
                    .map((f) => ({
                      id: f.id,
                      label: f.label || "حقل إضافي",
                      type: f.manualType || "text",
                      options: f.options,
                      targetRef: f.targetRef,
                      dependsOnFieldId: f.dependsOnFieldId,
                      showIfValue: f.showIfValue,
                    }))
                    .filter((f) => {
                      if (!f.dependsOnFieldId) return true;
                      const parentField = activeT.schema!.find(
                        (sf) => sf.id === f.dependsOnFieldId,
                      );
                      if (!parentField) return true;

                      const parentVal = dynamicFieldValues[parentField.id] || "";
                      const targetVal = f.showIfValue || "true";

                      const checkVisibility = (
                        parentValue: any,
                        expectedValue: string,
                      ) => {
                        if (
                          parentValue === undefined ||
                          parentValue === null ||
                          !expectedValue
                        )
                          return false;

                        const expectedArray = String(expectedValue)
                          .split(",")
                          .map((s) => s.trim());

                        if (Array.isArray(parentValue)) {
                          return parentValue.some((selectedOption) =>
                            safeIncludes(expectedArray, String(selectedOption).trim()),
                          );
                        }

                        if (
                          parentValue === true &&
                          safeIncludes(expectedArray, "true")
                        )
                          return true;
                        if (
                          parentValue === false &&
                          safeIncludes(expectedArray, "false")
                        )
                          return true;

                        return safeIncludes(expectedArray, String(parentValue).trim());
                      };

                      let resolvedParentVal = parentVal;
                      if (
                        (parentField.manualType === "checkbox_group" ||
                          parentField.manualType === "checkboxes") &&
                        typeof parentVal === "string"
                      ) {
                        resolvedParentVal = parentVal
                          .split(",")
                          .map((s: string) => s.trim())
                          .filter(Boolean);
                      }

                      return checkVisibility(resolvedParentVal, targetVal);
                    })
                : dynamicFields.map((f) => ({
                    id: f,
                    label:
                      BOOKMARK_LABELS[f] ||
                      BOOKMARK_LABELS[f.toLowerCase()] ||
                      f,
                    type:
                      f.toLowerCase().includes("message") ||
                      f.toLowerCase().includes("reason")
                        ? "text"
                        : "text",
                    isLegacyTextarea:
                      f.toLowerCase().includes("message") ||
                      f.toLowerCase().includes("reason"),
                    targetRef: f,
                  }));

              if (fieldsToRender.length === 0) return null;

              return (
                <div className="space-y-4 animate-in slide-in-from-top duration-300 bg-black/20 p-4 rounded-xl border border-[#fbbf24]/20">
                  {fieldsToRender.map((field: any, index: number) => {
                    const uniqueKey = field.id ? `${field.id}-${index}` : `field-${index}`;
                    if (field.type === "header") {
                      return (
                        <div key={uniqueKey} className="mt-6 mb-2 border-b-2 border-[#38bdf8]/50 pb-2">
                          <h3 className="text-xl font-bold text-[#38bdf8]">{field.label}</h3>
                        </div>
                      );
                    }

                    return (
                    <div key={uniqueKey} className="space-y-1.5 text-right">
                      <label className="text-[9px] text-[#94a3b8] pr-1">
                        {field.label} {hasSchema ? "" : `(${field.targetRef})`}
                      </label>

                      {field.type === "select" ? (
                        <select
                          value={dynamicFieldValues[field.id] || ""}
                          onChange={(e) => {
                            updateDynamicFieldValue(field, e.target.value);
                          }}
                          className="w-full bg-black/40 border border-[#fbbf24]/20 rounded-lg py-2.5 px-3 text-[11px] outline-none focus:border-[#fbbf24] text-[#f8fafc]"
                        >
                          <option value="">-- اختر --</option>
                          {field.options
                            ?.split(",")
                            .map((opt: string, i: number) => (
                              <option key={i} value={opt.trim()}>
                                {opt.trim()}
                              </option>
                            ))}
                        </select>
                      ) : field.type === "checkbox_group" ||
                        field.type === "checkboxes" ? (
                        <div className="flex flex-wrap gap-2 bg-black/40 border border-[#fbbf24]/20 rounded-lg p-2.5">
                          {field.options
                            ?.split(",")
                            .map((opt: string, i: number) => {
                              const optVal = opt.trim();
                              const currentVals = Array.isArray(
                                dynamicFieldValues[field.id],
                              )
                                ? dynamicFieldValues[field.id]
                                : String(dynamicFieldValues[field.id] || "")
                                    .split(",")
                                    .map((s: string) => s.trim())
                                    .filter(Boolean);
                              const isChecked = safeIncludes(currentVals, optVal);

                              return (
                                <button
                                  key={i}
                                  onClick={() => {
                                    const newVal = !isChecked;
                                    const newArray = newVal
                                      ? [...currentVals, optVal]
                                      : currentVals.filter(
                                          (v: string) => v !== optVal,
                                        );
                                    console.log('[CHECKBOX] Value emitted:', newArray, typeof newArray);
                                    updateDynamicFieldValue(
                                      field,
                                      newArray
                                    );
                                  }}
                                  className={`px-3 py-1.5 text-[11px] font-medium rounded-full border transition-all duration-200 ${
                                    isChecked
                                      ? "bg-[#fbbf24] text-black border-[#fbbf24] shadow-sm shadow-[#fbbf24]/20"
                                      : "bg-white/5 text-[#94a3b8] border-white/10 hover:bg-white/10 hover:text-[#f8fafc]"
                                  }`}
                                >
                                  {optVal}
                                </button>
                              );
                            })}
                        </div>
                      ) : field.type === "checkbox" ? (
                        <div className="flex items-center gap-2 bg-black/40 border border-[#fbbf24]/20 rounded-lg p-3">
                          <input
                            type="checkbox"
                            checked={
                              dynamicFieldValues[field.id] === "true"
                            }
                            onChange={(e) => {
                              updateDynamicFieldValue(
                                field,
                                e.target.checked ? "true" : "false",
                              );
                            }}
                            className="w-4 h-4 accent-[#fbbf24] rounded cursor-pointer"
                          />
                          <span className="text-[11px] text-[#f8fafc]">
                            {field.label}
                          </span>
                        </div>
                      ) : field.type === "date" ? (
                        <input
                          type="date"
                          value={dynamicFieldValues[field.id] || ""}
                          onChange={(e) => {
                            updateDynamicFieldValue(field, e.target.value);
                          }}
                          className="w-full bg-black/40 border border-[#fbbf24]/20 rounded-lg py-2.5 px-3 text-[11px] outline-none focus:border-[#fbbf24] text-[#f8fafc]"
                        />
                      ) : field.type === "arrayField" ? (
                        <div className="space-y-2 border border-white/10 rounded-lg p-3 bg-black/20">
                          {(() => {
                            let list: any[] = [];
                            try {
                              if (dynamicFieldValues[field.id]) {
                                const parsed = JSON.parse(
                                  dynamicFieldValues[field.id],
                                );
                                if (Array.isArray(parsed)) {
                                  list = parsed;
                                }
                              }
                            } catch (e) {}
                            // Smart Array Field Options parsing
                            const parsedCols = (field.options || "Value")
                              .split(",")
                              .map(c => {
                                const parts = c.split(":");
                                return {
                                  key: parts[0].trim(),
                                  type: parts.length > 1 ? parts[1].trim() : "text"
                                };
                              });

                            const headerMap: Record<string, string> = {
                              EmpID: "رقم التوظيف",
                              EmpName: "الاسم",
                              day: "اليوم",
                              date: "التاريخ",
                              from: "من الساعة",
                              to: "إلى الساعة"
                            };

                            return (
                              <div className="w-full overflow-x-auto custom-scrollbar pb-2">
                                <table className="w-full min-w-max text-right border-collapse">
                                  {list.length > 0 && (
                                    <thead>
                                      <tr className="border-b border-white/10">
                                        {parsedCols.map((c, i) => (
                                          <th
                                            key={`header-${c.key}`}
                                            className="min-w-[120px] text-center text-[10px] text-[#94a3b8] font-bold py-2 px-1"
                                          >
                                            {headerMap[c.key] || c.key}
                                          </th>
                                        ))}
                                        <th className="w-8 px-1"></th>
                                      </tr>
                                    </thead>
                                  )}
                                  <tbody>
                                    {list.map((item, idx) => (
                                      <tr key={`row-${idx}`} className="border-b border-white/5 last:border-0 hover:bg-white/5 transition-colors">
                                        {parsedCols.map((col, cIdx) => {
                                          const isDaySelect = col.type === "daySelect";
                                          
                                          const onChangeVal = async (val: string) => {
                                              const newList = [...list];
                                              newList[idx] = { ...newList[idx], [col.key]: val };

                                              // Update synchronously immediately so the UI doesn't lag while typing
                                              updateDynamicFieldValue(
                                                field,
                                                JSON.stringify(newList.map((rowItem, rowIdx) => ({ ...rowItem, n: rowIdx + 1 }))),
                                              );

                                              // VLOOKUP ASYNC LOGIC
                                              if (col.key === 'EmpID' || col.key === 'رقم_التوظيف' || col.key === 'رقم التوظيف') {
                                                const searchVal = String(val).trim();
                                                if (!searchVal || searchVal.length < 2) return; // Only search for reasonable ID lengths
                                                
                                                console.log(`[VLOOKUP] Searching for ID: "${searchVal}" in FULL DB...`);

                                                let matchedEmployee = employees?.find((emp: any) => 
                                                  String(emp.EmpID).trim() === searchVal || 
                                                  String(emp.id).trim() === searchVal ||
                                                  String(emp.employee_id).trim() === searchVal
                                                );

                                                if (!matchedEmployee) {
                                                  try {
                                                    // Try direct document ID lookup first
                                                    const empDoc = await getDoc(doc(db, "employees", searchVal));
                                                    if (empDoc.exists()) {
                                                      matchedEmployee = { id: empDoc.id, ...empDoc.data() };
                                                    } else {
                                                      // Fallback to query
                                                      const q = query(collection(db, "employees"), where("EmpID", "==", searchVal), limit(1));
                                                      const qSnap = await getDocs(q);
                                                      if (!qSnap.empty) {
                                                        matchedEmployee = { id: qSnap.docs[0].id, ...qSnap.docs[0].data() };
                                                      }
                                                    }
                                                  } catch (err) {
                                                    console.error("[VLOOKUP] Async fetch failed:", err);
                                                  }
                                                }
                                                
                                                // After async lookup finishes, update the specific row safely using state callback
                                                setDynamicFieldValues((prev) => {
                                                  const listRaw = prev[field.id];
                                                  if (!listRaw) return prev;
                                                  try {
                                                    const currentList = JSON.parse(listRaw);
                                                    if (!currentList[idx]) return prev;

                                                    // Use the latest ID they typed; if they typed a new one while we fetched, abort overwrite
                                                    if (currentList[idx][col.key] !== val) return prev;
                                                    
                                                    const nameCol = parsedCols.find(p => p.key === 'EmpName' || p.key === 'الاسم');
                                                    const titleCol = parsedCols.find(p => p.key === 'EmpJobTitle' || p.key === 'المسمى الوظيفي');

                                                    if (matchedEmployee) {
                                                      console.log(`[VLOOKUP] MATCH FOUND! Name:`, matchedEmployee.EmpName || matchedEmployee.name);
                                                      currentList[idx][nameCol?.key || 'EmpName'] = matchedEmployee.EmpName || matchedEmployee.name || '';
                                                      if (titleCol) currentList[idx][titleCol.key] = matchedEmployee.EmpJobTitle || matchedEmployee.JobTitle || '';
                                                    } else {
                                                      console.log(`[VLOOKUP] No match found for ID: ${searchVal}`);
                                                      currentList[idx][nameCol?.key || 'EmpName'] = '';
                                                      if (titleCol) currentList[idx][titleCol.key] = '';
                                                    }

                                                    const strVal = JSON.stringify(currentList.map((rowItem: any, rowIdx: number) => ({ ...rowItem, n: rowIdx + 1 })));
                                                    
                                                    if (pinnedFields.includes(field.id)) {
                                                      try {
                                                        const currentPrefs = JSON.parse(localStorage.getItem('local_form_prefs') || '{}');
                                                        currentPrefs[field.id] = strVal;
                                                        localStorage.setItem('local_form_prefs', JSON.stringify(currentPrefs));
                                                      } catch(e) {}
                                                    }

                                                    return { ...prev, [field.id]: strVal };
                                                  } catch (e) {
                                                    return prev;
                                                  }
                                                });
                                              }
                                          };

                                          if (isDaySelect) {
                                            return (
                                              <td key={`col-${idx}-${col.key}`} className="p-1">
                                                <select
                                                  value={item[col.key] || ""}
                                                  onChange={(e) => onChangeVal(e.target.value)}
                                                  className="w-full min-w-[120px] bg-white border border-[#fbbf24]/20 rounded py-1.5 px-2 text-[10px] outline-none text-black focus:border-[#fbbf24]"
                                                >
                                                  <option value="">اختر اليوم</option>
                                                  {['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'].map(day => (
                                                    <option key={day} value={day}>{day}</option>
                                                  ))}
                                                </select>
                                              </td>
                                            );
                                          }

                                          const isEmpName = col.key === 'EmpName' || col.key === 'الاسم';

                                          return (
                                            <td key={`col-${idx}-${col.key}`} className="p-1">
                                              <input
                                                type={col.type}
                                                placeholder={col.key}
                                                value={item[col.key] || ""}
                                                onChange={(e) => onChangeVal(e.target.value)}
                                                readOnly={isEmpName}
                                                className={`w-full min-w-[120px] border border-[#fbbf24]/20 rounded py-1.5 px-2 text-[10px] outline-none focus:border-[#fbbf24] ${isEmpName ? "bg-gray-700/50 text-gray-400 cursor-not-allowed" : "bg-black/40 text-[#f8fafc]"}`}
                                              />
                                            </td>
                                          );
                                        })}
                                        <td className="p-1 w-8 text-center">
                                          <button
                                            onClick={() => {
                                              const newList = list.filter(
                                                (_, i) => i !== idx,
                                              );
                                              updateDynamicFieldValue(
                                                field,
                                                JSON.stringify(newList.map((rowItem, rowIdx) => ({ ...rowItem, n: rowIdx + 1 }))),
                                              );
                                            }}
                                            className="p-1.5 text-red-400 hover:bg-red-400/20 rounded inline-flex items-center justify-center"
                                          >
                                            <Trash2 className="w-4 h-4" />
                                          </button>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                                <button
                                  onClick={() => {
                                    const newItem: any = {};
                                    parsedCols.forEach(
                                      (c) => (newItem[c.key] = ""),
                                    );
                                    const newList = [...list, newItem];
                                    updateDynamicFieldValue(
                                      field,
                                      JSON.stringify(newList.map((rowItem, rowIdx) => ({ ...rowItem, n: rowIdx + 1 }))),
                                    );
                                  }}
                                  className="mt-2 text-[10px] text-[#fbbf24] bg-[#fbbf24]/10 hover:bg-[#fbbf24]/20 px-3 py-2 rounded w-full border border-[#fbbf24]/20 border-dashed transition-colors font-bold"
                                >
                                  + إضافة {field.label} جديد
                                </button>
                              </div>
                            );
                          })()}
                        </div>
                      ) : field.type === "signature" ? (
                        user?.signatureBase64 ? (
                          <div className="text-[10px] text-green-400 italic bg-green-400/10 p-2 rounded">
                            تم سحب التوقيع من ملفك الشخصي بنجاح.
                          </div>
                        ) : (
                          <div className="text-[10px] text-red-400 italic bg-red-400/10 p-2 rounded">
                            يرجى التأكد من رفع صورة التوقيع في ملفك الشخصي ليتم
                            سحبها تلقائياً، الإدخال اليدوي غير مدعوم هنا.
                          </div>
                        )
                      ) : field.isLegacyTextarea ? (
                        <textarea
                          value={dynamicFieldValues[field.id] || ""}
                          onChange={(e) => {
                            updateDynamicFieldValue(field, e.target.value);
                          }}
                          rows={2}
                          className="w-full bg-black/40 border border-[#fbbf24]/20 rounded-lg py-2.5 px-3 text-[11px] outline-none focus:border-[#fbbf24] text-[#f8fafc]"
                          placeholder={`اكتب ${field.label} هنا...`}
                        />
                      ) : (
                        <input
                          type={field.type === "number" ? "number" : "text"}
                          value={dynamicFieldValues[field.id] || ""}
                          onChange={async (e) => {
                            const val = e.target.value;
                            updateDynamicFieldValue(field, val);
                            
                            if (field.id === 'EmpID' || field.id === 'رقم_التوظيف' || field.id === 'رقم التوظيف') {
                              const searchVal = String(val).trim();
                              if (!searchVal || searchVal.length < 2) return;
                              
                              let matchedEmployee = employees?.find((emp: any) => 
                                String(emp.EmpID).trim() === searchVal || 
                                String(emp.id).trim() === searchVal ||
                                String(emp.employee_id).trim() === searchVal
                              );

                              if (!matchedEmployee) {
                                try {
                                  // Try direct document ID lookup first
                                  const empDoc = await getDoc(doc(db, "employees", searchVal));
                                  if (empDoc.exists()) {
                                    matchedEmployee = { id: empDoc.id, ...empDoc.data() };
                                  } else {
                                    // Fallback to query
                                    const q = query(collection(db, "employees"), where("EmpID", "==", searchVal), limit(1));
                                    const qSnap = await getDocs(q);
                                    if (!qSnap.empty) {
                                      matchedEmployee = { id: qSnap.docs[0].id, ...qSnap.docs[0].data() };
                                    }
                                  }
                                } catch (err) {
                                  console.error("[VLOOKUP] Async fetch failed:", err);
                                }
                              }
                              
                              setDynamicFieldValues((prev) => {
                                // check if the input is still what we searched for
                                if (prev[field.id] !== val) return prev;

                                const nextVals = { ...prev };
                                // Find name and title fields
                                const nameField = dynamicFields.find(f => f.id === 'EmpName' || f.id === 'الاسم' || f.id === 'الاسم الرباعي');
                                const titleField = dynamicFields.find(f => f.id === 'EmpJobTitle' || f.id === 'المسمى الوظيفي' || f.id === 'الوظيفة');
                                const sectionField = dynamicFields.find(f => f.id === 'EmpSection' || f.id === 'القسم');
                                
                                if (matchedEmployee) {
                                  if (nameField) nextVals[nameField.id] = matchedEmployee.EmpName || matchedEmployee.name || '';
                                  if (titleField) nextVals[titleField.id] = matchedEmployee.EmpJobTitle || matchedEmployee.JobTitle || '';
                                  if (sectionField) nextVals[sectionField.id] = matchedEmployee.EmpSection || matchedEmployee.Section || '';
                                } else {
                                  if (nameField) nextVals[nameField.id] = '';
                                  if (titleField) nextVals[titleField.id] = '';
                                  if (sectionField) nextVals[sectionField.id] = '';
                                }
                                return nextVals;
                              });
                            }
                          }}
                          className="w-full bg-black/40 border border-[#fbbf24]/20 rounded-lg py-2.5 px-3 text-[11px] outline-none focus:border-[#fbbf24] text-[#f8fafc]"
                          placeholder={`أدخل ${field.label} هنا...`}
                        />
                      )}
                      {field.type !== "signature" && (
                        <label className="flex items-center gap-1.5 cursor-pointer pt-1 opacity-70 hover:opacity-100 transition-opacity w-max">
                          <input
                            type="checkbox"
                            className="w-3 h-3 accent-[#fbbf24] rounded-sm"
                            checked={pinnedFields.includes(field.id)}
                            onChange={(e) => {
                               handlePinToggle(field.id, e.target.checked);
                            }}
                          />
                          <span className="text-[9px] text-[#cbd5e1]">
                            📌 حفظ هذا الإدخال للنماذج القادمة
                          </span>
                        </label>
                      )}
                    </div>
                  );
                  })}
                  <label className="flex items-center gap-2 mt-4 p-3 bg-[#fbbf24]/10 border border-[#fbbf24]/20 rounded-lg cursor-pointer transition-opacity hover:opacity-80">
                    <input
                      type="checkbox"
                      className="w-4 h-4 accent-[#fbbf24] rounded-sm cursor-pointer"
                      checked={saveToProfile}
                      onChange={(e) => setSaveToProfile(e.target.checked)}
                    />
                    <span className="text-[11px] text-[#fbbf24] font-medium">
                      حفظ هذه الإدخالات في ملف الموظف لاستخدامها مستقبلاً
                    </span>
                  </label>
                </div>
              );
            })()}
          </div>

          {true && (
            <div className="space-y-4">
              <div className="space-y-2">
                {(!isFillerOnly || user?.role !== "موظف") && (
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-[10px] font-bold text-[#94a3b8] uppercase tracking-widest block pr-1">
                      2. اختيار الموظف {totalSectionEmployees !== null ? `(إجمالي السجلات: ${totalSectionEmployees} | المعروض: ${employees.length})` : 'جاري الحساب...'}
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer transition-all hover:opacity-80">
                      <span className="text-[10px] text-[#fbbf24] font-bold">
                        إصدار متعدد الموظفين (Bulk)
                      </span>
                      <input
                        type="checkbox"
                        className="w-3.5 h-3.5 accent-[#fbbf24]"
                        checked={isBulkMode}
                        onChange={(e) => {
                          setIsBulkMode(e.target.checked);
                          setSelectedEmpIds([]);
                        }}
                      />
                    </label>
                  </div>
                )}
                <div className="relative">
                  <div className="flex gap-2 mb-4 items-center bg-gray-50 p-3 rounded-lg border">
                    <input
                      type="text"
                      className="border border-gray-300 p-2 text-black rounded-md w-full focus:ring-2 focus:ring-blue-500"
                      placeholder="بحث برقم المستخدم أو الاسم..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          console.log("Enter key pressed, triggering search for:", searchTerm);
                          executeDBSearch(searchTerm);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="bg-blue-600 text-white px-6 py-2 rounded-md hover:bg-blue-700 transition-colors shadow-sm font-bold"
                      onClick={(e) => {
                        e.preventDefault();
                        console.log("Search button clicked, triggering search for:", searchTerm);
                        executeDBSearch(searchTerm);
                      }}
                    >
                      بحث 🔍
                    </button>
                  </div>
                  {isBulkMode && selectedEmpIds.length > 0 && (
                  <div className="bg-[#0f172a] border-x border-white/10 p-2 flex gap-2 flex-wrap">
                      {selectedEmpIds.map((id, idx) => {
                        const emp = employees.find((e) => e.EmpID === id);
                        return emp ? (
                          <span
                            key={`${id}-${idx}`}
                            className="bg-[#fbbf24]/10 text-[#fbbf24] border border-[#fbbf24]/30 text-[10px] px-2 py-1 rounded-md flex items-center gap-1"
                          >
                            {emp.EmpName}
                            <button
                              onClick={() =>
                                setSelectedEmpIds(
                                  selectedEmpIds.filter((x) => x !== id),
                                )
                              }
                              className="text-[#fbbf24] hover:text-white"
                            >
                              &times;
                            </button>
                          </span>
                        ) : null;
                      })}
                    </div>
                  )}

                  {/* Scrollable list for results */}
                  <div className="bg-[#0f172a] border-x border-b border-white/10 rounded-b-xl max-h-[220px] overflow-y-auto custom-scrollbar shadow-2xl">
                    {employees.length === 0 ? (
                      <div className="p-4 text-center text-[#94a3b8] text-[10px] italic">
                        لا توجد نتائج مطابقة
                      </div>
                    ) : (
                      employees.map((emp, idx) => {
                        const isSelected = isBulkMode
                          ? safeIncludes(selectedEmpIds, emp.EmpID)
                          : selectedEmpId === emp.EmpID;
                        return (
                          <button
                            key={`${emp.EmpID}-${emp.id || idx}`}
                            onClick={() => {
                              if (isBulkMode) {
                                if (safeIncludes(selectedEmpIds, emp.EmpID)) {
                                  setSelectedEmpIds(
                                    selectedEmpIds.filter(
                                      (id) => id !== emp.EmpID,
                                    ),
                                  );
                                } else {
                                  setSelectedEmpIds([
                                    ...selectedEmpIds,
                                    emp.EmpID,
                                  ]);
                                }
                              } else {
                                setSelectedEmpId(emp.EmpID);
                                setSearchTerm(emp.EmpName);
                                // Synchronous wipe of fields on employee switch to prevent leaks
                                setDynamicFieldValues({});
                              }
                            }}
                            className={`w-full text-right p-3 hover:bg-[#38bdf8]/10 transition-all border-b border-white/5 last:border-0 flex items-center justify-between group ${isSelected ? "bg-[#38bdf8]/20 border-[#38bdf8]/30" : ""}`}
                          >
                            <div className="flex flex-col">
                              <span
                                className={`text-xs font-bold transition-colors ${isSelected ? "text-[#38bdf8]" : "text-[#f8fafc] group-hover:text-[#38bdf8]"}`}
                              >
                                {emp.EmpName}
                              </span>
                              <span className="text-[10px] text-[#94a3b8] font-mono">
                                {emp.EmpID} | {emp.EmpDept}
                              </span>
                            </div>
                            {isSelected && (
                              <CheckCircle2 className="w-4 h-4 text-[#38bdf8]" />
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              {true && (
                <div className="grid grid-cols-2 gap-4">
                  <button
                    onClick={() => setIsExportModalOpen(true)}
                    disabled={
                      (!isExceptionTemplate && (!isBulkMode && !selectedEmpId)) ||
                      (!isExceptionTemplate && (isBulkMode && selectedEmpIds.length === 0)) ||
                      !selectedTemplateId ||
                      isGenerating
                    }
                    className={`w-full py-4 rounded-xl font-black text-xs flex items-center justify-center gap-3 transition-all shadow-lg ${
                      (!isExceptionTemplate && (!isBulkMode && !selectedEmpId)) ||
                      (!isExceptionTemplate && (isBulkMode && selectedEmpIds.length === 0)) ||
                      !selectedTemplateId ||
                      isGenerating
                        ? "bg-white/5 text-[#94a3b8] cursor-not-allowed border border-white/5"
                        : "bg-[#38bdf8] text-[#0f172a] hover:scale-[1.02] active:scale-[0.98] shadow-[#38bdf8]/20 border border-[#38bdf8]/50"
                    }`}
                  >
                    <Download
                      className={
                        isGenerating ? "animate-bounce w-4 h-4" : "w-4 h-4"
                      }
                    />
                    {isGenerating
                      ? "جاري توليد المستند..."
                      : "توليد المستند وتحميله"}
                  </button>
                  <div className="flex flex-col gap-2 border-t border-white/5 pt-4 mt-2">
                    <label className="text-xs font-bold text-[#f8fafc] text-center mb-1">
                      توجيه طلب المصادقة (إلكتروني تلقائي)
                    </label>
                    <div className="flex flex-wrap gap-2 justify-center mb-2">
                      <button
                        onClick={() => sendDynamicRoutedRequest("admin")}
                        disabled={
                          isGenerating ||
                          (!isExceptionTemplate && (!isBulkMode && !selectedEmpId)) ||
                          (!isExceptionTemplate && (isBulkMode && selectedEmpIds.length === 0)) ||
                          !selectedTemplateId
                        }
                        className="bg-[#38bdf8]/10 text-[#38bdf8] hover:bg-[#38bdf8]/20 border border-[#38bdf8]/20 px-4 py-2 rounded-xl text-[10px] font-bold transition-all flex items-center gap-1 flex-1 justify-center whitespace-nowrap"
                      >
                        <Send className="w-3 h-3" />
                        لموظف الوحدة الإدارية
                      </button>
                      <button
                        onClick={() => sendDynamicRoutedRequest("supervisor")}
                        disabled={
                          isGenerating ||
                          (!isExceptionTemplate && (!isBulkMode && !selectedEmpId)) ||
                          (!isExceptionTemplate && (isBulkMode && selectedEmpIds.length === 0)) ||
                          !selectedTemplateId
                        }
                        className="bg-[#fbbf24]/10 text-[#fbbf24] hover:bg-[#fbbf24]/20 border border-[#fbbf24]/20 px-4 py-2 rounded-xl text-[10px] font-bold transition-all flex items-center gap-1 flex-1 justify-center whitespace-nowrap"
                      >
                        <Send className="w-3 h-3" />
                        لمراقب القسم
                      </button>
                      <button
                        onClick={() => sendDynamicRoutedRequest("manager")}
                        disabled={
                          isGenerating ||
                          (!isExceptionTemplate && (!isBulkMode && !selectedEmpId)) ||
                          (!isExceptionTemplate && (isBulkMode && selectedEmpIds.length === 0)) ||
                          !selectedTemplateId
                        }
                        className="bg-purple-500/10 text-purple-400 hover:bg-purple-500/20 border border-purple-500/20 px-4 py-2 rounded-xl text-[10px] font-bold transition-all flex items-center gap-1 flex-1 justify-center whitespace-nowrap"
                      >
                        <Send className="w-3 h-3" />
                        لمدير التصنيع
                      </button>
                    </div>

                    {user?.role !== "موظف" && (
                      <div className="flex flex-col gap-2 mt-2">
                        <label className="text-[10px] text-[#94a3b8] text-center">
                          أو التوجيه يدوياً (أدخل الرقم الوظيفي للمراقب/مدير):
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={targetManagerId}
                            onChange={(e) => setTargetManagerId(e.target.value)}
                            placeholder="أرسل للرقم 5564 للمدير"
                            className="bg-black/50 border border-white/20 rounded-xl px-4 py-2 text-[#f8fafc] text-xs focus:border-[#fbbf24] focus:outline-none transition-colors w-full"
                            dir="rtl"
                          />
                          <button
                            onClick={() => sendDynamicRoutedRequest("manual")}
                            disabled={
                              isGenerating ||
                              !targetManagerId ||
                              (!isExceptionTemplate && (!isBulkMode && !selectedEmpId)) ||
                              (!isExceptionTemplate && (isBulkMode && selectedEmpIds.length === 0)) ||
                              !selectedTemplateId
                            }
                            className={`px-4 py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all ${
                              isGenerating || !targetManagerId
                                ? "bg-white/5 text-[#94a3b8] cursor-not-allowed border border-white/5"
                                : "bg-[#fbbf24] text-[#0f172a] hover:bg-[#fbbf24]/90 border border-[#fbbf24]/50"
                            }`}
                          >
                            <Send
                              className={
                                isGenerating
                                  ? "animate-bounce w-3 h-3"
                                  : "w-3 h-3"
                              }
                            />
                            إرسال
                          </button>
                        </div>
                      </div>
                    )}

                    {selectedTemplateId &&
                      selectedEmpId && (
                        <button
                          onClick={saveDraft}
                          disabled={isDrafting}
                          className="w-full py-2 bg-blue-600/20 text-blue-400 border border-blue-600/30 hover:bg-blue-600 hover:text-white font-bold rounded-xl text-xs transition-all flex items-center justify-center gap-2 mt-2 disabled:opacity-50"
                        >
                          <Save className="w-4 h-4" />
                          {isDrafting
                            ? "جاري الحفظ..."
                            : "حفظ كمسودة (بدون إرسال)"}
                        </button>
                      )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {status && (
        <div
          className={`fixed top-8 mt-4 left-1/2 w-full max-w-md -translate-x-1/2 z-[100] shadow-2xl flex items-center gap-3 p-4 rounded-xl text-sm font-bold transition-all animate-in slide-in-from-top-5 duration-300 border-2 backdrop-blur-md ${
            status.type === "success"
              ? "bg-[#22c55e]/90 text-white border-[#22c55e]"
              : "bg-red-500/90 text-white border-red-500"
          }`}
        >
          {status.type === "success" ? (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 shrink-0" />
          )}
          <span className="whitespace-pre-wrap">{status.msg}</span>
        </div>
      )}

      {/* Info Card */}
      <div className="bento-card bg-white/5 border-white/10 mt-6 box-border max-w-full">
        <div className="flex gap-4 items-start w-full">
          <AlertCircle className="w-5 h-5 text-[#38bdf8] shrink-0 mt-0.5" />
          <div className="w-full">
            <h4 className="text-sm font-bold text-[#f8fafc] mb-1 italic tracking-tight">
              إرشادات المحرك الديناميكي
            </h4>
            <ul className="text-[11px] text-[#94a3b8] space-y-2 list-disc pr-4 leading-relaxed max-w-full break-words">
              <li>
                أي عمود جديد تضيفه في ملف الإكسل سيصبح متاحاً فوراً للاستخدام
                كنظام علامات مرجعية.
              </li>
              <li>
                في ملف الوورد، استخدم **الإشارات المرجعية (Bookmarks)** لربط
                البيانات الثابتة. حدد النص {"->"} إدراج {"->"} إشارة مرجعية
                (Bookmark).
              </li>
              <li>
                يجب أن يتطابق اسم الإشارة المرجعية تماماً مع الحقل الهدف، المحرك
                يدعم موازنة الحروف (Case Insensitivity).
              </li>
              <li>
                في حال استخدام{" "}
                <span className="text-[#fbbf24] font-bold">
                  "القائمة التفاعلية غير المحدودة (Array Fields)"
                </span>{" "}
                كمصدر مانيوال، يجب استخدام نظام الأقواس الديناميكية{" "}
                {"{#fieldName}"} لفتح اللوب و {"{/fieldName}"} لإغلاقه وبداخلهما
                أسماء الأعمدة مثل {"{Name}"}.
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* Export Format Selector Modal */}
      <ExportFormatModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        onConfirm={generateDoc}
        templateName={
          templates.find((t) => t.id === selectedTemplateId)?.name || ""
        }
        isProcessing={isGenerating}
      />

      {/* Template Schema Builder Modal */}
      {configuringTemplate && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex justify-center items-center p-4">
          <div
            className="bg-[#0f172a] w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-3xl border border-[#fbbf24]/30 shadow-2xl p-6 custom-scrollbar font-sans"
            dir="rtl"
          >
            <div className="flex justify-between items-center mb-6 pb-4 border-b border-white/10">
              <h2 className="text-xl font-bold text-[#f8fafc] flex items-center gap-2">
                <Settings2 className="w-6 h-6 text-[#fbbf24]" /> خريطة الحقول
                الديناميكية (Mapping)
                <span className="text-xs bg-white/10 px-2 py-1 rounded text-[#94a3b8] font-mono">
                  {configuringTemplate.name}
                </span>
              </h2>
              <button
                onClick={() => setConfiguringTemplate(null)}
                className="text-[#94a3b8] hover:text-white transition-colors"
              >
                إغلاق
              </button>
            </div>

            <p className="text-[11px] text-[#94a3b8] leading-relaxed mb-6">
              يُمكنك هنا تحويل قالب الوورد أو الإكسل إلى "نموذج تعبئة إلكتروني
              متكامل". حدد مسار البيانات (Target) سواء كانت (Bookmark) في الوورد
              أو (اسم خلية مثل A10) في الإكسل، ثم حدد هل تُريد أن يتم تعبئتها
              أوتوماتيكياً من قاعدة البيانات (DB) أو من خلال حقول يُدخلها
              المستخدم يدوياً.
            </p>

            <div className="mb-6 space-y-3">
              <div className="bg-black/20 p-4 rounded-xl border border-white/5 flex flex-col gap-2">
                <p className="text-xs font-bold text-white">
                  آلية ربط البيانات (Mapping Engine)
                </p>
                <select
                  value={configuringTemplate.mappingEngine || 'bookmarks'}
                  onChange={(e) =>
                    setConfiguringTemplate((prev) =>
                      prev
                        ? {
                            ...prev,
                            mappingEngine: e.target.value as 'bookmarks' | 'tags',
                          }
                        : null,
                    )
                  }
                  className="bg-black/40 border border-white/10 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-[#fbbf24] transition-colors"
                >
                  <option value="bookmarks">الإشارات المرجعية - Bookmarks</option>
                  <option value="tags">نظام الأقواس - Tags {"{ }"}</option>
                </select>
                <p className="text-[10px] text-[#94a3b8]">
                  استخدم Bookmarks للنماذج البسيطة، واستخدم Tags للقوالب المعقدة أو التي تحتوي على جداول (Arrays).
                </p>
              </div>

              <div className="bg-black/20 p-4 rounded-xl border border-white/5 flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-white">
                    إتاحة للموظفين (Self-Service)
                  </p>
                  <p className="text-[10px] text-[#94a3b8]">
                    تفعيل ظهور هذا النموذج في الواجهة الرئيسية للموظفين.
                  </p>
                </div>
                <button
                  onClick={() =>
                    setConfiguringTemplate((prev) =>
                      prev
                        ? {
                            ...prev,
                            allowSelfService: !prev.allowSelfService,
                          }
                        : null,
                    )
                  }
                  className={`w-12 h-6 rounded-full p-1 transition-all relative flex items-center shrink-0 ${configuringTemplate.allowSelfService ? "bg-green-500 justify-end" : "bg-slate-700 justify-start"}`}
                >
                  <div className="w-4 h-4 bg-white rounded-full shadow-md" />
                </button>
              </div>

              {user?.role === "Super Admin" && (
                <div className="bg-indigo-950/20 p-4 rounded-xl border border-indigo-500/20 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-indigo-300">
                        التمكين الشامل (Master Visibility)
                      </p>
                      <p className="text-[10px] text-indigo-200/60">
                        تعطيل هذا الزر سيخفي القالب بالكامل من جميع أرجاء النظام
                        لأي دور.
                      </p>
                    </div>
                    <button
                      onClick={() =>
                        setConfiguringTemplate((prev) =>
                          prev
                            ? {
                                ...prev,
                                masterVisibility:
                                  prev.masterVisibility !== false
                                    ? false
                                    : true,
                              }
                            : null,
                        )
                      }
                      className={`w-12 h-6 rounded-full p-1 transition-all relative flex items-center shrink-0 ${configuringTemplate.masterVisibility !== false ? "bg-indigo-500 justify-end" : "bg-slate-700 justify-start"}`}
                    >
                      <div className="w-4 h-4 bg-white rounded-full shadow-md" />
                    </button>
                  </div>

                  {configuringTemplate.masterVisibility !== false && (
                    <div className="pt-3 border-t border-indigo-500/10">
                      <p className="text-xs font-bold text-indigo-300 mb-2">
                        الأدوار المسموح لها باستخراج القالب (تحديد صلاحيات
                        الظهور)
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {[
                          "Super Admin",
                          "System Admin",
                          "مدير تصنيع",
                          "مراقب قسم",
                          "موظف وحدة إدارية",
                        ].map((role) => {
                          const active =
                            safeIncludes(configuringTemplate.visibleToRoles, role) || !configuringTemplate.visibleToRoles;
                          return (
                            <button
                              key={role}
                              onClick={() => {
                                let current =
                                  configuringTemplate.visibleToRoles || [
                                    "Super Admin",
                                    "System Admin",
                                    "مدير تصنيع",
                                    "مراقب قسم",
                                    "موظف وحدة إدارية",
                                  ];
                                if (active)
                                  current = current.filter((r) => r !== role);
                                else current = [...current, role];
                                setConfiguringTemplate((prev) =>
                                  prev
                                    ? { ...prev, visibleToRoles: current }
                                    : null,
                                );
                              }}
                              className={`text-[10px] px-3 py-1.5 rounded-full transition-all border ${active ? "bg-indigo-600 border-indigo-400 text-white shadow-lg" : "bg-black/40 border-indigo-500/20 text-indigo-300/50 hover:bg-black/60"}`}
                            >
                              {role}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-4 mb-8">
              {schemaFields.length === 0 ? (
                <div className="p-8 text-center border-2 border-dashed border-white/5 rounded-2xl text-[#94a3b8] text-xs">
                  لم تقم بتعريف أي حقول ديناميكية لهذا النموذج.
                </div>
              ) : (
                schemaFields.map((field, idx) => (
                  <div
                    key={field.id ? `${field.id}-${idx}` : `schema-${idx}`}
                    className="bg-black/30 border border-white/10 rounded-2xl p-4 relative group"
                  >
                    <div className="absolute top-4 left-4">
                      <button
                        onClick={() =>
                          setSchemaFields(
                            schemaFields.filter((f) => f.id !== field.id),
                          )
                        }
                        className="flex items-center gap-1 p-1.5 bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white rounded-lg transition-colors text-[10px] font-bold"
                      >
                        <Trash2 className="w-4 h-4" /> [حذف]
                      </button>
                    </div>

                    <div className="absolute top-4 right-4 flex gap-2">
                      {idx > 0 && (
                        <button
                          onClick={() => moveField(idx, "up")}
                          className="flex items-center gap-1 px-2 py-1.5 text-[10px] font-bold bg-white/5 hover:bg-white/10 text-[#f8fafc] rounded-lg transition-colors"
                        >
                          [↑ للأعلى]
                        </button>
                      )}
                      {idx < schemaFields.length - 1 && (
                        <button
                          onClick={() => moveField(idx, "down")}
                          className="flex items-center gap-1 px-2 py-1.5 text-[10px] font-bold bg-white/5 hover:bg-white/10 text-[#f8fafc] rounded-lg transition-colors"
                        >
                          [↓ للأسفل]
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-10">
                      {field.manualType !== "header" && (
                        <div className="space-y-1">
                          <label className="text-[10px] text-[#94a3b8]">
                            المسار الهدف (Cell/Bookmark)*
                          </label>
                          <input
                            type="text"
                            value={field.targetRef}
                            onChange={(e) => {
                              const newArr = [...schemaFields];
                              newArr[idx].targetRef = e.target.value;
                              setSchemaFields(newArr);
                            }}
                            className="w-full bg-[#0f172a] border border-white/10 rounded-lg p-2 text-xs text-white"
                            placeholder="e.g. cancelingreason ORA5"
                          />
                        </div>
                      )}

                      {field.manualType !== "header" && (
                        <div className="space-y-1">
                          <label className="text-[10px] text-[#94a3b8]">
                            المصدر (Source)
                          </label>
                          <select
                            value={field.sourceType}
                            onChange={(e) => {
                              const newArr = [...schemaFields];
                              newArr[idx].sourceType = e.target.value as any;
                              setSchemaFields(newArr);
                            }}
                            className="w-full bg-[#0f172a] border border-white/10 rounded-lg p-2 text-xs text-white"
                          >
                            <option value="db">
                              قاعدة البيانات (Auto-Inject)
                            </option>
                            <option value="manual">
                              إدخال يدوي بواسطة المستخدم
                            </option>
                            <option value="system_date">
                              تاريخ النظام الحالي
                            </option>
                          </select>
                        </div>
                      )}

                      {field.sourceType === "db" && field.manualType !== "header" && (
                        <div className="space-y-1 md:col-span-2">
                          <label className="text-[10px] text-[#94a3b8]">
                            حقل قاعدة البيانات
                          </label>
                          <select
                            value={field.dbKey || ""}
                            onChange={(e) => {
                              const newArr = [...schemaFields];
                              newArr[idx].dbKey = e.target.value;
                              setSchemaFields(newArr);
                            }}
                            className="w-full bg-[#0f172a] border border-[#38bdf8]/30 rounded-lg p-2 text-xs text-[#38bdf8]"
                          >
                            {dynamicDbOptions.map(opt => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                        </div>
                      )}

                      {field.sourceType === "manual" && (
                        <>
                          <div className="space-y-1">
                            <label className="text-[10px] text-[#94a3b8]">
                              اسم الحقل الذي سيظهر للمستخدم
                            </label>
                            <input
                              type="text"
                              value={field.label || ""}
                              onChange={(e) => {
                                const newArr = [...schemaFields];
                                newArr[idx].label = e.target.value;
                                setSchemaFields(newArr);
                              }}
                              className="w-full bg-[#0f172a] border border-[#fbbf24]/30 rounded-lg p-2 text-xs text-[#fbbf24]"
                              placeholder="e.g. تاريخ الرحلة"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] text-[#94a3b8]">
                              نوع البيانات
                            </label>
                            <select
                              value={field.manualType || "text"}
                              onChange={(e) => {
                                const newArr = [...schemaFields];
                                newArr[idx].manualType = e.target.value as any;
                                setSchemaFields(newArr);
                              }}
                              className="w-full bg-[#0f172a] border border-[#fbbf24]/30 rounded-lg p-2 text-xs text-[#fbbf24]"
                            >
                              <option value="text">نص (Text)</option>
                              <option value="number">رقم (Number)</option>
                              <option value="date">تاريخ التقويم (Date)</option>
                              <option value="select">
                                قائمة منسدلة (Dropdown)
                              </option>
                              <option value="checkbox_group">
                                اختيار من متعدد (Checkboxes)
                              </option>
                              <option value="checkbox">
                                خانة اختيار مفردة (Checkbox - للظهور الشرطي)
                              </option>
                              <option value="signature">
                                توقيع (Signature Base-64 Upload)
                              </option>
                              <option value="arrayField">
                                قائمة تفاعلية غير محدودة (Array Field - إضافة
                                مرافقين)
                              </option>
                              <option value="header">عنوان توضيحي / فاصل (Section Header)</option>
                            </select>
                          </div>

                          {(field.manualType === "select" ||
                            field.manualType === "checkbox_group" ||
                            field.manualType === "arrayField") && (
                            <div className="space-y-1 md:col-span-4 mt-2 border-t border-white/5 pt-2">
                              <label className="text-[10px] text-[#94a3b8]">
                                {field.manualType === "arrayField"
                                  ? "أعمدة القائمة (مفصولة بفاصلة) مثل: EmpID, date:date, from:time"
                                  : "الخيارات (مفصولة بفاصلة)"}
                              </label>
                              <input
                                type="text"
                                value={field.options || ""}
                                onChange={(e) => {
                                  const newArr = [...schemaFields];
                                  newArr[idx].options = e.target.value;
                                  setSchemaFields(newArr);
                                }}
                                className="w-full bg-[#0f172a] border border-white/10 rounded-lg p-2 text-xs text-white"
                                placeholder={
                                  field.manualType === "arrayField"
                                    ? "EmpID, Name, start:time, reason:text"
                                    : "خيار 1, خيار 2, خيار 3..."
                                }
                              />
                            </div>
                          )}

                          <div className="space-y-1 md:col-span-2 mt-2 bg-black/50 p-2 rounded-lg border border-indigo-500/20">
                            <label className="text-[10px] text-indigo-300">
                              يظهر فقط إذا كان الحقل (Dependency)
                            </label>
                            <select
                              value={field.dependsOnFieldId || ""}
                              onChange={(e) => {
                                const newArr = [...schemaFields];
                                newArr[idx].dependsOnFieldId = e.target.value;
                                setSchemaFields(newArr);
                              }}
                              className="w-full bg-[#0f172a] border border-white/10 rounded-lg p-1.5 text-xs text-white"
                            >
                              <option value="">-- يظهر دائماً --</option>
                              {schemaFields
                                .filter(
                                  (f) =>
                                    f.id !== field.id &&
                                    f.sourceType === "manual",
                                )
                                .map((f) => (
                                  <option key={f.id} value={f.id}>
                                    {f.label} ({f.targetRef})
                                  </option>
                                ))}
                            </select>
                          </div>

                          {field.dependsOnFieldId && (
                            <div className="space-y-1 md:col-span-2 mt-2 bg-black/50 p-2 rounded-lg border border-indigo-500/20">
                              <label className="text-[10px] text-indigo-300">
                                يساوي القيمة (Value)
                              </label>
                              <input
                                type="text"
                                value={field.showIfValue || ""}
                                onChange={(e) => {
                                  const newArr = [...schemaFields];
                                  newArr[idx].showIfValue = e.target.value;
                                  setSchemaFields(newArr);
                                }}
                                className="w-full bg-[#0f172a] border border-white/10 rounded-lg p-1.5 text-xs text-white"
                                placeholder="مثال: true (لخانة الاختيار) أو خيار من القائمة"
                              />
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex gap-4">
              <button
                onClick={() =>
                  setSchemaFields([
                    ...schemaFields,
                    {
                      id: crypto.randomUUID(),
                      sourceType: "db",
                      targetRef: "",
                      label: "حقل جديد",
                      manualType: "text",
                    },
                  ])
                }
                className="bg-white/5 border border-white/10 text-white font-bold py-3 px-6 rounded-xl flex items-center justify-center gap-2 hover:bg-white/10 flex-1 text-xs"
              >
                + إضافة حقل جديد للنموذج
              </button>

              <button
                onClick={saveTemplateSchema}
                className="bg-[#fbbf24] text-[#0f172a] font-black py-3 px-6 rounded-xl flex items-center justify-center gap-2 hover:opacity-90 flex-[2] text-xs shadow-xl shadow-[#fbbf24]/20"
              >
                <Save className="w-4 h-4" /> حفظ الخريطة الديناميكية للنموذج
              </button>
            </div>
          </div>
        </div>
      )}

      {deletingTemplate && (
        <ConfirmDialog
          message={`هل أنت متأكد من حذف القالب "${deletingTemplate.name}" نهائياً؟`}
          onConfirm={deleteTemplate}
          onCancel={() => setDeletingTemplate(null)}
          danger={true}
        />
      )}

      {overwriteConfirm && (
        <ConfirmDialog
          message={`يوجد قالب بنفس الاسم "${overwriteConfirm.file.name}" مسبقاً في النظام. هل تريد استبداله؟ علمًا بأن خريطة الحقول المحفوظة لن يتم مسحها وسيتم تطبيقها تلقائياً على الملف الجديد.`}
          onConfirm={() =>
            processFileUpload(overwriteConfirm.file, overwriteConfirm.type)
          }
          onCancel={() => {
            setOverwriteConfirm(null);
            if (
              document.getElementById(
                "template_upload_input",
              ) as HTMLInputElement
            ) {
              (
                document.getElementById(
                  "template_upload_input",
                ) as HTMLInputElement
              ).value = "";
            }
            if (
              document.getElementById(
                "engine_template_upload_input",
              ) as HTMLInputElement
            ) {
              (
                document.getElementById(
                  "engine_template_upload_input",
                ) as HTMLInputElement
              ).value = "";
            }
          }}
          danger={false}
        />
      )}

      {showDeleteDbConfirm && (
        <ConfirmDialog
          message="⚠️ تنبيه خطير: هل أنت متأكد من حذف قاعدة بيانات الموظفين بالكامل؟ لا يمكن التراجع عن هذا الإجراء وسيتم مسح كافة السجلات من النظام."
          onConfirm={deleteEmployeesDatabase}
          onCancel={() => setShowDeleteDbConfirm(false)}
          danger={true}
        />
      )}
    </div>
  );
}
