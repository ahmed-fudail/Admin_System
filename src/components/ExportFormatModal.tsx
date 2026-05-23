import React, { useState } from 'react';
import { FileText, Table, FileJson, Mail, X, Loader2, Send } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

export type ExportFormat = 'word' | 'excel' | 'pdf';

interface ExportFormatModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (format: ExportFormat, sendEmail: boolean) => void;
  templateName: string;
  isProcessing?: boolean;
}

export default function ExportFormatModal({
  isOpen,
  onClose,
  onConfirm,
  templateName,
  isProcessing = false
}: ExportFormatModalProps) {
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>('word');
  const [sendEmail, setSendEmail] = useState(false);

  if (!isOpen) return null;

  const formats = [
    { id: 'word', name: 'Word Document', icon: FileText, color: 'text-blue-400', bg: 'bg-blue-400/10', border: 'border-blue-400/30' },
    { id: 'excel', name: 'Excel Sheet', icon: Table, color: 'text-green-400', bg: 'bg-green-400/10', border: 'border-green-400/30' },
    { id: 'pdf', name: 'PDF Report', icon: FileJson, color: 'text-red-400', bg: 'bg-red-400/10', border: 'border-red-400/30' },
  ];

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          className="bg-[#0f172a] border border-white/10 rounded-2xl w-full max-w-lg mx-4 flex flex-col max-h-[85vh] overflow-hidden shadow-2xl"
        >
          {/* Header */}
          <div className="p-6 border-b border-white/5 flex items-center justify-between shrink-0">
            <div>
              <h3 className="text-xl font-bold text-white">إصدار المستند</h3>
              <p className="text-xs text-slate-400 mt-1 truncate max-w-[300px]">
                {templateName}
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-white/5 rounded-full text-slate-400 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="p-6 space-y-6 flex-1 overflow-y-auto">
            {/* Format Selection */}
            <div className="grid grid-cols-3 gap-3">
              {formats.map((f) => {
                const Icon = f.icon;
                const isSelected = selectedFormat === f.id;
                return (
                  <button
                    key={f.id}
                    onClick={() => setSelectedFormat(f.id as ExportFormat)}
                    className={`flex flex-col items-center justify-center p-4 rounded-xl border transition-all ${
                      isSelected
                        ? `${f.bg} ${f.border} ring-2 ring-${f.id === 'word' ? 'blue' : f.id === 'excel' ? 'green' : 'red'}-400/20`
                        : 'bg-white/5 border-transparent hover:border-white/10'
                    }`}
                  >
                    <Icon className={`w-8 h-8 mb-2 ${isSelected ? f.color : 'text-slate-400'}`} />
                    <span className={`text-[10px] font-bold ${isSelected ? 'text-white' : 'text-slate-400'}`}>
                      {f.id === 'word' ? 'Word' : f.id === 'excel' ? 'Excel' : 'PDF'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Email Dispatch Toggle */}
            <div className="bg-white/5 p-4 rounded-xl border border-white/5 flex items-center justify-between group hover:border-white/10 transition-all cursor-pointer" onClick={() => setSendEmail(!sendEmail)}>
                <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-lg transition-colors ${sendEmail ? 'bg-orange-500/20 text-orange-400' : 'bg-slate-800 text-slate-500'}`}>
                    <Mail className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">إرسال عبر Outlook</h4>
                    <p className="text-[10px] text-slate-500">إنشاء مسودة تلقائياً</p>
                  </div>
                </div>
                <div className={`w-10 h-5 rounded-full p-1 transition-all flex items-center ${sendEmail ? 'bg-orange-500 justify-end' : 'bg-slate-700 justify-start'}`}>
                  <div className="w-3 h-3 bg-white rounded-full shadow-sm" />
                </div>
            </div>

            {/* Information Alert */}
            <div className="flex gap-3 text-[#94a3b8] text-[10px] bg-blue-500/5 p-3 rounded-lg border border-blue-500/10">
              <div className="mt-0.5">ℹ️</div>
              <p>
                سيتم توليد المستند بالصيغة المختارة. إذا فعلت خيار البريد، سيتم إنشاء مسودة في Outlook عبر نظام Microsoft Graph، ولن يتم تحميل الملف محلياً.
              </p>
            </div>
          </div>

          {/* Footer */}
          <div className="p-6 bg-white/2 flex gap-3">
            <button
              onClick={onClose}
              className="flex-1 py-3 px-4 rounded-xl text-sm font-bold text-slate-400 hover:bg-white/5 transition-all"
            >
              إلغاء
            </button>
            <button
              onClick={() => onConfirm(selectedFormat, sendEmail)}
              disabled={isProcessing}
              className="flex-[2] py-3 px-4 rounded-xl bg-gradient-to-r from-orange-600 to-orange-500 text-white font-bold text-sm shadow-xl shadow-orange-500/20 hover:scale-[1.02] active:scale-95 transition-all flex items-center justify-center gap-2"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {sendEmail ? 'جارٍ الإرسال عبر السحابة...' : 'جاري المعالجة...'}
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  بدء الإصدار والتصدير
                </>
              )}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
