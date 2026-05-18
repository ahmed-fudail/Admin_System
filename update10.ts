import fs from "fs";

let content = fs.readFileSync("src/components/AppraisalsTab.tsx", "utf-8");

// State for archives
content = content.replace(
  `const [scores, setScores] = useState<Record<number, Record<string, number | ''>>>({});`,
  `const [scores, setScores] = useState<Record<number, Record<string, number | ''>>>({});\n  const [archivedAppraisals, setArchivedAppraisals] = useState<any[]>([]);\n  const [viewMode, setViewMode] = useState<'new' | 'archive'>('new');`
);

// Fetch archives
const useEffectTarget = `useEffect(() => {
    const unsub = onSnapshot(collection(db, 'employees'), (snapshot) => {
      setEmployees(snapshot.docs.map(doc => doc.data() as Employee));
    });
    const unsubConfig = onSnapshot(doc(db, 'system_settings', 'appraisal_config'), (docSnap) => {`;
const useEffectReplace = `useEffect(() => {
    const unsub = onSnapshot(collection(db, 'employees'), (snapshot) => {
      setEmployees(snapshot.docs.map(doc => doc.data() as Employee));
    });
    const unsubArchive = onSnapshot(collection(db, 'annual_appraisal_archive'), (snapshot) => {
      setArchivedAppraisals(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    const unsubConfig = onSnapshot(doc(db, 'system_settings', 'appraisal_config'), (docSnap) => {`;
content = content.replace(useEffectTarget, useEffectReplace);


content = content.replace(
  `return () => unsub();\n  }, []);`,
  `return () => { unsub(); unsubArchive(); };\n  }, []);`
);

// Update generateDocument
const generateTarget = `const generateDocument = async (format: 'word' | 'pdf') => {
    const payload = getPayload();
    if (!payload || !selectedEmp) {
      alert('يجب ملء البيانات أولاً');
      return;
    }
    try {
      const SUPERVISORY_TEMPLATE_B64 = ''; // سيتم ملء هذا المتغير بقالب الإدارة الإشرافية (Base64)
      const NON_SUPERVISORY_TEMPLATE_B64 = ''; // سيتم ملء هذا المتغير بقالب الدائرة الغير إشرافية (Base64)

      const templateBase64 = isSupervisory ? SUPERVISORY_TEMPLATE_B64 : NON_SUPERVISORY_TEMPLATE_B64;
      
      const base64ToArrayBuffer = (b64: string) => {`;
const generateReplace = `const generateDocument = async (format: 'word' | 'pdf') => {
    const payload = getPayload();
    if (!payload || !selectedEmp) {
      alert('يجب ملء البيانات أولاً');
      return;
    }
    try {
      // Save to archive automatically before generating
      const docId = \`\${selectedEmp.EmpID}_\${payload.year}\`;
      await setDoc(doc(db, 'annual_appraisal_archive', docId), payload, { merge: true });

      const SUPERVISORY_TEMPLATE_B64 = ''; 
      const NON_SUPERVISORY_TEMPLATE_B64 = ''; 

      const templateBase64 = isSupervisory ? SUPERVISORY_TEMPLATE_B64 : NON_SUPERVISORY_TEMPLATE_B64;
      
      if (!templateBase64) {
        alert('القالب غير متوفر حالياً. تمت عملية الحفظ في الأرشيف المرجعي بنجاح.');
        setSelectedEmp(null);
        return;
      }

      const base64ToArrayBuffer = (b64: string) => {`;
content = content.replace(generateTarget, generateReplace);

// Main list render
const listTarget = `if (!selectedEmp) {
    return (
      <div className="bg-[#1e293b]/50 border border-white/5 rounded-2xl p-6 min-h-[500px]">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <FileText className="text-[#38bdf8]" /> التقييم السنوي
          </h2>
          {isGlobalAdmin && (
            <div className="flex gap-2">
              <button 
                onClick={() => setShowSettings(true)}
                className="bg-black/20 hover:bg-[#38bdf8]/10 text-[#94a3b8] hover:text-[#38bdf8] border border-white/5 px-4 py-2 rounded-xl flex items-center gap-2 transition-all text-sm"
              >
                <Settings className="w-4 h-4" /> إعدادات التقييم
              </button>
            </div>
          )}
        </div>
        
        {config && (
          <AppraisalSettingsModal 
            isOpen={showSettings} 
            onClose={() => setShowSettings(false)} 
            config={config} 
          />
        )}
        <div className="relative mb-6">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
          <input 
            type="text"
            placeholder="ابحث عن موظف بالاسم أو الرقم..."
            className="w-full bg-black/20 border border-white/10 rounded-xl py-3 pr-10 pl-4 text-white focus:outline-none focus:border-[#38bdf8]"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredEmployees.map(emp => (
            <div 
              key={emp.EmpID} 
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
      </div>
    );
  }`;
const listReplace = `if (!selectedEmp) {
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
                className={\`px-4 py-1.5 rounded-md text-sm font-bold transition-colors \${viewMode === 'new' ? 'bg-[#38bdf8] text-white' : 'text-slate-400 hover:text-white'}\`}
              >
                إجراء تقييم
              </button>
              <button 
                onClick={() => setViewMode('archive')}
                className={\`px-4 py-1.5 rounded-md text-sm font-bold transition-colors \${viewMode === 'archive' ? 'bg-[#38bdf8] text-white' : 'text-slate-400 hover:text-white'}\`}
              >
                سجل التقييمات المرجعي
              </button>
            </div>
          </div>
          {isGlobalAdmin && (
            <div className="flex gap-2">
              <button 
                onClick={() => setShowSettings(true)}
                className="bg-black/20 hover:bg-[#38bdf8]/10 text-[#94a3b8] hover:text-[#38bdf8] border border-white/5 px-4 py-2 rounded-xl flex items-center gap-2 transition-all text-sm"
              >
                <Settings className="w-4 h-4" /> إعدادات التقييم
              </button>
            </div>
          )}
        </div>
        
        {config && (
          <AppraisalSettingsModal 
            isOpen={showSettings} 
            onClose={() => setShowSettings(false)} 
            config={config} 
          />
        )}
        
        {viewMode === 'new' ? (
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
              {filteredEmployees.map(emp => (
                <div 
                  key={emp.EmpID} 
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
        ) : (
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
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {archivedAppraisals.length === 0 ? (
                   <tr><td colSpan={6} className="p-8 text-center text-slate-400">لا يوجد تقييمات مؤرشفة بعد.</td></tr>
                ) : (
                  archivedAppraisals.map((arch) => (
                  <tr key={arch.id} className="hover:bg-white/5 transition-colors">
                    <td className="p-4 text-white">{arch.EmpID}</td>
                    <td className="p-4 text-white font-bold">{arch.EmpName}</td>
                    <td className="p-4 text-slate-300">{arch.EmpJob}</td>
                    <td className="p-4 text-center text-slate-300">{arch.year}</td>
                    <td className="p-4 text-center font-black text-[#fbbf24]">
                      {Number(arch.finalTotalScore || 0).toFixed(1)}
                    </td>
                    <td className="p-4 text-center">
                      <span className="bg-[#fbbf24]/20 text-[#fbbf24] px-3 py-1 rounded-full text-xs font-bold">
                        {arch.finalRating}
                      </span>
                    </td>
                  </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }`;
content = content.replace(listTarget, listReplace);

fs.writeFileSync("update10.ts", content);
