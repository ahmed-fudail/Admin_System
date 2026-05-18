export const parseDynamicDate = (value: any, fieldKey: string = ''): string => {
    if (value === null || value === undefined || value === '') return '';

    const lowerKey = String(fieldKey).toLowerCase();
    const isLikelyDateKey = lowerKey.includes('date') || lowerKey.includes('year') || lowerKey.includes('تاريخ') || lowerKey.includes('سنة') || lowerKey.includes('born') || lowerKey.includes('dob') || lowerKey.includes('مواليد');

    // 1. Handle native JS Date objects (sometimes returned by ExcelJS or sheetjs with cellDates:true)
    if (value instanceof Date) {
        if (isNaN(value.getTime())) return '';
        return value.toISOString().split('T')[0]; // Returns YYYY-MM-DD
    }

    // 2. Handle 4-digit Years (e.g., 2026)
    // If it's a number between 1900 and 2100, and no decimals
    const numValue = Number(value);
    if (!isNaN(numValue) && numValue >= 1900 && numValue <= 2100 && Number.isInteger(numValue)) {
        return String(numValue); // Return just the year as a string
    }

    // 3. Handle Excel Serial Dates (e.g., 45423)
    // Excel dates are generally > 20000. 
    if (!isNaN(numValue) && numValue > 20000 && numValue < 80000 && isLikelyDateKey) {
        // Excel Epoch (Jan 1, 1900) to Unix Epoch conversion
        // 25569 is the offset to Jan 1, 1970.
        const dateObj = new Date(Math.round((numValue - 25569) * 86400 * 1000));
        if (!isNaN(dateObj.getTime())) {
            return dateObj.toISOString().split('T')[0]; // Returns YYYY-MM-DD
        }
    }

    // 4. Handle ISO strings and normal text dates
    const strValue = String(value).trim();
    if (strValue.includes('T') && strValue.endsWith('Z')) {
        const parsed = new Date(strValue);
        if (!isNaN(parsed.getTime())) {
            return parsed.toISOString().split('T')[0];
        }
    }
    
    // Attempt rudimentary parsing if it looks like typical date string like YYYY/MM/DD or DD-MM-YYYY
    if (typeof value === 'string') {
       if (strValue.match(/^\d{4}-\d{2}-\d{2}$/)) {
           return strValue; // already YYYY-MM-DD
       }
       
       // Handle DD-MM-YYYY or DD/MM/YYYY
       const dmyMatch = strValue.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
       if (dmyMatch) {
           const day = dmyMatch[1].padStart(2, '0');
           const month = dmyMatch[2].padStart(2, '0');
           const year = dmyMatch[3];
           // Ensure it's valid month/day before returning
           if (Number(month) <= 12 && Number(day) <= 31) {
               return `${year}-${month}-${day}`;
           }
       }

       // Final fallback native parser (Only perform this aggressive parser if we know it should be a date)
       if (isLikelyDateKey) {
           const dObj = new Date(strValue);
           if (!isNaN(dObj.getTime())) {
               return dObj.toISOString().split('T')[0];
           }
       }
    }

    // 5. Return the original string sanitized if it's already a text date we can't parse easily
    return strValue;
};

/** Compatibility wrapper for legacy code */
export const formatIfExcelDate = (val: any, key: string = ''): string => {
  if (val === null || val === undefined || val === '') return '';
  
  const lowerKey = String(key).toLowerCase();
  const dateKeys = ['db', 'hire_date', 'cert_date', 'date_born', 'last_promotion_date'];
  const isLikelyDateKey = dateKeys.includes(lowerKey) || lowerKey.includes('date') || lowerKey.includes('born') || lowerKey.includes('dob') || lowerKey.includes('مواليد') || lowerKey.includes('تاريخ') || lowerKey.includes('سنة');

  if (isLikelyDateKey) {
    // Force conversion to number to handle stringified numbers from DB (e.g., "34616")
    const numVal = Number(val);
    
    // Check if it's a valid number and falls within the Excel date range
    if (!isNaN(numVal) && numVal > 15000 && numVal < 60000) {
      const jsDate = new Date((numVal - 25569) * 86400 * 1000);
      const isoString = jsDate.toISOString().split('T')[0]; // "YYYY-MM-DD"
      
      // Convert to DD/MM/YYYY for better UI readability
      const parts = isoString.split('-');
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
  }
  
  return String(val);
};

/** Compatibility wrapper for legacy code */
export const formatExcelDate = (value: any): string => {
    return parseDynamicDate(value, 'date');
};

