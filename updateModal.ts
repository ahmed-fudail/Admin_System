import * as fs from 'fs';

let content = fs.readFileSync('src/components/UserProfileModal.tsx', 'utf-8');

// 1. Add imports for limit, getDoc
content = content.replace(
  "import { doc, setDoc, collection, query, where, getDocs, updateDoc, deleteField } from 'firebase/firestore';",
  "import { doc, setDoc, collection, query, where, getDocs, updateDoc, deleteField, limit, getDoc } from 'firebase/firestore';"
);

// 2. Add state and effect for async search
const hookCode = `
  const [asyncSearchResults, setAsyncSearchResults] = useState<Employee[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    const searchVal = delegationSearch.trim();
    if (!searchVal || searchVal.length < 2) {
      setAsyncSearchResults([]);
      return;
    }

    const isNumber = /^\\d+$/.test(searchVal);
    let isMounted = true;

    const fetchAsyncItem = async () => {
      setIsSearching(true);
      const newResults: Employee[] = [];
      try {
        if (isNumber) {
          const docSnap = await getDoc(doc(db, "employees", searchVal));
          if (docSnap.exists()) {
             newResults.push({ id: docSnap.id, ...docSnap.data() } as Employee);
          } else {
             const q = query(collection(db, "employees"), where("EmpID", "==", searchVal), limit(2));
             const qSnap = await getDocs(q);
             qSnap.forEach(d => newResults.push({ id: d.id, ...d.data() } as Employee));
          }
        } else {
          // If text search, try prefix search on EmpName
          const qName = query(collection(db, "employees"), where("EmpName", ">=", searchVal), where("EmpName", "<=", searchVal + "\\uf8ff"), limit(5));
          const snap = await getDocs(qName);
          snap.forEach(d => newResults.push({ id: d.id, ...d.data() } as Employee));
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
`;

content = content.replace("const [error, setError] = useState('');", hookCode + "\n  const [error, setError] = useState('');");

// 3. Update combined filtering
const renderCodeTop = `
  const selectableEmployees = employees.filter(e => {
    if (String(e.EmpID) === String(user.empId)) return false;
    if (isManager) return true;
    return String(e.EmpSection) === String(userSection);
  });

  const combinedSelectable = [...selectableEmployees, ...asyncSearchResults].reduce((acc, curr) => {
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
`;

content = content.replace(
  /const selectableEmployees = employees\.filter\([\s\S]*?\}\);/,
  renderCodeTop
);

// 4. Update the mapping references
content = content.replace(
  /const emp = selectableEmployees\.find\(e => String\(e\.EmpID\) === String\(delegatedToEmpId\)\);/,
  "const emp = combinedSelectable.find(e => String(e.EmpID) === String(delegatedToEmpId));"
);

content = content.replace(
  /\{selectableEmployees[\s\S]*?\}\)/,
  "{filteredComb\n                              .map((emp, index) => ("
);

content = content.replace(
  /\{selectableEmployees\.filter\([\s\S]*?\.length === 0 && \(/g,
  "{filteredComb.length === 0 && !isSearching && ("
);

fs.writeFileSync('src/components/UserProfileModal.tsx', content);
