import fs from "fs";

let content = fs.readFileSync("src/components/AppraisalsTab.tsx", "utf-8");

content = content.replace(
  `import { Search, Plus, Trash2, CheckCircle, FileText, User } from 'lucide-react';`,
  `import { Search, Plus, Trash2, CheckCircle, FileText, User, Settings, BookOpen } from 'lucide-react';\nimport { AppraisalConfig, AppraisalCriterion } from '../types/appraisal';\nimport { AppraisalSettingsModal, MappingDictionaryModal } from './AppraisalSubcomponents';`
);

content = content.replace(`export default function AppraisalsTab() {`, `export default function AppraisalsTab({ isGlobalAdmin }: { isGlobalAdmin?: boolean }) {`);

// Add state for config and modals
const stateTarget = `const [scores, setScores] = useState<Record<number, Record<string, number | ''>>>({});`;
const stateReplace = `const [scores, setScores] = useState<Record<number, Record<string, number | ''>>>({});
  const [config, setConfig] = useState<AppraisalConfig | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showMapping, setShowMapping] = useState(false);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'system_settings', 'appraisal_config'), (docSnap) => {
      if (docSnap.exists()) {
        setConfig(docSnap.data() as AppraisalConfig);
      } else {
        // Fallback to legacy structure
        setConfig({
          supervisoryCriteria: appraisalCriteriaConfig.supervisoryCriteria.map((c, i) => ({ id: 'sup'+i, name: c, maxScore: 10 })),
          nonSupervisoryCriteria: appraisalCriteriaConfig.nonSupervisoryCriteria.map((c, i) => ({ id: 'nsup'+i, name: c, maxScore: 10 }))
        });
      }
    });
    return () => unsub();
  }, []);`;
content = content.replace(stateTarget, stateReplace);

// Update criteria variable to use the new object structure
const criteriaTarget = `const criteria = isSupervisory ? appraisalCriteriaConfig.supervisoryCriteria : appraisalCriteriaConfig.nonSupervisoryCriteria;`;
const criteriaReplace = `const criteria: AppraisalCriterion[] = config 
    ? (isSupervisory ? config.supervisoryCriteria : config.nonSupervisoryCriteria)
    : (isSupervisory 
      ? appraisalCriteriaConfig.supervisoryCriteria.map((c, i) => ({ id: 'sup'+i, name: c, maxScore: 10 })) 
      : appraisalCriteriaConfig.nonSupervisoryCriteria.map((c, i) => ({ id: 'nsup'+i, name: c, maxScore: 10 })));`;
content = content.replace(criteriaTarget, criteriaReplace);

// Update score change handler
const scoreTarget = `const handleScoreChange = (criteriaIndex: number, supId: string, value: string) => {
    const num = value === '' ? '' : Math.min(100, Math.max(0, Number(value)));`;
const scoreReplace = `const handleScoreChange = (criteriaIndex: number, supId: string, value: string, maxScore: number) => {
    const num = value === '' ? '' : Math.min(maxScore, Math.max(0, Number(value)));`;
content = content.replace(scoreTarget, scoreReplace);

// Calculations averages
// Old: averages[crit] = count > 0 ? (sum / count) : 0;
// We need to return an object that contains both the crit name AND the dynamic criteria_X_avg.
const averagesTarget = `const calculatedCriteriaAverages = useMemo(() => {
    const averages: Record<string, number> = {};
    criteria.forEach((crit, idx) => {
      let sum = 0;
      let count = 0;
      supervisors.forEach(sup => {
        const val = scores[idx]?.[sup.id];
        if (typeof val === 'number') {
          sum += val;
          count++;
        }
      });
      averages[crit] = count > 0 ? (sum / count) : 0;
    });
    return averages;
  }, [criteria, supervisors, scores]);`;
