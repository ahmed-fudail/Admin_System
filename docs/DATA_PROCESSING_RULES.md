# SirteFlow Data Processing & UI Rules

> **⚠️ CRITICAL WARNING FOR AI AGENTS AND DEVELOPERS:** > 
> Do NOT bypass these utilities. All incoming data from Excel and all outgoing data to the UI MUST pass through these specific layers.

## 1. The Translation Rule (English DB, Arabic UI)
* **Architecture:** The Firestore database strictly uses English keys (e.g., `job_title`, `department`). The UI strictly displays Arabic labels.
* **Rule:** NEVER hardcode Arabic table headers or UI labels if they represent database fields. 
* **Implementation:** Always use the centralized Translation Dictionary/Engine (e.g., the `field_translations` from Firestore or local translation map). 
* **Example:** Use `t(key)` to render labels in components, tables, and Excel export headers.

## 2. The Date Handling Rule
* **Architecture:** Excel serial numbers (e.g., 45423) and raw date formats must be sanitized before saving to DB and before rendering in the UI.
* **Rule:** NEVER write custom regex or manual date parsing for UI tables or Excel imports.
* **Implementation:** You MUST import and use `parseDynamicDate(value, fieldKey)` from `src/lib/dateUtils.ts`.
* **Usage in UI:** `<td>{parseDynamicDate(employee[key], key)}</td>`
* **Usage in Import:** `employeeObj[key] = parseDynamicDate(rawValue, key)`

## 3. The "Double-Header" Excel Import Rule
* **Architecture:** Employee Excel templates use a two-row header to bridge the human-system gap.
* **Row 1 (Index 0):** Arabic Human-Readable Labels (IGNORED by code).
* **Row 2 (Index 1):** English DB Keys (The Source of Truth for mapping).
* **Row 3+ (Index 2+):** Actual Data.
* **Rule:** Any new bulk import logic MUST skip Row 1 and map data explicitly using the English keys in Row 2. NEVER map by column index (A, B, C).

## 4. Universal Data Sanitization for Charting & Aggregation
* **Architecture:** Raw data coming from imported Excel files often contains hidden spaces, leading/trailing whitespaces, or double-spacing which causes duplication in aggregations (e.g., creating multiple buckets for "المصفاة", "المصفاة ", etc.).
* **Rule:** You MUST apply a universal space-cleaning function to string values before aggregating them in charts (e.g., `ExecutiveDashboard.tsx`, `Dashboard.tsx`). 
* **Implementation:** Always use a `sanitize...` helper that trims edges and normalizes multiple internal spaces (`.trim().replace(/\s+/g, ' ')`), and returns a unified fallback (e.g., "غير محدد") for empty strings.

## 5. The "Ghost Row" Filtering Rule
* **Architecture:** Excel data processing libraries (like `SheetJS` or `ExcelJS`) sometimes output empty "ghost" rows at the end of imports. These are objects lacking key identifiers like `EmpID` or `EmpName`.
* **Rule:** You MUST explicitly filter out these ghost rows from the array (e.g., `allEmployees`) BEFORE feeding them into any grouping or `reduce` function.
* **Implementation:** `const validEmployees = data.filter(emp => ((emp.EmpID != null && emp.EmpID !== "") || (emp.id != null && emp.id !== "") || (emp.EmpName != null && emp.EmpName !== "")));`

## 6. The Async VLOOKUP Rule
* **Architecture:** When handling dynamic Excel forms (e.g., in `AdminDataTools.tsx`), typing an `EmpID` auto-populates the name and job title. However, the local `employees` array may be limited (e.g., max 50 records via query limit) and might not contain the queried employee.
* **Rule:** VLOOKUP matching MUST fallback to an asynchronous database query if the local cache fails to match the `EmpID`. This ensures accurate auto-completion across the entire company database, regardless of local pagination/limits.
* **Implementation:** If `!matchedEmployee` in local array, use `await getDoc(doc(db, "employees", searchVal))` before updating state.
