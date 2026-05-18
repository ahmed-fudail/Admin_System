import React, { useState } from 'react';

type Props = {
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  danger?: boolean;
};

export function ConfirmDialog({ message, onConfirm, onCancel, danger }: Props) {
  const [isChecked, setIsChecked] = useState(false);
  const requiresConfirmation = danger;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-xl p-6 max-w-sm w-full shadow-2xl flex flex-col gap-4 animate-in zoom-in-95 duration-200">
        <p className="text-gray-800 text-right font-medium">{message}</p>

        {requiresConfirmation && (
          <div className="flex items-center gap-2 justify-end mt-2">
            <label htmlFor="confirm-checkbox" className="text-sm text-slate-600 font-medium cursor-pointer">
              أنا متأكد من عملية الحذف
            </label>
            <input
              id="confirm-checkbox"
              type="checkbox"
              checked={isChecked}
              onChange={e => setIsChecked(e.target.checked)}
              className="w-4 h-4 text-red-600 rounded border-gray-300 focus:ring-red-500"
            />
          </div>
        )}

        <div className="flex gap-3 justify-end mt-4">
          <button 
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-gray-100 text-slate-600 hover:bg-gray-200 transition-colors"
          >
            إلغاء
          </button>
          <button
            onClick={() => {
              if (requiresConfirmation && !isChecked) return;
              onConfirm();
            }}
            disabled={requiresConfirmation && !isChecked}
            className="px-4 py-2 text-sm font-bold rounded-lg bg-red-500 text-white hover:bg-red-600 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
          >
            حذف نهائي
          </button>
        </div>
      </div>
    </div>
  );
}