const averagesReplace = `const calculatedCriteriaAverages = useMemo(() => {
    const averages: Record<string, number> = {};
    criteria.forEach((crit, idx) => {
      let sum = 0;
      let count = 0;
      supervisors.forEach(sup => {
        const val = scores[idx]?.[sup.id];
        if (typeof val === 'number') {
          sum += val;
          count++;
        }
      });
      const avg = count > 0 ? (sum / count) : 0;
      averages[crit.name] = avg;
      averages[\`criteria_\${idx + 1}_avg\`] = avg;
    });
    return averages;
  }, [criteria, supervisors, scores]);`;
content = content.replace(averagesTarget, averagesReplace);

// finalTotalScore was relying on Object.values(calculatedCriteriaAverages), but now there are duplicate entries.
// We must only sum up the original ones or base it on criteria array
const finalTotalTarget = `const finalTotalScore = useMemo(() => {
    let total = 0;
    const avgArray = Object.values(calculatedCriteriaAverages);
    if (avgArray.length === 0) return 0;
    avgArray.forEach((v: number) => total += v);
    return total / avgArray.length;
  }, [calculatedCriteriaAverages]);`;
const finalTotalReplace = `const finalTotalScore = useMemo(() => {
    let total = 0;
    if (criteria.length === 0) return 0;
    criteria.forEach((crit) => {
      total += calculatedCriteriaAverages[crit.name] || 0;
    });
    return total;
  }, [calculatedCriteriaAverages, criteria]);`;
content = content.replace(finalTotalTarget, finalTotalReplace);

// Top toolbar
const headerTarget = `<h2 className="text-xl font-bold text-white mb-6 flex items-center gap-2">
          <FileText className="text-[#38bdf8]" /> التقييم السنوي
        </h2>`;
const headerReplace = `<div className="flex justify-between items-center mb-6">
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
        )}`;
content = content.replace(headerTarget, headerReplace);

// Inside the selectedEmp view toolbar
const topToolbarTarget = `<button 
        onClick={() => { setSelectedEmp(null); setScores({}); setSupervisors([{ id: 'sup1', name: 'مقيم 1' }]); }}
        className="absolute left-6 top-6 text-sm text-slate-400 hover:text-white"
      >
        العودة للقائمة
      </button>`;
const topToolbarReplace = `<div className="absolute left-6 top-6 flex gap-4 items-center">
        <button 
          onClick={() => setShowMapping(true)}
          className="text-sm bg-black/30 border border-white/10 hover:bg-white/5 text-slate-300 px-3 py-1.5 rounded-lg flex items-center gap-2 transition-colors"
        >
          <BookOpen className="w-4 h-4" /> دليل الربط للورد
        </button>
        <button 
          onClick={() => { setSelectedEmp(null); setScores({}); setSupervisors([{ id: 'sup1', name: 'مقيم 1' }]); }}
          className="text-sm text-slate-400 hover:text-white"
        >
          العودة للقائمة
        </button>
      </div>
      <MappingDictionaryModal 
        isOpen={showMapping} 
        onClose={() => setShowMapping(false)} 
        criteria={criteria} 
      />`;
content = content.replace(topToolbarTarget, topToolbarReplace);

// Rendering the table
const tdNameTarget = `<td className="p-4 text-white font-medium">{crit}</td>`;
const tdNameReplace = `<td className="p-4 text-white font-medium">{crit.name} <span className="text-xs text-slate-500 block">مرجح: {crit.maxScore}</span></td>`;
content = content.replace(tdNameTarget, tdNameReplace);

const inputScoreTarget = `value={scores[idx]?.[s.id] ?? ''}
                        onChange={(e) => handleScoreChange(idx, s.id, e.target.value)}`;
const inputScoreReplace = `value={scores[idx]?.[s.id] ?? ''}
                        onChange={(e) => handleScoreChange(idx, s.id, e.target.value, crit.maxScore)}
                        max={crit.maxScore}`;
content = content.replace(inputScoreTarget, inputScoreReplace);

const avgTarget = `const avg = calculatedCriteriaAverages[crit] || 0;`;
const avgReplace = `const avg = calculatedCriteriaAverages[crit.name] || 0;`;
content = content.replace(avgTarget, avgReplace);

fs.writeFileSync("src/components/AppraisalsTab.tsx", content);
console.log("Refactored AppraisalsTab successfully!")
