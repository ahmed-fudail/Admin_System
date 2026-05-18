import React, { useState } from 'react';
import { AppraisalCriterion, AppraisalConfig } from '../types/appraisal';
import { X, Plus, Trash2, Save, BookOpen } from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';

export function AppraisalSettingsModal({
  isOpen,
  onClose,
  config,
  templates = []
}: {
  isOpen: boolean;
  onClose: () => void;
  config: AppraisalConfig;
  templates?: any[];
}) {
  const [supCriteria, setSupCriteria] = useState<AppraisalCriterion[]>(config.supervisoryCriteria || []);
  const [nonSupCriteria, setNonSupCriteria] = useState<AppraisalCriterion[]>(config.nonSupervisoryCriteria || []);
  const [supTemplateId, setSupTemplateId] = useState(config.supervisoryTemplateId || '');
  const [nonSupTemplateId, setNonSupTemplateId] = useState(config.nonSupervisoryTemplateId || '');
  const [allowAppraisalArchivalDelete, setAllowAppraisalArchivalDelete] = useState(config.allowAppraisalArchivalDelete || false);
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      await setDoc(doc(db, 'system_settings', 'appraisal_config'), {
        supervisoryCriteria: supCriteria,
        nonSupervisoryCriteria: nonSupCriteria,
        supervisoryTemplateId: supTemplateId,
        nonSupervisoryTemplateId: nonSupTemplateId,
        allowAppraisalArchivalDelete
      });
      onClose();
    } catch (e) {
      console.error(e);
      alert('حدث خطأ أثناء الحفظ');
    }
    setSaving(false);
  };

  const renderList = (
    title: string,
    list: AppraisalCriterion[],
    setList: React.Dispatch<React.SetStateAction<AppraisalCriterion[]>>
  ) => {
    const totalMax = list.reduce((acc, c) => acc + c.maxScore, 0);
    return (
      <div className="bg-black/20 p-4 rounded-xl border border-white/5 mb-4">
        <h4 className="text-white font-bold mb-4 flex justify-between">
          <span>{title}</span>
          <span className={`text-sm ${totalMax === 100 ? 'text-emerald-400' : 'text-red-400'}`}>
            المجموع: {totalMax}/100
          </span>
        </h4>
        <div className="space-y-3">
          {list.map((c, i) => (
            <div key={c.id || i} className="flex gap-3 items-center">
              <input
                type="text"
                value={c.name}
                onChange={(e) => {
                  const newList = [...list];
                  newList[i].name = e.target.value;
                  setList(newList);
                }}
                className="flex-1 bg-black/40 border border-white/10 rounded-lg p-2 text-white focus:border-[#38bdf8] outline-none"
                placeholder="اسم المعيار"
              />
              <input
                type="number"
                value={c.maxScore}
                onChange={(e) => {
                  const newList = [...list];
                  newList[i].maxScore = Number(e.target.value);
                  setList(newList);
                }}
                className="w-24 bg-black/40 border border-white/10 rounded-lg p-2 text-white text-center focus:border-[#38bdf8] outline-none"
                placeholder="الحد الأقصى"
              />
              <button
                onClick={() => setList(list.filter((_, idx) => idx !== i))}
                className="p-2 text-red-500 hover:bg-red-500/20 rounded-lg transition-colors"
              >
                <Trash2 className="w-5 h-5" />
              </button>
            </div>
          ))}
          <button
            onClick={() => setList([...list, { id: Math.random().toString(36).substr(2, 9), name: '', maxScore: 10 }])}
            className="flex items-center gap-2 text-sm text-[#38bdf8] hover:text-[#0ea5e9] py-2"
          >
            <Plus className="w-4 h-4" /> إضافة معيار
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-[#1e293b] border border-white/10 w-full max-w-3xl rounded-2xl shadow-2xl flex flex-col max-h-[90vh]">
        <div className="p-6 border-b border-white/10 flex justify-between items-center bg-black/20">
          <h2 className="text-xl font-bold text-white">إعدادات التقييم (المعايير)</h2>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors">
            <X className="w-6 h-6 text-slate-400" />
          </button>
        </div>
        
        <div className="p-6 overflow-y-auto flex-1">
          <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-bold text-slate-300 mb-2">قالب الوظائف الإشرافية</label>
              <select 
                className="w-full bg-black/40 border border-white/10 rounded-lg p-3 text-white outline-none"
                value={supTemplateId}
                onChange={e => setSupTemplateId(e.target.value)}
              >
                <option value="">اختيار القالب...</option>
                {templates.map(t => <option key={t.id} value={t.id}>{t.name || t.title}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-bold text-slate-300 mb-2">قالب الوظائف غير الإشرافية</label>
              <select 
                className="w-full bg-black/40 border border-white/10 rounded-lg p-3 text-white outline-none"
                value={nonSupTemplateId}
                onChange={e => setNonSupTemplateId(e.target.value)}
              >
                <option value="">اختيار القالب...</option>
                {templates.map(t => <option key={t.id} value={t.id}>{t.name || t.title}</option>)}
              </select>
            </div>
            <div className="md:col-span-2 mt-4 bg-black/20 p-4 rounded-xl border border-white/5">
              <label className="flex items-center gap-3 cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={allowAppraisalArchivalDelete}
                  onChange={e => setAllowAppraisalArchivalDelete(e.target.checked)}
                  className="w-5 h-5 rounded border-white/10 bg-black/40 text-[#38bdf8] focus:ring-[#38bdf8] focus:ring-offset-black"
                />
                <div className="flex flex-col">
                  <span className="text-white font-bold">إتاحة حذف التقييمات السنوية للمشرفين والمدراء</span>
                  <span className="text-xs text-slate-400 mt-1">إذا تم تفعيله، سيتمكن المشرفون من حذف التقييمات السنوية المحفوظة ضمن قسمهم. (مدير النظام يمكنه الحذف دائماً)</span>
                </div>
              </label>
            </div>
          </div>

          {renderList('الإدارة الإشرافية', supCriteria, setSupCriteria)}
          {renderList('الإدارة غير الإشرافية', nonSupCriteria, setNonSupCriteria)}
        </div>

        <div className="p-6 border-t border-white/10 bg-black/20 flex justify-end">
          <button
            onClick={handleSave}
            disabled={saving}
            className="bg-[#38bdf8] hover:bg-[#0ea5e9] text-white px-6 py-2 rounded-xl flex items-center gap-2 font-bold transition-colors disabled:opacity-50"
          >
            {saving ? 'جار الحفظ...' : <><Save className="w-5 h-5" /> حفظ التعديلات</>}
          </button>
        </div>
      </div>
    </div>
  );
}

export function MappingDictionaryModal({
  isOpen,
  onClose,
  criteria
}: {
  isOpen: boolean;
  onClose: () => void;
  criteria: AppraisalCriterion[];
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-[#1e293b] border border-white/10 w-full max-w-2xl rounded-2xl shadow-2xl flex flex-col max-h-[90vh]">
        <div className="p-6 border-b border-white/10 flex justify-between items-center bg-[#38bdf8]/10 text-[#38bdf8]">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <BookOpen className="w-6 h-6" /> دليل الربط (Mapping Guide)
          </h2>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors text-slate-400">
            <X className="w-6 h-6" />
          </button>
        </div>
        
        <div className="p-6 overflow-y-auto flex-1 text-slate-300">
          <p className="mb-6 text-sm leading-relaxed">
            استخدم هذه الأقواس والكلمات بالضبط (مثال: <code className="text-[#38bdf8] bg-[#38bdf8]/10 px-1 rounded">{'{EmpName}'}</code>) داخل قالب Word الخاص بك ليتم تعبئتها تلقائياً ببيانات التقييم المحسوبة.
          </p>

          <div className="space-y-6">
            <div>
              <h3 className="font-bold text-white mb-3">البيانات الأساسية للموظف</h3>
              <div className="grid grid-cols-2 gap-2 text-sm bg-black/20 p-4 rounded-xl border border-white/5">
                <div className="flex justify-between border-b border-white/5 pb-2"><span>اسم الموظف:</span> <code className="text-[#38bdf8] bg-[#38bdf8]/10 px-1 rounded">{'{EmpName}'}</code></div>
                <div className="flex justify-between border-b border-white/5 pb-2"><span>الرقم الوظيفي:</span> <code className="text-[#38bdf8] bg-[#38bdf8]/10 px-1 rounded">{'{EmpID}'}</code></div>
                <div className="flex justify-between border-b border-white/5 pb-2"><span>المسمى الوظيفي:</span> <code className="text-[#38bdf8] bg-[#38bdf8]/10 px-1 rounded">{'{EmpJob}'}</code></div>
                <div className="flex justify-between border-b border-white/5 pb-2"><span>القسم:</span> <code className="text-[#38bdf8] bg-[#38bdf8]/10 px-1 rounded">{'{EmpDept}'}</code></div>
              </div>
            </div>

            <div>
              <h3 className="font-bold text-white mb-3">بيانات التقييم العامة</h3>
              <div className="grid grid-cols-2 gap-2 text-sm bg-black/20 p-4 rounded-xl border border-white/5">
                <div className="flex justify-between border-b border-white/5 pb-2"><span>الفترة من:</span> <code className="text-[#a78bfa] bg-[#a78bfa]/10 px-1 rounded">{'{pF}'}</code></div>
                <div className="flex justify-between border-b border-white/5 pb-2"><span>الفترة إلى:</span> <code className="text-[#a78bfa] bg-[#a78bfa]/10 px-1 rounded">{'{pT}'}</code></div>
                <div className="flex justify-between border-b border-white/5 pb-2"><span>تاريخ الإعداد:</span> <code className="text-[#a78bfa] bg-[#a78bfa]/10 px-1 rounded">{'{pD}'}</code></div>
                <div className="flex justify-between border-b border-white/5 pb-2"><span>اسم الرئيس المباشر:</span> <code className="text-[#a78bfa] bg-[#a78bfa]/10 px-1 rounded">{'{dMN}'}</code></div>
                <div className="flex justify-between border-b border-white/5 pb-2"><span>وظيفة الرئيس المباشر:</span> <code className="text-[#a78bfa] bg-[#a78bfa]/10 px-1 rounded">{'{dMT}'}</code></div>
                <div className="flex justify-between border-b border-white/5 pb-2"><span>اسم المعتمد:</span> <code className="text-[#a78bfa] bg-[#a78bfa]/10 px-1 rounded">{'{aN}'}</code></div>
                <div className="flex justify-between border-b border-white/5 pb-2"><span>وظيفة المعتمد:</span> <code className="text-[#a78bfa] bg-[#a78bfa]/10 px-1 rounded">{'{aT}'}</code></div>
              </div>
            </div>

            <div>
              <h3 className="font-bold text-white mb-3">القيم النهائية</h3>
              <div className="grid grid-cols-2 gap-2 text-sm bg-black/20 p-4 rounded-xl border border-white/5">
                <div className="flex justify-between border-b border-white/5 pb-2"><span>المجموع الكلي:</span> <code className="text-[#fbbf24] bg-[#fbbf24]/10 px-1 rounded">{'{fS}'}</code></div>
                <div className="flex justify-between border-b border-white/5 pb-2"><span>التقدير العام:</span> <code className="text-[#fbbf24] bg-[#fbbf24]/10 px-1 rounded">{'{fR}'}</code></div>
              </div>
            </div>

            <div>
              <h3 className="font-bold text-white mb-3 text-sm">متوسطات المعايير الحالية ({criteria.length})</h3>
              <div className="grid grid-cols-1 gap-2 text-sm bg-black/20 p-4 rounded-xl border border-white/5">
                {criteria.map((c, i) => (
                  <div key={i} className="flex justify-between items-center border-b border-white/5 pb-2 last:border-0 last:pb-0">
                    <span className="truncate pr-4 text-xs">{c.name}</span>
                    <code className="text-[#34d399] bg-[#34d399]/10 px-2 py-0.5 rounded whitespace-nowrap">
                      {'{c' + i + '}'}
                    </code>
                  </div>
                ))}
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}
