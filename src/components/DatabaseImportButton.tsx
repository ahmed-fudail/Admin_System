import React, { useState, useRef } from 'react';
import { Upload, Loader2, AlertCircle } from 'lucide-react';
import { importSystemDataFromJson } from '../lib/backupUtils';

interface DatabaseImportButtonProps {
  onStatusChange?: (status: { type: 'success' | 'error', msg: string }) => void;
}

export default function DatabaseImportButton({ onStatusChange }: DatabaseImportButtonProps) {
  const [isImporting, setIsImporting] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!file.name.endsWith('.json')) {
        onStatusChange?.({
          type: 'error',
          msg: 'يرجى اختيار ملف بصيغة JSON فقط.'
        });
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
      setSelectedFile(file);
      setShowConfirm(true);
    }
    // Reset the input so the same file could be selected again if needed
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleImport = async () => {
    if (!selectedFile) return;

    setShowConfirm(false);
    setIsImporting(true);

    try {
      const fileContent = await selectedFile.text();
      const jsonData = JSON.parse(fileContent);

      if (typeof jsonData !== 'object' || jsonData === null) {
        throw new Error('الملف لا يحتوي على بيانات مهيكلة صحيحة.');
      }

      await importSystemDataFromJson(jsonData);

      onStatusChange?.({
        type: 'success',
        msg: 'تم استيراد البيانات بنجاح.'
      });
    } catch (err: any) {
      console.error('Data import failed:', err);
      onStatusChange?.({
        type: 'error',
        msg: err.message || 'حدث خطأ أثناء استيراد البيانات.'
      });
    } finally {
      setIsImporting(false);
      setSelectedFile(null);
    }
  };

  return (
    <>
      <div className="bg-[#0f172a] p-4 rounded-xl border border-white/10 md:col-span-2">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-[#f8fafc] mb-1">استيراد البيانات (Data Restore)</h3>
            <p className="text-[10px] text-[#94a3b8] leading-relaxed">
              رفع نسخة احتياطية من جهازك لاستعادة النظام والإعدادات والقوالب. 
              <strong className="text-[#fbbf24] mr-1">تحذير: هذه العملية ستقوم باستبدال البيانات الحالية.</strong>
            </p>
          </div>
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={isImporting}
            className="shrink-0 flex items-center justify-center gap-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white px-5 py-2.5 rounded-lg text-xs font-bold transition-all shadow-lg shadow-rose-900/20"
          >
            {isImporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Upload className="w-4 h-4" />
            )}
            {isImporting ? 'جاري الاستيراد...' : 'رفع نسخة احتياطية'}
          </button>
          
          <input 
            type="file" 
            accept=".json"
            className="hidden" 
            ref={fileInputRef} 
            onChange={handleFileSelect} 
          />
        </div>
      </div>

      {showConfirm && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
          <div className="bg-[#1e293b] rounded-2xl p-6 max-w-sm w-full shadow-2xl border border-rose-500/30 flex flex-col gap-4 animate-in zoom-in-95 duration-200">
            <div className="flex items-center gap-3 text-rose-400">
              <AlertCircle className="w-6 h-6 shrink-0" />
              <h3 className="font-bold text-lg text-white">تحذير أمني</h3>
            </div>
            
            <p className="text-slate-300 text-sm leading-relaxed">
              هذه العملية ستقوم بالكتابة فوق قاعدة البيانات الحالية للنماذج والإعدادات (Overwriting Data). 
              هل أنت متأكد من رغبتك في استيراد هذه النسخة الاحتياطية؟
            </p>

            <div className="flex gap-3 justify-end mt-4">
              <button 
                onClick={() => {
                  setShowConfirm(false);
                  setSelectedFile(null);
                }}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-white/5 text-slate-300 hover:bg-white/10 transition-colors"
              >
                إلغاء الأمر
              </button>
              <button
                onClick={handleImport}
                className="px-4 py-2 text-sm font-bold rounded-lg bg-rose-600 text-white hover:bg-rose-700 transition-all shadow-lg shadow-rose-900/20"
              >
                تأكيد الاستيراد
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
