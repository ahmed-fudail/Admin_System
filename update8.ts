import fs from "fs";

let content = fs.readFileSync("src/components/AppraisalsTab.tsx", "utf-8");

// Add import
content = content.replace("import Docxtemplater from 'docxtemplater';", "import Docxtemplater from 'docxtemplater';\nimport { saveAs } from 'file-saver';");

// Update handleSaveAndFinalize
const saveTarget = `const handleSaveAndFinalize = async () => {
    if (!selectedEmp) return;
    try {
      const year = new Date().getFullYear();
      const docId = \`\${selectedEmp.EmpID}_\${year}\`;
      
      const payload = {
        ...selectedEmp,
        ...calculatedCriteriaAverages,
        finalTotalScore,
        finalRating,
        appraisalType: isSupervisory ? 'الإشرافية' : 'الغير إشرافية',
        year,
        supervisorsCount: supervisors.length,
        timestamp: new Date().toISOString()
      };

      await setDoc(doc(db, 'annual_appraisal_archive', docId), payload, { merge: true });
      alert('تم الحفظ والاعتماد بنجاح!');
      generateWordDoc(payload);
    } catch (e: any) {
      alert('خطأ أثناء الحفظ: ' + e.message);
    }
  };`;

const saveReplace = `const getPayload = () => {
    if (!selectedEmp) return null;
    const year = new Date().getFullYear();
    return {
      ...selectedEmp,
      ...calculatedCriteriaAverages,
      finalTotalScore,
      finalRating,
      appraisalType: isSupervisory ? 'الإشرافية' : 'الغير إشرافية',
      year,
      supervisorsCount: supervisors.length,
      timestamp: new Date().toISOString()
    };
  };

  const handleSaveOnly = async () => {
    const payload = getPayload();
    if (!payload || !selectedEmp) return;
    try {
      const docId = \`\${selectedEmp.EmpID}_\${payload.year}\`;
      await setDoc(doc(db, 'annual_appraisal_archive', docId), payload, { merge: true });
      alert('تم حفظ واعتماد التقييم بنجاح في الأرشيف!');
    } catch (e: any) {
      alert('خطأ أثناء الحفظ: ' + e.message);
    }
  };`;
content = content.replace(saveTarget, saveReplace);

// Update document generation
const genTargetRegex = /const generateWordDoc = async \[\s\S\]\*\}\s*\};\s*\*if \(\!selectedEmp\) \{/; // Wait, I'll use index based search or string replace manually

const generateTarget = `const generateWordDoc = async (payload: any) => {`;
const generateReplace = `const generateDocument = async (format: 'word' | 'pdf') => {
    const payload = getPayload();
    if (!payload || !selectedEmp) {
      alert('يجب ملء البيانات أولاً');
      return;
    }`;
content = content.replace(generateTarget, generateReplace);

// Inside the generation function, we need to modify the end
const endGenTarget = `const response = await fetch('/api/graph/convert-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileBase64: finalBase64,
          extension: "docx",
          targetEmail: selectedEmp.officialEmail || "test@example.com"
        })
      });
      
      if (!response.ok) {
        console.warn('Backend PDF conversion endpoint not fully implemented or failed.');
        alert('تم إنشاء الأرشيف. لم يتم توليد ملف PDF بسبب عدم ربط خدمة Microsoft Graph بعد.');
        return;
      }
      const result = await response.json();
      console.log('PDF Generated:', result);
      alert('تم إنشاء ملف PDF بنجاح.');
    } catch (e) {
      console.warn('PDF Generation error:', e);
      alert('تم إرسال طلب تحويل PDF للواجهة الخلفية.');
    }
  };`;

const endGenReplace = `if (format === 'word') {
        saveAs(finalBlob, \`Appraisal_\${selectedEmp.EmpName}.docx\`);
        return;
      }

      // If PDF, send to backend
      const response = await fetch('/api/graph/convert-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileBase64: finalBase64,
          extension: "docx",
          targetEmail: selectedEmp.officialEmail || "test@example.com"
        })
      });
      
      if (!response.ok) {
        console.warn('Backend PDF conversion endpoint not fully implemented or failed.');
        alert('حدث خطأ أثناء الاتصال بخدمة Microsoft Graph.');
        return;
      }
      const result = await response.json();
      console.log('PDF Generated:', result);
      alert('تم إصدار ملف PDF بنجاح.');
    } catch (e) {
      console.warn('Generation error:', e);
      alert('تم إرسال طلب تحويل للواجهة الخلفية.');
    }
  };`;
content = content.replace(endGenTarget, endGenReplace);


// Update JSX buttons
const jsxButtonsTarget = `<button 
          onClick={handleSaveAndFinalize}
          className="flex items-center gap-2 bg-gradient-to-r from-emerald-500 to-emerald-600 text-white px-8 py-4 rounded-xl hover:opacity-90 transition-opacity font-bold shadow-lg"
        >
          <CheckCircle className="w-5 h-5" /> حفظ واعتماد وإنشاء PDF
        </button>`;

const jsxButtonsReplace = `<div className="flex gap-3">
          <button 
            onClick={handleSaveOnly}
            className="flex items-center gap-2 bg-gradient-to-r from-emerald-500 to-emerald-600 text-white px-6 py-3 rounded-xl hover:opacity-90 transition-opacity font-bold shadow-lg"
          >
            <CheckCircle className="w-5 h-5" /> حفظ واعتماد
          </button>
          
          <button 
            onClick={() => generateDocument('word')}
            className="flex items-center gap-2 bg-black/30 border border-[#38bdf8]/50 text-[#38bdf8] px-6 py-3 rounded-xl hover:bg-[#38bdf8]/10 transition-colors font-bold"
          >
            <FileText className="w-5 h-5" /> تحميل بصيغة Word
          </button>
          
          <button 
            onClick={() => generateDocument('pdf')}
            className="flex items-center gap-2 bg-[#dc2626] text-white px-6 py-3 rounded-xl hover:bg-[#ef4444] transition-colors font-bold shadow-lg"
          >
            <FileText className="w-5 h-5" /> إصدار PDF رسمي
          </button>
        </div>`;
content = content.replace(jsxButtonsTarget, jsxButtonsReplace);

fs.writeFileSync("src/components/AppraisalsTab.tsx", content);
