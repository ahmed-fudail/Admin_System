export const DEPARTMENTS = {
  REFINERY: 'المصفاة',
  GAS_LAB: 'معمل الغاز',
  METHANOL: 'الميثانول',
  DEVELOPER: 'IT/Developer',
  OPERATIONS: 'العمليات',
} as const;

export type DepartmentValue = typeof DEPARTMENTS[keyof typeof DEPARTMENTS];

export function normalizeDept(raw: any): DepartmentValue | null {
  if (raw === undefined || raw === null || raw === '') return null;
  // Convert to string safely to avoid "Cannot read properties of undefined (reading 'trim')"
  const strRaw = String(raw);
  
  // Clean whitespace, normalize Arabic letters (like trailing 'ه' to 'ة', multiple spaces, different alifs)
  const cleaned = strRaw.trim()
    .replace(/\s+/g, ' ')
    .replace(/ه$/u, 'ة')
    .replace(/أ|إ|آ/gu, 'ا'); // Example optional normalization

  // Try exact lookup after light clean
  const val = Object.values(DEPARTMENTS).find((d) => {
    return d.replace(/أ|إ|آ/gu, 'ا') === cleaned;
  });
  
  if (val) return val as DepartmentValue;

  // Fallback matching
  if (cleaned.includes('مصفا')) return DEPARTMENTS.REFINERY;
  if (cleaned.includes('غاز')) return DEPARTMENTS.GAS_LAB;
  if (cleaned.includes('ميثانول')) return DEPARTMENTS.METHANOL;
  if (cleaned.includes('it') || cleaned.includes('dev')) return DEPARTMENTS.DEVELOPER;

  return null;
}
