import React, { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { exportSystemDataToJson, downloadBackupAsFile } from '../lib/backupUtils';

interface DatabaseBackupButtonProps {
  onStatusChange?: (status: { type: 'success' | 'error', msg: string }) => void;
}

export default function DatabaseBackupButton({ onStatusChange }: DatabaseBackupButtonProps) {
  const [isExporting, setIsExporting] = useState(false);

  const handleExport = async () => {
    setIsExporting(true);
    
    try {
      const backupData = await exportSystemDataToJson();
      
      // Ensure we got some collections
      if (Object.keys(backupData).length === 0) {
        throw new Error('لم يتم العثور على أية بيانات للتصدير.');
      }
      
      downloadBackupAsFile(backupData);
      
      if (onStatusChange) {
        onStatusChange({
          type: 'success',
          msg: 'تم تصدير البيانات (النسخة الاحتياطية) بنجاح!'
        });
      }
    } catch (err: any) {
      console.error('Backup export failed:', err);
      if (onStatusChange) {
        onStatusChange({
          type: 'error',
          msg: err.message || 'حدث خطأ أثناء الاتصال أو جلب البيانات. حاول مرة أخرى.'
        });
      }
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="bg-[#0f172a] p-4 rounded-xl border border-white/10 md:col-span-2">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-bold text-[#f8fafc] mb-1">النسخ الاحتياطي (Data Backup)</h3>
          <p className="text-[10px] text-[#94a3b8] leading-relaxed">
            نسخ احتياطي شامل لقوالب النظام، الإعدادات، صلاحيات النظام، والبيانات الإدارية.
            يتم التصدير بصيغة JSON ويحتفظ بالمعرفات الأصلية للتمكن من الاستيراد لاحقاً.
          </p>
        </div>
        <button
          onClick={handleExport}
          disabled={isExporting}
          className="shrink-0 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white px-5 py-2.5 rounded-lg text-xs font-bold transition-all shadow-lg shadow-indigo-900/20"
        >
          {isExporting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Download className="w-4 h-4" />
          )}
          {isExporting ? 'جاري التحضير...' : 'تحميل النسخة الاحتياطية'}
        </button>
      </div>
    </div>
  );
}
