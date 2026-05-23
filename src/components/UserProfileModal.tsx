import React, { useState, useEffect } from 'react';
import { X, Save, UploadCloud, Trash2, CalendarClock, ChevronDown, Search, Mail } from 'lucide-react';
import { db } from '../lib/firebase';
import { doc, setDoc, collection, query, where, getDocs, updateDoc, deleteField, limit, getDoc } from 'firebase/firestore';
import { useAuthStore } from '../store/authStore';
import { Employee } from '../types';

export function UserProfileModal({ onClose, employees }: { onClose: () => void, employees: Employee[] }) {
  const { user, updateUser } = useAuthStore();
  const [signatureBase64, setSignatureBase64] = useState(user?.signatureBase64 || '');
  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber || '');
  const [officialEmail, setOfficialEmail] = useState(user?.officialEmail || '');
  
  // Delegation State
  const [delegatedToEmpId, setDelegatedToEmpId] = useState('');
  const [delegationExpiry, setDelegationExpiry] = useState('');
  const [isDelegationDropdownOpen, setIsDelegationDropdownOpen] = useState(false);
  const [delegationSearch, setDelegationSearch] = useState('');
  const [asyncSearchResults, setAsyncSearchResults] = useState<Employee[]>([]);
  const [cachedSelectedEmployees, setCachedSelectedEmployees] = useState<Employee[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    const searchVal = delegationSearch.trim();
    if (!searchVal || searchVal.length < 2) {
      setAsyncSearchResults([]);
      return;
    }

    const isNumber = /^\d+$/.test(searchVal);
    let isMounted = true;

    const fetchAsyncItem = async () => {
      setIsSearching(true);
      const newResults: Employee[] = [];
      try {
        if (isNumber) {
          const docSnap = await getDoc(doc(db, "employees", searchVal));
          if (docSnap.exists()) {
             const data = docSnap.data();
             newResults.push({ id: docSnap.id, EmpID: data.EmpID || docSnap.id, EmpName: data.EmpName || data.name || '', ...data } as unknown as Employee);
          } else {
             const q = query(collection(db, "employees"), where("EmpID", "==", searchVal), limit(2));
             const qSnap = await getDocs(q);
             qSnap.forEach(d => {
               const data = d.data();
               newResults.push({ id: d.id, EmpID: data.EmpID || d.id, EmpName: data.EmpName || data.name || '', ...data } as unknown as Employee)
             });
          }
        } else {
          // If text search, try prefix search on EmpName
          const qName = query(collection(db, "employees"), where("EmpName", ">=", searchVal), where("EmpName", "<=", searchVal + "\uf8ff"), limit(5));
          const snap = await getDocs(qName);
          snap.forEach(d => {
               const data = d.data();
               newResults.push({ id: d.id, EmpID: data.EmpID || d.id, EmpName: data.EmpName || data.name || '', ...data } as unknown as Employee)
          });
        }

        if (isMounted) {
          setAsyncSearchResults(newResults);
        }
      } catch (err) {
        console.error("Async delegation search error:", err);
      } finally {
        if (isMounted) setIsSearching(false);
      }
    };
    
    const timeout = setTimeout(fetchAsyncItem, 600); // debounce
    return () => { isMounted = false; clearTimeout(timeout); };
  }, [delegationSearch]);

  // Power Automate Webhook
  const [webhookUrl, setWebhookUrl] = useState(() => localStorage.getItem(`sirteflow_webhook_${user?.empId}`) || '');

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [activeDelegationTarget, setActiveDelegationTarget] = useState<any>(null);
  const [isFetchingDelegation, setIsFetchingDelegation] = useState(true);

  useEffect(() => {
    if (!user?.empId) {
      setIsFetchingDelegation(false);
      return;
    }
    const fetchDelegation = async () => {
      try {
        const q = query(
          collection(db, 'system_roles'),
          where('delegation.grantedByUid', '==', String(user.empId))
        );
        const snapshot = await getDocs(q);
        if (!snapshot.empty) {
          const docData = snapshot.docs[0].data();
          let targetUser = employees.find(e => String(e.EmpID) === String(snapshot.docs[0].id));
          
          if (!targetUser) {
            try {
              const empDoc = await getDoc(doc(db, "employees", String(snapshot.docs[0].id)));
              if (empDoc.exists()) {
                targetUser = { id: empDoc.id, ...empDoc.data() } as unknown as Employee;
              }
            } catch(e) {
              console.error("Failed to fetch target user for delegation", e);
            }
          }

          setActiveDelegationTarget({
            id: snapshot.docs[0].id,
            ...docData,
            EmpName: targetUser?.EmpName || targetUser?.name || 'موظف غير معروف'
          });
        }
      } catch (err) {
        console.error('Error fetching delegation:', err);
      } finally {
        setIsFetchingDelegation(false);
      }
    };
    fetchDelegation();
  }, [user?.empId, employees]);

  if (!user) return null;

  const roleStr = typeof user.role === 'string' ? user.role : String(user.role || '');
  const isManagerOrController = roleStr.indexOf('مدير') !== -1 || roleStr.indexOf('مراقب') !== -1;
  const isManager = roleStr.indexOf('مدير') !== -1;
  const userSection = user.section || user.department || '';

  const selectableEmployees = employees.filter(e => {
    if (String(e.EmpID) === String(user.empId)) return false;
    if (isManager) return true;
    return String(e.EmpSection) === String(userSection);
  });

  const combinedSelectable = [...selectableEmployees, ...asyncSearchResults, ...cachedSelectedEmployees].reduce((acc, curr) => {
    if (String(curr.EmpID) === String(user.empId)) return acc; // Prevent self delegation
    if (!acc.find(e => String(e.EmpID) === String(curr.EmpID))) {
      acc.push(curr);
    }
    return acc;
  }, [] as Employee[]);

  const filteredComb = combinedSelectable.filter(e => 
    (e.EmpName || '').toLowerCase().includes(delegationSearch.toLowerCase()) || 
    String(e.EmpID).includes(delegationSearch)
  );

  const handleRevokeDelegation = async () => {
    if (!activeDelegationTarget) return;
    setIsSaving(true);
    setError('');
    try {
      await updateDoc(doc(db, 'system_roles', String(activeDelegationTarget.id)), {
        delegation: deleteField()
      });
      setActiveDelegationTarget(null);
      setSuccess('تم إلغاء التفويض بنجاح.');
      setTimeout(() => setSuccess(''), 2000);
    } catch (err) {
      console.error('Error revoking delegation:', err);
      setError('حدث خطأ أثناء إلغاء التفويض.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSignatureUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.includes('image/png') && !file.type.includes('image/jpeg')) {
      setError('يرجى رفع صورة بصيغة PNG أو JPG.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (evt) => {
      const base64String = evt.target?.result as string;
      setSignatureBase64(base64String);
      setError('');
    };
    reader.readAsDataURL(file);
  };

  const handleDeleteSignature = async () => {
    setSignatureBase64('');
    setError('');
  };

  const handleSave = async () => {
    setIsSaving(true);
    setError('');
    setSuccess('');
    try {
      // 1. Update own profile
      const updatePromise = setDoc(doc(db, 'system_roles', String(user.empId)), {
        signatureBase64,
        phoneNumber,
        officialEmail: officialEmail.trim()
      }, { merge: true });
      
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => reject(new Error('TIMEOUT')), 8000);
      });

      await Promise.race([updatePromise, timeoutPromise]);

      // 2. Process Delegation if filled
      if (isManagerOrController && delegatedToEmpId && delegationExpiry) {
        const targetEmp = combinedSelectable.find(e => String(e.EmpID) === String(delegatedToEmpId));
        if (targetEmp) {
          const grantedRole = roleStr.indexOf('مدير') !== -1 ? 'مدير' : 'مراقب';
          
          const newDelegation = {
              grantedByUid: String(user.empId),
              grantedByName: String(user.empName),
              grantedRole: String(grantedRole),
              expiresAt: String(delegationExpiry)
          };

          await setDoc(doc(db, 'system_roles', String(targetEmp.EmpID)), {
            delegation: newDelegation
          }, { merge: true });

          setActiveDelegationTarget({
            id: String(targetEmp.EmpID),
             EmpName: targetEmp.EmpName || 'موظف غير معروف',
            delegation: newDelegation
          });
        }
      }

      // Update current user reactive state
      updateUser({ signatureBase64, phoneNumber, officialEmail: officialEmail.trim() });
      
      localStorage.setItem(`sirteflow_webhook_${user.empId}`, webhookUrl.trim());

      setSuccess('تم الحفظ بنجاح.');
      setTimeout(() => {
        onClose();
      }, 1500);
    } catch (err: any) {
      console.error(err);
      if (err.message === 'TIMEOUT' || (err instanceof Error && err.message.includes('offline'))) {
        setError('تأكد من اتصال الإنترنت ثم حاول مرة أخرى.');
      } else {
        setError('فشل في حفظ التغييرات. تأكد من اتصالك بالإنترنت وصلاحياتك.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-300" dir="rtl">
      <div className="bg-[#1e293b] w-full max-w-lg mx-4 rounded-2xl border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[85vh] animate-in zoom-in duration-300">
        <div className="px-6 py-4 border-b border-white/5 flex justify-between items-center bg-[#0f172a]/50 shrink-0">
          <h3 className="text-lg font-bold text-[#f8fafc]">الملف الشخصي والإعدادات</h3>
          <button onClick={onClose} className="p-2 hover:bg-white/5 rounded-full text-[#94a3b8] transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        
        <div className="p-6 space-y-6 text-right overflow-y-auto">
          <div>
             <h4 className="text-xs font-bold text-[#f8fafc] mb-1">الموظف</h4>
             <p className="text-[11px] text-[#94a3b8]">{user.empName}</p>
             <p className="text-[10px] text-[#94a3b8] font-mono mt-0.5">ID: {user.empId}</p>
          </div>

          <div className="border-t border-white/5 pt-4">
             <h4 className="text-xs font-bold text-[#f8fafc] mb-2">رقم الهاتف</h4>
             <input
               type="tel"
               value={phoneNumber}
               onChange={(e) => setPhoneNumber(e.target.value)}
               className="w-full bg-black/40 border border-[#fbbf24]/20 rounded-lg py-2.5 px-3 text-[11px] outline-none focus:border-[#fbbf24] text-[#f8fafc]"
               placeholder="أدخل رقم الهاتف..."
             />
          </div>

          <div className="border-t border-white/5 pt-4">
             <div className="flex items-center gap-2 mb-2 text-slate-300 font-bold">
               <Mail className="w-4 h-4 text-sky-400" />
               <h4 className="text-xs">البريد الإلكتروني الرسمي (Microsoft 365)</h4>
             </div>
             <p className="text-[10px] text-slate-400 mb-3 leading-relaxed">
               يُستخدم هذا البريد لإنشاء المسودات وإرسال المرفقات مباشرة عبر Power Automate.
             </p>
             <input 
               type="email" 
               value={officialEmail}
               onChange={(e) => setOfficialEmail(e.target.value)}
               placeholder="مثال: name@sirte.com"
               className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-[11px] text-white outline-none focus:border-sky-500 transition-colors placeholder:text-slate-600 font-mono text-left mb-4"
               dir="ltr"
             />

             <div className="flex items-center gap-2 mb-2 text-slate-300 font-bold">
               <UploadCloud className="w-4 h-4 text-green-400" />
               <h4 className="text-xs">رابط الإرسال السحابي (Power Automate Webhook)</h4>
             </div>
             <p className="text-[10px] text-slate-400 mb-3 leading-relaxed">
               أدخل الرابط (Flow HTTP URL) ليتم إرسال المستندات والمرفقات تلقائياً.
             </p>
             <input 
               type="url" 
               value={webhookUrl}
               onChange={(e) => setWebhookUrl(e.target.value)}
               placeholder="مثال: https://prod-xx.westeurope.logic.azure.com/..."
               className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-[11px] text-white outline-none focus:border-green-500 transition-colors placeholder:text-slate-600 font-mono text-left"
               dir="ltr"
             />
          </div>

          {isManagerOrController && (
            <div className="border-t border-white/5 pt-4">
               <div className="flex items-center gap-2 mb-2">
                 <CalendarClock className="w-4 h-4 text-[#38bdf8]" />
                 <h4 className="text-xs font-bold text-[#38bdf8] uppercase tracking-wide">تفويض الصلاحيات مؤقتاً</h4>
               </div>
               {isFetchingDelegation ? (
                 <div className="text-[10px] text-[#94a3b8] animate-pulse">جاري جلب بيانات التفويض...</div>
               ) : activeDelegationTarget ? (
                 <div className="bg-[#38bdf8]/10 border border-[#38bdf8]/30 rounded-xl p-4 mt-3">
                   <p className="text-[11px] text-[#f8fafc] font-bold mb-1">لديك تفويض فعّال مُنح للموظف:</p>
                   <p className="text-[10px] text-[#38bdf8] mb-2">{activeDelegationTarget.EmpName}</p>
                   <p className="text-[10px] text-[#94a3b8] mb-4">تاريخ الانتهاء: {activeDelegationTarget.delegation?.expiresAt}</p>
                   <button
                     onClick={handleRevokeDelegation}
                     disabled={isSaving}
                     className="w-full bg-red-500/20 hover:bg-red-500/30 text-red-400 font-bold py-2 px-4 rounded-lg text-[10px] transition-colors border border-red-500/30 disabled:opacity-50"
                   >
                     إلغاء التفويض الآن
                   </button>
                 </div>
               ) : (
                 <>
                   <p className="text-[10px] text-[#94a3b8] mb-3 leading-relaxed">
                     يمكنك تفويض صلاحياتك (الإطلاع والاعتماد) لموظف آخر في نفس القسم لفترة محددة. التوقيع على النماذج سيشير إلى أنه تم نيابة عنك.
                   </p>
                   
                   <div className="space-y-3">
                 <div>
                   <label className="text-[10px] text-[#94a3b8] block mb-1">اختر الموظف {isManager ? '(جميع الأقسام)' : `(القسم: ${userSection})`}</label>
                   
                   <div className="relative">
                     <div 
                       className="w-full bg-black/40 border border-[#38bdf8]/20 rounded-lg py-2 px-3 text-[11px] outline-none hover:border-[#38bdf8] text-[#f8fafc] cursor-pointer flex justify-between items-center transition-colors"
                       onClick={() => setIsDelegationDropdownOpen(!isDelegationDropdownOpen)}
                     >
                       <span className="truncate ml-2">
                         {delegatedToEmpId 
                           ? (() => {
                               const emp = combinedSelectable.find(e => String(e.EmpID) === String(delegatedToEmpId));
                               return emp ? `${emp.EmpName} (${emp.EmpID})` : 'موظف غير معروف';
                             })()
                           : '-- اختر موظف --'
                         }
                       </span>
                       <ChevronDown className={`w-3 h-3 text-[#94a3b8] transition-transform ${isDelegationDropdownOpen ? 'rotate-180' : ''}`} />
                     </div>
                     
                     {isDelegationDropdownOpen && (
                       <div className="absolute z-50 w-full mt-1 bg-[#1e293b] border border-white/10 rounded-lg shadow-xl max-h-48 flex flex-col overflow-hidden">
                         <div className="p-2 border-b border-white/5 sticky top-0 bg-[#0f172a]">
                            <div className="relative">
                              <Search className="w-3 h-3 absolute right-2 top-1/2 -translate-y-1/2 text-[#94a3b8]" />
                              <input 
                                type="text" 
                                className="w-full bg-black/40 border border-white/10 rounded py-1.5 pr-7 pl-2 text-[10px] text-white outline-none focus:border-[#38bdf8] transition-colors"
                                placeholder="بحث بالاسم أو الرقم..."
                                value={delegationSearch}
                                onChange={(e) => setDelegationSearch(e.target.value)}
                                autoFocus
                              />
                            </div>
                         </div>
                         <div className="overflow-y-auto p-1 text-right">
                            <div 
                              className="px-2 py-2 text-[10px] text-red-400 hover:bg-white/5 cursor-pointer rounded flex items-center gap-1"
                              onClick={() => { setDelegatedToEmpId(''); setIsDelegationDropdownOpen(false); }}
                            >
                               <X className="w-3 h-3" /> إلغاء الاختيار
                            </div>
                            {filteredComb
                              .map((emp, index) => (
                                <div 
                                  key={`delegate-${emp.EmpID || emp.id || index}`}
                                  className={`px-2 py-2 text-[10px] cursor-pointer rounded transition-colors ${String(emp.EmpID) === String(delegatedToEmpId) ? 'bg-[#38bdf8]/10 text-[#38bdf8]' : 'text-[#f8fafc] hover:bg-white/5'}`}
                                  onClick={() => { 
                                    setDelegatedToEmpId(emp.EmpID); 
                                    setCachedSelectedEmployees(prev => {
                                      if (!prev.find(e => String(e.EmpID) === String(emp.EmpID))) {
                                        return [...prev, emp];
                                      }
                                      return prev;
                                    });
                                    setIsDelegationDropdownOpen(false); 
                                    setDelegationSearch(''); 
                                  }}
                                >
                                  {emp.EmpName} <span className="text-[#94a3b8]">({emp.EmpID})</span>
                                  {isManager && <div className="text-[9px] text-[#94a3b8] mt-0.5">{emp.EmpSection}</div>}
                                </div>
                              ))
                            }
                            {filteredComb.length === 0 && !isSearching && (
                              <div className="px-2 py-4 text-center text-[10px] text-[#94a3b8]">لا توجد نتائج</div>
                            )}
                            {isSearching && (
                              <div className="px-2 py-4 text-center text-[10px] text-[#94a3b8]">جاري البحث...</div>
                            )}
                         </div>
                       </div>
                     )}
                   </div>
                 </div>
                 
                 <div>
                   <label className="text-[10px] text-[#94a3b8] block mb-1">تاريخ الانتهاء</label>
                   <input
                     type="date"
                     value={delegationExpiry}
                     onChange={(e) => setDelegationExpiry(e.target.value)}
                     min={new Date().toISOString().split('T')[0]}
                     className="w-full bg-black/40 border border-[#38bdf8]/20 rounded-lg py-2 px-3 text-[11px] outline-none focus:border-[#38bdf8] text-[#f8fafc]"
                     style={{ colorScheme: 'dark' }}
                   />
                 </div>
               </div>
             </>
            )}
            </div>
          )}

          <div className="border-t border-white/5 pt-4">
             <div className="flex items-center justify-between mb-2">
                <h4 className="text-xs font-bold text-[#fbbf24] uppercase tracking-wide">التوقيع الإلكتروني</h4>
                {signatureBase64 && (
                  <button onClick={handleDeleteSignature} className="text-[10px] text-red-400 hover:text-red-300 transition-colors flex items-center gap-1 bg-red-400/10 px-2 py-1 rounded">
                    <Trash2 className="w-3 h-3" /> حذف التوقيع
                  </button>
                )}
             </div>
             <p className="text-[10px] text-[#94a3b8] mb-4">قم برفع صورة توقيعك (يفضل بخلفية شفافة PNG) ليتم حقنها آلياً في النماذج الإدارية التي تتطلب توقيعك.</p>
             
             <div className="flex flex-col items-center gap-4">
                {signatureBase64 ? (
                  <div className="w-full h-32 bg-white/10 rounded-xl p-2 border border-white/10 flex items-center justify-center relative group">
                     <img src={signatureBase64} alt="Signature" className="max-w-full max-h-full object-contain" />
                     <label className="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer rounded-xl backdrop-blur-sm">
                        <span className="text-white text-xs font-bold flex items-center gap-2"><UploadCloud className="w-4 h-4" /> تغيير التوقيع</span>
                        <input type="file" className="hidden" accept="image/png, image/jpeg" onChange={handleSignatureUpload} />
                     </label>
                  </div>
                ) : (
                  <label className="w-full h-32 bg-black/40 border-2 border-dashed border-white/20 rounded-xl flex flex-col items-center justify-center gap-2 cursor-pointer hover:border-[#38bdf8] hover:bg-[#38bdf8]/5 transition-all">
                     <UploadCloud className="w-6 h-6 text-[#94a3b8]" />
                     <span className="text-xs text-[#94a3b8]">اضغط لرفع صورة التوقيع</span>
                     <input type="file" className="hidden" accept="image/png, image/jpeg" onChange={handleSignatureUpload} />
                  </label>
                )}
             </div>

             {error && <p className="text-red-400 text-[10px] mt-2">{error}</p>}
             {success && <p className="text-green-400 text-[10px] mt-2">{success}</p>}
          </div>
        </div>

        <div className="p-4 bg-black/20 border-t border-white/5 flex justify-end gap-3 shrink-0">
           <button onClick={onClose} className="px-5 py-2 text-xs font-bold text-[#94a3b8] hover:bg-white/5 rounded-lg transition-all">إلغاء</button>
           <button 
             onClick={handleSave} 
             disabled={isSaving}
             className="px-5 py-2 text-xs font-bold text-black bg-[#fbbf24] hover:bg-[#fbbf24]/90 rounded-lg shadow-lg shadow-[#fbbf24]/20 flex items-center gap-2 transition-all disabled:opacity-50"
           >
             {isSaving ? 'جاري الحفظ...' : <><Save className="w-4 h-4" /> حفظ التغييرات</>}
           </button>
        </div>
      </div>
    </div>
  );
}
