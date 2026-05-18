import React, { useState, useEffect } from 'react';
import { Users, FileText, Activity, Layers, ActivitySquare, UserCheck, Shield, ChevronLeft, PenTool } from 'lucide-react';
import { collection, getCountFromServer, query, where, getDocs, limit, orderBy } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';

interface StatData {
  name: string;
  count: number;
}

const sanitizeDepartment = (dept: string | undefined | null): string => {
  if (!dept) return "غير محدد";
  const cleanDept = String(dept).trim().replace(/\s+/g, ' ');
  return cleanDept === "" ? "غير محدد" : cleanDept;
};

export default function ExecutiveDashboard({ totalTemplates, onNavigate }: { totalTemplates: number, onNavigate?: (tab: string) => void }) {
  const [dashboardStats, setDashboardStats] = useState({ total: 0, chartData: [] as StatData[] });
  const [recentUsers, setRecentUsers] = useState<any[]>([]);
  const [loadingStats, setLoadingStats] = useState(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (message: string) => {
    setToastMessage(message);
    setTimeout(() => setToastMessage(null), 3000);
  };

  useEffect(() => {
    const fetchAggregationData = async () => {
      try {
        const querySnapshot = await getDocs(collection(db, "employees"));
        const allEmps = querySnapshot.docs.map(doc => doc.data());
        
        const validEmployees = allEmps.filter(emp => 
          (emp.EmpID != null && emp.EmpID !== "") || 
          (emp.id != null && emp.id !== "") || 
          (emp.EmpName != null && emp.EmpName !== "") || 
          (emp.name != null && emp.name !== "")
        );

        const totalCount = validEmployees.length;
        
        const counts = validEmployees.reduce((acc, emp) => {
          const rawDept = emp.EmpSection || emp.Department; 
          const deptName = sanitizeDepartment(rawDept); 
          
          acc[deptName] = (acc[deptName] || 0) + 1;
          return acc;
        }, {} as Record<string, number>);

        const chartData = Object.entries(counts)
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count);

        setDashboardStats({ total: totalCount, chartData });
      } catch (error) {
        console.error("Dashboard aggregation failed:", error);
      }
    };

    fetchAggregationData();
  }, []);

  useEffect(() => {
    fetchActiveUsers();
  }, []);

  const fetchActiveUsers = async () => {
    setLoadingStats(true);
    try {
      const qUsers = query(collection(db, 'system_roles'));
      const usersSnap = await getDocs(qUsers);
      const now = new Date().getTime();
      const onlineUsers: any[] = [];
      
      usersSnap.forEach(d => {
        const data = d.data();
        if (data.lastSeen) {
          const lastSeenTime = new Date(data.lastSeen).getTime();
          const diffMinutes = (now - lastSeenTime) / (1000 * 60);
          
          if (diffMinutes <= 15) { 
            onlineUsers.push({ id: d.id, ...data });
          }
        }
      });
      
      setRecentUsers(onlineUsers.sort((a,b) => new Date(b.lastSeen).getTime() - new Date(a.lastSeen).getTime()));
    } catch (err) {
      console.error('Failed to load active users', err);
    } finally {
      setLoadingStats(false);
    }
  };

  const COLORS = ['#38bdf8', '#fbbf24', '#34d399', '#f87171', '#818cf8', '#facc15'];

  return (
    <div className="space-y-6">
      {/* Top Quick Stats */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        <div className="bento-card border border-[#38bdf8]/20 bg-gradient-to-br from-[#0f172a] to-slate-800 shadow-xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-[#38bdf8]/5 rounded-full blur-3xl -mr-16 -mt-16 transition-all group-hover:bg-[#38bdf8]/10" />
          <div className="flex items-start justify-between relative z-10">
            <div>
              <p className="text-[11px] font-bold text-[#94a3b8] uppercase tracking-widest mb-1">إجمالي الموظفين</p>
              <h3 className="text-4xl font-black text-white">{dashboardStats.total > 0 ? dashboardStats.total.toLocaleString() : '...'}</h3>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-[#38bdf8]/10 flex items-center justify-center border border-[#38bdf8]/20 text-[#38bdf8]">
              <Users className="w-6 h-6" />
            </div>
          </div>
        </div>

        <div className="bento-card border border-emerald-500/20 bg-gradient-to-br from-[#0f172a] to-slate-800 shadow-xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/5 rounded-full blur-3xl -mr-16 -mt-16 transition-all group-hover:bg-emerald-500/10" />
          <div className="flex items-start justify-between relative z-10">
            <div>
              <p className="text-[11px] font-bold text-[#94a3b8] uppercase tracking-widest mb-1">النماذج المتاحة</p>
              <h3 className="text-4xl font-black text-white">{totalTemplates !== undefined ? totalTemplates.toLocaleString() : '...'}</h3>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 flex items-center justify-center border border-emerald-500/20 text-emerald-400">
              <FileText className="w-6 h-6" />
            </div>
          </div>
        </div>

        <div className="bento-card border border-amber-500/20 bg-gradient-to-br from-[#0f172a] to-slate-800 shadow-xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/5 rounded-full blur-3xl -mr-16 -mt-16 transition-all group-hover:bg-amber-500/10" />
          <div className="flex items-start justify-between relative z-10">
            <div>
              <p className="text-[11px] font-bold text-[#94a3b8] uppercase tracking-widest mb-1">المستخدمين النشطين (جلسات)</p>
              <h3 className="text-4xl font-black text-white">{!loadingStats ? recentUsers.length.toLocaleString() : '...'}</h3>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 flex items-center justify-center border border-amber-500/20 text-amber-500">
              <ActivitySquare className="w-6 h-6" />
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Department Distribution Chart */}
        <div className="bento-card lg:col-span-2 border border-white/5 bg-[#1e293b]/50 shadow-xl flex flex-col min-h-[350px]">
          <div className="bento-title mb-4 border-b border-white/5 pb-3">
            <Layers className="w-5 h-5 text-indigo-400" />
            <span className="text-white font-bold">توزيع القوى العاملة (حسب القسم)</span>
          </div>
          <div className="flex-1 w-full relative">
            {loadingStats && dashboardStats.chartData.length === 0 ? (
              <div className="absolute inset-0 flex items-center justify-center text-slate-500 animate-pulse">جاري جلب الإحصائيات...</div>
            ) : dashboardStats.chartData.length === 0 ? (
              <div className="absolute inset-0 flex items-center justify-center text-slate-500">لا توجد بيانات متاحة لعرضها</div>
            ) : (
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={dashboardStats.chartData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }} barSize={35}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" vertical={false} />
                  <XAxis dataKey="name" stroke="#94a3b8" tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'font-sans' }} axisLine={false} tickLine={false} />
                  <YAxis stroke="#94a3b8" tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'font-mono' }} axisLine={false} tickLine={false} />
                  <Tooltip 
                    cursor={{ fill: '#ffffff05' }}
                    contentStyle={{ backgroundColor: '#0f172a', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px', padding: '10px' }}
                    itemStyle={{ color: '#38bdf8', fontWeight: 'bold' }}
                  />
                  <Bar dataKey="count" fill="#38bdf8" radius={[6, 6, 0, 0]}>
                    {dashboardStats.chartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Online/Active Users Widget */}
        <div className="bento-card border border-white/5 bg-[#1e293b]/50 shadow-xl flex flex-col">
          <div className="bento-title mb-4 border-b border-white/5 pb-3">
            <UserCheck className="w-5 h-5 text-emerald-400" />
            <span className="text-white font-bold">متصلون الآن / جلسات نشطة</span>
          </div>
          
          <div className="flex-1 space-y-3 overflow-y-auto custom-scrollbar pr-1 max-h-[300px]">
            {loadingStats ? (
              <div className="text-center text-slate-500 py-4 animate-pulse text-[10px]">جاري مراقبة الجلسات...</div>
            ) : recentUsers.length === 0 ? (
              <div className="text-center text-slate-500 py-4 text-[10px]">لا توجد بيانات متاحة</div>
            ) : (
              recentUsers.map((u, idx) => (
                <div key={idx} className="flex items-center gap-3 p-3 bg-black/20 rounded-xl border border-white/5 hover:bg-white/5 transition-colors">
                  <div className="relative">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-slate-600 to-slate-700 flex items-center justify-center text-white font-bold shadow-inner">
                      {u.empId ? String(u.empId).slice(-2) : 'A'}
                    </div>
                    {/* Pulsing Green Dot */}
                    <div className="absolute bottom-0 right-0 w-3 h-3 bg-emerald-500 rounded-full border-2 border-[#1e293b] shadow-[0_0_8px_rgba(16,185,129,0.8)] animate-pulse" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-slate-200 truncate">{u.empName || `مستخدم ${u.empId}`}</p>
                    <div className="flex items-center gap-2">
                      <Shield className="w-3 h-3 text-amber-500/80" />
                      <p className="text-[10px] text-slate-400 truncate">{u.role || 'مسؤول نظام'}</p>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="mt-4 pt-3 border-t border-white/5 text-center">
             <button className="text-[10px] text-[#38bdf8] hover:text-white transition-colors font-bold uppercase tracking-widest flex items-center justify-center gap-1 w-full mx-auto">
               سجل المراقبة <ChevronLeft className="w-3 h-3" />
             </button>
          </div>
        </div>

      </div>

      {/* Quick Actions & Recent Activities Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bento-card border border-white/5 bg-[#1e293b]/50 shadow-xl">
          <div className="bento-title mb-4 border-b border-white/5 pb-3">
            <Activity className="w-5 h-5 text-amber-500" />
            <span className="text-white font-bold">آخر الإجراءات على المنظومة</span>
          </div>
          <div className="space-y-3">
            <div className="text-[10px] text-slate-400 text-center py-4">سيتم ربط هذا السجل بمسار التدقيق (Audit Logs) قريباً...</div>
          </div>
        </div>

        <div className="bento-card border border-white/5 bg-[#1e293b]/50 shadow-xl">
          <div className="bento-title mb-4 border-b border-white/5 pb-3">
            <FileText className="w-5 h-5 text-indigo-400" />
            <span className="text-white font-bold">إجراءات سريعة</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
             <button 
               onClick={() => onNavigate && onNavigate('overview')}
               className="flex flex-col items-center justify-center gap-2 p-4 bg-white/5 hover:bg-white/10 rounded-xl border border-white/5 transition-all cursor-pointer text-sm font-bold text-slate-200"
             >
               <FileText className="w-6 h-6 text-emerald-400" />
               نماذج إدارية
             </button>
             <button 
               onClick={() => onNavigate && onNavigate('users')}
               className="flex flex-col items-center justify-center gap-2 p-4 bg-white/5 hover:bg-white/10 rounded-xl border border-white/5 transition-all cursor-pointer text-sm font-bold text-slate-200"
             >
               <Shield className="w-6 h-6 text-amber-400" />
               إدارة الصلاحيات
             </button>
             <button 
               onClick={() => onNavigate && onNavigate('admin')}
               className="flex flex-col items-center justify-center gap-2 p-4 bg-white/5 hover:bg-white/10 rounded-xl border border-white/5 transition-all cursor-pointer text-sm font-bold text-slate-200"
             >
               <Users className="w-6 h-6 text-[#38bdf8]" />
               سجلات الموظفين
             </button>
             <button 
               onClick={() => onNavigate && onNavigate('esign')}
               className="flex flex-col items-center justify-center gap-2 p-4 bg-white/5 hover:bg-white/10 rounded-xl border border-white/5 transition-all cursor-pointer text-sm font-bold text-slate-200"
             >
               <PenTool className="w-6 h-6 text-indigo-400" />
               التوقيع الإلكتروني
             </button>
          </div>
        </div>
      </div>

      {toastMessage && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 bg-indigo-500 text-white px-6 py-3 rounded-xl shadow-2xl z-50 animate-in fade-in slide-in-from-bottom-4 font-bold flex items-center gap-2">
          <ActivitySquare className="w-5 h-5 flex-shrink-0" />
          {toastMessage}
        </div>
      )}
    </div>
  );
}
